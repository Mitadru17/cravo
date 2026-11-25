"""Resolve licensed local food media and its attribution."""

import json
from pathlib import Path

path = Path(__file__).with_name("data") / "food-images.json"
ASSETS = json.loads(path.read_text()) if path.is_file() else {}


def local_image(folder, key, existing):
    url = f"/{folder}/{key}.webp"
    return url if key in existing or url in ASSETS else None
