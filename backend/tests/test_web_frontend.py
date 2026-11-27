"""Same-origin hosting and cross-origin access must coexist with API routing."""

from fastapi.testclient import TestClient
import pytest

from app.core.config import Settings
from app.main import app


client = TestClient(app)


def test_frontend_and_installation_assets_share_api_origin():
    for path in ("/", "/js/config.js", "/sw.js", "/manifest.webmanifest", "/icons/icon-192.png"):
        assert client.get(path).status_code == 200
    assert "shopping-form" in client.get("/").text
    assert client.get("/health").json()["status"] == "healthy"
    assert client.get("/api/does-not-exist").status_code == 404


def test_cors_allows_local_frontend_but_not_unconfigured_origins():
    headers = {"Origin": "http://localhost:5500", "Access-Control-Request-Method": "POST",
               "Access-Control-Request-Headers": "Content-Type"}
    response = client.options("/api/shopping-sessions", headers=headers)
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5500"
    response = client.options("/api/shopping-sessions", headers={**headers, "Origin": "https://other.example"})
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_cors_origins_can_be_loaded_from_environment(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", '["http://192.168.1.20:5500","https://shop.example"]')
    settings = Settings(_env_file=None, database_url="postgresql+psycopg://unused:unused@localhost/unused")
    assert settings.cors_origins == ["http://192.168.1.20:5500", "https://shop.example"]


@pytest.mark.parametrize("origin", ["https://localhost", "capacitor://localhost"])
def test_native_webviews_can_call_the_backend(origin):
    response = client.options("/api/shopping-sessions", headers={
        "Origin": origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
