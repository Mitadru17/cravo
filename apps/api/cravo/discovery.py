import os
import re
from collections import OrderedDict
from threading import Lock
from time import monotonic
from urllib.parse import parse_qs, urlsplit

import httpx
from fastapi import HTTPException

from .config import PRODUCTION

cache = OrderedDict()
cache_lock = Lock()
VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
MEAL_ID = re.compile(r"[0-9]{1,12}")


def cached(key, fetch, ttl):
    instant = monotonic()
    with cache_lock:
        if key in cache and instant < cache[key][0]:
            return cache[key][1]
    value = fetch()
    with cache_lock:
        cache[key] = (instant + (ttl if value else min(600, ttl)), value)
        cache.move_to_end(key)
        if len(cache) > 256:
            cache.popitem(last=False)
    return value


def get_json(url, params, headers=None):
    try:
        response = httpx.get(url, params=params, headers=headers, timeout=4)
        response.raise_for_status()
        value = response.json()
        if not isinstance(value, dict):
            raise ValueError("Expected an object")
        return value
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "The external source is temporarily unavailable.") from None


def valid_url(value, hosts):
    if isinstance(value, str):
        try:
            parsed = urlsplit(value)
            if parsed.scheme == "https" and parsed.netloc in hosts:
                return value
        except ValueError:
            return None
    return None


def youtube_id(value):
    if not valid_url(value, {"www.youtube.com", "youtube.com", "youtu.be"}):
        return None
    parsed = urlsplit(value)
    video = (
        parsed.path.lstrip("/")
        if parsed.netloc == "youtu.be"
        else parse_qs(parsed.query).get("v", [""])[0]
    )
    return video if VIDEO_ID.fullmatch(video) else None


def recipe_summary(row):
    def clean(key, limit):
        return str(row.get(key) or "").strip()[:limit]

    identifier = clean("idMeal", 16)
    name = clean("strMeal", 160)
    if not MEAL_ID.fullmatch(identifier) or not name:
        return None
    return dict(
        id=identifier,
        name=name,
        cuisine=clean("strArea", 60),
        category=clean("strCategory", 60),
        image=valid_url(row.get("strMealThumb"), {"www.themealdb.com", "themealdb.com"}),
        url=f"https://www.themealdb.com/meal/{identifier}",
        source="TheMealDB",
        original=valid_url(row.get("strSource"), {"www.themealdb.com", "themealdb.com"}),
        video=youtube_id(row.get("strYoutube")),
        ingredients=[
            {"name": clean(f"strIngredient{index}", 110), "measure": clean(f"strMeasure{index}", 100)}
            for index in range(1, 21)
            if clean(f"strIngredient{index}", 110)
        ],
        instructions=clean("strInstructions", 8500),
    )


def mealdb(method, params):
    key = os.getenv("MEALDB_API_KEY") or ("1" if not PRODUCTION else "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", key):
        raise HTTPException(503, "External recipe discovery requires a configured TheMealDB key.")
    raw = get_json(f"https://www.themealdb.com/api/json/v1/{key}/{method}.php", params).get("meals")
    if raw is not None and not isinstance(raw, list):
        raise HTTPException(503, "The recipe source returned an unexpected response.")
    return [
        recipe for row in (raw or [])[:24] if isinstance(row, dict) and (recipe := recipe_summary(row))
    ]


def discover(query, kind):
    method, field = {"name": ("search", "s"), "cuisine": ("filter", "a"), "ingredient": ("filter", "i")}[
        kind
    ]
    term = query.strip().casefold()
    if not term:
        return []
    return cached(("mealdb", kind, term), lambda: mealdb(method, {field: term}), 21_600)


def external_recipe(identifier):
    if not MEAL_ID.fullmatch(identifier):
        raise HTTPException(404, "Recipe not found.")
    recipes = cached(("mealdb-recipe", identifier), lambda: mealdb("lookup", {"i": identifier}), 86_400)
    if not recipes or recipes[0]["id"] != identifier:
        raise HTTPException(404, "Recipe not found.")
    return recipes[0]


CURATED = {
    "masoor-dal-and-rice": [
        ("J4D855Q9-jg", "Dal fry, a stovetop variation", "Rajshri Food via YouTube")
    ],
}


def videos(recipe, language):
    key = os.getenv("YOUTUBE_API_KEY")
    given = [
        {"id": video, "title": title, "channel": channel, "origin": "Related curated tutorial"}
        for video, title, channel in CURATED.get(recipe.id, ())
    ]
    if not key:
        return {"videos": given, "status": "curated" if given else "unconfigured"}

    def lookup():
        tools = {item.id for item in recipe.equipment}
        terms = {"kettle": "electric kettle", "microwave": "microwave"}
        method = next(
            (terms[tool] for tool in sorted(tools) if tool in terms), "no cook" if not tools else ""
        )
        response = get_json(
            "https://www.googleapis.com/youtube/v3/search",
            {
                "part": "snippet",
                "type": "video",
                "q": f"{recipe.name} {method} recipe",
                "regionCode": "IN",
                "relevanceLanguage": language,
                "videoEmbeddable": "true",
                "videoSyndicated": "true",
                "maxResults": 8,
                "safeSearch": "moderate",
            },
            {"X-Goog-Api-Key": key},
        )
        matches = []
        for row in response.get("items", ()):
            identifier = row.get("id", {}).get("videoId", "") if isinstance(row, dict) else ""
            if not isinstance(identifier, str) or not VIDEO_ID.fullmatch(identifier):
                continue
            snippet = row.get("snippet") or {}
            title = str(snippet.get("title", ""))[:160]
            title_words = set(re.findall(r"\w+", title.casefold()))
            dish_words = set(re.findall(r"\w+", recipe.name.casefold()))
            score = len(title_words & dish_words)
            if score < min(2, len(dish_words)):
                continue
            if method and not set(method.split()) <= title_words:
                continue
            matches.append(
                (
                    score,
                    dict(
                        id=identifier,
                        title=title,
                        channel=str(snippet.get("channelTitle", ""))[:100],
                        origin="YouTube search match",
                    ),
                )
            )
        return [match for _, match in sorted(matches, key=lambda item: -item[0])][:4]

    try:
        results = cached(("youtube", recipe.id, language), lookup, 86_400)
        return {
            "videos": results or given,
            "status": "search" if results else "curated" if given else "empty",
        }
    except (HTTPException, AttributeError, TypeError):
        return {"videos": given, "status": "unavailable"}
