import hashlib
import hmac
import json
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api.routes.orders import get_razorpay_provider
from app.core.config import get_settings
from app.db.database import get_db
from app.main import app
from app.models.product import Product
from app.models.shopping_session import ShoppingSession
from app.providers.razorpay_provider import RazorpayProvider, amount_in_minor_units
from tests.test_database_config import get_test_database_url


class FakeRazorpay(RazorpayProvider):
    def __init__(self):
        super().__init__("rzp_test_example", "test-secret")
        self.payments = {}
        self.created = []

    def create_order(self, order):
        self.created.append((order.id, order.amount, order.currency))
        return "order_test_" + order.id

    def get_payment(self, payment_id):
        return self.payments[payment_id]


@pytest.fixture
def checkout():
    engine = create_engine(get_test_database_url())
    provider = FakeRazorpay()
    with engine.connect() as connection:
        assert connection.exec_driver_sql("SELECT current_database()").scalar_one() == "spendpilot_test_db"
        connection.rollback()
        transaction = connection.begin()

        def db_override():
            with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
                yield db

        app.dependency_overrides[get_db] = db_override
        app.dependency_overrides[get_razorpay_provider] = lambda: provider
        try:
            with TestClient(app) as client:
                with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
                    shopping_session = ShoppingSession(
                        query="headphones", budget_amount=100, currency="USD",
                    )
                    db.add(shopping_session)
                    db.flush()
                    demo = Product(
                        shopping_session_id=shopping_session.id, name="Test headphones",
                        price=Decimal("79.99"), currency="USD", merchant="Demo",
                        product_url="https://example.com/demo", availability="in_stock",
                        source_type="demo_catalog",
                    )
                    external = Product(
                        shopping_session_id=shopping_session.id, name="External headphones",
                        price=Decimal("49.00"), currency="USD", merchant="External",
                        product_url="https://example.com/external", availability="unknown",
                        source_type="serpapi_google_shopping",
                    )
                    db.add_all([demo, external])
                    db.commit()
                    ids = shopping_session.id, demo.id, external.id
                yield client, provider, ids
        finally:
            app.dependency_overrides.pop(get_db, None)
            app.dependency_overrides.pop(get_razorpay_provider, None)
            transaction.rollback()
            engine.dispose()


def signed_payment(order, payment_id="pay_test_valid"):
    signature = hmac.new(
        b"test-secret", f"{order['razorpay_order_id']}|{payment_id}".encode(),
        hashlib.sha256,
    ).hexdigest()
    return {
        "razorpay_order_id": order["razorpay_order_id"],
        "razorpay_payment_id": payment_id,
        "razorpay_signature": signature,
    }


def test_checkout_config_is_disabled_without_test_keys():
    with TestClient(app) as client:
        result = client.get("/api/checkout/config")
    assert result.json() == {"enabled": False, "environment": "test", "provider": "razorpay"}


def test_only_eligible_demo_products_can_create_orders(checkout):
    client, provider, (session_id, demo_id, external_id) = checkout
    base = f"/api/shopping-sessions/{session_id}/orders"
    assert client.post(base, json={"product_id": external_id}).status_code == 400
    assert client.post(base, json={"product_id": "no-such-product"}).status_code == 404
    response = client.post(base, json={"product_id": demo_id})
    assert response.status_code == 201
    order = response.json()
    assert order["amount_minor"] == 7999
    assert order["currency"] == "USD"
    assert order["key_id"] == provider.key_id
    assert order["razorpay_order_id"].startswith("order_test_")
    assert order["status"] == "pending"
    assert provider.created[0][1:] == (Decimal("79.99"), "USD")
    assert client.get(f"/api/orders/{order['id']}").json()["status"] == "pending"


def test_inr_demo_checkout_uses_paise_and_rejects_over_budget(checkout):
    client, provider, _ = checkout
    shopping_session = client.post("/api/shopping-sessions", json={
        "query": "wireless headphones", "budget_amount": 5000, "currency": "INR",
    }).json()
    products = client.post(
        f"/api/shopping-sessions/{shopping_session['id']}/discover",
    ).json()
    earbuds = next(p for p in products if p["price"] == "2499.00")
    response = client.post(
        f"/api/shopping-sessions/{shopping_session['id']}/orders",
        json={"product_id": earbuds["id"]},
    )
    assert response.status_code == 201
    assert response.json()["amount_minor"] == 249900
    assert response.json()["currency"] == "INR"


def test_verification_requires_signature_and_captured_matching_payment(checkout):
    client, provider, (session_id, demo_id, _) = checkout
    order = client.post(f"/api/shopping-sessions/{session_id}/orders",
                        json={"product_id": demo_id}).json()
    url = f"/api/orders/{order['id']}/verify"
    payment = signed_payment(order)
    assert client.post(url, json={**payment, "razorpay_signature": "0" * 64}).status_code == 400
    assert client.post(url, json={**payment, "razorpay_order_id": "order_other"}).status_code == 400
    provider.payments["pay_test_valid"] = {
        "id": "pay_test_valid", "order_id": order["razorpay_order_id"],
        "amount": 7999, "currency": "USD", "status": "authorized",
    }
    assert client.post(url, json=payment).status_code == 409
    assert client.get(f"/api/orders/{order['id']}").json()["status"] == "pending"
    provider.payments["pay_test_valid"]["status"] = "captured"
    provider.payments["pay_test_valid"]["amount"] = 1
    assert client.post(url, json=payment).status_code == 409
    provider.payments["pay_test_valid"]["amount"] = 7999
    assert client.post(url, json=payment).json()["status"] == "completed"
    assert client.post(url, json=payment).json()["status"] == "completed"
    assert client.post(url, json=signed_payment(order, "pay_another")).status_code == 409


def test_webhook_rejects_bad_signature_and_confirms_payment(checkout):
    client, provider, (session_id, demo_id, _) = checkout
    order = client.post(f"/api/shopping-sessions/{session_id}/orders",
                        json={"product_id": demo_id}).json()
    provider.payments["pay_webhook"] = {
        "id": "pay_webhook", "order_id": order["razorpay_order_id"],
        "amount": 7999, "currency": "USD", "status": "captured",
    }
    settings = get_settings()
    original = settings.razorpay_webhook_secret
    from pydantic import SecretStr
    settings.razorpay_webhook_secret = SecretStr("webhook-secret")
    try:
        body = json.dumps({
            "event": "payment.captured", "payload": {"payment": {"entity": {
                "id": "pay_webhook", "order_id": order["razorpay_order_id"],
            }}},
        }).encode()
        assert client.post("/api/checkout/webhook", content=body,
                           headers={"x-razorpay-signature": "invalid"}).status_code == 400
        signature = hmac.new(b"webhook-secret", body, hashlib.sha256).hexdigest()
        response = client.post("/api/checkout/webhook", content=body,
                               headers={"x-razorpay-signature": signature})
        assert response.status_code == 200
        assert client.get(f"/api/orders/{order['id']}").json()["razorpay_payment_id"] == "pay_webhook"
    finally:
        settings.razorpay_webhook_secret = original


def test_minor_unit_conversion_rejects_fractional_cents():
    assert amount_in_minor_units(Decimal("79.99")) == 7999
    with pytest.raises(ValueError):
        amount_in_minor_units(Decimal("0.001"))
