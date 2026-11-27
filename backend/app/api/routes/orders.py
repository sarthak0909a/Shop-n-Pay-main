"""Demo-catalog checkout. Only server-verified captured payments complete orders."""

import hashlib
import hmac

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.database import get_db
from app.models.order import Order
from app.models.product import Product
from app.models.shopping_session import ShoppingSession
from app.providers.razorpay_provider import (
    RazorpayError, RazorpayProvider, amount_in_minor_units,
)
from app.schemas.order import CheckoutResponse, OrderCreate, OrderResponse, PaymentVerification


router = APIRouter(prefix="/api", tags=["Checkout"])


def get_razorpay_provider() -> RazorpayProvider:
    settings = get_settings()
    # Demo catalog is not fulfillable inventory. Never charge a live account for it.
    if (not settings.razorpay_key_id
            or not settings.razorpay_key_id.startswith("rzp_test_")
            or not settings.razorpay_key_secret):
        raise HTTPException(503, "Configure Razorpay test credentials for demo checkout")
    return RazorpayProvider(
        settings.razorpay_key_id, settings.razorpay_key_secret.get_secret_value(),
    )


@router.get("/checkout/config")
def checkout_config():
    settings = get_settings()
    return {
        "enabled": bool(settings.razorpay_key_id
                        and settings.razorpay_key_id.startswith("rzp_test_")
                        and settings.razorpay_key_secret),
        "environment": "test",
        "provider": "razorpay",
    }


@router.post(
    "/shopping-sessions/{session_id}/orders",
    response_model=CheckoutResponse, status_code=201,
)
def create_order(
    session_id: str, payload: OrderCreate,
    db: Session = Depends(get_db),
    razorpay: RazorpayProvider = Depends(get_razorpay_provider),
):
    shopping_session = db.get(ShoppingSession, session_id)
    product = db.get(Product, payload.product_id)
    if shopping_session is None or product is None or product.shopping_session_id != session_id:
        raise HTTPException(404, "Shopping session or product not found")
    if (product.source_type != "demo_catalog" or product.availability != "in_stock"
            or product.currency != shopping_session.currency
            or product.currency not in ("USD", "INR")
            or product.price <= 0
            or (shopping_session.budget_amount is not None
                and product.price > shopping_session.budget_amount)):
        raise HTTPException(400, "Only in-stock demo products within budget can be checked out")
    try:
        amount_minor = amount_in_minor_units(product.price)
    except ValueError:
        raise HTTPException(400, "Product price cannot be charged") from None

    order = Order(
        shopping_session_id=session_id, product_id=product.id,
        amount=product.price, currency=product.currency, status="pending",
    )
    try:
        db.add(order)
        db.flush()
        order.razorpay_order_id = razorpay.create_order(order)
        db.commit()
        db.refresh(order)
    except RazorpayError as exc:
        db.rollback()
        raise HTTPException(502, str(exc)) from None
    return CheckoutResponse(
        **OrderResponse.model_validate(order).model_dump(),
        razorpay_order_id=order.razorpay_order_id,
        key_id=razorpay.key_id,
        amount_minor=amount_minor,
    )


@router.get("/orders/{order_id}", response_model=OrderResponse)
def get_order(order_id: str, db: Session = Depends(get_db)):
    order = db.get(Order, order_id)
    if order is None:
        raise HTTPException(404, "Order not found")
    return order


def confirm_captured_payment(
    order: Order, payment_id: str, razorpay: RazorpayProvider, db: Session,
) -> Order:
    try:
        payment = razorpay.get_payment(payment_id)
    except RazorpayError as exc:
        raise HTTPException(502, str(exc)) from None
    if (payment.get("id") != payment_id
            or payment.get("order_id") != order.razorpay_order_id
            or payment.get("amount") != amount_in_minor_units(order.amount)
            or payment.get("currency") != order.currency):
        raise HTTPException(409, "Payment details did not match the order")
    if payment.get("status") != "captured":
        raise HTTPException(409, "Payment has not been captured yet; check again later")
    existing = db.scalar(select(Order).where(Order.razorpay_payment_id == payment_id))
    if existing is not None and existing.id != order.id:
        raise HTTPException(409, "Payment was already used for another order")
    order.razorpay_payment_id = payment_id
    order.status = "completed"
    db.commit()
    db.refresh(order)
    return order


@router.post("/orders/{order_id}/verify", response_model=OrderResponse)
def verify_payment(
    order_id: str, payload: PaymentVerification,
    db: Session = Depends(get_db),
    razorpay: RazorpayProvider = Depends(get_razorpay_provider),
):
    order = db.scalar(select(Order).where(Order.id == order_id).with_for_update())
    if order is None:
        raise HTTPException(404, "Order not found")
    if (payload.razorpay_order_id != order.razorpay_order_id
            or not razorpay.verify_signature(
                order.razorpay_order_id, payload.razorpay_payment_id,
                payload.razorpay_signature,
            )):
        raise HTTPException(400, "Invalid payment signature")
    if order.status == "completed":
        if order.razorpay_payment_id != payload.razorpay_payment_id:
            raise HTTPException(409, "Order was completed with a different payment")
        return order
    if order.status != "pending":
        raise HTTPException(409, "Order cannot be verified")
    return confirm_captured_payment(order, payload.razorpay_payment_id, razorpay, db)


@router.post("/checkout/webhook")
async def razorpay_webhook(
    request: Request, db: Session = Depends(get_db),
    razorpay: RazorpayProvider = Depends(get_razorpay_provider),
):
    settings = get_settings()
    if not settings.razorpay_webhook_secret:
        raise HTTPException(503, "Razorpay webhook is not configured")
    body = await request.body()
    if len(body) > 65536:
        raise HTTPException(413, "Webhook payload too large")
    expected = hmac.new(
        settings.razorpay_webhook_secret.get_secret_value().encode(),
        body, hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected, request.headers.get("x-razorpay-signature", "")):
        raise HTTPException(400, "Invalid webhook signature")
    try:
        event = await request.json()
        if event.get("event") != "payment.captured":
            return {"ok": True}
        payment = event["payload"]["payment"]["entity"]
        payment_id, provider_order_id = payment["id"], payment["order_id"]
    except (ValueError, KeyError, TypeError):
        raise HTTPException(400, "Invalid webhook payload") from None
    order = db.scalar(
        select(Order).where(Order.razorpay_order_id == provider_order_id).with_for_update()
    )
    if order is None:
        return {"ok": True}
    if order.status == "completed":
        return {"ok": True}
    confirm_captured_payment(order, payment_id, razorpay, db)
    return {"ok": True}
