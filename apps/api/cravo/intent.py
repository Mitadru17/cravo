import re
from itertools import permutations
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import StringConstraints, ValidationError
from sqlalchemy import select

from . import acquisition, ai, inventory, ledger
from .auth import DB, Account
from .catalogue import local_view, profile_context, related_filter, saved_keys, search_terms
from .config import today
from .models import Recipe, RecipeIngredient, ShopQuote
from .phase3_schema import CompareInput
from .profile import require_profile
from .recommend import diet_matches, matches, parse_request, recipe_view, recommend, screen
from .schemas import CheckInInput
from .taste import affinity, preferences

router = APIRouter(prefix="/food")


class IntentInput(CheckInInput):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    preference: Literal["balanced", "low-cost", "convenience"] | None = None
    mode: Literal["either", "cook", "order"] = "either"


def meal_family(meal):
    name = meal["name"].casefold()
    for family, terms in (
        ("drink", r"\b(?:chaas|chhachh|lassi|buttermilk|tea|coffee|juice|smoothie|shake|drink)\b"),
        ("oats", r"\b(?:oats|porridge)\b"),
        ("bread", r"\b(?:sandwich|toast|wrap|roti|rotti|thepla)\b"),
        ("rice", r"\b(?:rice|poha|pulao|khichdi|pongal|chura|avalakki|biryani)\b"),
        ("couscous", r"\bcouscous\b"),
        ("legumes", r"\b(?:chana|chickpea|chickpeas|rajma|moong|lentil|lentils|dal)\b"),
        ("egg", r"\b(?:egg|omelette)\b"),
        ("paneer-tofu", r"\b(?:paneer|tofu)\b"),
        (
            "fruit-curd",
            r"\b(?:banana|apple|fruit|date)\b.*\bcurd\b|\bcurd\b.*\b(?:banana|apple|fruit|date)\b",
        ),
    ):
        if re.search(terms, name):
            return family
    return meal["id"]


def quick_meal_tier(meal):
    """Preference only, not a nutrition/adequacy claim or a safety filter."""
    family = meal_family(meal)
    if family == "drink":
        return 2
    if family == "fruit-curd" or (
        family == "oats" and re.search(r"\b(?:banana|apple|date|sweet)\b", meal["name"].casefold())
    ):
        return 1
    # Prefer recognizable meal formats and more substantial portions.
    if family in {"bread", "rice", "legumes", "couscous", "egg", "paneer-tofu"}:
        return 0
    if set(meal["tags"]) & {"lunch", "dinner"} or meal["nutrition"].get("calories", 0) >= 300:
        return 0
    return 1


def diverse_quick(items, meal_of, limit, tier_of=quick_meal_tier):
    # Preserve ranking inside each tier, but choose different meal families
    # before close variations. Never fill a slot with a drink instead of a meal.
    output = []
    families = set()
    for tier in range(3):
        group = [item for item in items if tier_of(meal_of(item)) == tier]
        for item in group:
            family = meal_family(meal_of(item))
            if family not in families:
                output.append(item)
                families.add(family)
                if len(output) == limit:
                    return output
        for item in group:
            if item not in output:
                output.append(item)
                if len(output) == limit:
                    return output
    return output


def preference_rank(meal, context, preference, *, checkout=None, minutes=None):
    """Rank eligible meals by the selected priority and appetite, not just protein.

    Cost and time estimates are used for ordering only; compare remains the
    authority on feasibility. Appetite is a rough serving-size preference,
    never an individualized nutrition prescription.
    """
    n = meal["nutrition"]
    target = {"light": 320, "hungry": 480, "very hungry": 620}[context["hunger"]]
    energy_gap = min(abs(n["calories"] - target) / target, 2)
    if not meal.get("nutrition_complete"):
        energy_gap = 1
    nutritional_fit = 1 - min(n["protein"] / 27, 1)
    if context["goal"] == "high-fibre":
        nutritional_fit = 1 - min(n["fibre"] / 12, 1)
    elif context["goal"] == "balanced":
        nutritional_fit = (nutritional_fit + 1 - min(n["fibre"] / 12, 1)) / 2
    amount = meal["cost"] if checkout is None else checkout
    cost = min((amount if amount is not None else context["cap"]) / max(context["cap"], 1), 1)
    timing = min((meal["minutes"] if minutes is None else minutes) / context["minutes"], 1)
    # A requested less-restrictive diet never overrides the profile. But where
    # feasible, an explicitly selected non-veg/egg diet should favor matching dishes.
    diet_penalty = (
        0.22
        if context.get("request_diet") in {"omnivore", "eggetarian"}
        and (meal["diet"] != context["request_diet"])
        else 0
    )
    cost_w, time_w, appetite_w, nutrients_w = {
        "low-cost": (0.65, 0.09, 0.20, 0.06),
        "convenience": (0.08, 0.62, 0.25, 0.05),
        "balanced": (0.22, 0.18, 0.48, 0.12),
    }[preference]
    return (
        cost_w * cost
        + time_w * timing
        + appetite_w * energy_gap
        + nutrients_w * nutritional_fit
        + diet_penalty
    )


@router.post("/decide")
def decide(body: IntentInput, db: DB, user: Account):
    profile = require_profile(db, user.id)
    balance = ledger.summarize(db, ledger.period_for(db, user.id, today()))
    try:
        inferred, _ = parse_request(body.message)
    except ValidationError:
        raise HTTPException(422, "Check the amount, time or exclusions in your food request.") from None
    overrides = body.model_dump(
        exclude_unset=True, exclude_none=True, exclude={"message", "preference", "mode"}
    )
    context = inferred.model_copy(update=overrides)
    text = body.message.casefold()
    if "minutes" not in overrides and not re.search(r"\b\d{1,3}\s*[- ]?\s*min", text):
        if context.minutes is not None:
            context = context.model_copy(update={"minutes": min(context.minutes, profile["minutes"])})
    if "hunger" not in overrides:
        if re.search(r"\b(?:very hungry|starving)\b", text):
            context = context.model_copy(update={"hunger": "very hungry"})
        elif re.search(r"\b(?:light meal|light snack|light food)\b", text):
            context = context.model_copy(update={"hunger": "light"})
    pantry_only = bool(
        re.search(
            r"\b(?:without spending(?: anything)?|no extra spend(?:ing)?|zero checkout|cook for free|pantry[ -]only|use my pantry)\b",
            text,
        )
    )
    quick = bool(re.search(r"\b(?:quick|easy|fast|simple)\b", text))
    meal_focused = (
        quick
        and not pantry_only
        and not re.search(
            r"\b(?:snack|snacks|drink|drinks|beverage|smoothie|chaas|lassi|tea|coffee|dessert)\b", text
        )
    )
    requested_cap = 0 if pantry_only else context.cap
    daily_cap = balance["daily_left"] if balance else None
    if pantry_only:
        context = context.model_copy(update={"cap": 0})
    # The pantry request is about actual recorded stock, never an assumed
    # quantity from a typed ingredient name or the total consumed value.
    day, _, prices, pantry = profile_context(db, user.id)
    if pantry_only and (not any(pantry.values()) or body.mode == "order"):
        return dict(
            choices=[],
            cap=0,
            minutes=context.minutes or profile["minutes"],
            question=None,
            pantry_only=True,
            requested_cap=requested_cap,
            daily_cap=daily_cap,
            explanation_source="template",
            notice=(
                "Your usable pantry is empty. Add ingredients with quantities, or try quick meals with a spending limit."
                if not any(pantry.values())
                else "Pantry-only meals are for cooking your own stock. Choose Cook or try meals with a spending limit."
            ),
        )
    result = recommend(db, user.id, profile, context, balance, use_model=False)
    checks = result["context"]
    priority = body.preference or acquisition.settings(db, user.id)["preference"]

    def meal_tier(meal):
        tier = quick_meal_tier(meal)
        return 0 if checks["hunger"] == "light" and tier == 1 else tier

    mode = "cook" if pantry_only else body.mode
    if mode == "either":
        mentions_order = re.search(r"\b(?:order|delivery|pickup|pick up)\b", body.message, re.I)
        mentions_cook = re.search(r"\b(?:cook|make with)\b", body.message, re.I)
        no_cook = re.search(r"\b(?:no[ -]cook|don.t want to cook|without cooking)\b", body.message, re.I)
        if mentions_order and (not mentions_cook or no_cook):
            mode = "order"
        elif mentions_cook and not (mentions_order or no_cook):
            mode = "cook"
    if result["cap"] is None:
        return dict(
            choices=[],
            cap=None,
            minutes=result["context"]["minutes"],
            question="How much can you spend on this meal?",
            notice=None,
            explanation_source="template",
            pantry_only=pantry_only,
            requested_cap=requested_cap,
            daily_cap=daily_cap,
        )
    saved = saved_keys(db, user.id)
    words = search_terms(body.message)
    generic = {
        "suggest",
        "have",
        "minutes",
        "tasty",
        "feel",
        "hungry",
        "cook",
        "order",
        "food",
        "light",
        "budget",
        "please",
        "what",
        "can",
        "me",
        "today",
        "want",
        "use",
        "the",
        "in",
        "or",
        "i",
        "my",
        "don",
        "t",
        "on",
        "to",
        "is",
        "with",
        "it",
        "available",
        "anything",
        "without",
        "spending",
        "free",
        "using",
        "already",
        "have",
        "soon",
        "expiring",
        "ingredients",
        "pantry",
        "quick",
        "quickly",
        "easy",
        "fast",
        "simple",
        "something",
        "anything",
        "tonight",
        "healthy",
        "meal",
        "meals",
        "dish",
        "dishes",
        "snack",
        "snacks",
        "breakfast",
        "spend",
        "extra",
        "cheap",
        "cheaper",
        "affordable",
        "very",
        "starving",
        "protein",
        "high",
        "fibre",
        "fiber",
        "vegan",
        "vegetarian",
        "non",
        "veg",
        "nonvegetarian",
        "eggetarian",
        "jain",
        "delivery",
        "pickup",
        "pick",
        "up",
    }
    words = [word for word in words if word not in generic]
    rows = []
    soon = (
        {
            entry.key
            for entry in inventory.portions(db, user.id)
            if entry.expiry and 0 <= (entry.expiry - day).days <= 3
        }
        if "expir" in body.message.casefold()
        else set()
    )
    if words:
        rows = db.scalars(
            select(Recipe).where(related_filter(words)).order_by(Recipe.name).limit(24)
        ).all()
        text = body.message.casefold()
        rows.sort(
            key=lambda row: (
                row.name.casefold() not in text,
                -sum(word in row.name.casefold() for word in words),
            )
        )
    named = bool(rows and rows[0].name.casefold() in body.message.casefold())
    if named:
        rows = [rows[0]]
    elif not rows:
        picks = [item["id"] for item in result["meals"]]
        if not pantry_only and mode != "order":
            # The three check-in category winners are not the full feasible
            # pool: the cheapest and fastest may both be drinks. Rank eligible
            # catalogue cards first, then validate actual checkout via compare.
            candidates = [
                recipe_view(row, prices, day)
                for row in db.scalars(
                    select(Recipe).where(Recipe.minutes <= result["context"]["minutes"])
                )
            ]
            candidates = [meal for meal in candidates if screen(meal, result["context"]) is None]
            candidates.sort(
                key=lambda meal: (
                    meal_tier(meal) if meal_focused else 0,
                    preference_rank(meal, checks, priority),
                    meal["id"],
                )
            )
            picks = list(
                dict.fromkeys(
                    [
                        *(
                            meal["id"]
                            for meal in (
                                diverse_quick(candidates, lambda meal: meal, 6, meal_tier)
                                if meal_focused
                                else candidates[:6]
                            )
                        ),
                        *picks,
                    ]
                )
            )[:8]
        if mode != "cook":
            quoted = db.scalars(
                select(ShopQuote.recipe_id)
                .where(
                    ShopQuote.user_id == user.id,
                    ShopQuote.city == profile["city"],
                    ShopQuote.channel.in_(("delivery", "nearby")),
                    ShopQuote.recipe_id.is_not(None),
                )
                .order_by(ShopQuote.observed_at.desc())
                .limit(2 if meal_focused else 8)
            ).all()
            picks = list(dict.fromkeys([*quoted, *picks]))[:8]
        if pantry and mode != "order":
            stocked = db.scalars(
                select(Recipe)
                .where(
                    Recipe.minutes <= result["context"]["minutes"],
                    ~Recipe.ingredients.any(RecipeIngredient.ingredient_id.not_in(pantry)),
                )
                .order_by(Recipe.minutes, Recipe.id)
            ).all()
            # Quantities and profile constraints matter; an ingredient ID
            # existing in the pantry isn't evidence of a complete serving.
            checks = result["context"]
            stocked_ids = []
            for row in stocked:
                meal = recipe_view(row, prices, day)
                if not row.ingredients or any(
                    pantry.get(part.ingredient_id, 0) < (part.grams + row.servings - 1) // row.servings
                    for part in row.ingredients
                ):
                    continue
                if not set(meal["equipment"]).issubset(checks["equipment"]) or not diet_matches(
                    meal, checks["diet"], checks["profile_diet"], checks["request_diet"]
                ):
                    continue
                if checks["exclusions"] and (
                    checks["unknown_exclusions"]
                    or any(
                        not part["known"] or any(matches(part, value) for value in checks["exclusions"])
                        for part in meal["ingredients"]
                    )
                ):
                    continue
                stocked_ids.append(row.id)

            if pantry_only:
                picks = stocked_ids[:8]
            else:
                # Keep room for genuinely different conditional or confirmed
                # alternatives instead of filling every slot with pantry/quote repeats.
                picks = list(dict.fromkeys([*stocked_ids[: (2 if meal_focused else 3)], *picks]))[:8]
        rows = [db.get(Recipe, key) for key in picks]
    safe_profile = {**profile, "exclusions": profile["exclusions"] + context.avoid}
    choices = []
    cooking = {"home", "groceries", "local", "mixed"}
    for row in rows[:8]:
        meal = local_view(row, prices, pantry, saved, day)
        comparison = acquisition.compare(
            db,
            user.id,
            safe_profile,
            row,
            CompareInput(
                recipe_id=row.id,
                cap=context.cap,
                minutes=result["context"]["minutes"],
                preference=body.preference,
            ),
            balance,
            current_context=context.model_dump(),
        )
        comparison["request_context"] = context.model_dump()
        comparison["preference"] = body.preference
        selected = [
            option
            for option in comparison["options"]
            if mode == "either" or (option["channel"] in cooking) is (mode == "cook")
        ]
        verified = min(
            (option for option in selected if option["feasible"]),
            key=lambda option: preference_rank(
                meal, checks, priority, checkout=option["checkout"], minutes=option["minutes"]
            ),
            default=None,
        )
        home = comparison["options"][0]
        conditional = (
            mode != "order"
            and home["checkout"] is not None
            and home["checkout"] <= result["cap"]
            and home["prep"] <= comparison["minutes"]
            and home["minutes"] is None
            and home["reasons"]
            in (
                ["Total time unavailable"],
                [f"Cooking takes {home['prep']} min; enter shopping time to compare the full trip"],
            )
            and not pantry_only
        )
        if pantry_only and not (
            verified
            and verified["channel"] == "home"
            and verified["checkout"] == 0
            and verified["confidence"] == "pantry"
        ):
            continue
        if not (verified or conditional or named):
            continue
        choices.append(
            dict(
                meal=meal,
                comparison=comparison,
                recommended=verified,
                conditional=conditional,
                sort=0 if verified else 1,
            )
        )
    tastes = preferences(db, user.id)
    choices.sort(
        key=lambda option: (
            meal_tier(option["meal"]) if meal_focused and not named else 0,
            option["sort"],
            preference_rank(
                option["meal"],
                checks,
                priority,
                checkout=(option["recommended"] or option["comparison"]["options"][0]).get("checkout"),
                minutes=(option["recommended"] or option["comparison"]["options"][0]).get("minutes")
                or option["comparison"]["options"][0]["prep"],
            ),
            -affinity(tastes, option["meal"]),
            -sum(
                part["id"] in soon and part.get("pantry", 0) >= part["grams"]
                for part in option["meal"]["ingredients"]
            ),
        )
    )
    choices = (
        diverse_quick(choices, lambda choice: choice["meal"], 3, meal_tier)
        if meal_focused and not named
        else choices[:3]
    )
    explanation_source = explain_eligible_choices(
        choices,
        meal_focused=meal_focused and not named,
        allow_order=body.preference is None
        and priority == "balanced"
        and "hunger" not in overrides
        and context.diet is None,
    )
    notice = None
    if not choices:
        notice = (
            "Your recorded pantry does not cover a full meal within your diet, equipment and time limits. Add quantities or try quick meals with a spending limit."
            if pantry_only
            else "No prepared option has a verified price, timing and dietary match for this request."
            if mode == "order"
            else result["notice"] or "No verified match. Try a different dish or adjust your limits."
        )
    elif pantry_only and len(choices) < 3:
        notice = f"Only {len(choices)} complete meal{'s' if len(choices) != 1 else ''} match your recorded pantry and limits."
    elif any(choice["conditional"] for choice in choices):
        notice = "Some options are ingredient-cost estimates only. Shopping time, price and availability still need confirmation."
    return dict(
        choices=choices,
        cap=result["cap"],
        minutes=result["context"]["minutes"],
        question=None,
        notice=notice,
        explanation_source=explanation_source,
        pantry_only=pantry_only,
        requested_cap=requested_cap,
        daily_cap=daily_cap,
    )


def explain_eligible_choices(choices, *, meal_focused=False, allow_order=True):
    """Optional model ranking over already-vetted candidates, not a safety gate.

    Public recipe identifiers and safe reason/ordering tags are the only prompt
    data. Conditional ingredient estimates remain conditional; a model cannot
    invent a meal, quote, availability, prep time or verified status.
    """
    reasons = {}
    defaults = {}
    for choice in choices:
        option = choice["recommended"]
        meal_id = choice["meal"]["id"]
        if option and option.get("feasible"):
            labels = {
                "checkout": "This option fits the meal's checkout allowance.",
                "time": "This option fits the available time.",
            }
            if (
                option.get("channel") == "home"
                and option.get("checkout") == 0
                and option.get("confidence") == "pantry"
            ):
                labels["pantry"] = "Your pantry covers the ingredients without an extra checkout cost."
            defaults[meal_id] = "pantry" if "pantry" in labels else "checkout"
        elif choice["conditional"]:
            labels = {
                "ingredient_estimate": "The estimated ingredient cost fits your limit; actual shop price and availability need confirmation.",
                "prep_estimate": "The cooking prep fits your time limit; shopping and total acquisition time are unverified.",
            }
            defaults[meal_id] = "ingredient_estimate"
        else:
            # Named but unsuitable meals remain visible for review ONLY. A
            # provider cannot rank or endorse them as eligible.
            continue
        reasons[meal_id] = labels

    allowed = dict(reasons)
    ordering_key = "__order"
    # A maximum of three already-diversified choices yields at most six
    # permutations. Preserve their evidence/meal tier at every position.
    if allow_order and len(choices) == len(reasons) and 1 < len(choices) <= 3:

        def tier(choice):
            return (quick_meal_tier(choice["meal"]) if meal_focused else 0, choice["sort"])

        original_tiers = tuple(tier(choice) for choice in choices)
        orderings = {
            "|".join(choice["meal"]["id"] for choice in order): "Allowed candidate order"
            for order in permutations(choices)
            if tuple(tier(choice) for choice in order) == original_tiers
        }
        if len(orderings) > 1:
            allowed[ordering_key] = orderings

    labels, source = {}, "template"
    if allowed:
        public_rows = "\n".join(f"{meal}: " + ", ".join(options) for meal, options in allowed.items())
        prompt = (
            "Rank the already-eligible, diverse public recipe IDs for useful meal variety, then "
            "choose one reason label per recipe. Every recipe is already checked by the app. "
            "Do not invent factual information or change any selection, limits, or evidence. "
            "A conditional estimate is not a verified checkout or full travel time. "
            "Return only a JSON object mapping every listed recipe ID to one exact allowed label. "
            "If __order is listed, choose one complete allowed ordering string for it. "
            "Prefer pantry when allowed, otherwise the most useful listed reason.\n"
            "Approved labels by recipe:\n" + public_rows
        )
        candidate, provider = ai.approved_choices(prompt, allowed)
        if (
            provider != "template"
            and isinstance(candidate, dict)
            and set(candidate) == set(allowed)
            and all(isinstance(value, str) and value in allowed[key] for key, value in candidate.items())
        ):
            labels, source = candidate, provider
            if ordering_key in labels:
                by_id = {choice["meal"]["id"]: choice for choice in choices}
                choices[:] = [by_id[key] for key in labels[ordering_key].split("|")]

    for choice in choices:
        meal_id = choice["meal"]["id"]
        if meal_id in reasons:
            chosen = labels.get(meal_id, defaults[meal_id])
            choice["reason"] = reasons[meal_id][chosen]
    return source
