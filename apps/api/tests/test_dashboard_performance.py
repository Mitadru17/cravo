"""Bound DB round trips for private dashboard reads; no external database used."""

from contextlib import contextmanager
from datetime import timedelta
from time import perf_counter, sleep

from fastapi.testclient import TestClient
from sqlalchemy import event, select

from cravo.config import SessionLocal, engine, today
from cravo.main import app
from cravo.models import Budget, Expense, User


@contextmanager
def sql_calls():
    calls = []

    def count(_conn, _cursor, statement, _parameters, _context, _executemany):
        calls.append(statement)
        # A fixed artificial per-statement delay approximates remote DB hops,
        # not real Vercel/Supabase production latency.
        sleep(0.015)

    event.listen(engine, "before_cursor_execute", count)
    try:
        yield calls
    finally:
        event.remove(engine, "before_cursor_execute", count)


def test_dashboard_aggregate_query_count_and_isolation(client):
    demo = client.post("/auth/demo").raise_for_status().json()
    with SessionLocal.begin() as db:
        user = db.scalar(select(User).where(User.email == demo["email"]))
        for index in range(1, 12):
            previous = today() - timedelta(days=60 + index * 31)
            period = Budget(
                user_id=user.id, starts=previous, ends=previous + timedelta(days=5), allocated=10000
            )
            db.add(period)
            db.flush()
            db.add(
                Expense(
                    budget_id=period.id,
                    label=f"Historical {index}",
                    category="Groceries",
                    amount=index * 100,
                    day=previous,
                    request_key=f"perf-{index}",
                )
            )
    with sql_calls() as separate:
        before = perf_counter()
        expected = {
            name: client.get("/" + name).raise_for_status().json()
            for name in ("budgets", "expenses", "history")
        }
        separate_elapsed = perf_counter() - before
    print(
        f"Separate dashboard reads: {len(separate)} SQL statements, {separate_elapsed * 1000:.0f} ms with 15ms artificial delay"
    )
    assert len(expected["budgets"]["periods"]) == 12
    with sql_calls() as combined:
        before = perf_counter()
        response = client.get("/dashboard").raise_for_status()
        actual = response.json()
        combined_elapsed = perf_counter() - before
    print(
        f"Combined dashboard: {len(combined)} SQL statements, {combined_elapsed * 1000:.0f} ms with 15ms artificial delay"
    )
    assert actual == expected
    assert len(combined) <= 5
    assert response.headers["cache-control"] == "no-store"
    assert actual["budgets"]["active"] == actual["budgets"]["periods"][0]
    assert not any("recipe_ingredients" in query or "recipe_equipment" in query for query in combined)
    with TestClient(app) as other:
        assert other.get("/dashboard").status_code == 401
        assert other.post("/auth/demo?persona=hostel").status_code == 201
        isolated = other.get("/dashboard").raise_for_status().json()
        assert len(isolated["budgets"]["periods"]) == 1
        assert {row["id"] for row in isolated["history"]["logs"]}.isdisjoint(
            {row["id"] for row in actual["history"]["logs"]}
        )
        assert {row["id"] for row in isolated["expenses"]}.isdisjoint(
            {row["id"] for row in actual["expenses"]}
        )


def test_featured_batch_preserves_detail_and_reduces_round_trips(client):
    client.post("/auth/demo").raise_for_status()
    keys = ("banana-kettle-oats", "lemon-chana-chaat", "masoor-dal-and-rice")
    with sql_calls() as separate:
        before = perf_counter()
        expected = [client.get("/food/catalogue/" + key).raise_for_status().json() for key in keys]
        separate_elapsed = perf_counter() - before
    with sql_calls() as batched:
        before = perf_counter()
        actual = client.get("/food/catalogue/featured").raise_for_status().json()
        batch_elapsed = perf_counter() - before
    print(
        f"Featured details: {len(separate)} -> {len(batched)} SQL, {separate_elapsed * 1000:.0f} -> {batch_elapsed * 1000:.0f} ms (15ms artificial delay)"
    )
    assert actual == expected
    assert len(batched) * 2 <= len(separate)
