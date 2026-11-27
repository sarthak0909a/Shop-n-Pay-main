"""Verify a hosted backend before embedding its origin in downloadable apps."""

import argparse
from urllib.parse import urlsplit

import httpx


def deployment_origin(value: str) -> str:
    try:
        url = urlsplit(value)
    except ValueError:
        raise argparse.ArgumentTypeError("Use a valid public HTTPS origin") from None
    if (url.scheme != "https" or not url.hostname or url.username or url.password
            or url.path not in ("", "/") or url.query or url.fragment
            or url.hostname in ("localhost", "::1", "0.0.0.0")
            or url.hostname.startswith("127.") or url.hostname.endswith(".localhost")):
        raise argparse.ArgumentTypeError("Use the public HTTPS origin without a path or credentials")
    return value.rstrip("/")


def check_deployment(client: httpx.Client, demo_search: bool = False) -> None:
    for path, expected in (("/health", "healthy"), ("/ready", "ready")):
        response = client.get(path)
        response.raise_for_status()
        if response.json().get("status") != expected:
            raise ValueError(f"{path} did not report {expected}")

    for origin in ("https://localhost", "capacitor://localhost"):
        response = client.options("/api/shopping-sessions", headers={
            "Origin": origin, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        })
        response.raise_for_status()
        if response.headers.get("access-control-allow-origin") != origin:
            raise ValueError(f"Native origin {origin} is not permitted by CORS")

    if not demo_search:
        return
    response = client.post("/api/shopping-sessions", json={
        "query": "wireless headphones", "budget_amount": 100, "currency": "USD",
    })
    response.raise_for_status()
    session_id = response.json()["id"]
    for suffix in ("discover?source=demo", "recommendations"):
        response = client.post(f"/api/shopping-sessions/{session_id}/{suffix}")
        response.raise_for_status()
    response = client.get(f"/api/shopping-sessions/{session_id}/comparison")
    response.raise_for_status()
    if not response.json():
        raise ValueError("The demo search returned no recommendations")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", type=deployment_origin)
    parser.add_argument("--demo-search", action="store_true",
                        help="Also create one persistent demo search; no provider API calls")
    args = parser.parse_args()
    try:
        # Allow a free hosting instance time to wake on its first request.
        with httpx.Client(base_url=args.origin, timeout=120.0, follow_redirects=True) as client:
            check_deployment(client, args.demo_search)
    except (httpx.HTTPError, ValueError, KeyError):
        print("Deployment verification failed. Check the service status, readiness, CORS and deployment logs.")
        return 1
    print("Deployment verified: API, database and both mobile origins are ready.")
    if args.demo_search:
        print("Demo search verified; one verification shopping session was saved.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
