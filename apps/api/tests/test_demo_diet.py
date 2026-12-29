from fastapi.testclient import TestClient
from test_cravo import account, profile

from cravo import auth
from cravo.config import today
from cravo.main import app
from cravo.recommend import JAIN_INGREDIENTS, diet_matches, parse_request


def test_demo_real_sample_data_isolated_from_other_accounts(client, monkeypatch):
    monkeypatch.setattr(auth, "PRODUCTION", True)
    monkeypatch.setattr(auth, "ALLOW_DEMO", True)
    with (
        TestClient(app, base_url="https://testserver") as demo,
        TestClient(app, base_url="https://testserver") as other,
        TestClient(app, base_url="https://testserver") as real,
    ):
        assert demo.post("/api/auth/demo?persona=hostel").status_code == 201
        assert demo.get("/api/me").json()["profile"]["daily_calorie_target"] == 2000
        history = demo.get("/api/history").json()
        current = history["daily"][-1]
        assert current["day"] == str(today()) and current["count"] >= 2
        assert current["calories"] > 0 and current["protein"] > 0
        assert current["incomplete_count"] == 0
        assert history["daily"][-2]["count"] >= 1
        movement = demo.get("/api/food/inventory/movements").json()
        assert any(row["action"] == "cook" and row["delta"] < 0 for row in movement)
        assert any(row["action"] == "adjust" and row["delta"] > 0 for row in movement)
        assert other.post("/api/auth/demo").status_code == 201
        ids = {row["id"] for row in history["logs"]}
        assert ids.isdisjoint({row["id"] for row in other.get("/api/history").json()["logs"]})
        account(real)
        assert real.get("/history").json()["daily"][-1]["count"] == 0
        assert real.get("/food/inventory/movements").json() == []


def test_jain_diet_filters_profile_checkins_catalogue_and_comparison(client):
    account(
        client,
        diet="jain",
        exclusions=[],
        equipment=["kettle", "stove", "microwave", "thermometer"],
        minutes=60,
    )
    assert client.get("/me").json()["profile"]["diet"] == "jain"
    filtered = client.get("/recipes", params={"diet": "jain"}).json()
    ids = {row["id"] for row in filtered}
    assert {"banana-kettle-oats", "apple-curd-bowl"} <= ids
    assert {
        "carrot-cumin-oats",
        "lemon-chana-chaat",
        "spinach-masoor-soup",
        "chicken-biryani",
        "idli",
    }.isdisjoint(ids)
    assert all(diet_matches(row, "jain") for row in filtered)
    assert all(
        part["id"] in JAIN_INGREDIENTS and part["known"]
        for row in filtered
        for part in row["ingredients"]
    )
    local = client.get("/food/catalogue", params={"diet": "jain", "limit": 24}).json()
    assert local["total"] == len(filtered)
    assert {row["id"] for row in local["items"]} <= ids
    assert (
        client.get("/food/catalogue", params={"scope": "external", "q": "snacks"}).json()["state"]
        == "restricted"
    )
    checkin = client.post("/checkins", json={"cap": 15000, "diet": "omnivore"}).json()
    assert checkin["meals"] and all(row["id"] in ids for row in checkin["meals"])
    vegan = client.post("/checkins", json={"cap": 15000, "diet": "vegan"}).json()
    assert vegan["meals"] and all(row["id"] in ids and row["diet"] == "vegan" for row in vegan["meals"])
    blocked = client.post("/food/compare", json={"recipe_id": "lemon-chana-chaat", "cap": 15000})
    assert blocked.status_code == 200, blocked.text
    assert all(not row.get("recommended") and not row["feasible"] for row in blocked.json()["options"])
    saved = client.put("/profile", json=profile(diet="omnivore"))
    assert saved.status_code == 200
    nonveg = client.get("/food/catalogue", params={"diet": "omnivore", "limit": 24}).json()
    assert nonveg["items"] and all(row["diet"] == "omnivore" for row in nonveg["items"])
    assert parse_request("Jain dinner under ₹100")[0].diet == "jain"
    assert parse_request("Non-vegetarian dinner under ₹100")[0].diet == "omnivore"
