"""Extract the reviewed SR Legacy foods from the USDA CSV ZIP."""
import csv
import io
import json
import sys
import zipfile
from pathlib import Path

# Ingredient key, display name, FDC ID, sample INR/kg, allergen groups.
FOODS = [
    ("oats", "Plain quick oats (dry)", 173904, 190, ["gluten"]),
    ("banana", "Banana (peeled)", 173944, 65, []),
    ("apple", "Apple", 171688, 210, []),
    ("dates", "Pitted dates", 171726, 300, []),
    ("curd", "Plain whole-milk curd", 171284, 100, ["dairy"]),
    ("milk", "Whole milk", 172217, 64, ["dairy"]),
    ("rice", "White rice (dry)", 169756, 62, []),
    ("chicken-breast", "Chicken breast (boneless, raw)", 171077, 330, []),
    ("cooked-rice", "Cooked white rice", 169757, 24, []),
    ("lentils", "Split red lentils (dry)", 174284, 145, []),
    ("chickpeas", "Cooked chickpeas", 173757, 125, []),
    ("mung", "Cooked whole moong", 174257, 115, []),
    ("rajma", "Cooked kidney beans", 175194, 140, []),
    ("egg", "Egg (without shell)", 171287, 160, ["egg"]),
    ("boiled-egg", "Hard-boiled egg (peeled)", 173424, 180, ["egg"]),
    ("tofu", "Firm tofu", 172475, 310, ["soy"]),
    ("peanuts", "Dry-roasted peanuts", 173806, 175, ["peanut"]),
    ("sesame", "Toasted sesame seeds", 170151, 310, ["sesame"]),
    ("cucumber", "Cucumber", 168409, 55, []),
    ("tomato", "Tomato", 170457, 54, []),
    ("onion", "Onion", 170000, 48, []),
    ("carrot", "Carrot", 170393, 65, []),
    ("spinach", "Spinach", 168462, 80, []),
    ("beet", "Boiled beetroot", 169146, 100, []),
    ("potato", "Boiled potato (peeled)", 170438, 70, []),
    ("peas", "Cooked green peas", 170420, 135, []),
    ("corn", "Cooked sweet corn", 169999, 120, []),
    ("bread", "Whole-wheat bread", 172688, 135, ["gluten", "wheat"]),
    ("wrap", "Wheat flatbread (ready to heat)", 173242, 170, ["gluten", "wheat"]),
    ("couscous", "Instant plain couscous (dry)", 169699, 220, ["gluten", "wheat"]),
    ("semolina", "Semolina (dry)", 168933, 75, ["gluten", "wheat"]),
    ("lemon", "Fresh lemon juice", 167747, 150, []),
    ("coriander", "Coriander leaves", 169997, 160, []),
    ("cumin", "Cumin seeds", 170923, 490, []),
    ("turmeric", "Ground turmeric", 172231, 350, []),
    ("oil", "Sunflower oil", 171025, 165, []),
    ("salt", "Table salt", 173468, 25, []),
    ("ginger", "Ginger", 169231, 180, []),
    ("garlic", "Garlic", 169230, 170, []),
    ("chilli", "Green chilli", 170497, 110, []),
]
NUTRIENTS = {"1008": "calories", "1003": "protein", "1005": "carbs", "1004": "fat", "1079": "fibre"}


def extract(archive):
    with zipfile.ZipFile(archive) as dataset:
        def rows(name):
            path = next(path for path in dataset.namelist() if path.endswith("/" + name + ".csv"))
            with dataset.open(path) as source:
                yield from csv.DictReader(io.TextIOWrapper(source, encoding="utf-8-sig"))

        ids = {str(food[2]) for food in FOODS}
        descriptions = {r["fdc_id"]: r["description"] for r in rows("food") if r["fdc_id"] in ids}
        values = {fdc_id: {} for fdc_id in ids}
        for row in rows("food_nutrient"):
            fdc_id, nutrient_id, amount = row["fdc_id"], row["nutrient_id"], row["amount"]
            if fdc_id in ids and nutrient_id in NUTRIENTS and amount:
                values[fdc_id][NUTRIENTS[nutrient_id]] = float(amount)
        for key, name, fdc_id, price, allergens in FOODS:
            fdc = str(fdc_id)
            assert set(values[fdc]) == set(NUTRIENTS.values()), (name, values[fdc])
            yield dict(id=key, name=name, fdc_id=fdc_id, fdc_description=descriptions[fdc],
                       nutrients=values[fdc], sample_inr_per_kg=price, allergens=allergens,
                       allergens_known=key not in {"bread", "wrap"})


if __name__ == "__main__":
    target = Path(__file__).resolve().parents[1] / "apps/api/cravo/data/ingredients.json"
    target.write_text(json.dumps(list(extract(sys.argv[1])), ensure_ascii=False, indent=2) + "\n")
