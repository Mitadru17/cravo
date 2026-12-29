from datetime import timedelta

from fastapi.testclient import TestClient
from test_cravo import account, budget

from cravo.config import today
from cravo.main import app


def test_full_day_plan_clamps_budget_confirm_is_atomic_and_exports_private_calendar(client):
    account(client, exclusions=[], minutes=60, equipment=["stove", "kettle", "microwave"])
    start = today()
    end = start + timedelta(days=1)
    budget(client, starts=start, ends=end, amount=150_000)
    existing = f"/food/plan/{start}/breakfast"
    assert (
        client.put(existing, json={"recipe_id": "banana-kettle-oats", "servings": 1}).status_code == 200
    )
    assert client.put(f"/food/planning/{start}/breakfast/lock", json={"locked": True}).status_code == 200
    params = {"start": str(start), "days": 7, "slot": "all", "mode": "budget", "replace": True}
    result = client.post("/food/planning/preview", json=params).raise_for_status().json()
    assert result["range_adjusted"] is True and result["end"] == str(end)
    assert result["budget_period"] == {"starts": str(start), "ends": str(end)}
    assert result["retained"] == [
        {
            "day": str(start),
            "slot": "breakfast",
            "recipe_id": "banana-kettle-oats",
            "name": "Banana kettle oats",
            "locked": True,
        }
    ]
    assert len(result["meals"]) == 5 and not result["skipped_slots"]
    actual = {(row["day"], row["slot"]) for row in result["meals"]}
    expected = {(str(day), slot) for day in (start, end) for slot in ("breakfast", "lunch", "dinner")}
    assert actual == expected - {(str(start), "breakfast")}
    accepted = [{key: row[key] for key in ("day", "slot", "recipe_id")} for row in result["meals"]]
    assert (
        client.post("/food/planning/confirm", json={**params, "accepted": accepted[:-1]}).status_code
        == 409
    )
    before = client.get("/food/plan", params={"start": str(start), "days": 2}).json()["meals"]
    assert len(before) == 1 and before[0]["locked"]
    saved = client.post("/food/planning/confirm", json={**params, "accepted": accepted})
    assert saved.status_code == 200 and saved.json()["count"] == 5
    after = client.get("/food/plan", params={"start": str(start), "days": 2}).json()["meals"]
    assert len(after) == 6 and {tuple(row[k] for k in ("day", "slot")) for row in after} == expected
    assert (
        next(row for row in after if row["day"] == str(start) and row["slot"] == "breakfast")
        == before[0]
    )
    assert client.get("/expenses").json() == []
    calendar = client.get("/food/planning/calendar.ics", params={"start": str(start), "days": 2})
    assert calendar.status_code == 200 and calendar.headers["content-type"].startswith("text/calendar")
    assert (
        "attachment" in calendar.headers["content-disposition"]
        and "no-store" in calendar.headers["cache-control"]
    )
    assert calendar.text.count("BEGIN:VEVENT") == 6 and calendar.text.count("TRIGGER:-PT15M") == 6
    for clock in ("023000Z", "073000Z", "143000Z"):
        assert f"DTSTART:{start:%Y%m%d}T{clock}" in calendar.text
    assert all(len(row.encode()) <= 75 for row in calendar.text.splitlines())
    with TestClient(app) as other:
        assert other.get("/food/planning/calendar.ics").status_code == 401
        account(other)
        empty = other.get("/food/planning/calendar.ics").raise_for_status()
        assert "BEGIN:VEVENT" not in empty.text


def test_new_demo_profiles_are_distinct_and_isolated(client):
    specs = {
        "nonveg": ("Rohan", "omnivore", 250000),
        "jain": ("Diya", "jain", 350000),
        "busy": ("Ananya", "vegan", 450000),
    }
    emails = set()
    for persona, (name, diet, allocation) in specs.items():
        assert client.post(f"/auth/demo?persona={persona}").status_code == 201
        viewer = client.get("/me").json()
        assert viewer["demo"] is True and viewer["email"] not in emails
        emails.add(viewer["email"])
        assert viewer["profile"]["name"] == name and viewer["profile"]["diet"] == diet
        assert client.get("/budgets").json()["active"]["allocated"] == allocation
        logs = client.get("/history").json()["logs"]
        if persona == "nonveg":
            assert any(log["recipe_id"] == "chicken-fried-rice" for log in logs)
        if persona == "busy":
            assert viewer["profile"]["equipment"] == ["kettle", "microwave"]
