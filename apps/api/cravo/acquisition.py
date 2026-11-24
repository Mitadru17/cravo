from datetime import UTC, timedelta
from decimal import ROUND_CEILING, Decimal
from itertools import combinations

from sqlalchemy import select

from .config import IST, today
from .models import CheckIn, FoodSettings, Ingredient, PantryItem, ShopQuote, now
from .phase3_schema import ContextInput
from .recommend import (
    DIET_ORDER,
    KNOWN_GROUPS,
    PRICE_LIFETIME,
    matches,
    normalize,
    recipe_view,
    regional_prices,
)

PROVIDERS = {
    "Blinkit": "https://blinkit.com/",
    "Zepto": "https://www.zeptonow.com/",
    "Swiggy Instamart": "https://www.swiggy.com/instamart",
    "BigBasket": "https://www.bigbasket.com/",
    "Flipkart Minutes": "https://www.flipkart.com/",
    "Swiggy Food": "https://www.swiggy.com/",
    "Zomato": "https://www.zomato.com/",
}
INGREDIENT_CHANNELS = {"groceries", "local"}
QUOTE_HOURS = {"groceries": 24, "local": 24 * 14, "delivery": 4, "nearby": 24}


def settings(db, user_id):
    row = db.get(FoodSettings, user_id)
    return (
        {key: getattr(row, key) for key in ContextInput.model_fields}
        if row
        else ContextInput().model_dump()
    )


def available_pantry(db, user_id, day):
    return {
        item.ingredient_id: item.grams
        for item in db.scalars(select(PantryItem).where(PantryItem.user_id == user_id))
        if not item.expires_on or item.expires_on >= day
    }


def aware(value):
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def ceil_div(n, d):
    return -(-n // d)


def int_grams(value):
    return int(Decimal(str(value)).to_integral_value(rounding=ROUND_CEILING))


def amount_view(row):
    source = "Your recorded observation"
    return dict(
        id=row.id,
        vendor=row.vendor,
        title=row.title,
        channel=row.channel,
        price=row.price,
        quantity=row.quantity,
        fees=row.fees,
        minimum=row.minimum,
        minutes=row.minutes,
        area=row.area,
        pincode=row.pincode,
        city=row.city,
        url=row.url,
        source=source,
        observed_at=aware(row.observed_at),
        available=row.available,
        recipe_id=row.recipe_id,
        ingredient_id=row.ingredient_id,
        diet=row.diet,
    )


def is_fresh(quote, instant):
    return aware(quote.observed_at) >= instant - timedelta(hours=QUOTE_HOURS[quote.channel])


def grocery_rows(needs, quotes, vendors):
    rows = []
    for part in needs:
        matches_for_part = [
            quote
            for quote in quotes
            if quote.ingredient_id == part["id"] and (quote.channel, quote.vendor) in vendors
        ]
        if not matches_for_part:
            continue
        packs, offer = min(
            ((ceil_div(part["missing"], quote.quantity), quote) for quote in matches_for_part),
            key=lambda pair: (pair[0] * pair[1].price, pair[0] * pair[1].quantity, pair[1].id),
        )
        rows.append(
            part
            | dict(
                vendor=offer.vendor,
                channel=offer.channel,
                packs=packs,
                pack_grams=offer.quantity,
                pack_price=offer.price,
                purchase=packs * offer.price,
                leftover=packs * offer.quantity - part["missing"],
                used_cost=ceil_div(offer.price * part["missing"], offer.quantity),
                paise_per_kg=ceil_div(offer.price * 1000, offer.quantity),
                observed_at=aware(offer.observed_at),
                source="Your recorded pack price",
                date=aware(offer.observed_at).date(),
                url=offer.url,
            )
        )
    return rows


def basket(needs, quotes, vendors):
    rows = grocery_rows(needs, quotes, vendors)
    chosen = {(row["channel"], row["vendor"]) for row in rows}
    missing = [part["name"] for part in needs if part["id"] not in {row["id"] for row in rows}]
    fees = 0
    minutes = 0
    problems = []
    for channel, vendor in sorted(chosen):
        evidence = [q for q in quotes if q.channel == channel and q.vendor == vendor]
        vendor_rows = [row for row in rows if (row["channel"], row["vendor"]) == (channel, vendor)]
        evidence = [
            q
            for q in evidence
            if any(
                row["id"] == q.ingredient_id
                and q.quantity == row["pack_grams"]
                and q.price == row["pack_price"]
                for row in vendor_rows
            )
        ]
        bills = {q.fees for q in evidence}
        if len(bills) != 1 or None in bills:
            problems.append(f"{vendor}: basket fees unconfirmed")
        else:
            fees += bills.pop()
        if sum(row["purchase"] for row in vendor_rows) < max(q.minimum for q in evidence):
            problems.append(f"{vendor}: basket below its recorded minimum")
        if any(q.minutes is None for q in evidence):
            minutes = None
        elif minutes is not None:
            minutes += max(q.minutes for q in evidence)
    if missing:
        problems.append("Some ingredients have no matching available pack")
    checkout = None if problems else sum(row["purchase"] for row in rows) + fees
    return dict(
        rows=rows,
        missing=missing,
        problems=problems,
        checkout=checkout,
        minutes=minutes,
        fees=fees if not problems else None,
        used_cost=(sum(row["used_cost"] for row in rows) + fees if not problems else None),
    )


def compare(db, user_id, profile, recipe, body, balance, *, current_context=None):
    day = today()
    instant = now()
    location = settings(db, user_id)
    pantry = available_pantry(db, user_id, day)
    prices = regional_prices(db, profile["city"], day)
    meal = recipe_view(recipe, prices, day)
    if current_context is None:
        recent = db.scalar(
            select(CheckIn).where(CheckIn.user_id == user_id).order_by(CheckIn.id.desc()).limit(1)
        )
        session = (
            recent.context if recent and aware(recent.created_at).astimezone(IST).date() == day else {}
        )
    else:
        session = current_context
    time_limit = body.minutes or session.get("minutes") or profile["minutes"]
    request_cap = body.cap if body.cap is not None else session.get("cap")
    limits = [
        value for value in (request_cap, balance["daily_left"] if balance else None) if value is not None
    ]
    cap = min(limits) if limits else None
    preference = body.preference or location["preference"]
    tools = set(profile["equipment"])
    if session.get("equipment") is not None:
        tools &= set(session["equipment"])
    diet = min((profile["diet"], session.get("diet") or profile["diet"]), key=DIET_ORDER.get)
    serving_count = body.servings

    parts = []
    for part, component in zip(meal["ingredients"], recipe.ingredients):
        required = ceil_div(component.grams * serving_count, recipe.servings)
        have = min(pantry.get(part["id"], 0), required)
        price = prices.get(part["id"])
        fresh = price and day - price.observed_on <= timedelta(days=PRICE_LIFETIME)
        parts.append(
            dict(
                id=part["id"],
                name=part["name"],
                required=required,
                pantry=have,
                missing=required - have,
                source=price.source if fresh else None,
                date=price.observed_on if fresh else None,
                paise_per_kg=price.paise_per_kg if fresh else None,
            )
        )
    needs = [part for part in parts if part["missing"]]
    known_costs = all(part["paise_per_kg"] is not None for part in parts)
    consumed = (
        sum(ceil_div(part["required"] * part["paise_per_kg"], 1000) for part in parts)
        if known_costs
        else None
    )
    local_cost = (
        sum(ceil_div(part["missing"] * part["paise_per_kg"], 1000) for part in needs)
        if all(part["paise_per_kg"] is not None for part in needs)
        else None
    )
    owned_cost = (
        sum(ceil_div(part["pantry"] * part["paise_per_kg"], 1000) for part in parts)
        if known_costs
        else None
    )
    exclusions = [normalize(value) for value in profile["exclusions"]]
    cook_problems = []
    if DIET_ORDER[meal["diet"]] > DIET_ORDER[diet]:
        cook_problems.append("Does not match your diet")
    catalog_parts = (
        [
            dict(id=part.id, name=part.name, allergens=part.allergens)
            for part in db.scalars(select(Ingredient))
        ]
        if exclusions
        else []
    )
    unknown = any(
        term not in KNOWN_GROUPS and not any(matches(part, term) for part in catalog_parts)
        for term in exclusions
    )
    if exclusions and (
        unknown
        or any(
            not part["known"] or any(matches(part, term) for term in exclusions)
            for part in meal["ingredients"]
        )
    ):
        cook_problems.append("Ingredient or allergen details conflict with your profile")
    if not set(meal["equipment"]).issubset(tools):
        cook_problems.append("Requires equipment you have not selected")
    if any(part["id"] == "cooked-rice" for part in needs):
        cook_problems.append("Needs cooked rice already on hand")

    options = []

    def add(name, channel, confidence, checkout, per_total, minutes, problems, **extra):
        reasons = list(problems)
        if checkout is None:
            reasons.append("Full checkout price unavailable")
        elif cap is None:
            reasons.append("Enter a spending limit to check affordability")
        elif checkout > cap:
            reasons.append("Checkout exceeds the available budget")
        if minutes is None:
            reasons.append("Total time unavailable")
        elif minutes > time_limit:
            reasons.append("Exceeds your time limit")
        options.append(
            dict(
                name=name,
                channel=channel,
                confidence=confidence,
                checkout=checkout,
                minutes=minutes,
                servings=serving_count,
                per_serving=ceil_div(per_total, serving_count) if per_total is not None else None,
                remaining=balance["remaining"] - checkout if balance and checkout is not None else None,
                feasible=not reasons,
                reasons=reasons,
                **extra,
            )
        )

    add(
        "Cook with your pantry" if not needs else "Cook with loose ingredients",
        "home",
        "pantry" if not needs else "estimate",
        local_cost,
        consumed,
        (
            meal["minutes"] + (body.local_minutes or 0)
            if not needs or body.local_minutes is not None
            else None
        ),
        cook_problems,
        rows=parts,
        prep=meal["minutes"],
        acquisition=(body.local_minutes if needs else 0),
        source="Your pantry and dated city ingredient estimates",
        effort="Cook",
        nutrition=meal["nutrition"],
    )

    query = select(ShopQuote).where(ShopQuote.user_id == user_id, ShopQuote.city == profile["city"])
    if location["pincode"]:
        query = query.where(ShopQuote.pincode == location["pincode"])
    else:
        query = query.where(ShopQuote.area == location["area"], ShopQuote.pincode == "")
    recent = db.scalars(query.order_by(ShopQuote.observed_at.desc(), ShopQuote.id.desc()).limit(200))
    distinct = {}
    for quote in recent:
        identity = (
            quote.channel,
            quote.vendor.casefold(),
            quote.ingredient_id,
            quote.recipe_id,
            quote.title.casefold(),
            quote.quantity,
        )
        distinct.setdefault(identity, quote)
    quotes = [q for q in distinct.values() if q.available and is_fresh(q, instant)]
    grocery_quotes = [
        q
        for q in quotes
        if q.channel in INGREDIENT_CHANNELS and q.ingredient_id in {part["id"] for part in needs}
    ]
    vendors = sorted({(q.channel, q.vendor) for q in grocery_quotes})
    baskets = [
        (vendor_set, basket(needs, grocery_quotes, vendor_set))
        for vendor_set in ((vendor,) for vendor in vendors)
    ]
    # shortcut: compare up to twelve shops in pairs, expand when real provider coverage warrants it
    mixed = [(pair, basket(needs, grocery_quotes, pair)) for pair in combinations(vendors[:12], 2)]
    usable_mixed = [
        (vs, row)
        for vs, row in mixed
        if row["checkout"] is not None
        and len({(item["channel"], item["vendor"]) for item in row["rows"]}) == 2
    ]
    if usable_mixed:
        baskets.append(min(usable_mixed, key=lambda pair: (pair[1]["checkout"], pair[0])))
    for vendor_set, result in baskets:
        use_cost = result["used_cost"]
        add(
            " + ".join(vendor for _, vendor in vendor_set),
            vendor_set[0][0] if len(vendor_set) == 1 else "mixed",
            "observation",
            result["checkout"],
            owned_cost + use_cost if owned_cost is not None and use_cost is not None else None,
            meal["minutes"] + result["minutes"] if result["minutes"] is not None else None,
            cook_problems + result["problems"],
            rows=result["rows"],
            fees=result["fees"],
            missing=result["missing"],
            prep=meal["minutes"],
            acquisition=result["minutes"],
            source="Your recorded pack prices",
            effort="Shop and cook",
            nutrition=meal["nutrition"],
        )

    for quote in distinct.values():
        if quote.recipe_id != recipe.id:
            continue
        reasons = []
        if not quote.available or not is_fresh(quote, instant):
            reasons.append("Observation is stale or marked unavailable")
        if quote.quantity != serving_count:
            reasons.append("Quoted serving count differs from your request")
        if not quote.diet or DIET_ORDER[quote.diet] > DIET_ORDER[diet]:
            reasons.append("Dietary suitability needs confirmation")
        if exclusions:
            reasons.append(
                "This prepared option has no verified ingredient or cross-contact information"
            )
        if quote.price < quote.minimum:
            reasons.append("Order is below the recorded minimum")
        total = quote.price + quote.fees if quote.fees is not None and not reasons else None
        add(
            quote.vendor + " · " + quote.title,
            quote.channel,
            "observation",
            total,
            total,
            quote.minutes,
            reasons,
            rows=[],
            source="Your recorded prepared-meal quote",
            observed_at=aware(quote.observed_at),
            fees=quote.fees,
            menu_price=quote.price,
            prep=0,
            acquisition=quote.minutes,
            effort="Order" if quote.channel == "delivery" else "Pick up",
            url=quote.url,
        )

    def rank(row):
        cooking = row["channel"] in {"home", "groceries", "local", "mixed"}
        money = row["checkout"] / max(cap or 1, 1)
        timing = row["minutes"] / time_limit
        weight = {"low-cost": 0.82, "balanced": 0.63, "convenience": 0.31}[preference]
        if preference == "balanced" and (
            session.get("mood") in {"tired", "stressed"} or session.get("hunger") == "very hungry"
        ):
            weight -= 0.13
        nutrition_score = row.get("nutrition", {}).get(
            "protein" if profile["goal"] == "high-protein" else "fibre", 0
        )
        incentive = min(nutrition_score / 300, 0.06) if cooking and preference != "convenience" else 0
        confidence = 0.08 if row["confidence"] == "estimate" else 0
        return (
            weight * money + (1 - weight) * timing + confidence - incentive - (0.025 if cooking else 0)
        )

    eligible = sorted((row for row in options if row["feasible"]), key=rank)
    best = eligible[0] if eligible else None
    if best:
        best["recommended"] = True
        best["explanation"] = (
            f"This fits your spending cap and {time_limit}-minute limit. "
            + (
                "Your pantry covers all ingredients. "
                if best["confidence"] == "pantry"
                else "This is based on a loose-quantity estimate. "
                if best["confidence"] == "estimate"
                else "This uses a recent observation you recorded. "
            )
            + {
                "low-cost": "You prioritized keeping checkout costs down.",
                "balanced": "The ranking balances time, cost and confidence.",
                "convenience": "You prioritized convenience and time.",
            }[preference]
        )
    ranges = []
    for part in needs:
        local = [
            row for row in grocery_quotes if row.channel == "local" and row.ingredient_id == part["id"]
        ]
        if len({row.vendor.casefold() for row in local}) >= 2:
            unit_prices = [ceil_div(row.price * 1000, row.quantity) for row in local]
            ranges.append(
                {
                    "name": part["name"],
                    "min": min(unit_prices),
                    "max": max(unit_prices),
                    "sources": len({row.vendor.casefold() for row in local}),
                    "freshest": max(aware(row.observed_at) for row in local),
                }
            )
    quote_vendors = {
        q.vendor.casefold() for q in quotes if q.recipe_id == recipe.id or q in grocery_quotes
    }
    unavailable = [
        {"name": name, "url": url, "reason": "No current, authorized quote for this comparison"}
        for name, url in PROVIDERS.items()
        if name.casefold() not in quote_vendors
    ]
    return dict(
        recipe=meal["name"],
        servings=serving_count,
        cap=cap,
        minutes=time_limit,
        ingredients=parts,
        options=options,
        unavailable=unavailable,
        local_ranges=ranges,
        location=dict(city=profile["city"], area=location["area"], pincode=location["pincode"]),
    )
