"""Find exact-title Commons photographs, then install reviewed licensed assets."""

import argparse
import html
import json
import re
import time
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "apps/web/public"
MANIFEST = ROOT / "apps/api/cravo/data/food-images.json"
AGENT = "Cravo/0.6 (local food image licensing and catalogue development)"
REUSE = re.compile(r"^(?:CC BY(?:-SA)? [234](?:\.\d)?|CC0 1\.0|Public domain)$", re.IGNORECASE)


def request(url):
    if urlsplit(url).scheme != "https" or urlsplit(url).hostname not in {
        "en.wikipedia.org",
        "commons.wikimedia.org",
        "upload.wikimedia.org",
        "thumb.wikimedia.org",
    }:
        raise ValueError("Unexpected image host")
    for attempt in range(3):
        try:
            with urlopen(
                Request(url, headers={"User-Agent": AGENT}), timeout=14
            ) as response:
                return response.read(9_000_001)
        except HTTPError as error:
            if error.code not in {429, 502, 503, 504} or attempt == 2:
                raise
            time.sleep(
                min(15, int(error.headers.get("Retry-After", "2")))
                if error.headers.get("Retry-After", "2").isdigit()
                else 2
            )


def api(host, **params):
    return json.loads(
        request(
            f"https://{host}/w/api.php?"
            + urlencode(
                dict(action="query", format="json", formatversion=2, maxlag=5, **params)
            )
        )
    )


def strip_markup(value):
    return html.unescape(re.sub(r"<[^>]+>", " ", value)).strip()[:420]


def candidates(targets):
    pairs = list(targets.items())
    for start in range(0, len(pairs), 35):
        batch = pairs[start : start + 35]
        data = api(
            "en.wikipedia.org",
            prop="pageimages",
            piprop="name",
            redirects=1,
            titles="|".join(dict.fromkeys(title for _, title in batch)),
        )
        query = data.get("query", {})
        links = {
            row["from"]: row["to"]
            for key in ("normalized", "redirects")
            for row in query.get(key, [])
        }
        titles = {
            row["title"]: row["pageimage"]
            for row in query.get("pages", [])
            if row.get("pageimage")
        }
        chosen = {}
        for key, title in batch:
            for _ in range(3):
                if title not in links:
                    break
                title = links[title]
            if title in titles:
                chosen[key] = "File:" + titles[title].replace("_", " ")
        if not chosen:
            continue
        assets = api(
            "commons.wikimedia.org",
            prop="imageinfo",
            iiprop="url|size|mime|extmetadata",
            iiurlwidth=640,
            titles="|".join(dict.fromkeys(chosen.values())),
        )
        metadata = {
            row["title"]: row["imageinfo"][0]
            for row in assets.get("query", {}).get("pages", [])
            if row.get("imageinfo")
        }
        for key, title in chosen.items():
            item = metadata.get(title, {})
            if item.get("mime") not in {"image/jpeg", "image/png", "image/webp"}:
                continue
            raw = item.get("extmetadata", {})
            credit = {
                name: strip_markup(raw.get(name, {}).get("value", ""))
                for name in ("Artist", "LicenseShortName", "ImageDescription")
            }
            if not REUSE.fullmatch(credit["LicenseShortName"]) or not credit["Artist"]:
                continue
            yield (
                key,
                {
                    "filename": title,
                    "author": credit["Artist"],
                    "license": credit["LicenseShortName"],
                    "license_url": raw.get("LicenseUrl", {}).get("value")
                    or "https://commons.wikimedia.org/wiki/Commons:Licensing",
                    "description": credit["ImageDescription"],
                    "source": item["descriptionurl"],
                    "download": item.get("thumburl") or item["url"],
                    "width": item["width"],
                    "height": item["height"],
                },
            )
        time.sleep(0.8)


def install(reviewed):
    saved = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}
    for key, info in reviewed.items():
        if not re.fullmatch(r"(?:food|ingredients)/[a-z0-9-]+", key):
            raise ValueError(f"Invalid destination: {key}")
        path = PUBLIC / (key + ".webp")
        if path.exists():
            continue
        try:
            image = Image.open(BytesIO(request(info["download"].split("?", 1)[0])))
        except (OSError, ValueError):
            print(f"Unresolved: {key}", flush=True)
            continue
        if image.width * image.height > 40_000_000:
            raise ValueError(f"Asset too large: {key}")
        image.thumbnail((640, 640))
        path.parent.mkdir(parents=True, exist_ok=True)
        image.convert("RGB").save(path, "WEBP", quality=81)
        saved["/" + key + ".webp"] = {
            k: value for k, value in info.items() if k != "download"
        } | {"status": "photograph"}
        temporary = MANIFEST.with_suffix(".tmp")
        temporary.write_text(
            json.dumps(saved, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
        )
        temporary.replace(MANIFEST)
        print(key, image.size, flush=True)
        time.sleep(0.4)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("action", choices=["discover", "install"])
    cli.add_argument("file", type=Path)
    args = cli.parse_args()
    if args.action == "discover":
        targets = json.loads(args.file.read_text())
        targets = {
            key: title
            for key, title in targets.items()
            if not (PUBLIC / (key + ".webp")).exists()
        }
        print(json.dumps(dict(candidates(targets)), ensure_ascii=False, indent=2))
    else:
        install(json.loads(args.file.read_text()))
