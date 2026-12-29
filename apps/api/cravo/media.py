"""Resolve licensed local food media and its attribution."""

import json
from pathlib import Path

path = Path(__file__).with_name("data") / "food-images.json"
ASSETS = json.loads(path.read_text()) if path.is_file() else {}
illustrations_path = path.with_name("recipe-illustrations.json")
RECIPE_ILLUSTRATIONS = json.loads(illustrations_path.read_text()) if illustrations_path.is_file() else {}


def local_image(folder, key, existing):
    url = f"/{folder}/{key}.webp"
    return url if key in existing or url in ASSETS else None
