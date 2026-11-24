"""Prepare a reproducible, public-domain ingredient shelf from USDA SR Legacy CSV."""

import csv
import io
import json
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

from import_usda import NUTRIENTS

CATEGORIES = {
    "Vegetables and Vegetable Products", "Fruits and Fruit Juices", "Legumes and Legume Products",
    "Cereal Grains and Pasta", "Nut and Seed Products", "Spices and Herbs", "Fats and Oils",
    "Dairy and Egg Products", "Finfish and Shellfish Products", "Poultry Products",
}
PLAIN = re.compile(r"\b(raw|uncooked|unprepared|dried|dry|unsweetened|plain|ground|seeds?|whole|boiled)\b|^oil,", re.I)
EXCLUDE = re.compile(r"[®™]|\b(beech-nut|gerber|campbell|kellogg|kraft|snack|candied|sweetened|frozen dinners?|"
                     r"babyfood|breading|marinade|sauce|ragu|domino|mcdonald|restaurant|pillsbury|"
                     r"fried|flavored|with sauce)\b", re.I)
NAMED = {
    169703: ("brown-rice", "Brown rice (long grain, dry)", "rice"),
    170026: ("raw-potato", "Potato (raw)", None),
    172337: ("mustard-oil", "Mustard oil", None),
    169260: ("okra", "Okra (bhindi)", None),
    169975: ("cabbage", "Cabbage (raw)", None),
    169986: ("cauliflower", "Cauliflower (raw)", None),
    170169: ("coconut", "Coconut meat (fresh)", None),
    170929: ("mustard-seed", "Ground mustard seed", None),
    173744: ("dry-rajma", "Red kidney beans (dry)", None),
    174256: ("dry-moong", "Whole moong (dry)", None),
    168893: ("atta", "Whole-wheat flour (atta)", None),
}


def extract(archive, known):
    with zipfile.ZipFile(archive) as source:
        def rows(name):
            path = next(path for path in source.namelist() if path.endswith("/" + name + ".csv"))
            with source.open(path) as data:
                yield from csv.DictReader(io.TextIOWrapper(data, encoding="utf-8-sig"))

        categories = {row["id"]: row["description"] for row in rows("food_category")}
        foods = {}
        for row in rows("food"):
            ident = int(row["fdc_id"])
            desc = row["description"].strip()
            if ident in known:
                continue
            regular = (categories.get(row["food_category_id"]) in CATEGORIES and PLAIN.search(desc)
                       and not EXCLUDE.search(desc) and "prepared dish" not in desc.casefold())
            if regular or ident in NAMED:
                foods[ident] = desc
        nutrients = defaultdict(dict)
        for row in rows("food_nutrient"):
            ident = int(row["fdc_id"])
            if ident in foods and (key := NUTRIENTS.get(row["nutrient_id"])) and row["amount"]:
                nutrients[ident][key] = float(row["amount"])
        for ident, desc in sorted(foods.items()):
            if not nutrients[ident] or "calories" not in nutrients[ident]:
                continue
            key, name, base = NAMED.get(ident, (f"fdc-{ident}", desc, None))
            yield dict(id=key, name=name[:90], fdc_id=ident, fdc_description=desc[:200],
                       nutrients={key: nutrients[ident].get(key) for key in NUTRIENTS.values()},
                       allergens=[], allergens_known=False, base_id=base)


if __name__ == "__main__":
    data = Path(__file__).resolve().parents[1] / "apps/api/cravo/data"
    ids = {item["fdc_id"] for item in json.loads((data / "ingredients.json").read_text())}
    records = list(extract(sys.argv[1], ids))
    assert next(row for row in records if row["id"] == "atta")["fdc_description"].lower().startswith("wheat flour, whole-grain")
    (data / "food-graph-usda.jsonl").write_text(
        "".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n" for row in records)
    )
    print(f"{len(records)} USDA food forms with composition")
