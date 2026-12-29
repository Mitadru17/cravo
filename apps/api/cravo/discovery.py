import os
import re
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from threading import Event, Lock
from time import monotonic
from urllib.parse import parse_qs, urlsplit

import httpx
from fastapi import HTTPException

from .config import OFFLINE, PRODUCTION, today
from .models import now

cache = OrderedDict()
pending = {}
quotas = {}
cache_lock = Lock()
VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
MEAL_ID = re.compile(r"[0-9]{1,12}")


def reserve(provider, limit):
    with cache_lock:
        day = today()
        previous, used = quotas.get(provider, (day, 0))
        if previous != day:
            used = 0
        if used >= limit:
            raise HTTPException(503, "This source has reached its daily allowance.")
        quotas[provider] = (day, used + 1)


def cached(key, fetch, ttl):
    with cache_lock:
        if key in cache and monotonic() < cache[key][0]:
            value = cache[key][1]
            if isinstance(value, HTTPException):
                raise HTTPException(value.status_code, value.detail)
            return value
        flight = pending.get(key)
        if flight is None:
            flight = pending[key] = Event()
            owner = True
        else:
            owner = False
    if not owner:
        if not flight.wait(5):
            raise HTTPException(503, "The source is still responding.")
        with cache_lock:
            value = cache.get(key, (None, None))[1]
        if isinstance(value, HTTPException):
            raise HTTPException(value.status_code, value.detail)
        if value is None:
            raise HTTPException(503, "The source is temporarily unavailable.")
        return value
    try:
        try:
            value = fetch()
            age = ttl if value else min(600, ttl)
        except HTTPException as error:
            value, age = error, 30
        with cache_lock:
            cache[key] = (monotonic() + age, value)
            cache.move_to_end(key)
            if len(cache) > 256:
                cache.popitem(last=False)
        if isinstance(value, HTTPException):
            raise HTTPException(value.status_code, value.detail)
        return value
    finally:
        with cache_lock:
            pending.pop(key, None)
            flight.set()


def get_json(url, params, headers=None, *, missing_ok=False):
    if OFFLINE:
        raise HTTPException(503, "External source unavailable in offline mode. Use the local catalogue.")
    try:
        response = httpx.get(url, params=params, headers=headers, timeout=4)
        if missing_ok and response.status_code == 404:
            return {}
        response.raise_for_status()
        value = response.json()
        if not isinstance(value, dict):
            raise ValueError("Expected an object")
        return value
    except (httpx.HTTPError, ImportError, ValueError):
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
        provider="themealdb",
        observed_at=now().isoformat(),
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
    reserve("themealdb", 160)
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


def wiki_rows(query=None, identifier=None):
    reserve("wikibooks", 80)
    params = {"action": "query", "format": "json", "formatversion": 2}
    if query:
        # Quoted title terms keep ingredient and category pages out of the reference shelf.
        params.update(list="search", srsearch=query, srnamespace=102, srlimit=8, srprop="")
    else:
        params.update(pageids=identifier)
    payload = get_json(
        "https://en.wikibooks.org/w/api.php",
        params,
        {"User-Agent": "Cravo/0.4 (local food catalogue and cookbook search)"},
    ).get("query", {})
    result = []
    for page in payload.get("search" if query else "pages", []):
        title = page.get("title", "")
        key = str(page.get("pageid", ""))
        if not title.startswith("Cookbook:") or not MEAL_ID.fullmatch(key):
            continue
        name = title.removeprefix("Cookbook:").strip()[:160]
        if (
            not name
            or name.startswith(("Cuisine of ", "Category:"))
            or (query and query.casefold() not in name.casefold())
        ):
            continue
        result.append(
            dict(
                id=key,
                name=name,
                provider="wikibooks",
                source="Wikibooks Cookbook",
                url=f"https://en.wikibooks.org/?curid={key}",
                observed_at=now().isoformat(),
                cuisine="",
                category="",
                image=None,
                video=None,
                ingredients=[],
                instructions="",
            )
        )
    return result


def wiki_discover(query):
    return cached(("wikibooks", query), lambda: wiki_rows(query=query), 21_600)


def wiki_recipe(identifier):
    if not MEAL_ID.fullmatch(identifier):
        raise HTTPException(404, "Recipe not found.")
    rows = cached(("wikibooks-recipe", identifier), lambda: wiki_rows(identifier=identifier), 86_400)
    if not rows or rows[0]["id"] != identifier:
        raise HTTPException(404, "Recipe not found.")
    return cached(("wikibooks-steps", identifier), lambda: wiki_steps(rows[0]), 86_400)


def wiki_steps(row):
    reserve("wikibooks", 80)
    try:
        parsed = get_json(
            "https://en.wikibooks.org/w/api.php",
            {
                "action": "parse",
                "pageid": row["id"],
                "prop": "wikitext|revid",
                "format": "json",
                "formatversion": 2,
            },
            {"User-Agent": "Cravo/0.6 (local food catalogue and cookbook search)"},
        ).get("parse", {})
    except HTTPException:
        return row
    text = parsed.get("wikitext", "")
    if not isinstance(text, str):
        return row
    ingredients, steps = [], []
    section = ""
    for line in text.splitlines():
        if heading := re.fullmatch(r"=+\s*(.*?)\s*=+", line.strip()):
            section = heading[1].casefold()
            continue
        if not re.match(r"^\s*[*#]+\s*", line) or "{{" in line or "<" in line:
            continue
        item = re.sub(r"^\s*[*#]+\s*", "", line)
        item = re.sub(r"\[\[(?:[^\]|]+\|)?([^\]]+)\]\]", r"\1", item).strip(" '\t")
        if "[" in item or not item:
            continue
        if "ingredient" in section:
            ingredients.append({"name": item[:220], "measure": None})
        elif re.search(r"procedure|method|preparation|instructions|directions", section):
            steps.append(item[:650])
    version = parsed.get("revid")
    return {
        **row,
        "inspected": True,
        "license": "CC BY-SA 4.0",
        "ingredients": ingredients[:30],
        "instructions": "\n".join(steps[:18]),
        "revision": version,
    }


CURATED = {
    "banana-kettle-oats": [
        ("YGfBRG0bOB0", "Banana Oats Cook in Electric Kettle for Hostel Students", "Bittu Seal")
    ],
    "masoor-dal-and-rice": [
        ("J4D855Q9-jg", "Dal fry, a stovetop variation", "Rajshri Food via YouTube")
    ],
}


VIDEO_LANGUAGES = {
    "en": "English",
    "hi": "Hindi",
    "kn": "Kannada",
    "ta": "Tamil",
    "te": "Telugu",
    "mr": "Marathi",
    "bn": "Bengali",
}
CITY_VIDEO_LANGUAGE = {
    "bengaluru": "kn",
    "chennai": "ta",
    "hyderabad": "te",
    "mumbai": "mr",
    "pune": "mr",
    "delhi": "hi",
    "kolkata": "bn",
}


def youtube_count(value):
    return int(value) if isinstance(value, str) and re.fullmatch(r"[0-9]{1,16}", value) else None


def videos(recipe, language, source_video=None):
    key = None if OFFLINE else os.getenv("YOUTUBE_API_KEY")
    given = [
        {"id": video, "title": title, "channel": channel, "origin": "Related curated tutorial"}
        for video, title, channel in CURATED.get(recipe.id, ())
    ]
    if source_video and VIDEO_ID.fullmatch(source_video):
        given.append(
            dict(
                id=source_video,
                title="Recipe video linked by TheMealDB",
                channel="TheMealDB",
                origin="Source tutorial",
            )
        )
    if not key:
        return {"videos": given[:4], "status": "curated" if given else "unconfigured"}
    languages = list(dict.fromkeys([language, "en"]))
    headers = {"X-Goog-Api-Key": key}

    def lookup():
        tools = {item.id for item in recipe.equipment or ()}
        methods = {"kettle": "electric kettle", "microwave": "microwave"}
        method = next(
            (methods[tool] for tool in sorted(tools) if tool in methods),
            "no cook" if recipe.equipment is not None and not tools else "",
        )
        dish_words = set(re.findall(r"\w+", recipe.name.casefold())) - {"and", "with", "the", "a", "in"}

        def search(lang):
            reserve("youtube-search", 40)
            language_hint = VIDEO_LANGUAGES[lang] if lang != "en" else ""
            data = get_json(
                "https://www.googleapis.com/youtube/v3/search",
                {
                    "part": "snippet",
                    "type": "video",
                    "q": f"{recipe.name} {method} recipe {language_hint}".strip(),
                    "regionCode": "IN",
                    "relevanceLanguage": lang,
                    "videoEmbeddable": "true",
                    "videoSyndicated": "true",
                    "maxResults": 8,
                    "safeSearch": "moderate",
                },
                headers,
            )
            matches = {}
            for row in data.get("items", ()):
                identifier = row.get("id", {}).get("videoId", "") if isinstance(row, dict) else ""
                if not isinstance(identifier, str) or not VIDEO_ID.fullmatch(identifier):
                    continue
                snippet = row.get("snippet") or {}
                title = unescape(str(snippet.get("title", "")))[:160]
                title_words = set(re.findall(r"\w+", title.casefold()))
                description_words = set(
                    re.findall(r"\w+", str(snippet.get("description", "")).casefold())
                )
                evidence = title_words | description_words
                score = len(title_words & dish_words)
                if len(evidence & dish_words) < min(2, len(dish_words)):
                    continue
                if method and not set(method.split()) <= evidence:
                    continue
                matches[identifier] = dict(
                    id=identifier,
                    title=title,
                    channel=str(snippet.get("channelTitle", ""))[:100],
                    channel_id=snippet.get("channelId"),
                    score=score,
                    searches=[lang],
                )
            return matches

        matches = {}
        succeeded = 0
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(search, lang) for lang in languages]
            for future in futures:
                try:
                    rows = future.result()
                    succeeded += 1
                    for identifier, row in rows.items():
                        if identifier in matches:
                            matches[identifier]["searches"].extend(row["searches"])
                        else:
                            matches[identifier] = row
                except HTTPException:
                    continue
        if not succeeded:
            raise HTTPException(503, "Video lookup is unavailable.")
        if not matches:
            return []

        reserve("youtube-details", 40)
        details = get_json(
            "https://www.googleapis.com/youtube/v3/videos",
            {"part": "snippet,contentDetails,status,statistics", "id": ",".join(matches)},
            headers,
        )
        eligible = []
        for row in details.get("items", ()):
            status = row.get("status", {})
            restrictions = row.get("contentDetails", {}).get("regionRestriction", {})
            if (
                row.get("id") not in matches
                or not status.get("embeddable")
                or status.get("privacyStatus") != "public"
                or "IN" in restrictions.get("blocked", [])
                or ("allowed" in restrictions and "IN" not in restrictions["allowed"])
            ):
                continue
            info = dict(matches[row["id"]])
            snippet = row.get("snippet", {})
            audio = snippet.get("defaultAudioLanguage")
            audio = str(audio).split("-")[0].lower() if audio else None
            stats = row.get("statistics", {})
            info.update(
                duration=row.get("contentDetails", {}).get("duration"),
                views=youtube_count(stats.get("viewCount")),
                comments=youtube_count(stats.get("commentCount")),
                channel_id=snippet.get("channelId") or info["channel_id"],
                audio_language=audio,
                thumbnail=f"https://i.ytimg.com/vi/{row['id']}/mqdefault.jpg",
            )
            eligible.append(info)

        def sample_creator_replies(row):
            if not row["channel_id"] or row["comments"] == 0:
                return
            try:
                reserve("youtube-comment-samples", 120)
                data = get_json(
                    "https://www.googleapis.com/youtube/v3/commentThreads",
                    {
                        "part": "snippet,replies",
                        "videoId": row["id"],
                        "maxResults": 15,
                        "order": "relevance",
                        "textFormat": "plainText",
                        "fields": "items(replies/comments/snippet/authorChannelId/value)",
                    },
                    headers,
                )
                threads = data.get("items", [])
                # Replies included in this response may be incomplete. Count only
                # sampled threads with an observed reply from the uploader's channel.
                count = sum(
                    any(
                        reply.get("snippet", {}).get("authorChannelId", {}).get("value")
                        == row["channel_id"]
                        for reply in thread.get("replies", {}).get("comments", [])
                    )
                    for thread in threads
                )
                row["creator_reply_threads"] = count
                row["sampled_threads"] = len(threads)
            except (HTTPException, TypeError, AttributeError):
                return

        def base_rank(row):
            return (-row["score"], -(row["views"] or 0), row["id"])

        # Sample only a bounded shortlist, including each language's contenders.
        sample = []
        for lang in languages:
            for row in sorted((item for item in eligible if lang in item["searches"]), key=base_rank)[
                :3
            ]:
                if row not in sample:
                    sample.append(row)
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(sample_creator_replies, sample[:6]))

        def rank(row):
            return (-row["score"], -row.get("creator_reply_threads", 0), -(row["views"] or 0), row["id"])

        selected = []
        for lang in languages:
            candidates = [
                row
                for row in eligible
                if row not in selected
                and (
                    row["audio_language"] == lang
                    or lang in row["searches"]
                    and row["audio_language"] is None
                )
            ]
            if candidates:
                choice = min(candidates, key=lambda row: (row["audio_language"] != lang, *rank(row)))
                choice["origin"] = (
                    (f"Regional · {VIDEO_LANGUAGES[lang]} audio" if lang != "en" else "English audio")
                    if choice["audio_language"] == lang
                    else (f"{VIDEO_LANGUAGES[lang]} search · audio not verified")
                )
                selected.append(choice)
        for row in sorted(eligible, key=rank):
            if row not in selected:
                row["origin"] = "More related tutorials"
                selected.append(row)
            if len(selected) >= 4:
                break
        return [
            {key: value for key, value in row.items() if key not in {"score", "searches", "channel_id"}}
            for row in selected[:4]
        ]

    try:
        results = cached(("youtube-multilingual-v2", recipe.id, language), lookup, 86_400)
        combined = (
            results + [row for row in given if row["id"] not in {item["id"] for item in results}]
        )[:4]
        return {"videos": combined, "status": "search" if results else "curated" if given else "empty"}
    except (HTTPException, AttributeError, TypeError):
        return {"videos": given[:4], "status": "unavailable"}
