from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from cravo.config import SessionLocal, today
from cravo.ledger import month
from cravo.main import app
from cravo.models import Recipe
from cravo.recommend import (
    WEIGHTS,
    metrics,
    model_reasons,
    nutrition,
    parse_request,
    recipe_view,
    regional_prices,
)


def credentials():
    return {"email": f"student-{uuid4().hex[:12]}@example.com", "password": "correct horse battery"}


def profile(**changes):
    return {
        "name": "Meera",
        "city": "Bengaluru",
        "diet": "vegetarian",
        "exclusions": ["peanut"],
        "equipment": ["kettle"],
        "minutes": 10,
        "goal": "balanced",
        **changes,
    }


def account(client, **changes):
    body = credentials()
    assert client.post("/auth/register", json=body).status_code == 201
    response = client.put("/profile", json=profile(**changes))
    assert response.status_code == 200, response.text
    return body


def budget(client, amount=300_000, starts=None, ends=None, **changes):
    current_start, current_end = month(today())
    body = {
        "starts": str(starts or current_start),
        "ends": str(ends or current_end),
        "allocated": amount,
        **changes,
    }
    response = client.post("/budgets", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def expense(client, amount=25_000, key=None, day=None):
    return client.post(
        "/expenses",
        json={
            "label": "Mess meals",
            "category": "Canteen",
            "amount": amount,
            "day": str(day or today()),
            "request_key": str(key or uuid4()),
        },
    )


def test_auth_session_password_and_logout(client):
    assert client.get("/me").status_code == 401
    user = account(client)
    assert client.get("/me").json()["profile"]["name"] == "Meera"
    assert client.post("/auth/register", json=user).status_code == 409
    assert client.post("/auth/logout").status_code == 204
    assert client.get("/budgets").status_code == 401
    assert client.post("/auth/login", json={**user, "password": "another password"}).status_code == 401
    assert client.post("/auth/login", json=credentials()).status_code == 401
    logged_in = client.post("/auth/login", json=user)
    assert logged_in.status_code == 200
    assert "httponly" in logged_in.headers["set-cookie"].lower()
    assert client.get("/me").json()["profile"]["equipment"] == ["kettle"]


def test_validation_and_origin(client):
    assert client.post("/auth/register", json={"email": "broken", "password": "123"}).status_code == 422
    account(client)
    invalid = client.put("/profile", json=profile(minutes=-1, equipment=["oven"]))
    assert invalid.status_code == 422
    assert all("input" not in item for item in invalid.json()["detail"])
    assert (
        client.put("/profile", headers={"Origin": "https://example.org"}, json=profile()).status_code
        == 403
    )
    budget(client)
    assert expense(client, -500).status_code == 422
    assert expense(client, 1.5).status_code == 422
    assert expense(client, day=today() + timedelta(days=1)).status_code == 422


def test_financial_acceptance_and_edit_delete(client):
    account(client)
    budget(client)
    created = expense(client).json()
    assert client.get("/budgets").json()["active"]["remaining"] == 275_000
    assert client.get("/recipes?q=banana+kettle").json()[0]["cost"] > 0
    assert client.post("/checkins", json={"cap": 6000}).status_code == 200
    assert client.get("/budgets").json()["active"]["remaining"] == 275_000
    assert (
        client.put(
            f"/expenses/{created['id']}",
            json={
                "label": "Updated",
                "amount": 40_000,
                "category": "Groceries",
                "day": str(today()),
            },
        ).status_code
        == 200
    )
    assert client.get("/budgets").json()["active"]["remaining"] == 260_000
    assert client.delete(f"/expenses/{created['id']}").status_code == 204
    assert client.get("/budgets").json()["active"]["remaining"] == 300_000


def test_budget_boundaries(client):
    account(client)
    start = today()
    end = start + timedelta(days=2)
    assert budget(client, 11_000, start, end)["allowance"] == 3666
    matches = client.post("/checkins", json={}).json()
    assert matches["cap"] == 3666 and matches["meals"]
    assert "would not cover three" in matches["notice"]
    spent = expense(client, 3000)
    assert spent.status_code == 201
    balance = client.get("/budgets").json()["active"]
    assert balance["remaining"] == 8000 and balance["daily_left"] == 666
    assert (
        client.post(
            "/budgets",
            json={
                "starts": str(start + timedelta(days=1)),
                "ends": str(end + timedelta(days=2)),
                "allocated": 5000,
            },
        ).status_code
        == 409
    )
    assert expense(client, 12_000).status_code == 201
    balance = client.get("/budgets").json()["active"]
    assert balance["remaining"] == -4000 and balance["daily_left"] == 0
    past_end = today() - timedelta(days=1)
    assert budget(client, 4000, past_end - timedelta(days=1), past_end)["allowance"] == 0


def test_cross_account_isolation_and_account_deletion(client):
    account(client)
    budget(client)
    created = expense(client).json()
    assert (
        client.post(
            "/logs",
            json={
                "recipe_id": "banana-kettle-oats",
                "servings": 1,
                "expense": 1000,
                "request_key": str(uuid4()),
            },
        ).status_code
        == 201
    )
    with TestClient(app) as extra:
        account(extra, name="Another student")
        assert extra.get("/budgets").json()["active"] is None
        assert extra.get("/expenses").json() == []
        assert extra.get("/history").json()["logs"] == []
        assert extra.delete(f"/expenses/{created['id']}").status_code == 404
    assert client.get("/me").json()["profile"]["name"] == "Meera"
    assert client.delete("/me").status_code == 204
    assert client.get("/me").status_code == 401


def test_same_retry_and_concurrent_expenses(client):
    account(client)
    budget(client)
    token = client.cookies.get("cravo_session")
    same = uuid4()

    def send(key):
        with TestClient(app, cookies={"cravo_session": token}) as concurrent:
            return expense(concurrent, 1000, key).json()["id"]

    with ThreadPoolExecutor(max_workers=5) as workers:
        ids = list(workers.map(send, [same, same, uuid4(), uuid4(), uuid4()]))
    assert ids[0] == ids[1]
    assert len(set(ids)) == 4
    assert client.get("/budgets").json()["active"]["remaining"] == 296_000


def test_log_is_atomic_idempotent_and_spend_optional(client):
    account(client)
    body = {
        "recipe_id": "banana-kettle-oats",
        "servings": 2,
        "expense": 1700,
        "request_key": str(uuid4()),
    }
    assert client.post("/logs", json=body).status_code == 409
    assert client.get("/history").json()["logs"] == []
    budget(client)
    first = client.post("/logs", json=body)
    assert first.status_code == 201, first.text
    assert client.post("/logs", json=body).json() == first.json()
    assert (
        client.post("/logs", json={**body, "expense": None, "request_key": str(uuid4())}).status_code
        == 201
    )
    assert client.get("/budgets").json()["active"]["remaining"] == 298_300
    history = client.get("/history").json()
    assert len(history["logs"]) == 2 and history["daily"][-1]["count"] == 2
    assert history["daily"][-1]["protein"] == 36.0


def test_catalog_cost_and_nutrition(client):
    account(client)
    all_recipes = client.get("/recipes").json()
    assert len(all_recipes) >= 40
    assert len(client.get("/recipes?q=masoor&equipment=stove").json()) >= 3
    with SessionLocal() as db:
        recipe = db.get(Recipe, "banana-kettle-oats")
        meal = recipe_view(recipe, regional_prices(db, "Bengaluru", today()), today())
        assert meal["cost"] == sum(part["cost"] for part in meal["ingredients"]) == 1793
        assert nutrition(recipe)["calories"] == 316.4
        assert recipe_view(recipe, {}, today())["pricing"] == "missing"
        assert recipe_view(recipe, regional_prices(db, "Pune", today()), today())["cost"] != meal["cost"]
        assert (
            recipe_view(recipe, regional_prices(db, "Pune", today()), today() + timedelta(days=181))[
                "pricing"
            ]
            == "stale"
        )


def test_kettle_vegetarian_peanut_and_cap(client):
    account(client)
    budget(client)
    response = client.post("/checkins", json={"cap": 5000, "minutes": 10})
    assert response.status_code == 200
    result = response.json()
    assert len(result["meals"]) == len({meal["id"] for meal in result["meals"]}) == 3
    assert [meal["category"] for meal in result["meals"]] == ["Super-budget", "Balanced", "Quick"]
    assert result["rejected"]["allergy or ingredient exclusion"]
    for meal in result["meals"]:
        assert meal["cost"] <= 5000 and meal["minutes"] <= 10
        assert meal["diet"] in {"vegan", "vegetarian"}
        assert set(meal["equipment"]) <= {"kettle"}
        assert "peanut" not in meal["allergens"]
        assert all(part["known"] for part in meal["ingredients"])
    again = client.post("/checkins", json={"cap": 5000, "minutes": 10}).json()
    assert [meal["id"] for meal in result["meals"]] == [meal["id"] for meal in again["meals"]]
    assert all(sum(weights) == pytest.approx(1) and min(weights) >= 0 for weights in WEIGHTS.values())
    assert client.put("/recipes/banana-kettle-oats/feedback", json={"rating": 5}).status_code == 200
    meal = result["meals"][0]
    old = metrics(meal, result["context"], {}, set())
    new = metrics(meal, result["context"], {meal["id"]: 5}, {meal["id"]})
    assert new[3] > old[3] and new[4] < old[4]


def test_no_match_unknown_exclusion_and_profile_changes(client):
    account(client, exclusions=["unknown packaged mix"])
    result = client.post("/checkins", json={"cap": 9000}).json()
    assert result["meals"] == [] and "could not verify" in result["notice"]
    client.put("/profile", json=profile(diet="vegan", equipment=[], exclusions=[]))
    assert client.post("/checkins", json={"cap": 0}).json()["meals"] == []
    result = client.post(
        "/checkins", json={"cap": 9000, "diet": "omnivore", "equipment": ["stove"]}
    ).json()
    assert result["meals"]
    assert all(meal["diet"] == "vegan" and not meal["equipment"] for meal in result["meals"])


def test_intent_and_fallback(client, monkeypatch):
    account(client)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    message = "I only have a kettle. High-protein meal under ₹50. I have 10 minutes."
    result, supported = parse_request(message)
    assert supported and result.cap == 5000 and result.minutes == 10
    assert result.equipment == ["kettle"] and result.goal == "high-protein"
    response = client.post("/assistant", json={"message": message}).json()
    assert response["result"]["explanation_source"] == "template" and response["result"]["meals"]
    assert client.post("/assistant", json={"message": "hello"}).json()["result"] is None


def test_configured_provider_validates_output_and_falls_back(client, monkeypatch):
    account(client)
    monkeypatch.setenv("GEMINI_API_KEY", "test-fixture-key")
    monkeypatch.setenv("GEMINI_FREE_TIER_CONFIRMED", "1")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash-lite")

    def timeout(*_args, **_kwargs):
        raise httpx.ReadTimeout("fixture")

    monkeypatch.setattr(httpx, "post", timeout)
    result = client.post("/checkins", json={"cap": 5000}).json()
    assert result["meals"] and result["explanation_source"] == "template"

    def reply(text):
        return httpx.Response(
            200,
            request=httpx.Request("POST", "https://example.com"),
            json={
                "candidates": [{"content": {"parts": [{"text": text}]}}],
            },
        )

    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: reply('{"meal":"invented"}'))
    assert model_reasons({"meal": {"cost": "approved"}}) == {}
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: reply('{"meal":"cost"}'))
    assert model_reasons({"meal": {"cost": "approved"}}) == {"meal": "cost"}
