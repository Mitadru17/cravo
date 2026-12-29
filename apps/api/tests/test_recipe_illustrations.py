from hashlib import sha256
from pathlib import Path

from cravo.media import RECIPE_ILLUSTRATIONS
from cravo.recommend import IMAGES
from test_cravo import account


def test_recipe_specific_illustrations_are_distinct_and_local(client):
    account(client)
    expected = {
        "banana-kettle-oats",
        "date-and-banana-oats",
        "peanut-banana-oats",
        "apple-curd-oats",
        "carrot-cumin-oats",
        "chana-curd-bowl",
        "rajma-and-corn-salad",
        "beet-and-chickpea-salad",
        "moong-cucumber-bowl",
        "egg-cucumber-salad",
        "tomato-cucumber-sandwich",
        "apple-and-peanut-curd",
        "curd-and-egg-sandwich",
        "sesame-cucumber-tofu-bowl",
        "egg-chana-chaat",
        "punjabi-style-chickpea-curd-bowl",
        "lemon-couscous-and-chickpeas",
        "microwave-banana-porridge",
        "cucumber-couscous",
        "corn-and-pea-couscous",
        "carrot-curd-rice",
        "aloo-chana-chaat",
        "carrot-and-paneer-chaat",
        "lemon-rice-with-peanuts",
    }
    assert expected <= RECIPE_ILLUSTRATIONS.keys()
    assert expected <= IMAGES
    photos = Path(__file__).resolve().parents[2] / "web" / "public" / "food"
    hashes = set()
    for key in expected:
        recipe = client.get(f"/food/catalogue/{key}").raise_for_status().json()
        assert recipe["image"] == f"/food/{key}.webp"
        assert recipe["image_source"] == "Cravo recipe illustration"
        assert recipe["image_credit"] is None
        content = (photos / f"{key}.webp").read_bytes()
        assert content[:4] == b"RIFF" and content[8:12] == b"WEBP"
        hashes.add(sha256(content).hexdigest())
    assert len(hashes) == len(expected)
