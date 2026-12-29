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
        assert (
            first.post(
                "/api/expenses",
                json={
                    "label": "Demo food",
                    "amount": 200,
                    "category": "Canteen",
                    "day": str(today()),
                    "request_key": str(uuid4()),
                },
            ).status_code
            == 201
        )
        assert first.get("/api/budgets").json()["active"]["remaining"] == remaining - 200
        assert second.get("/api/budgets").json()["active"]["remaining"] == remaining

        real_email = f"student-{uuid4().hex[:12]}@example.com"
        assert (
            real.post(
                "/api/auth/register", json={"email": real_email, "password": "correct horse battery"}
            ).status_code
            == 201
        )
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


def test_demo_seeded_location_supports_search_without_setup(client, monkeypatch):
    from cravo import commerce, location, market_prices, swiggy

    monkeypatch.setattr(auth, "PRODUCTION", True)
    monkeypatch.setattr(auth, "ALLOW_DEMO", True)
    checked = []

    def retailer(term, pin, selected):
        checked.append(pin)
        return []

    monkeypatch.setattr(commerce, "retailer_prices", retailer)
    monkeypatch.setattr(market_prices, "grocery_references", lambda *args, **kwargs: [])
    monkeypatch.setattr(swiggy, "menu_items", lambda *args: ([], "unavailable"))
    monkeypatch.setattr(location, "osm_geo", lambda *args: [])
    monkeypatch.setattr(location, "postal_areas", lambda *args: [])
    monkeypatch.setattr(location, "nearby_places", lambda *args: [])
    for persona in ("student", "hostel", "protein"):
        with TestClient(app, base_url="https://testserver") as demo:
            assert demo.post(f"/api/auth/demo?persona={persona}").status_code == 201
            selected = demo.get("/api/food/location").raise_for_status().json()
            assert selected["city"] == "Bengaluru"
            assert selected["area"] == "Rajarajeshwarinagar"
            assert selected["pincode"] == "560098" and selected["point"] is None
            context = demo.get("/api/food/context").raise_for_status().json()
            assert context["pincode"] == selected["pincode"]
            result = demo.get("/api/food/commerce/groceries", params={"q": "oats", "same_pin": True})
            assert result.raise_for_status().json()["state"] != "needs_location"
            offers = (
                demo.get("/api/food/commerce/prepared", params={"q": "banana oats"})
                .raise_for_status()
                .json()
            )
            assert any(
                row["vendor"] == "Demo campus canteen" and row["checkout"] == 4200
                for row in offers["items"]
            )
            compare = (
                demo.post("/api/food/compare", json={"recipe_id": "banana-kettle-oats"})
                .raise_for_status()
                .json()
            )
            assert compare["location"]["pincode"] == "560098"
            sample = next(
                row for row in compare["options"] if row["name"].startswith("Demo campus canteen")
            )
            assert sample["menu_price"] == 4200
            if persona == "hostel":
                # Peanut allergy: a quote is visible, but not approved as safe.
                assert sample["checkout"] is None and not sample["feasible"]
            else:
                assert sample["checkout"] == 4200
            markets = (
                demo.get("/api/food/location/markets", params={"radius": 5000}).raise_for_status().json()
            )
            assert markets["scope"] == "mapped postal area" and markets["places"]
            changed = (
                demo.put("/api/food/location", json={"city": "Bengaluru", "pincode": "560060"})
                .raise_for_status()
                .json()
            )
            assert changed["pincode"] == "560060"
            offers = (
                demo.get("/api/food/commerce/prepared", params={"q": "banana oats"})
                .raise_for_status()
                .json()
            )
            assert not any(row["vendor"] == "Demo campus canteen" for row in offers["items"])
    assert checked == ["560098"] * 3
