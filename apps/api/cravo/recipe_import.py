"""Validate and import curated, timed recipes with measured ingredients."""

import re

from sqlalchemy import select

from .models import Equipment, Ingredient, Recipe, RecipeIngredient
from .recommend import DIET_ORDER

ANIMAL = {"beef", "pork", "lamb", "chicken-breast", "salmon", "mackerel", "tilapia", "shrimp"}


def import_recipes(db, path, coverage):
    keys = {row["key"]: row["id"] for row in coverage}
    ingredients = {row.id: row for row in db.scalars(select(Ingredient))}
    seen = set()
    for number, line in enumerate(path.read_text().splitlines(), start=1):
        if not line or line.startswith("#"):
            continue
        name, cuisine, aliases, diet, timing, tools, description, amounts, *steps = line.split("|")
        slug = re.sub(r"[^a-z0-9]+", "-", name.casefold()).strip("-")
        prep, cook = map(int, timing.split("+"))
        equipment = list(filter(None, tools.split(",")))
        components = [
            (food, int(quantity)) for food, quantity in (part.split(":") for part in amounts.split(","))
        ]

        def required_diet(food):
            allergens = set(ingredients[keys.get(food, food)].allergens)
            return 3 if food in ANIMAL else 2 if "egg" in allergens else 1 if "dairy" in allergens else 0

        if (
            not slug
            or len(slug) > 75
            or slug in seen
            or not cuisine
            or not 0 < prep + cook <= 180
            or len(steps) < 2
            or any(len(step) < 18 for step in steps)
            or len(description) > 400
            or any(tool not in {"stove", "kettle", "microwave", "thermometer"} for tool in equipment)
            or any(
                not 0 < quantity <= 3000 or keys.get(food, food) not in ingredients
                for food, quantity in components
            )
            or len({keys.get(food, food) for food, _ in components}) != len(components)
            or diet not in DIET_ORDER
            or DIET_ORDER[diet] != max(required_diet(food) for food, _ in components)
        ):
            raise ValueError(f"Invalid structured recipe on line {number}: {name}")
        seen.add(slug)
        recipe = db.get(Recipe, slug)
        if recipe:
            if "phase6-curated" not in recipe.tags:
                raise ValueError(f"Recipe already exists: {slug}")
        else:
            recipe = Recipe(id=slug)
            db.add(recipe)
        recipe.name = name
        recipe.description = description
        recipe.diet = diet
        recipe.minutes = prep + cook
        recipe.servings = 1
        recipe.instructions = steps
        recipe.tags = [
            "phase6-curated",
            f"cuisine:{cuisine}",
            f"prep:{prep}",
            f"cook:{cook}",
            *(f"alias:{alias.strip()}" for alias in aliases.split(",") if alias.strip()),
        ]
        previous = {row.ingredient_id: row for row in recipe.ingredients}
        lines = []
        for food, amount in components:
            key = keys.get(food, food)
            row = previous.get(key) or RecipeIngredient(ingredient_id=key)
            row.grams = amount
            lines.append(row)
        recipe.ingredients = lines
        recipe.equipment = [db.get(Equipment, tool) for tool in equipment]
    return len(seen)
