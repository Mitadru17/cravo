"""Run in a subprocess to exercise the actual offline engine and socket guard."""

import os
import subprocess
import sys
from pathlib import Path

API = Path(__file__).resolve().parents[1]

SCENARIO = r"""
import socket
from uuid import uuid4
from alembic.config import Config
from alembic import command
from fastapi.testclient import TestClient
from fastapi import HTTPException
from sqlalchemy import select, func
from cravo import ai, discovery, grocery_vision
from cravo.config import OFFLINE, engine, SessionLocal, today
from cravo.main import app
from cravo.models import Recipe, User
from cravo.seed import seed_catalog
assert OFFLINE and engine.dialect.name == "sqlite"
assert "offline-demo.db" in str(engine.url)
assert not list(ai.providers())  # inherited cloud secrets do not enable providers
assert socket.getaddrinfo("127.0.0.1", 80)
try:
    socket.getaddrinfo("external.invalid", 443)
except OSError as failure:
    assert "offline" in str(failure).lower()
else:
    raise AssertionError("external DNS was not blocked")
command.upgrade(Config("alembic.ini"), "head")
with SessionLocal.begin() as db:
    seed_catalog(db)
with SessionLocal.begin() as db:
    size = db.scalar(select(func.count()).select_from(Recipe))
    assert size >= 100
    seed_catalog(db)
    assert db.scalar(select(func.count()).select_from(Recipe)) == size
    assert db.scalar(select(func.count()).select_from(User)) == 0
with TestClient(app) as client:
    def get(path, **kwargs):
        return client.get(path, **kwargs).raise_for_status().json()
    def post(path, body):
        return client.post(path, json=body).raise_for_status().json()
    assert get("/health") == {"status": "ok", "offline": True}
    post("/auth/demo?persona=nonveg", {})
    assert get("/me")["profile"]["diet"] == "omnivore"
    dashboard = get("/dashboard")
    assert dashboard["budgets"]["active"] and dashboard["history"]["daily"][-1]["count"] >= 2
    assert len(get("/food/catalogue/featured")) == 3
    assert get("/food/catalogue", params={"q": "oats"})["items"]
    assert get("/food/location")["point"] is None
    markets = get("/food/location/markets", params={"radius": 5000})
    assert markets["scope"] == "mapped postal area" and markets["places"]
    assert get("/food/graph/products", params={"q": "oats"}) == []
    barcode = client.get("/food/graph/barcode/4006381333931")
    assert barcode.status_code == 404 and "offline" in barcode.json()["detail"].lower()
    assert get("/food/swiggy/connection")["status"] == "offline"
    assert client.post("/food/swiggy/connect").status_code == 503
    assert post("/assistant", {"message": "What is in my pantry?"})["message"]
    assert get("/food/pantry")
    entry = post("/logs", {"recipe_id": "banana-kettle-oats", "servings": 1, "request_key": str(uuid4())})
    assert entry["nutrition"]["calories"] > 0
    assert post("/expenses", {"label": "Offline lunch", "category": "Canteen",
                              "day": str(today()), "amount": 1000, "request_key": str(uuid4())})["amount"] == 1000
    preview = post("/food/planning/preview", {"start": str(today()), "days": 1, "slot": "all", "mode": "budget"})
    assert len(preview["meals"]) == 3
    accepted = [{key: row[key] for key in ("day", "slot", "recipe_id")} for row in preview["meals"]]
    assert post("/food/planning/confirm", {"start": str(today()), "days": 1, "slot": "all",
                                         "mode": "budget", "accepted": accepted})["count"] == 3
    calendar = client.get("/food/planning/calendar.ics")
    assert calendar.status_code == 200 and calendar.text.count("BEGIN:VEVENT") == 3
    query = get("/food/catalogue", params={"scope":"external","q":"pasta"})
    assert not query["items"] and query["state"] == "unavailable"
    for function, args in [(discovery.get_json, ("https://external.invalid", {})),
                           (grocery_vision.identify_photo, (b"",))]:
        try:
            function(*args)
        except HTTPException as exc:
            assert exc.status_code == 503 and "offline" in exc.detail.lower()
        else:
            raise AssertionError("offline provider not guarded")
print("offline account, catalog, planner, nutrition, budget, maps and Dadi exercised")
"""


def offline_env(tmp_path):
    return {
        **{k: v for k, v in os.environ.items() if not k.startswith(("VERCEL", "CRAVO_"))},
        "CRAVO_OFFLINE": "1",
        "CRAVO_OFFLINE_DB": str(tmp_path / "offline-demo.db"),
        "CRAVO_ENV": "test",
        # Even an inherited hosted URL/LLM key must be ignored; these are fixtures.
        "DATABASE_URL": "postgresql://fixture:fixture@unreachable.invalid/production",
        "GEMINI_API_KEY": "fixture-not-a-real-key",
        "OPENROUTER_API_KEY": "fixture-not-a-real-key",
        "YOUTUBE_API_KEY": "fixture-not-a-real-key",
        "PYTHONUTF8": "1",
    }


def test_local_offline_fully_bootstraps_and_runs(tmp_path):
    result = subprocess.run(
        [sys.executable, "-c", SCENARIO],
        cwd=API,
        env=offline_env(tmp_path),
        capture_output=True,
        text=True,
        timeout=90,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "offline account, catalog" in result.stdout
    assert (tmp_path / "offline-demo.db").is_file()


def test_offline_rejects_hosted_configuration(tmp_path):
    env = {**offline_env(tmp_path), "VERCEL": "1", "VERCEL_ENV": "production"}
    result = subprocess.run(
        [sys.executable, "-c", "from cravo.config import OFFLINE"],
        cwd=API,
        env=env,
        capture_output=True,
        text=True,
        timeout=10,
    )
    assert result.returncode != 0 and "only on a local machine" in result.stderr
    assert not (tmp_path / "offline-demo.db").exists()
