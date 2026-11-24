import argparse
import json
import re
from datetime import date
from pathlib import Path
from typing import get_args

from sqlalchemy import delete, select

from .config import SessionLocal
from .models import (
    Equipment,
    Ingredient,
    IngredientVariant,
    Price,
    Recipe,
    RecipeEquipment,
    RecipeIngredient,
)
from .schemas import City, Tool

DATA = Path(__file__).with_name("data")
SAMPLE_DAY = date(2026, 11, 24)
CITY_FACTORS = dict(Bengaluru=100, Chennai=96, Delhi=91, Hyderabad=94, Mumbai=112, Pune=101)


def seed_catalog(db, sample_day=SAMPLE_DAY):
    for tool in get_args(Tool):
        db.merge(Equipment(id=tool))
    foods = json.loads((DATA / "ingredients.json").read_text())
    for food in foods:
        price = food.pop("sample_inr_per_kg")
        db.merge(Ingredient(**food))
        for city in get_args(City):
            if not db.get(Price, (food["id"], city, sample_day)):
                db.add(
                    Price(
                        ingredient_id=food["id"],
                        city=city,
                        observed_on=sample_day,
                        paise_per_kg=price * CITY_FACTORS[city],
                        source="Cravo sample grocery price model",
                    )
                )
    db.flush()
    graph = [json.loads(line) for line in (DATA / "food-graph-usda.jsonl").read_text().splitlines()]
    existing = set(db.scalars(select(Ingredient.id)))
    for record in graph:
        if record["id"] not in existing:
            db.add(Ingredient(**{key: val for key, val in record.items() if key != "base_id"}))
    db.flush()
    for record in graph:
        if record["base_id"]:
            db.merge(IngredientVariant(id=record["id"], base_id=record["base_id"], label=record["name"]))
    ingredient_ids = {food["id"] for food in foods + graph}
    for line in (DATA / "recipes.txt").read_text().splitlines():
        name, description, diet, minutes, tools, tags, ingredients, *steps = line.split("|")
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        recipe = Recipe(
            id=slug,
            name=name,
            description=description,
            diet=diet,
            minutes=int(minutes),
            tags=tags.split(","),
            servings=1,
            instructions=steps,
        )
        lines = [item.split(":") for item in ingredients.split(",")]
        assert steps and all(key in ingredient_ids and int(grams) > 0 for key, grams in lines), slug
        db.merge(recipe)
        db.flush()
        db.execute(
            delete(RecipeIngredient).where(
                RecipeIngredient.recipe_id == slug,
                RecipeIngredient.ingredient_id.not_in([key for key, _ in lines]),
            )
        )
        db.execute(
            delete(RecipeEquipment).where(
                RecipeEquipment.recipe_id == slug,
                RecipeEquipment.equipment_id.not_in(tools.split(",")),
            )
        )
        for key, grams in lines:
            db.merge(RecipeIngredient(recipe_id=slug, ingredient_id=key, grams=int(grams)))
        for tool in filter(None, tools.split(",")):
            db.merge(RecipeEquipment(recipe_id=slug, equipment_id=tool))


def import_prices(db, path):
    for row in json.loads(Path(path).read_text()):
        day = date.fromisoformat(row["observed_on"])
        price = row["paise_per_kg"]
        source = row["source"].strip()
        if (
            row["city"] not in get_args(City)
            or type(price) is not int
            or not 0 < price <= 10_000_000
            or not source
            or len(source) > 200
            or not db.scalar(select(Ingredient.id).where(Ingredient.id == row["ingredient_id"]))
        ):
            raise ValueError(f"Invalid price record: {row}")
        db.merge(
            Price(
                ingredient_id=row["ingredient_id"],
                city=row["city"],
                observed_on=day,
                paise_per_kg=price,
                source=source,
            )
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Load Cravo catalog and optional dated city prices.")
    parser.add_argument("--prices", help="JSON list of dated ingredient prices in paise per kilogram")
    options = parser.parse_args()
    with SessionLocal.begin() as session:
        seed_catalog(session)
        if options.prices:
            import_prices(session, options.prices)
    print("Cravo catalog loaded.")
