import json
import os
import re
from collections import Counter
from datetime import timedelta

import httpx
from sqlalchemy import select

from .config import today
from .inventory import totals as inventory_totals
from .models import Feedback, MealLog, Price, Recipe
from .schemas import CheckInInput

KEYS = ("calories", "protein", "carbs", "fat", "fibre")
PRICE_LIFETIME = 180
DIET_ORDER = {"vegan": 0, "vegetarian": 1, "eggetarian": 2, "omnivore": 3}
WEIGHTS = {
    "Super-budget": (1, 0, 0, 0, 0),
    "Balanced": (0.13, 0.58, 0.08, 0.10, 0.11),
    "Quick": (0.05, 0.08, 0.71, 0.05, 0.11),
}
ALIASES = {
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "soya": "soy",
    "soybean": "soy",
    "eggs": "egg",
    "milk": "dairy",
    "lactose": "dairy",
    "tree nuts": "tree nut",
    "cashews": "tree nut",
    "almonds": "tree nut",
    "sesame seeds": "sesame",
    "chickpea": "chickpeas",
    "onions": "onion",
    "tomatoes": "tomato",
    "curds": "curd",
    "yogurt": "curd",
    "yoghurt": "curd",
    "potatoes": "potato",
    "dal": "lentils",
}
KNOWN_GROUPS = {
    "peanut",
    "soy",
    "egg",
    "dairy",
    "tree nut",
    "nuts",
    "sesame",
    "wheat",
    "gluten",
    "fish",
    "shellfish",
    "mustard",
}
IMAGES = {
    "paneer-bhurji",
    "spinach-paneer-skillet",
    "bengali-red-lentil-dal",
    "cooked-mung-kosambari",
    "punjabi-dry-chana",
    "spiced-peanut-sundal",
    "bengali-tomato-date-chutney",
    "chicken-fried-rice",
    "chicken-biryani",
    "vegetable-biryani",
    "semolina-vegetable-upma",
    "carrot-masoor-khichdi",
    "rajma-rice-bowl",
    "apple-curd-bowl",
    "pea-cumin-pulao",
    "banana-kettle-oats",
    "lemon-chana-chaat",
    "masoor-dal-and-rice",
    "cucumber-curd-rice",
    "sesame-tofu-and-peas",
    "banana-and-date-curd",
    "lemon-couscous-and-chickpeas",
    "tomato-egg-bhurji",
}
SUBSTITUTIONS = {
    "cucumber-curd-rice": "carrot-curd-rice",
    "carrot-curd-rice": "cucumber-curd-rice",
    "banana-kettle-oats": "date-and-banana-oats",
    "chicken-fried-rice": "vegetable-fried-rice",
    "chicken-biryani": "vegetable-biryani",
    "paneer-bhurji": "tofu-bhurji",
}


def normalize(value):
    value = " ".join(value.casefold().replace("-", " ").strip().split())
    return ALIASES.get(value, value)


def regional_prices(db, city, day):
    prices = db.scalars(
        select(Price).where(Price.city == city, Price.observed_on <= day).order_by(Price.observed_on)
    ).all()
    return {price.ingredient_id: price for price in prices}


def nutrition(recipe, servings=1):
    return {
        key: round(
            sum(part.ingredient.nutrients[key] * part.grams for part in recipe.ingredients)
            * servings
            / (100 * recipe.servings),
            1,
        )
        for key in KEYS
    }


def recipe_view(recipe, prices, day):
    parts = []
    for part in recipe.ingredients:
        ingredient = part.ingredient
        price = prices.get(ingredient.id)
        cost = (
            (part.grams * price.paise_per_kg + 1000 * recipe.servings - 1) // (1000 * recipe.servings)
            if price
            else None
        )
        parts.append(
            dict(
                id=ingredient.id,
                name=ingredient.name,
                grams=round(part.grams / recipe.servings, 2),
                allergens=ingredient.allergens,
                known=ingredient.allergens_known,
                cost=cost,
                source=price.source if price else None,
                observed_on=price.observed_on if price else None,
            )
        )
    missing = not parts or any(part["cost"] is None for part in parts)
    stale = any(
        part["observed_on"] and day - part["observed_on"] > timedelta(days=PRICE_LIFETIME)
        for part in parts
    )
    return dict(
        id=recipe.id,
        name=recipe.name,
        description=recipe.description,
        diet=recipe.diet,
        minutes=recipe.minutes,
        equipment=sorted(tool.id for tool in recipe.equipment),
        ingredients=parts,
        nutrition=nutrition(recipe),
        instructions=recipe.instructions,
        image=f"/food/{recipe.id}.webp" if recipe.id in IMAGES else None,
        tags=recipe.tags,
        cost=None if missing else sum(part["cost"] for part in parts),
        pricing="missing" if missing else "stale" if stale else "estimated",
        serving_grams=round(sum(part["grams"] for part in parts)),
        servings=recipe.servings,
        allergens=sorted({tag for part in parts for tag in part["allergens"]}),
    )


def matches(part, restriction):
    tokens = {normalize(part["id"]), *part["allergens"]}
    if restriction == "nuts":
        return bool({"tree nut", "peanut"} & tokens)
    # Ingredient names include their preparation state, so a whole-word match also applies.
    return restriction in tokens or bool(
        re.search(rf"\b{re.escape(restriction)}\b", part["name"].casefold())
    )


def screen(meal, context):
    excluded = context["exclusions"]
    if excluded and (
        context["unknown_exclusions"]
        or any(
            not part["known"] or any(matches(part, value) for value in excluded)
            for part in meal["ingredients"]
        )
    ):
        return "allergy or ingredient exclusion"
    if DIET_ORDER[meal["diet"]] > DIET_ORDER[context["diet"]]:
        return "diet"
    if not set(meal["equipment"]).issubset(context["equipment"]):
        return "equipment"
    if meal["minutes"] > context["minutes"]:
        return "preparation time"
    if (
        any(part["id"] == "cooked-rice" for part in meal["ingredients"])
        and "cooked rice" not in context["pantry"]
        and not all(
            context.get("pantry_grams", {}).get(part["id"], 0) >= part["grams"]
            for part in meal["ingredients"]
            if part["id"] == "cooked-rice"
        )
    ):
        return "cooked rice availability"
    if meal["pricing"] != "estimated":
        return "missing or outdated city prices"
    if context["cap"] is None or meal["cost"] > context["cap"]:
        return "meal cap"
    return None


def metrics(meal, context, ratings, recent):
    cost = meal["cost"]
    n = meal["nutrition"]
    affordability = 1 - cost / context["cap"] if context["cap"] else 1
    protein = min(n["protein"] / 27, 1)
    fibre = min(n["fibre"] / 12, 1)
    target = {"light": 320, "hungry": 480, "very hungry": 620}[context["hunger"]]
    energy = max(0, 1 - abs(target - n["calories"]) / target)
    fit = {
        "high-protein": 0.8 * protein + 0.2 * energy,
        "high-fibre": 0.8 * fibre + 0.2 * energy,
        "balanced": 0.40 * protein + 0.25 * fibre + 0.35 * energy,
    }[context["goal"]]
    convenience = max(0, 1 - meal["minutes"] / context["minutes"])
    preference = (ratings.get(meal["id"], 3) - 1) / 4
    variety = 0.35 if meal["id"] in recent else 1
    available = sum(
        normalize(part["id"]) in context["pantry"]
        or context.get("pantry_grams", {}).get(part["id"], 0) >= part["grams"]
        for part in meal["ingredients"]
    )
    ease = convenience if context["mood"] in {"tired", "stressed"} else energy
    return (
        affordability,
        fit,
        convenience,
        preference,
        0.4 * variety + 0.35 * ease + 0.25 * min(available / 3, 1),
    )


def model_reasons(allowed):
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        return {}
    from fastapi import HTTPException

    from .discovery import reserve

    model = os.getenv("GEMINI_MODEL", "gemma-4-26b-a4b-it")
    gemma = model in {"gemma-4-26b-a4b-it", "gemma-4-31b-it"}
    flash = model in {"gemini-2.5-flash-lite", "gemini-2.5-flash"}
    if not gemma and not (flash and os.getenv("GEMINI_FREE_TIER_CONFIRMED") == "1"):
        return {}
    config = {"maxOutputTokens": 192, "temperature": 0}
    if gemma:
        config["thinkingConfig"] = {"thinkingLevel": "MINIMAL"}
    if flash:
        config.update(
            responseMimeType="application/json",
            thinkingConfig={"thinkingBudget": 0},
            responseJsonSchema={
                "type": "object",
                "properties": {
                    meal: {"type": "string", "enum": list(tags)} for meal, tags in allowed.items()
                },
                "required": list(allowed),
                "additionalProperties": False,
            },
        )
    choices = "\n".join(
        f"{meal}: " + "; ".join(f"{label} = {reason}" for label, reason in reasons.items())
        for meal, reasons in allowed.items()
    )
    prompt = (
        "Choose one reason label from each row. Use the recipe ID before the colon as the JSON key "
        "and the chosen label before the equals sign as its value. For example, "
        'the row pasta: time = quick; cost = cheap could become {"pasta":"time"}. '
        "Output only the JSON object for these rows:\n" + choices
    )
    try:
        reserve("gemini", 20)
        response = httpx.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            headers={"x-goog-api-key": key},
            json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": config},
            timeout=4,
        )
        response.raise_for_status()
        parts = response.json()["candidates"][0]["content"]["parts"]
        output = "".join(part.get("text", "") for part in parts if not part.get("thought")).strip()
        fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", output, re.DOTALL)
        data = json.loads(fenced[1] if fenced else output)
        if (
            isinstance(data, dict)
            and set(data) == set(allowed)
            and all(value in allowed[meal] for meal, value in data.items())
        ):
            return data
    except (httpx.HTTPError, HTTPException, ValueError, KeyError, IndexError, TypeError):
        return {}
    return {}


def catalog(db, city):
    day = today()
    prices = regional_prices(db, city, day)
    return [
        recipe_view(recipe, prices, day) for recipe in db.scalars(select(Recipe).order_by(Recipe.name))
    ]


def recommend(db, user_id, profile, checkin: CheckInInput, balance, use_model=True):
    meals = catalog(db, profile["city"])
    all_parts = [part for meal in meals for part in meal["ingredients"]]
    excluded = {normalize(value) for value in profile["exclusions"] + checkin.avoid}
    unknown = sorted(
        value
        for value in excluded
        if value not in KNOWN_GROUPS and not any(matches(part, value) for part in all_parts)
    )
    caps = [
        value for value in [checkin.cap, balance["daily_left"] if balance else None] if value is not None
    ]
    cap = min(caps) if caps else None
    context = dict(
        diet=min((profile["diet"], checkin.diet or profile["diet"]), key=DIET_ORDER.get),
        equipment=sorted(
            set(profile["equipment"])
            & set(profile["equipment"] if checkin.equipment is None else checkin.equipment)
        ),
        minutes=checkin.minutes or profile["minutes"],
        cap=cap,
        goal=checkin.goal or profile["goal"],
        hunger=checkin.hunger,
        mood=checkin.mood,
        pantry=[normalize(value) for value in checkin.pantry],
        exclusions=sorted(excluded),
        unknown_exclusions=unknown,
    )
    pantry = inventory_totals(db, user_id, today())
    if pantry:
        context["pantry_grams"] = pantry
    rejected = Counter()
    passing = []
    for meal in meals:
        reason = screen(meal, context)
        if reason:
            rejected[reason] += 1
        else:
            passing.append(meal)
    recent = set(
        db.scalars(
            select(MealLog.recipe_id).where(
                MealLog.user_id == user_id, MealLog.day >= today() - timedelta(days=2)
            )
        )
    )
    ratings = dict(
        db.execute(select(Feedback.recipe_id, Feedback.rating).where(Feedback.user_id == user_id)).all()
    )
    chosen = []
    scores = {meal["id"]: metrics(meal, context, ratings, recent) for meal in passing}
    remaining = passing.copy()
    for category, weights in WEIGHTS.items():
        if not remaining:
            break
        meal = min(
            remaining,
            key=lambda row: (
                -sum(a * b for a, b in zip(weights, scores[row["id"]])),
                row["cost"],
                row["id"],
            ),
        )
        remaining.remove(meal)
        if not screen(meal, context):
            chosen.append({**meal, "category": category})
    allowed = {}
    for meal in chosen:
        allowed[meal["id"]] = {
            "cost": "Fits the available meal allowance at the current city estimate.",
            "time": f"Ready in about {meal['minutes']} minutes with the selected equipment.",
            "nutrition": f"Provides an estimated {meal['nutrition']['protein']:g} g protein "
            f"and {meal['nutrition']['fibre']:g} g fibre per serving.",
        }
    reasons = model_reasons(allowed) if allowed and use_model else {}
    for meal in chosen:
        default = {"Super-budget": "cost", "Balanced": "nutrition", "Quick": "time"}[meal["category"]]
        meal["reason"] = allowed[meal["id"]][reasons.get(meal["id"], default)]
        meal["projected_balance"] = balance["remaining"] - meal["cost"] if balance else None
        meal["substitution"] = next(
            (
                {"id": option["id"], "name": option["name"], "cost": option["cost"]}
                for option in passing
                if option["id"] == SUBSTITUTIONS.get(meal["id"])
            ),
            None,
        )
    notice = None
    if unknown:
        notice = (
            "Cravo could not verify these exclusions: "
            + ", ".join(unknown)
            + ". Update your exclusions with specific catalog ingredients."
        )
    elif cap is None:
        notice = "Set a food budget or enter a meal cap to check affordability."
    elif not chosen:
        notice = (
            "No meal fits all your active constraints. Review time, equipment and available allowance."
        )
    elif balance and min(meal["cost"] for meal in passing) * 3 > balance["daily_left"]:
        notice = "Today’s available allowance would not cover three servings of the lowest-cost matching meal."
    elif cap < 2500:
        notice = "This allowance is very tight. One fitting meal does not establish a full day of adequate food."
    if chosen and len(chosen) < len(WEIGHTS) and not notice:
        notice = "The catalog has fewer than three distinct meals for this check-in."
    return dict(
        meals=chosen,
        cap=cap,
        notice=notice,
        rejected=dict(rejected),
        context=context,
        unavailable=list(WEIGHTS)[len(chosen) :],
        city=profile["city"],
        explanation_source="gemini" if reasons else "template",
    )


def parse_request(message):
    text = message.casefold()
    context = {}
    zero_spend = r"\b(?:without spending(?: anything)?|no extra spend(?:ing)?|zero checkout|cook for free|pantry[ -]only)\b"
    if re.search(zero_spend, text):
        context["cap"] = 0
        text = re.sub(zero_spend, " ", text)
    cap = re.search(
        r"(?:₹|\brs\.?\s*|\binr\s*|\bunder\s+|\bbelow\s+|\bonly\s+)"
        r"(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d,]|\.\d|\s*min)",
        text,
    )
    if cap:
        from decimal import Decimal

        context["cap"] = int(Decimal(cap[1].replace(",", "")) * 100)
    minutes = re.search(r"\b(\d{1,3})\s*[- ]?\s*min(?:ute)?s?\b", text)
    if minutes or re.search(r"\b(quick|tired|exhausted)\b", text):
        context["minutes"] = int(minutes[1]) if minutes else 10
    if "tired" in text or "exhausted" in text:
        context["mood"] = "tired"
    if re.search(r"\b(no[ -]cook|don.t want to cook|without cooking)\b", text):
        context["equipment"] = []
    else:
        limited = re.search(r"\b(?:only|just)\b.{0,22}\b(kettle|stove|microwave)\b", text)
        limited = limited or re.search(r"\b(kettle|stove|microwave)\s+only\b", text)
        unavailable = set(re.findall(r"\b(?:no|without)\s+(kettle|stove|microwave)\b", text))
        if limited:
            context["equipment"] = [limited[1]] if limited[1] not in unavailable else []
        elif unavailable:
            context["equipment"] = sorted({"kettle", "stove", "microwave"} - unavailable)
    if "vegan" in text or "vegetarian" in text:
        context["diet"] = "vegan" if "vegan" in text else "vegetarian"
    if "protein" in text or "fibre" in text or "fiber" in text:
        context["goal"] = "high-protein" if "protein" in text else "high-fibre"
    foods = re.search(r"\b(?:make with|using|already ate)\s+([^.!?]+)", text)
    if foods:
        kind = "avoid" if "already ate" in text else "pantry"
        context[kind] = [part.strip() for part in re.split(r",|\band\b", foods[1]) if part.strip()]
    exclusions = re.findall(
        r"\b(?:allergic to|without|avoid|no)\s+([a-z ,/-]+?)(?:\s+(?:please|today|tomorrow|under|for|in|with|but)\b|[?.!]|$)",
        text,
    )
    for group in exclusions:
        restrictions = [part.strip() for part in re.split(r"[,/]|\band\b|\bor\b", group)]
        context.setdefault("avoid", []).extend(
            part
            for part in restrictions
            if part
            and part
            not in {
                "cook",
                "cooking",
                "kettle",
                "stove",
                "microwave",
                "gas",
                "oven",
            }
        )
    if not context.get("avoid"):
        context.pop("avoid", None)
    return CheckInInput.model_validate(context), bool(context)
