from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from test_cravo import account, profile

from cravo.config import SessionLocal, today
from cravo.main import app
from cravo.models import MealLog, Recipe
from cravo.recommend import KEYS, nutrition


def test_daily_calorie_target_optional_validated_and_private(client):
    account(client)
    assert client.get("/me").json()["profile"]["daily_calorie_target"] is None
    for value in (0, -50, 20001, "2000", 2000.5, True):
        assert client.put("/profile", json=profile(daily_calorie_target=value)).status_code == 422
    saved = client.put("/profile", json=profile(daily_calorie_target=2100))
    assert saved.status_code == 200 and saved.json()["daily_calorie_target"] == 2100
    assert client.put("/profile", json=profile(name="Edited")).json()["daily_calorie_target"] == 2100
    with TestClient(app) as another:
        account(another, daily_calorie_target=1800)
        assert another.get("/me").json()["profile"]["daily_calorie_target"] == 1800
        assert another.get("/history").json()["daily"][-1]["count"] == 0
    assert client.get("/me").json()["profile"]["daily_calorie_target"] == 2100
    assert client.put("/profile", json=profile(daily_calorie_target=None)).json()["daily_calorie_target"] is None


def test_calorie_totals_use_servings_current_date_and_preserve_uncertainty(client):
    account(client, daily_calorie_target=2000)
    daily = client.get("/history").json()["daily"][-1]
    assert daily["day"] == str(today()) and daily["count"] == daily["incomplete_count"] == 0
    assert all(daily[key] == 0 for key in KEYS)

    body = {"recipe_id": "banana-kettle-oats", "servings": 2, "request_key": str(uuid4())}
    saved = client.post("/logs", json=body)
    assert saved.status_code == 201, saved.text
    log = saved.json()
    with SessionLocal() as db:
        expected = nutrition(db.get(Recipe, body["recipe_id"]), 2)
    assert log["nutrition"] == expected and log["nutrition_complete"] is True
    assert client.post("/logs", json=body).json() == log
    daily = client.get("/history").json()["daily"][-1]
    assert daily["count"] == 1 and daily["incomplete_count"] == 0
    assert all(daily[key] == expected[key] for key in KEYS)

    # An older real log keeps its estimated quantities but not an invented source-quality flag.
    with SessionLocal.begin() as db:
        historical = db.get(MealLog, log["id"])
        historical.day = today() - timedelta(days=1)
        historical.nutrition_complete = None
    history = client.get("/history").json()
    assert history["daily"][-1]["count"] == 0
    assert history["daily"][-2]["incomplete_count"] == 1
    assert history["daily"][-2]["calories"] == expected["calories"]

    # Idli's batter has no verified composition in the seeded data.
    partial = client.post("/logs", json={**body, "recipe_id": "idli", "request_key": str(uuid4())})
    assert partial.status_code == 201, partial.text
    assert partial.json()["nutrition_complete"] is False
    history = client.get("/history").json()
    assert history["daily"][-1]["count"] == history["daily"][-1]["incomplete_count"] == 1
    assert client.get("/expenses").json() == []
