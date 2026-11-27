import argparse

import httpx
import pytest

from app.core.config import Settings
from scripts.verify_deployment import check_deployment, deployment_origin


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_hosted_database_url_uses_psycopg3_and_preserves_encoded_password_and_ssl(scheme):
    settings = Settings(_env_file=None,
                        database_url=f"{scheme}://demo:p%40ss%25word@db.example/app?sslmode=require")
    assert settings.database_url == "postgresql+psycopg://demo:p%40ss%25word@db.example/app?sslmode=require"


@pytest.mark.parametrize("value", ["http://shop.example", "https://user:password@shop.example",
                                   "https://shop.example/api", "https://shop.example/?key=secret"])
def test_deployment_check_requires_a_public_https_origin(value):
    with pytest.raises(argparse.ArgumentTypeError):
        deployment_origin(value)


def test_deployment_verification_checks_native_cors_and_a_database_backed_demo():
    requests = []

    def handler(request):
        requests.append(request)
        if request.method == "OPTIONS":
            return httpx.Response(200, headers={"Access-Control-Allow-Origin": request.headers["Origin"]})
        path = request.url.path
        if path == "/health":
            return httpx.Response(200, json={"status": "healthy"})
        if path == "/ready":
            return httpx.Response(200, json={"status": "ready"})
        if path == "/api/shopping-sessions":
            return httpx.Response(201, json={"id": "demo-session"})
        return httpx.Response(200, json=[{"product_id": "demo-product"}])

    with httpx.Client(base_url="https://shop.example", transport=httpx.MockTransport(handler)) as client:
        check_deployment(client, demo_search=True)
    assert len(requests) == 8
    assert requests[-1].url.path.endswith("/comparison")
    assert requests[-3].url.query == b"source=demo"


def test_verification_rejects_successful_http_without_native_cors():
    def handler(request):
        if request.method == "OPTIONS":
            return httpx.Response(200)
        return httpx.Response(200, json={"status": "healthy" if request.url.path == "/health" else "ready"})

    with httpx.Client(base_url="https://shop.example", transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ValueError, match="not permitted"):
            check_deployment(client)
