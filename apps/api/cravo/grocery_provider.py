import os
import re
from datetime import datetime, timedelta
from decimal import Decimal

import httpx
from fastapi import HTTPException

from .discovery import cached, valid_url
from .models import now

RETAILERS = {
    "blinkit": ("Blinkit", {"blinkit.com", "www.blinkit.com"}),
    "zepto": ("Zepto", {"zepto.com", "www.zepto.com", "zeptonow.com", "www.zeptonow.com"}),
    "instamart": ("Swiggy Instamart", {"www.swiggy.com", "swiggy.com"}),
    "bigbasket": ("BigBasket", {"www.bigbasket.com", "bigbasket.com"}),
    "flipkart_minutes": ("Flipkart Minutes", {"flipkart.com", "www.flipkart.com"}),
    "flipkart": ("Flipkart Minutes", {"flipkart.com", "www.flipkart.com"}),
}


def grams(pack):
    match = re.fullmatch(
        r"\s*(?:(\d{1,2})\s*[x×]\s*)?(\d{1,5}(?:\.\d{1,3})?)\s*(kg|g|gm|grams)\s*", str(pack).casefold()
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
        url=valid_url(row.get("url"), retailer[1]),
    )


def search_packs(query, pincode):
    key = os.getenv("REWALTO_API_KEY")
    if not key:
        raise HTTPException(503, "Online pack lookup needs a configured Rewalto key.")
    if not re.fullmatch(r"[1-9][0-9]{5}", pincode):
        raise HTTPException(422, "Set a six-digit pincode in Settings first.")

    def lookup():
        try:
            response = httpx.get(
                "https://api.rewalto.com/v1/data/listings/search",
                params={
                    "q": query,
                    "pincode": pincode,
                    "include": "latest",
                    "mode": "words",
                    "limit": 10,
                },
                headers={"Authorization": "Bearer " + key},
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
