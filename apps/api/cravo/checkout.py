"""Suggest visible checkout fields from OCR. The user verifies all values."""

import re
from decimal import Decimal

FIELDS = {
    "total": r"^(?:grand total|to pay|amount payable|final total|total payable|pay total)\b",
    "subtotal": r"^(?:item total|item subtotal|menu subtotal|subtotal|item price)\b",
    "discount": r"^(?:discount|coupon(?: discount)?|savings|offer discount)\b",
    "packaging": r"^(?:packaging|restaurant packaging|packing)(?: (?:fee|charges?))?\b",
    "delivery": r"^delivery (?:fee|charges?)\b",
    "taxes": r"^(?:taxes?|gst|taxes and charges|government taxes)\b",
    "platform": r"^platform (?:fee|charges?)\b",
}
AMOUNT = re.compile(r"(?:₹|rs\.?\s*|inr\s*|[\s:])\s*-?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*$", re.I)
PERSONAL = re.compile(r"@|\b(?:address|contact|phone|deliver to|payment)\b|\b\d{8,}\b", re.I)
PROVIDERS = {
    "swiggy": "Swiggy Food",
    "swiggy food": "Swiggy Food",
    "zomato": "Zomato",
    "toing": "Toing",
    "ownly": "Ownly",
    "magicpin": "Magicpin",
}


def preview(text):
    clean = [line.strip(" |·\t") for line in text.splitlines() if line.strip()]
    values = {key: [] for key in FIELDS}
    provider = restaurant = title = ""
    servings = None
    for line in clean:
        name = re.sub(r" (?:cart|checkout)$", "", line.casefold())
        if name in PROVIDERS:
            provider = PROVIDERS[name]
            continue
        if PERSONAL.search(line):
            continue
        match = AMOUNT.search(line)
        amount = int(Decimal(match[1].replace(",", "")) * 100) if match and len(match[1]) < 12 else None
        if amount is not None and 0 <= amount <= 10_000_000:
            for field, pattern in FIELDS.items():
                if re.search(pattern, line, re.I):
                    values[field].append(amount)
                    break
            else:
                if item := re.match(
                    r"^(?:item\s*:\s*)?(\d{1,2})\s*[x×]\s+(.+)", line[: match.start()], re.I
                ):
                    if not title:
                        servings, title = int(item[1]), item[2].strip()[:80]
                    else:
                        servings = None
                        title = "Multiple items · verify dish and servings"
        elif named := re.match(r"^(?:restaurant|from)\s*[:\-]\s*(.+)$", line, re.I):
            restaurant = named[1][:80]
    return {
        "provider": provider,
        "restaurant": restaurant,
        "title": title,
        "servings": servings,
        **{key: numbers[0] if len(set(numbers)) == 1 else None for key, numbers in values.items()},
    }
