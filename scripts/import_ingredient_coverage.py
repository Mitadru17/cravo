"""Refresh named ingredient coverage from USDA FoodData Central CSV archives."""

import csv
import io
import json
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

from import_usda import NUTRIENTS

ROOT = Path(__file__).resolve().parents[1] / "apps/api/cravo/data"
FOODS = """beef|174030|Ground beef (90% lean, raw)||beef,ground beef,beef mince
pork|168249|Pork tenderloin (raw)||pork,pork loin,pork tenderloin
lamb|174370|Ground lamb (raw)||lamb,lamb mince
soy-milk|1750337|Soy milk (plain, unsweetened)|soy|soy milk,soya milk,soy drink,soymilk
almond-milk|174832|Almond milk (unsweetened)|tree nut|almond milk,badam milk,almond drink
oat-milk|2257046|Oat milk (plain, unsweetened)|gluten|oat milk,oatmilk,oat drink
soya-chunks|2707451|Textured soy protein (dry)|soy|soya chunks,soy chunks,soya nuggets,soya wadi,textured vegetable protein
besan|174288|Chickpea flour (besan)||besan,gram flour,chickpea flour,kadale hittu
whole-urad|174259|Whole urad beans (dry)||urad,black gram,mungo bean,uddina bele
whole-toor|172436|Whole pigeon peas (dry)||whole toor,whole arhar,whole togari,pigeon pea
red-chilli|170106|Red chilli (fresh)||fresh red chilli,red chilli,red chili,lal mirch
mackerel|175119|Atlantic mackerel (raw)|fish|mackerel,atlantic mackerel,fish
salmon|175167|Atlantic salmon (raw)|fish|salmon,atlantic salmon,fish
tilapia|175176|Tilapia (raw)|fish|tilapia,fish
shrimp|174210|Shrimp (raw)|shellfish|shrimp,prawn,prawns,chingri,chemmeen
fenugreek|171324|Fenugreek seeds||fenugreek,methi dana,menthya
cardamom|170919|Ground cardamom||cardamom,elaichi,elakki
black-pepper|170931|Black pepper||black pepper,kali mirch,karimenasu
cinnamon|171320|Ground cinnamon||cinnamon,dalchini
cloves|171321|Ground cloves||cloves,laung
fennel|171323|Fennel seeds||fennel,saunf
poppy-seed|171330|Poppy seeds||poppy seeds,khus khus,posto
mild-green-pepper|170427|Green bell pepper (raw)||green bell pepper,capsicum,shimla mirch,donne menasinkayi
mint|172238|Spearmint (fresh)||mint,pudina
mustard-seed|170929|Ground mustard seed|mustard|mustard seed,mustard seeds,rai,sarson,shorshe
mustard-oil|172337|Mustard oil|mustard|mustard oil,sarson tel,shorsher tel
tamarind|167763|Tamarind pulp||tamarind,imli,hunase hannu,tentul
millet|169702|Millet (dry)||millet
sorghum|169716|Sorghum grain (dry)||sorghum,jowar,jola
brinjal|169228|Brinjal (raw)||brinjal,aubergine,eggplant,baingan,baigan,begun,badanekayi,বেগুন,ಬದನೆಕಾಯಿ
bottle-gourd|169232|Bottle gourd (raw)||bottle gourd,lauki,dudhi,lau,sorekayi,লাউ
ridge-gourd|168414|Sponge gourd (raw)||sponge gourd,tori,torai,jhinge,heerekayi,ঝিঙে
pumpkin|168448|Pumpkin (raw)||pumpkin,kaddu,kumro,cheenikayi,কুমড়ো
radish|169276|Radish (raw)||radish,mooli,mulo,moolangi
moringa-leaves|168416|Moringa leaves (raw)||drumstick leaves,moringa leaves,murungai keerai
snap-beans|169961|Green beans (raw)||green beans,french beans,snap beans
yardlong-beans|169222|Yardlong beans (raw)||yardlong bean,long bean,barbati,alasande kai
yam|170071|Yam (raw)||yam
jackfruit|174687|Ripe jackfruit flesh||ripe jackfruit,kathal fruit,halasina hannu
sapodilla|167759|Sapodilla (chikoo)||sapodilla,chikoo,sapota
coconut-milk|170173|Canned coconut milk (unsweetened)||coconut milk,nariyal milk
coconut-water|174831|Coconut water (unsweetened)||coconut water,tender coconut water,nariyal pani
sugar|169655|Granulated sugar||sugar,chini,sakkare
ghee|171314|Ghee (clarified butter)|dairy|ghee,clarified butter,tuppa
cream|170859|Heavy cream|dairy|cream,heavy cream,malai
mozzarella|170845|Mozzarella (whole milk)|dairy|mozzarella,mozzarella cheese
tea|173227|Brewed black tea||tea,black tea,kali chai
coffee|171890|Brewed coffee||coffee,black coffee,filter coffee"""


def records(archives, baseline):
    targets = {}
    for line in FOODS.splitlines():
        key, code, name, allergens, aliases = line.split("|")
        targets[int(code)] = (
            key,
            name,
            allergens.split(",") if allergens else [],
            aliases.split(","),
        )
    keys = {item["fdc_id"]: item["id"] for item in baseline}
    found = set()
    for archive in archives:
        nutrient_keys = NUTRIENTS | {"2047": "calories", "2048": "calories"}
        if "survey" in Path(archive).name:
            nutrient_keys |= {
                "203": "protein",
                "204": "fat",
                "205": "carbs",
                "208": "calories",
                "291": "fibre",
            }
        with zipfile.ZipFile(archive) as source:

            def rows(name):
                path = next(
                    path
                    for path in source.namelist()
                    if path.endswith("/" + name + ".csv")
                )
                with source.open(path) as data:
                    yield from csv.DictReader(
                        io.TextIOWrapper(data, encoding="utf-8-sig")
                    )

            foods = {
                int(row["fdc_id"]): row["description"]
                for row in rows("food")
                if int(row["fdc_id"]) in targets
            }
            values = defaultdict(dict)
            for row in rows("food_nutrient"):
                code = int(row["fdc_id"])
                if (
                    code in foods
                    and row["nutrient_id"] in nutrient_keys
                    and row["amount"]
                ):
                    metric = nutrient_keys[row["nutrient_id"]]
                    if metric not in values[code] or row["nutrient_id"] == "1008":
                        values[code][metric] = float(row["amount"])
            for code, description in foods.items():
                if code in found:
                    continue
                found.add(code)
                key, name, allergens, aliases = targets[code]
                assert values[code].get("calories") is not None, (key, description)
                yield {
                    "id": keys.get(code, key),
                    "key": key,
                    "name": name,
                    "fdc_id": code,
                    "fdc_description": description[:200],
                    "nutrients": {
                        key: values[code].get(key) for key in NUTRIENTS.values()
                    },
                    "allergens": allergens,
                    "allergens_known": True,
                    "aliases": aliases,
                }
    assert found == targets.keys(), sorted(targets.keys() - found)


if __name__ == "__main__":
    baseline = json.loads((ROOT / "ingredients.json").read_text()) + [
        json.loads(line)
        for line in (ROOT / "food-graph-usda.jsonl").read_text().splitlines()
    ]
    output = sorted(records(sys.argv[1:], baseline), key=lambda record: record["key"])
    (ROOT / "ingredient-coverage.jsonl").write_text(
        "".join(
            json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n"
            for record in output
        )
    )
    print(len(output), "named USDA ingredient records")
