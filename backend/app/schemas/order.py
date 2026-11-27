from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class OrderCreate(BaseModel):
    product_id: str = Field(min_length=1, max_length=36)


class PaymentVerification(BaseModel):
    razorpay_order_id: str = Field(min_length=1, max_length=100)
    razorpay_payment_id: str = Field(min_length=1, max_length=100)
    razorpay_signature: str = Field(pattern=r"^[a-fA-F0-9]{64}$")


class OrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    shopping_session_id: str
    product_id: str
    amount: Decimal
    currency: str
    status: str
    razorpay_payment_id: str | None
    created_at: datetime


class CheckoutResponse(OrderResponse):
    razorpay_order_id: str
    key_id: str
    amount_minor: int
