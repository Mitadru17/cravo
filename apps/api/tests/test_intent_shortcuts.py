from test_cravo import account, budget
from test_phase3 import pantry


def decide(client, message, **extra):
    return client.post("/food/decide", json={"message": message, **extra}).raise_for_status().json()


def assert_varied_quick_options(result):
    assert result["minutes"] == 10
    choices = result["choices"]
    assert len(choices) >= 2, result
    assert len({choice["meal"]["id"] for choice in choices}) == len(choices)
    for choice in choices:
        picked = choice["recommended"]
        if picked is not None:
            assert picked["feasible"] and picked["minutes"] <= result["minutes"]
            assert picked["checkout"] <= result["cap"]
        else:
            assert choice["conditional"]
            home = choice["comparison"]["options"][0]
            assert home["checkout"] is not None and home["checkout"] <= result["cap"]
            assert home["prep"] <= result["minutes"] and home["minutes"] is None
            assert not home["feasible"] and len(home["reasons"]) == 1
            assert "shopping time" in home["reasons"][0]


def test_fresh_account_quick_shortcut_shows_estimated_not_fake_verified_options(client):
    account(client, equipment=["stove", "kettle"], minutes=20, exclusions=["peanut"])
    question = decide(client, "Something quick and easy")
    assert question["question"] and question["cap"] is None
    result = decide(client, "Something quick and easy", cap=12000)
    assert_varied_quick_options(result)
    for choice in result["choices"]:
        assert "peanut" not in choice["meal"]["allergens"]
        assert set(choice["meal"]["equipment"]) <= {"stove", "kettle"}
    assert client.get("/expenses").json() == []


def test_empty_and_insufficient_pantry_are_explicit_not_fake_free_meals(client):
    account(client, equipment=["stove", "kettle"], minutes=20, exclusions=[])
    budget(client)
    empty = decide(client, "What can I cook without spending anything?", cap=10000)
    assert empty["pantry_only"] and empty["cap"] == 0 and empty["choices"] == []
    assert "empty" in empty["notice"]
    pantry(client, oats=5)
    partial = decide(client, "Use my pantry")
    assert partial["pantry_only"] and partial["cap"] == 0 and partial["choices"] == []
    assert "does not cover" in partial["notice"]
    pantry(client, oats=250, banana=250, salt=20)
    full = decide(client, "What can I cook without spending anything?")
    assert full["choices"]
    for choice in full["choices"]:
        picked = choice["recommended"]
        assert picked and picked["confidence"] == "pantry" and picked["channel"] == "home"
        assert picked["checkout"] == 0 and picked["feasible"]


def test_demo_quick_shortcut_keeps_oats_when_feasible_but_returns_variety(client):
    client.post("/auth/demo").raise_for_status()
    result = decide(client, "Something quick and easy", cap=12000)
    assert_varied_quick_options(result)
    pantry_only = decide(client, "What can I cook without spending anything?")
    assert pantry_only["choices"]
    assert all(choice["recommended"]["checkout"] == 0 for choice in pantry_only["choices"])


def test_quick_meals_prefer_substantial_variety_and_report_budget_cap(client):
    from cravo.intent import meal_family, quick_meal_tier

    account(client, equipment=["stove", "kettle"], minutes=25, exclusions=[])
    budget(client, amount=500_000, daily_limit=25_000)
    pantry(client, oats=250, banana=250, salt=20)
    result = decide(client, "Something quick and easy", cap=50_000)
    assert result["requested_cap"] == 50_000
    assert result["daily_cap"] == result["cap"] == 25_000
    assert len(result["choices"]) == 3
    meals = [choice["meal"] for choice in result["choices"]]
    print("Quick meal choices:", [(meal["name"], meal_family(meal)) for meal in meals])
    assert all(quick_meal_tier(meal) == 0 for meal in meals)
    assert len({meal_family(meal) for meal in meals}) >= 2
    assert_varied_quick_options(result)
    for choice in result["choices"]:
        assert choice["comparison"]["cap"] == result["cap"]


def test_quick_named_drink_and_snack_intent_are_not_forcibly_replaced(client):
    account(client, equipment=["stove", "kettle"], minutes=25, exclusions=[])
    result = decide(client, "Quick masala chaas", cap=50_000)
    assert result["choices"][0]["meal"]["id"] == "masala-chaas"


def test_preferences_change_real_choices_and_keep_safety(client):
    from test_phase3 import quote

    account(client, diet="omnivore", equipment=["stove", "kettle"], minutes=10, exclusions=["peanut"])
    budget(client, amount=600_000, daily_limit=30_000)
    base = dict(cap=30_000, mode="cook", minutes=10)

    def search(**changes):
        result = decide(client, "Something quick and easy", **{**base, **changes})
        assert result["choices"], result
        for choice in result["choices"]:
            meal = choice["meal"]
            assert "peanut" not in meal["allergens"]
            assert set(meal["equipment"]) <= {"stove", "kettle"}
            assert meal["minutes"] <= 10
            option = choice["recommended"] or choice["comparison"]["options"][0]
            assert option["checkout"] <= result["cap"]
        return [choice["meal"] for choice in result["choices"]]

    low = search(preference="low-cost", hunger="hungry")
    fast = search(preference="convenience", hunger="hungry")
    light = search(preference="balanced", hunger="light")
    large = search(preference="balanced", hunger="very hungry")
    vegan = search(preference="balanced", diet="vegan", hunger="hungry")
    egg = search(preference="balanced", diet="eggetarian", hunger="hungry")
    print(
        "PREFERENCE RESULTS",
        [
            (name, [(m["id"], m["minutes"], m["cost"], m["nutrition"]["calories"]) for m in meals])
            for name, meals in (
                ("low", low),
                ("fast", fast),
                ("light", light),
                ("large", large),
                ("vegan", vegan),
                ("egg", egg),
            )
        ],
    )
    assert [m["id"] for m in low] != [m["id"] for m in fast]
    assert light[0]["nutrition"]["calories"] < large[0]["nutrition"]["calories"]
    assert all(m["diet"] == "vegan" for m in vegan)
    assert any(m["diet"] == "eggetarian" for m in egg)
    assert not decide(client, "Something quick and easy", cap=30_000, minutes=10, mode="order")[
        "choices"
    ]
    quote(
        client,
        channel="nearby",
        recipe_id="banana-kettle-oats",
        ingredient_id=None,
        title="Prepared oats",
        vendor="Fixture cafe",
        price=9000,
        diet="vegan",
        quantity=1,
        fees=0,
        minutes=5,
    )
    # An unverified prepared quote must not bypass allergy restrictions.
    assert not decide(client, "Something quick and easy", cap=30_000, minutes=10, mode="order")[
        "choices"
    ]
    profile = client.get("/me").raise_for_status().json()["profile"]
    client.put("/profile", json={**profile, "exclusions": []}).raise_for_status()
    ordered = decide(client, "Something quick and easy", cap=30_000, minutes=10, mode="order")
    assert ordered["choices"]
    assert all(
        choice["recommended"]["channel"] in {"nearby", "delivery"} and choice["recommended"]["feasible"]
        for choice in ordered["choices"]
    )
