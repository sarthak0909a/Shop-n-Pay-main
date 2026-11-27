"""Razorpay Orders API and server-side payment verification."""

import hashlib
import hmac
import re
from decimal import Decimal

import httpx


class RazorpayError(Exception):
    """Safe provider error; never expose credentials or provider responses."""


def amount_in_minor_units(amount: Decimal) -> int:
    minor = amount * 100
    if amount <= 0 or minor != minor.to_integral_value() or minor > 2_147_483_647:
        raise ValueError("Product price cannot be charged")
    return int(minor)


class RazorpayProvider:
    BASE_URL = "https://api.razorpay.com/v1"

    def __init__(self, key_id: str, key_secret: str):
        self.key_id = key_id
        self.key_secret = key_secret

    def _request(self, method: str, path: str, **kwargs) -> dict:
        try:
            response = httpx.request(
                method, f"{self.BASE_URL}{path}",
                auth=(self.key_id, self.key_secret), timeout=20, **kwargs,
            )
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise RazorpayError("Payment provider is unavailable; try again later") from exc

    def create_order(self, order) -> str:
        data = self._request("POST", "/orders", json={
            "amount": amount_in_minor_units(order.amount),
            "currency": order.currency,
            "receipt": order.id,
            "notes": {"product_id": order.product_id},
        })
        if (not isinstance(data, dict)
                or not isinstance(data.get("id"), str)
                or not re.fullmatch(r"order_[A-Za-z0-9]{1,94}", data["id"])
                or data.get("amount") != amount_in_minor_units(order.amount)
                or data.get("currency") != order.currency
                or data.get("receipt") != order.id):
            raise RazorpayError("Payment provider returned an invalid order")
        return data["id"]

    def verify_signature(self, order_id: str, payment_id: str, signature: str) -> bool:
        expected = hmac.new(
            self.key_secret.encode(), f"{order_id}|{payment_id}".encode(),
            hashlib.sha256,
        ).hexdigest()
        return hmac.compare_digest(expected, signature.lower())

    def get_payment(self, payment_id: str) -> dict:
        if not re.fullmatch(r"pay_[A-Za-z0-9]{1,96}", payment_id):
            raise RazorpayError("Invalid payment reference")
        payment = self._request("GET", f"/payments/{payment_id}")
        if not isinstance(payment, dict):
            raise RazorpayError("Payment provider returned an invalid payment")
        return payment
