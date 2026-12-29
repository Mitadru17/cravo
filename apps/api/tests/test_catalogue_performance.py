"""Regression budgets count SQL round trips, independent of machine speed."""

from contextlib import contextmanager
from datetime import timedelta

from sqlalchemy import event, select
from test_cravo import account

from cravo.config import SessionLocal, engine, today
from cravo.models import Price, Recipe, SavedRecipe, User
from cravo.recommend import regional_prices


@contextmanager
def capture_queries():
    statements = []

    def record(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(" ".join(statement.casefold().split()))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", record)


def test_saved_catalogue_loads_twelve_recipes_in_constant_round_trips(client):
    identity = account(client)
    with SessionLocal.begin() as db:
        user_id = db.scalar(select(User.id).where(User.email == identity["email"]))
        rows = db.execute(
            select(Recipe.id, Recipe.name).order_by(Recipe.name, Recipe.id).limit(12)
        ).all()
        db.add_all(SavedRecipe(user_id=user_id, key=row.id, name=row.name) for row in rows)
        expected = {row.id for row in rows}

    with capture_queries() as one_queries:
        one = client.get("/food/catalogue?scope=saved&limit=1").raise_for_status().json()
    with capture_queries() as twelve_queries:
        twelve = client.get("/food/catalogue?scope=saved&limit=12").raise_for_status().json()
    print(f"saved: one={len(one_queries)}, twelve={len(twelve_queries)}")
    assert len(twelve_queries) <= len(one_queries) + 1
    assert len(twelve_queries) <= 12
    assert one["total"] == twelve["total"] == 12
    assert {row["id"] for row in twelve["items"]} == expected
    assert all(row["saved"] and row["ingredients"] and row["nutrition"] for row in twelve["items"])


def test_ingredient_detail_does_not_load_unneeded_recipe_relationships(client):
    account(client)
    with capture_queries() as statements:
        ingredient = client.get("/food/catalogue/ingredients/oats").raise_for_status().json()
    print(f"ingredient detail: queries={len(statements)}")
    assert len(statements) <= 8
    assert not any("recipe_equipment" in statement for statement in statements)
    assert ingredient["id"] == "oats"
    assert ingredient["price"] and ingredient["recipes"]


def test_restricted_external_search_does_not_load_catalogue_context(client):
    account(client)
    with capture_queries() as statements:
        response = client.get("/food/catalogue?scope=external&q=vegan+oats").raise_for_status().json()
    print(f"restricted source search: queries={len(statements)}")
    assert len(statements) == 1  # account lookup only
    assert response == {"items": [], "next_offset": None, "total": 0, "state": "restricted"}


def test_region_prices_keep_latest_nonfuture_quote():
    day = today()
    with SessionLocal() as db:
        todays_price = db.get(Price, ("oats", "Bengaluru", day))
        assert todays_price is not None
        previous = Price(
            ingredient_id="oats",
            city="Bengaluru",
            observed_on=day - timedelta(days=1),
            paise_per_kg=1,
            source="Old test quote",
        )
        future = Price(
            ingredient_id="oats",
            city="Bengaluru",
            observed_on=day + timedelta(days=1),
            paise_per_kg=2,
            source="Future test quote",
        )
        db.add_all([previous, future])
        db.flush()
        rows = regional_prices(db, "Bengaluru", day)
        assert rows["oats"].observed_on == day
        assert rows["oats"].paise_per_kg == todays_price.paise_per_kg
        selected = regional_prices(db, "Bengaluru", day, ["oats"])
        assert list(selected) == ["oats"]
        assert selected["oats"].observed_on == day
        assert not regional_prices(db, "Bengaluru", day, [])
        db.rollback()
