from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select

from cravo import auth
from cravo.config import SessionLocal, today
from cravo.main import app
from cravo.models import User, now


def test_production_demo_requires_explicit_opt_in(client, monkeypatch):
    monkeypatch.setattr(auth, "PRODUCTION", True)
    monkeypatch.setattr(auth, "ALLOW_DEMO", False)
    assert client.post("/api/auth/demo").status_code == 404


def test_hosted_demo_is_isolated_secure_and_expires(client, monkeypatch):
    monkeypatch.setattr(auth, "PRODUCTION", True)
    monkeypatch.setattr(auth, "ALLOW_DEMO", True)
    with (
        TestClient(app, base_url="https://testserver") as first,
        TestClient(app, base_url="https://testserver") as second,
        TestClient(app, base_url="https://testserver") as real,
    ):
        response = first.post("/api/auth/demo?persona=hostel")
        assert response.status_code == 201, response.text
        cookie = response.headers["set-cookie"].lower()
        assert "secure" in cookie and "httponly" in cookie and "max-age=86400" in cookie
        first_email = response.json()["email"]
        assert first.get("/api/me").json()["profile"]["name"] == "Meera"

        response = second.post("/api/auth/demo?persona=protein")
        assert response.status_code == 201
        assert response.json()["email"] != first_email
        assert second.get("/api/me").json()["profile"]["name"] == "Kabir"
        assert first.get("/api/me").json()["profile"]["name"] == "Meera"
        remaining = second.get("/api/budgets").json()["active"]["remaining"]
        assert first.post(
            "/api/expenses",
            json={
                "label": "Demo food",
                "amount": 200,
                "category": "Canteen",
                "day": str(today()),
                "request_key": str(uuid4()),
            },
        ).status_code == 201
        assert first.get("/api/budgets").json()["active"]["remaining"] == remaining - 200
        assert second.get("/api/budgets").json()["active"]["remaining"] == remaining

        real_email = f"student-{uuid4().hex[:12]}@example.com"
        assert real.post(
            "/api/auth/register", json={"email": real_email, "password": "correct horse battery"}
        ).status_code == 201
        with SessionLocal.begin() as db:
            expired = now() - timedelta(days=2)
            for email in (first_email, real_email):
                db.scalar(select(User).where(User.email == email)).created_at = expired
        assert first.get("/api/me").status_code == 401
        assert real.get("/api/me").status_code == 200
        assert first.post("/api/auth/demo").status_code == 201
        with SessionLocal() as db:
            assert db.scalar(select(User).where(User.email == first_email)) is None
            assert db.scalar(select(User).where(User.email == real_email)) is not None
        assert second.get("/api/me").status_code == 200
        assert real.get("/api/me").status_code == 200
