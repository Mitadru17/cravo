import os
import re
from datetime import datetime, timedelta
from decimal import Decimal
from threading import Lock

import httpx
from fastapi import HTTPException

from .config import PRODUCTION
from .discovery import cached, reserve, valid_url
from .models import now

credit_lock = Lock()

RETAILERS = {
    "blinkit": ("Blinkit", {"blinkit.com", "www.blinkit.com"}),
    "zepto": ("Zepto", {"zepto.com", "www.zepto.com", "zeptonow.com", "www.zeptonow.com"}),
    "instamart": ("Swiggy Instamart", {"www.swiggy.com", "swiggy.com"}),
    "bigbasket": ("BigBasket", {"www.bigbasket.com", "bigbasket.com"}),
    "flipkart_minutes": ("Flipkart Minutes", {"flipkart.com", "www.flipkart.com"}),
    "flipkart": ("Flipkart Minutes", {"flipkart.com", "www.flipkart.com"}),
}


def grams(pack):
    value = str(pack).casefold().strip()
    value = re.sub(r"^1\s+pack\s*\(([^()]*)\)$", r"\1", value)
    suffix = re.fullmatch(r"(.+?)\s*[x×]\s*(\d{1,2})", value)
    if suffix:
        value = f"{suffix[2]} x {suffix[1]}"
    match = re.fullmatch(
        r"(?:(\d{1,2})\s*[x×]\s*)?(\d{1,5}(?:\.\d{1,3})?)\s*(kg|g|gm|gms|grams?)", value
    )
    if match:
        total = int(match[1] or "1") * Decimal(match[2]) * (1000 if match[3] == "kg" else 1)
        if total == int(total) and 1 <= total <= 50_000:
            return int(total)
    return None


def normalize_listing(row, pincode, instant):
    if not isinstance(row, dict) or not isinstance(row.get("retailer"), str):
        return None
    retailer = RETAILERS.get(row["retailer"])
    latest = row.get("latest")
    if not retailer or not isinstance(latest, dict) or latest.get("pincode") != pincode:
        return None
    title = row.get("title")
    if not isinstance(title, str) or not title.strip():
        return None
    try:
        observed = datetime.fromisoformat(latest.get("observedAt") or "")
        if not observed.tzinfo or observed > instant + timedelta(minutes=2):
            return None
    except (ValueError, TypeError):
        return None
    pack = row.get("packSizeRaw")
    weight = grams(pack)
    price = latest.get("priceMinor")
    if type(price) is not int or not (0 < price <= 10_000_000) or latest.get("currency") != "INR":
        price = None
    images = row.get("imageUrls")
    image = (
        next(
            (
                url
                for url in images
                if isinstance(url, str) and url.startswith("https://") and len(url) <= 500
            ),
            None,
        )
        if isinstance(images, list)
        else None
    )
    return dict(
        id=str(row.get("id", ""))[:80],
        title=title.strip()[:180],
        vendor=retailer[0],
        pack=str(pack or "")[:50],
        grams=weight,
        price=price,
        pincode=pincode,
        paise_per_kg=(price * 1000 + weight - 1) // weight if weight and price is not None else None,
        available=latest.get("inStock") if type(latest.get("inStock")) is bool else None,
        observed_at=observed.isoformat(),
        fresh=instant - observed <= timedelta(hours=24),
        source="Rewalto shelf observation",
        image=image,
        url=valid_url(row.get("url"), retailer[1]),
    )


def search_packs(query, pincode):
    key = os.getenv("REWALTO_API_KEY")
    if not key or (PRODUCTION and os.getenv("REWALTO_PUBLIC_USE_CONFIRMED") != "1"):
        raise HTTPException(503, "Online pack lookup is unavailable for this deployment.")
    if not re.fullmatch(r"[1-9][0-9]{5}", pincode):
        raise HTTPException(422, "Set a six-digit pincode in Settings first.")

    def lookup():
        headers = {"Authorization": "Bearer " + key}
        try:
            with credit_lock:
                reserve("rewalto", 12)
                balance = httpx.get(
                    "https://api.rewalto.com/v1/credits/balance", headers=headers, timeout=3
                )
                balance.raise_for_status()
                credits = balance.json()
                if "data" in credits:
                    credits = credits["data"]
                free, paid = credits["free"], credits["paid"]
                if (
                    credits["unlimited"] is not False
                    or type(free["remaining"]) is not int
                    or free["remaining"] < 1
                    or type(paid["available"]) is not int
                    or paid["available"] != 0
                    or type(paid["held"]) is not int
                    or paid["held"] != 0
                ):
                    raise HTTPException(503, "Free-only grocery lookup is unavailable for this account.")
                response = httpx.get(
                    "https://api.rewalto.com/v1/data/listings/search",
                    params={
                        "q": query,
                        "pincode": pincode,
                        "include": "latest",
                        "mode": "words",
                        "limit": 10,
                    },
                    headers=headers,
                    timeout=4,
                )
            if response.status_code in {401, 402, 403}:
                raise HTTPException(503, "Rewalto access or credits are unavailable.")
            if response.status_code == 429:
                raise HTTPException(503, "Rewalto is rate limited. Retry later.")
            response.raise_for_status()
            rows = response.json()["data"]
            if not isinstance(rows, list):
                raise ValueError("Invalid listing records")
        except (httpx.HTTPError, ValueError, AttributeError, KeyError, TypeError):
            raise HTTPException(503, "Online pack lookup is temporarily unavailable.") from None
        current = now()
        return [offer for row in rows[:10] if (offer := normalize_listing(row, pincode, current))]

    return cached(("rewalto", pincode, query.casefold()), lookup, 900)
