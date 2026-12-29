import re
from decimal import Decimal

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

from . import acquisition
from .config import today
from .models import Ingredient, MealLog, PantryBatch, PersonalRecipe, Recipe, RecipeSource
from .phase3_schema import CompareInput
from .recommend import (
    SUBSTITUTIONS,
    catalog,
    diet_matches,
    nutrition,
    nutrition_complete,
    parse_request,
    recipe_view,
    recommend,
)

DESTINATIONS = {
    "budget": "/budget",
    "expenses": "/budget",
    "history": "/history",
    "pantry": "/pantry",
    "settings": "/settings",
    "check-in": "/check-in",
    "reminders": "/reminders",
    "plan": "/plan",
    "today": "/today",
    "scanner": "/pantry/import",
    "comparison": "/compare",
    "markets": "/markets",
    "recipes": "/recipes",
}


def rupees(paise):
    return f"₹{Decimal(paise) / 100:g}"


def navigation(key, label=None, **query):
    return {
        "type": "navigate",
        "path": DESTINATIONS[key],
        "label": label or f"Open {key}",
        "query": query,
    }


def response(message, *, result=None, actions=None, recipes=None):
    return {"message": message, "result": result, "actions": actions or [], "recipes": recipes or []}


def shopping_action(message):
    """Resolve deterministic grocery/delivery searches without a profile, ledger or model.

    The endpoint still validates the authenticated account and completed profile,
    and records this answer via its normal serialized history write.
    """
    text = message.casefold().strip()
    delivery = re.fullmatch(
        r"(?:please )?(?:find|check|search for|compare|show me)\s+(.+?)\s+(?:for delivery|(?:on|from) (?:zomato|swiggy)(?: and (?:zomato|swiggy))?)[?.!]*",
        message,
        re.I,
    )
    if delivery:
        dish = delivery[1].strip()[:80]
        return response(
            f"Look up {dish} in Prepared food to see Swiggy menu prices and reviewed delivery quotes for your area.",
            actions=[navigation("comparison", "Compare food delivery", mode="prepared", q=dish)],
        )
    groceries = re.fullmatch(
        r"(?:please )?(?:compare|check|find|show(?: me)?)\s+(?:grocery prices? for\s+|prices? (?:for|of)\s+)?"
        r"(.+?)(?:\s+prices?|\s+(?:on|across) (?:blinkit|zepto|bigbasket|instamart)(?: and (?:blinkit|zepto|bigbasket|instamart))?)?[?.!]*",
        message,
        re.I,
    )
    if groceries and re.search(r"\b(?:prices?|blinkit|zepto|bigbasket|instamart)\b", text):
        product = groceries[1].strip()[:80]
        if len(product) >= 2:
            return response(
                f"Compare {product} by pack size, retailer and source pincode.",
                actions=[navigation("comparison", "Compare grocery prices", q=product)],
            )
    return None


def named_recipe(db, text):
    """Find an explicit curated title without loading the whole priced catalogue."""
    matches = [
        (key, name)
        for key, name in db.execute(select(Recipe.id, Recipe.name))
        if re.search(rf"\b{re.escape(name.casefold())}\b", text)
    ]
    return db.get(Recipe, max(matches, key=lambda match: len(match[1]))[0]) if matches else None


def named_ingredient(db, text):
    candidates = []
    for key, name in db.execute(select(Ingredient.id, Ingredient.name)):
        slug = key.replace("-", " ").casefold()
        forms = {slug, name.casefold(), name.split(" (")[0].casefold()}
        for form in forms:
            if re.search(rf"\b{re.escape(form)}\b", text):
                candidates.append((len(form), form == slug, key))
    if not candidates:
        return None
    if re.search(r"\band\b", text) and len({key for _, _, key in candidates}) > 1:
        return None
    best = max((length, exact) for length, exact, _ in candidates)
    keys = {key for length, exact, key in candidates if (length, exact) == best}
    # A short name can name multiple food forms; don't assume which one.
    return db.get(Ingredient, next(iter(keys))) if len(keys) == 1 else None


def nutrient_summary(values, multiplier=1):
    labels = (
        ("calories", "kcal"),
        ("protein", "g protein"),
        ("carbs", "g carbs"),
        ("fat", "g fat"),
        ("fibre", "g fibre"),
    )
    return ", ".join(
        f"{values[key] * multiplier:.1f}".removesuffix(".0") + f" {unit}"
        for key, unit in labels
        if values.get(key) is not None
    )


def food_facts(db, text):
    nutrients = re.search(
        r"\b(?:calories|kcal|protein|carbs|carbohydrates|fat|fibre|fiber|nutrition|nutrients)\b", text
    )
    question = re.search(
        r"\b(?:how (?:many|much)|what (?:is|are|s)|contains?|nutritional value|nutrition facts)\b", text
    )
    nutrient_lookup = (
        nutrients
        and (question or text.startswith(("calories ", "protein ", "nutrition ")))
        and re.search(r"\b(?:in|of|does|for|contain|contains|has)\b", text)
    )
    cooking = re.search(
        r"\b(?:how (?:do i|can i|to|should i) (?:cook|make|prepare)|steps (?:for|to make)|recipe for)\b",
        text,
    )
    if not nutrient_lookup and not cooking:
        return None
    recipe = named_recipe(db, text)
    if recipe and nutrient_lookup:
        values = nutrition(recipe)
        complete = nutrition_complete(recipe)
        servings = re.search(r"\b(\d{1,2})\s+servings?\b", text)
        if servings and not 1 <= int(servings[1]) <= 20:
            return response("How many servings would you like to check? Enter a number from 1 to 20.")
        count = int(servings[1]) if servings else 1
        facts = nutrient_summary(values, count)
        label = f"{count} serving{'s' if count != 1 else ''}"
        detail = f"{recipe.name}, {label}: {facts}. These are ingredient-based estimates."
        if not complete:
            detail += " Some nutrient records are incomplete, so this is a partial estimate."
        return response(
            detail, actions=[navigation("recipes", "View recipe and nutrition", recipe=recipe.id)]
        )
    if nutrient_lookup:
        part = named_ingredient(db, text)
        if part:
            grams = re.search(r"\b(\d{1,4})\s*(?:g|grams?)\b", text)
            if grams and not 1 <= int(grams[1]) <= 1000:
                return response("Enter an amount between 1 and 1000 grams to check this food.")
            amount = int(grams[1]) if grams else 100
            facts = nutrient_summary(part.nutrients, amount / 100)
            detail = (
                f"{part.name}, {amount} g: {facts}. Composition values are estimates."
                if facts
                else f"Cravo has no verified nutrition values for {part.name}."
            )
            return response(
                detail, actions=[navigation("recipes", "View ingredient", ingredient=part.id)]
            )
        return response(
            "I couldn't identify a single food from your question. Which ingredient or recipe do you mean?",
            actions=[navigation("recipes", "Explore food catalogue")],
        )
    if recipe and cooking:
        instructions = [step for step in recipe.instructions if isinstance(step, str) and step.strip()]
        if instructions:
            preview = " ".join(f"{index + 1}. {step}" for index, step in enumerate(instructions[:3]))
            detail = f"{recipe.name} takes about {recipe.minutes} minutes. {preview}"
            if len(instructions) > 3:
                detail += " Open the recipe for the full method."
        else:
            detail = f"Cravo lists {recipe.name}, but no verified preparation steps are available."
        return response(
            detail + " Review its ingredients and your restrictions before cooking.",
            actions=[navigation("recipes", "Open full recipe", recipe=recipe.id)],
        )
    if cooking and not re.search(
        r"\b(?:with|using|without|quick|cheap|budget|pantry|something)\b", text
    ):
        return response(
            "I couldn't find that exact recipe in our catalogue. Search for the dish or tell me a specific recipe name.",
            actions=[navigation("recipes", "Find recipes")],
        )
    return None


def evaluate(db, user, profile, balance, message, previous=None, *, active_recipe=None):
    action = shopping_action(message)
    if action is not None:
        return action
    text = message.casefold().strip()
    if re.search(r"\b(?:scan|import|photograph)\b", text) and re.search(
        r"\b(?:receipt|bill|barcode|groceries|screenshot|order)\b", text
    ):
        mode = (
            "barcode"
            if "barcode" in text
            else "order"
            if ("order" in text or "screenshot" in text)
            else ("photo" if "photograph" in text or "groceries" in text else "receipt")
        )
        return response(
            "Open grocery import to read the items. You’ll confirm any pantry or spending changes.",
            actions=[navigation("scanner", "Open grocery scanner", method=mode)],
        )
    if re.search(r"\b(?:free(?: today)?|without spending|pantry[ -]only|expiring soon)\b", text):
        from .intent import IntentInput, decide

        request = message
        if "free" in text and "without spending" not in text:
            request += " pantry only"
        decision = decide(IntentInput(message=request[:500], mode="cook"), db, user)
        hits = [row for row in decision["choices"] if row["recommended"]]
        meals = [
            dict(row["meal"], reason=row.get("reason") or row["recommended"].get("explanation"))
            for row in hits
        ]
        return response(
            f"I found {len(meals)} meal{'s' if len(meals) != 1 else ''} you can cook from your available stock."
            if meals
            else "I couldn’t verify a pantry meal within those limits. Check your quantities or broaden your request.",
            result={
                "meals": meals,
                "cap": decision["cap"],
                "notice": None,
                "explanation_source": decision["explanation_source"],
            }
            if meals
            else None,
            actions=[
                navigation("today", "See meal options", q=request[:500]),
                navigation("pantry", "Check pantry"),
            ],
        )

    if re.search(r"\b(?:saved recipes?|my favourites?|my favorites?|bookmarked recipes?)\b", text):
        return response(
            "Your saved recipes are in Discover.",
            actions=[navigation("recipes", "Open saved recipes", view="saved")],
        )
    cooking_mode = bool(re.search(r"\b(?:start|open) cooking mode\b", text))
    if cooking_mode or re.search(r"\b(?:video|tutorial)\b", text):
        local = db.get(Recipe, active_recipe) if active_recipe else None
        source = db.get(RecipeSource, active_recipe) if active_recipe else None
        private = db.get(PersonalRecipe, active_recipe) if active_recipe else None
        named = local or (
            next((row for row in catalog(db, profile["city"]) if row["name"].casefold() in text), None)
            if not source
            else None
        )
        key = (
            source.key
            if source
            else named.id
            if isinstance(named, Recipe)
            else named["id"]
            if named
            else private.key
            if private and private.user_id == user.id
            else None
        )
        if not key and previous:
            prior = (previous.get("result") or {}).get("meals", [])
            key = prior[0]["id"] if prior and db.get(Recipe, prior[0]["id"]) else None
        if key:
            query = {"cook": "1"} if cooking_mode else {"media": "1"}
            return response(
                "Open the recipe to start cooking."
                if cooking_mode
                else "Open the recipe to see cooking videos.",
                actions=[
                    navigation(
                        "recipes",
                        "Start cooking" if cooking_mode else "Open recipe videos",
                        recipe=key,
                        **query,
                    )
                ],
            )
        return response(
            "Choose a dish in Discover to look up cooking videos.",
            actions=[navigation("recipes", "Find a dish")],
        )

    if re.search(r"\b(?:spent|spending)\b.*\btoday\b", text):
        amount = rupees(balance["spent_today"]) if balance else None
        return response(
            f"You've recorded {amount} of food spending today."
            if amount
            else "Open activity to see your recorded food expenses.",
            actions=[navigation("budget", "View food budget")],
        )
    if (
        re.search(r"\b(?:calories|kcal|protein|nutrition)\b", text)
        and re.search(r"\b(?:today|so far)\b", text)
        and re.search(r"\b(?:i|my|logged|consumed|eaten|intake|left|remaining)\b", text)
        and not re.search(r"\b(?:suggest|recommend|meal ideas|recipe ideas|what can i eat)\b", text)
    ) or re.fullmatch(
        r"(?:please )?(?:(?:how many|what are|what is|show(?: me)?|check) )?"
        r"(?:my )?(?:logged |total )?(?:calories|kcal|nutrition)"
        r"(?: (?:have i |i )?(?:eaten|consumed|logged))?(?: (?:for )?today)[?.!]*",
        text,
    ):
        logs = list(
            db.scalars(select(MealLog).where(MealLog.user_id == user.id, MealLog.day == today()))
        )
        target = profile.get("daily_calorie_target")
        if not logs:
            message = (
                "You haven't logged any meals today. That records no intake, not that you haven't eaten."
            )
        else:
            calories = sum(log.nutrition.get("calories", 0) or 0 for log in logs)
            protein = sum(log.nutrition.get("protein", 0) or 0 for log in logs)
            incomplete = any(getattr(log, "nutrition_complete", None) is not True for log in logs)
            message = (
                f"Your logged meals contain about {calories:g} kcal and {protein:g} g protein today."
            )
            if incomplete:
                message += " Some nutrition records are incomplete or unverified, so this is a partial estimate."
            elif target is not None:
                message += (
                    f" Your chosen daily target is {target:g} kcal; "
                    f"about {max(0, target - calories):g} kcal remains against that target."
                )
        return response(message, actions=[navigation("history", "View nutrition history")])

    if re.search(r"\b(?:cure|diagnose|treat|medication|medicine|medical advice)\b", text):
        return response(
            "I can show food ingredients and estimated nutrition, but I can't diagnose or treat a health condition. Ask a qualified clinician for medical guidance."
        )
    if re.search(r"\b(?:calories|kcal|protein)\b", text) and re.search(
        r"\b(?:should i (?:eat|consume)|do i need|recommended intake|daily requirement)\b", text
    ):
        target = profile.get("daily_calorie_target")
        return response(
            (f"Your chosen calorie target is {target:g} kcal per day. " if target is not None else "")
            + "Nutrition needs vary, and Cravo does not prescribe a personal calorie or protein target. "
            "I can show recorded intake and estimated food composition.",
            actions=[navigation("history", "View nutrition history")],
        )
    facts = food_facts(db, text)
    if facts is not None:
        return facts
    if (
        re.search(r"\b(?:budget|money|allowance|rupees?|spending)\b", text)
        and re.search(r"\b(?:left|remaining|balance|spent|available|how much)\b", text)
        and not re.search(r"\b(?:suggest|recommend|cook|order|recipe|meal ideas)\b", text)
    ):
        if (
            balance
            and re.search(r"\b(?:spent|spending)\b", text)
            and not re.search(r"\b(?:left|remaining|balance|available)\b", text)
        ):
            message = (
                f"You have recorded {rupees(balance['spent'])} in food spending this budget period."
            )
        else:
            message = (
                f"You have {rupees(balance['remaining'])} left in your current food budget, and "
                f"{rupees(balance['daily_left'])} available today against your set limits."
                if balance
                else "You don't have a food budget covering today. Set one to track your balance."
            )
        return response(message, actions=[navigation("budget", "Open food budget")])
    if re.search(
        r"\b(?:prices?|nutri(?:ents|tion)|protein|fibre|fiber|calories)\b", text
    ) and not re.search(
        r"\b(?:suggest|recommend|high[ -]protein|high[ -]fibre|high[ -]fiber|meal ideas|what can i eat)\b",
        text,
    ):
        parts = list(db.scalars(select(Ingredient).order_by(Ingredient.name)))
        part = next(
            (
                item
                for item in parts
                if re.search(rf"\b{re.escape(item.name.split(' (')[0].casefold())}\b", text)
            ),
            None,
        )
        if part:
            return response(
                f"Open {part.name} for its food composition, pantry quantity and available prices.",
                actions=[navigation("recipes", "View ingredient", ingredient=part.id)],
            )
    pantry = acquisition.available_pantry(db, user.id, today())
    if re.search(
        r"\b(?:do i have|how much .+ (?:do i have|is left)|is .+ in my pantry)\b", text
    ) and not re.search(
        r"\b(?:cook|recipe|make|what do i have|money|budget|time|ingredients|food|stock)\b", text
    ):
        part = named_ingredient(db, text)
        if part:
            quantity = pantry.get(part.id, 0)
            message = (
                f"Your recorded usable stock includes {quantity:g} g of {part.name}."
                if quantity
                else f"You have no usable quantity in grams recorded for {part.name}."
            )
            return response(
                message + " Check Pantry for other units and expiry dates.",
                actions=[navigation("pantry", "Open pantry")],
            )
    if (
        re.search(
            r"\b(?:what.s|what is|what do i have|what ingredients do i have|show my)\b.*\b(?:kitchen|pantry|stock|ingredients)\b",
            text,
        )
        or text == "what ingredients do i have"
    ):
        names = list(
            db.scalars(
                select(Ingredient.name)
                .where(Ingredient.id.in_(pantry))
                .order_by(Ingredient.name)
                .limit(6)
            )
        )
        other = list(
            db.scalars(
                select(PantryBatch.name)
                .where(
                    PantryBatch.user_id == user.id,
                    PantryBatch.quantity > 0,
                    (PantryBatch.expires_on.is_(None) | (PantryBatch.expires_on >= today())),
                    (PantryBatch.unit != "g") | PantryBatch.ingredient_id.is_(None),
                )
                .distinct()
                .limit(4)
            )
        )
        items = ", ".join([*names, *other])
        return response(
            "Your usable stock includes " + items + "."
            if items
            else "Your pantry has no usable stock recorded.",
            actions=[navigation("pantry", "Open pantry")],
        )
    try:
        context, understood = parse_request(message)
    except ValidationError:
        raise HTTPException(
            422, "Check the amount, preparation time or ingredient names in your request."
        ) from None

    if re.match(r"^(?:please )?(?:add|record|log) (?:an? )?(?:expense|purchase|spending)\b", text):
        action = {"type": "expense", "label": "Review expense", "amount": context.cap}
        return response("Review the expense details before recording anything.", actions=[action])
    if re.match(r"^(?:please )?(?:remind me|(?:add|create|set) (?:a )?reminder)\b", text):
        clock = re.search(r"\b(?:[01]?\d|2[0-3]):[0-5]\d\b", text)
        return response(
            "Choose the reminder time and confirm it on the Reminders page.",
            actions=[
                navigation("reminders", "Review reminder", time=clock[0].zfill(5) if clock else "")
            ],
        )
    if re.match(r"^(?:please )?(?:show|open|take me to|go to|view)\b", text):
        target = next((key for key in DESTINATIONS if re.search(rf"\b{key}\b", text)), None)
        if target:
            labels = {
                "budget": f"You have {rupees(balance['daily_left'])} available today."
                if balance
                else "Set a food budget to see today's allowance.",
                "pantry": f"You have {len(pantry)} ingredients with usable quantities in your pantry.",
                "expenses": "Food budget lists your confirmed transactions.",
            }
            return response(
                labels.get(target, "You can open that from here."), actions=[navigation(target)]
            )

    request_profile = {**profile, "exclusions": profile["exclusions"] + context.avoid}
    if re.search(r"\b(?:compare|cook vs order|order or cook|can i afford ordering)\b", text):
        meal = next(
            (item for item in catalog(db, profile["city"]) if item["name"].casefold() in text), None
        )
        query = {"recipe": meal["id"]} if meal else {}
        if context.cap is not None:
            query["cap"] = str(Decimal(context.cap) / 100)
        if meal:
            values = CompareInput(recipe_id=meal["id"], cap=context.cap, minutes=context.minutes)
            comparison = acquisition.compare(
                db,
                user.id,
                request_profile,
                db.get(Recipe, meal["id"]),
                values,
                balance,
                current_context=context.model_dump(),
            )
            best = next((option for option in comparison["options"] if option.get("recommended")), None)
            if best:
                return response(
                    f"{best['name']} is the best match here at {rupees(best['checkout'])}. {best['explanation']}",
                    actions=[navigation("comparison", "See checkout breakdown", **query)],
                )
        return response(
            "Open the comparison to see pantry costs, pack prices and any prepared-meal quotes matched to your location.",
            actions=[navigation("comparison", "Compare ways to eat", **query)],
        )

    named = (
        next((row for row in catalog(db, profile["city"]) if row["name"].casefold() in text), None)
        if (understood or re.search(r"\b(?:suggest|cook|want|eat|find|afford)\b", text))
        else None
    )
    if previous and re.search(r"\b(?:vegetarian|vegan|jain)\b", text):
        previous_recipe = next(
            (
                action.get("query", {}).get("recipe")
                for action in previous.get("actions", [])
                if action.get("path") == "/compare"
            ),
            None,
        )
        if previous_recipe:
            named_id = previous_recipe
            alternative_id = SUBSTITUTIONS.get(named_id)
            alternative = db.get(Recipe, alternative_id) if alternative_id else None
            desired = "jain" if "jain" in text else "vegan" if "vegan" in text else "vegetarian"
            if alternative and diet_matches(
                recipe_view(alternative, {}, today()), profile["diet"], desired
            ):
                outcome = acquisition.compare(
                    db,
                    user.id,
                    request_profile,
                    alternative,
                    CompareInput(recipe_id=alternative.id, cap=context.cap, minutes=context.minutes),
                    balance,
                    current_context={**context.model_dump(), "diet": desired},
                )
                viable = next(
                    (option for option in outcome["options"] if option.get("recommended")), None
                )
                return response(
                    f"{alternative.name} is a catalog variation. "
                    + (
                        viable["explanation"]
                        if viable
                        else "Review its ingredients, equipment and checkout limits."
                    ),
                    actions=[navigation("comparison", "Compare this variation", recipe=alternative.id)],
                )
            return response(
                "There is no vetted variation for that dish and diet in the catalog.",
                actions=[navigation("recipes", "Find other recipes")],
            )
    if named:
        outcome = acquisition.compare(
            db,
            user.id,
            request_profile,
            db.get(Recipe, named["id"]),
            CompareInput(recipe_id=named["id"], cap=context.cap, minutes=context.minutes),
            balance,
            current_context=context.model_dump(),
        )
        best = next((option for option in outcome["options"] if option.get("recommended")), None)
        query = {"recipe": named["id"]}
        if context.cap is not None:
            query["cap"] = str(Decimal(context.cap) / 100)
        if context.minutes is not None:
            query["minutes"] = str(context.minutes)
        if best:
            reply = f"For {named['name']}, {best['name']} fits at {rupees(best['checkout'])}. {best['explanation']}"
        else:
            reply = f"No acquisition option for {named['name']} meets all your limits with the current evidence. "
            reply += "; ".join(outcome["options"][0]["reasons"]) + "."
        return response(reply, actions=[navigation("comparison", "Review this meal", **query)])

    lookup = re.match(
        r"^(?:find|search for|look up|find me) (.+?)(?: recipes?| ideas?)?[.!?]*$", message, re.I
    )
    if lookup and not understood and not re.search(r"\bsomething\b", text):
        term = lookup[1].strip()[:80]
        return response(
            f"See recipe matches for “{term}” in Discover.",
            actions=[navigation("recipes", "Search recipes", q=term)],
        )
    if re.search(r"\b(?:save|savings|spent)\b.{0,20}\b(?:week|today)\b", text):
        return response(
            "Your food budget shows actual spending. The comparison screen shows price differences for alternatives.",
            actions=[navigation("budget", "View spending insights")],
        )

    if previous and re.search(r"\b(?:vegetarian|vegan|quicker|shorter)\b", text):
        if not context.diet and "vegetarian" in text:
            context.diet = "vegetarian"
        if "quicker" in text or "shorter" in text:
            context.minutes = min(profile["minutes"], 10)
        understood = True

    food_requested = bool(
        re.search(
            r"\b(?:hungry|starving|craving|cook|eat|meal|food|dish|recipe|snack|supper|dinner|lunch|breakfast|khana|bhook)\b",
            text,
        )
    )
    budget_requested = any(word in text for word in ("budget", "allowance", "spend", "days"))
    if not (
        understood
        or food_requested
        or budget_requested
        or previous
        and re.search(r"\b(?:another|cheaper)\b", text)
    ):
        return response(
            "I can help with meals, ingredients, cooking steps, pantry, grocery prices and your food budget. Could you tell me which dish, ingredient or account detail you mean?",
        )

    if previous and re.search(r"\b(?:another|cheaper)\b", text) and context.cap is None:
        last_result = previous.get("result") or {}
        previous_cap = last_result.get("cap")
        previous_meals = last_result.get("meals") or []
        if "cheaper" in text and previous_meals and previous_meals[0].get("cost"):
            context.cap = previous_meals[0]["cost"] - 1
        elif isinstance(previous_cap, int):
            context.cap = previous_cap
    result = recommend(db, user.id, profile, context, balance, use_model=not user.demo)

    if budget_requested and not (understood or food_requested) and balance:
        message = f"Your current budget has {balance['days']} days left, with about {rupees(balance['allowance'])} per day before any daily cap."
    else:
        message = result["notice"] or "Here are the meals that fit your request and profile."
    actions = []
    if result["meals"]:
        query = {"recipe": result["meals"][0]["id"]}
        if context.cap is not None:
            query["cap"] = str(Decimal(context.cap) / 100)
        actions = [navigation("comparison", "Compare the top meal", **query)]
    return response(message, result=result, actions=actions)
