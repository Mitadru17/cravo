"""Measure exact recipe and linked source coverage over Cravo's Indian dish benchmark."""

import argparse
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

from cravo.config import SessionLocal
from cravo.discovery import get_json
from cravo.models import Recipe, RecipeSource
from sqlalchemy import select

FIXTURE = (
    Path(__file__).resolve().parents[1] / "apps/api/cravo/data/indian-coverage.txt"
)
WIKI = "https://en.wikibooks.org/w/api.php"
HEADERS = {"User-Agent": "Cravo/0.6 (Indian cuisine coverage audit)"}


def term(text):
    return " ".join(
        re.findall(r"[\w]+", unicodedata.normalize("NFKC", text).casefold())
    )


def search_index(recipes):
    return {
        term(name): row.id
        for row in recipes
        for name in [
            row.name,
            *(tag[6:] for tag in row.tags if tag.startswith("alias:")),
        ]
    }


def wikibooks_index(needed):
    category = get_json(
        WIKI,
        {
            "action": "query",
            "format": "json",
            "formatversion": 2,
            "list": "categorymembers",
            "cmtitle": "Category:Indian recipes",
            "cmlimit": 500,
        },
        HEADERS,
    )
    pages = {
        term(row["title"].removeprefix("Cookbook:").split(" (")[0]): row["pageid"]
        for row in category["query"]["categorymembers"]
        if row["title"].startswith("Cookbook:")
    }
    result = {}
    selected = {key: pages[key] for key in needed if key in pages}
    ids = "|".join(map(str, sorted(set(selected.values()))))
    if ids:
        response = get_json(
            WIKI,
            {
                "action": "query",
                "format": "json",
                "formatversion": 2,
                "pageids": ids,
                "prop": "revisions",
                "rvprop": "content",
                "rvslots": "main",
            },
            HEADERS,
        )
        contents = {
            page["pageid"]: page.get("revisions", [{}])[0]
            .get("slots", {})
            .get("main", {})
            .get("content", "")
            for page in response["query"]["pages"]
        }
        for key, page in selected.items():
            source = contents.get(page, "")
            sections = re.findall(r"^=+\s*(.*?)\s*=+$", source, re.MULTILINE)
            has_ingredients = any(
                "ingredient" in label.casefold() for label in sections
            )
            has_method = any(
                re.search(
                    r"procedure|method|preparation|instructions|directions", label, re.IGNORECASE
                )
                for label in sections
            )
            result[key] = (
                "external recipe"
                if has_ingredients and has_method
                else "partial source"
            )
    return result


def benchmark(db, live):
    cases = [
        (region, name)
        for line in FIXTURE.read_text().splitlines()
        if line
        for region, entries in [line.split("|")]
        for name in entries.split(",")
    ]
    local = search_index(db.scalars(select(Recipe)))
    known_sources = {
        term(item.title): "external recipe"
        if item.payload.get("instructions") and item.payload.get("ingredients")
        else "partial source"
        for item in db.scalars(select(RecipeSource))
    }
    if live:
        known_sources.update(
            wikibooks_index(
                {term(name) for _, name in cases if term(name) not in local}
            )
        )
    rows = [
        {
            "region": region,
            "dish": name,
            "status": "structured"
            if term(name) in local
            else known_sources.get(term(name), "unavailable"),
        }
        for region, name in cases
    ]
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--details", action="store_true")
    args = parser.parse_args()
    with SessionLocal() as db:
        rows = benchmark(db, args.live)
    print(
        json.dumps(
            {
                "total": len(rows),
                "counts": dict(Counter(row["status"] for row in rows)),
            },
            indent=2,
        )
    )
    if args.details:
        print(json.dumps(rows, indent=2, ensure_ascii=False))
