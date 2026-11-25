from datetime import timedelta

import httpx
from test_cravo import account, budget

from cravo import ai, grocery_provider, market_prices
from cravo.models import now


def test_shelf_observation_reaches_complete_pack_basket(client, monkeypatch):
    account(client, exclusions=[], equipment=["kettle"])
    budget(client)
    client.put("/food/context", json={"pincode": "560034"}).raise_for_status()
    client.put("/food/pantry/apple", json={"grams": 110}).raise_for_status()

    def source(query, pin):
        assert pin == "560034"
        title, size, price = {
            "oats": ("Plain Quick Oats", "25 g x 2", 2200),
            "curd": ("Mother Dairy Classic Curd", "100 g", 1400),
        }[query]
        stamp = now() - timedelta(days=3)
        listing = dict(
            id=query,
            retailer="instamart",
            title=title,
            packSizeRaw=size,
            latest=dict(
                pincode=pin, priceMinor=price, currency="INR", inStock=True, observedAt=stamp.isoformat()
            ),
        )
        return [grocery_provider.normalize_listing(listing, pin, now())]

    monkeypatch.setattr(grocery_provider, "search_packs", source)
    monkeypatch.setattr(market_prices, "open_prices", lambda *_: [])
    draft = {"recipe_id": "apple-curd-oats", "servings": 2, "minutes": 25, "cap": 15000}
    client.put("/food/pantry/apple", json={"grams": 220}).raise_for_status()
    result = (
        client.post("/food/compare", json={**draft, "refresh_prices": True}).raise_for_status().json()
    )
    basket = next(option for option in result["options"] if option["name"] == "Swiggy Instamart")
    assert not basket["missing"] and basket["subtotal"] == 8600 and basket["checkout"] is None
    assert not basket["feasible"] and not basket.get("recommended")
    rows = {row["id"]: row for row in basket["rows"]}
    assert rows["oats"]["packs"] == 2 and rows["oats"]["leftover"] == 0
    assert rows["curd"]["packs"] == 3 and rows["curd"]["leftover"] == 50
    assert all(row["freshness"] == "historical" for row in rows.values())
    assert client.get("/expenses").json() == []
    client.put("/food/context", json={"pincode": "110001"}).raise_for_status()
    other = client.post("/food/compare", json=draft).raise_for_status().json()
    assert not any(option["name"] == "Swiggy Instamart" for option in other["options"])


def test_prepared_checkout_review_uses_private_total_and_preserves_ledger(client):
    account(client, exclusions=[], equipment=["kettle"])
    budget(client)
    text = """Zomato
Restaurant: Kitchen Table
1 x Banana kettle oats    Rs. 90.00
Item total Rs. 90.00
Packaging fee Rs. 9.00
Delivery fee Rs. 12.00
GST Rs. 5.00
Platform fee Rs. 4.00
Discount Rs. 30.00
To pay Rs. 90.00"""
    preview = client.post("/food/quotes/preview", json={"text": text}).raise_for_status().json()
    assert preview == dict(
        provider="Zomato",
        restaurant="Kitchen Table",
        title="Banana kettle oats",
        servings=1,
        total=9000,
        subtotal=9000,
        discount=3000,
        packaging=900,
        delivery=1200,
        taxes=500,
        platform=400,
    )
    assert client.get("/food/quotes").json() == []
    client.post(
        "/food/quotes",
        json=dict(
            recipe_id="banana-kettle-oats",
            channel="delivery",
            vendor=preview["provider"],
            title=preview["title"],
            price=preview["subtotal"],
            quantity=1,
            minutes=8,
            diet="vegan",
            observed_at=now().isoformat(),
            evidence={
                **{
                    key: preview[key]
                    for key in (
                        "restaurant",
                        "total",
                        "taxes",
                        "discount",
                        "packaging",
                        "delivery",
                        "platform",
                    )
                },
                "kind": "checkout",
            },
        ),
    ).raise_for_status()
    options = (
        client.post("/food/compare", json={"recipe_id": "banana-kettle-oats", "cap": 15000})
        .raise_for_status()
        .json()["options"]
    )
    quote = next(row for row in options if row["name"].startswith("Zomato"))
    assert quote["checkout"] == 9000 and quote["evidence"]["discount"] == 3000
    assert client.get("/expenses").json() == []
    client.post("/auth/logout").raise_for_status()
    account(client, exclusions=[])
    assert client.get("/food/quotes").json() == []


def test_inventory_search_is_universal_and_recipe_filters_are_safe(client):
    account(client, diet="vegan", exclusions=["groundnut"], equipment=["stove"], minutes=60)
    queries = {
        "beef": "beef",
        "pork": "pork",
        "oat milk": "oat-milk",
        "soya milk": "soy-milk",
        "badam milk": "almond-milk",
        "soya chunks": "soya-chunks",
        "paneer": "paneer",
        "tofu": "tofu",
        "egg": "egg",
        "basmati": "basmati-rice",
        "masoor dhal": "lentils",
        "chicken breast": "chicken-breast",
        "baigan": "fdc-169228",
        "rai": "mustard-seed",
        "salmon": "fdc-175167",
        "lauki": "fdc-169232",
    }
    for term, key in queries.items():
        hits = (
            client.get("/food/graph/search", params={"q": term}).raise_for_status().json()["ingredients"]
        )
        assert key in [row["id"] for row in hits[:3]], (term, hits[:3])
    results = (
        client.get("/food/catalogue", params={"q": "soya milk", "scope": "ingredients"})
        .raise_for_status()
        .json()
    )
    assert results["items"][0]["id"] == "soy-milk" and results["items"][0]["category"] == "drinks"
    rows = (
        client.get("/food/catalogue", params={"q": "palak paneer", "diet": "vegan"})
        .raise_for_status()
        .json()
    )
    assert all(row["diet"] == "vegan" for row in rows["items"])
    result = (
        client.post("/food/compare", json={"recipe_id": "gutti-vankaya", "cap": 15000})
        .raise_for_status()
        .json()
    )
    assert any("allergen" in reason for reason in result["options"][0]["reasons"])
    assert len(client.get("/recipes?picker=1").raise_for_status().json()) >= 160


def test_provider_status_and_local_model_failover(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fixture")
    monkeypatch.setenv("GEMINI_MODEL", "gemma-4-26b-a4b-it")
    monkeypatch.setenv("CRAVO_OLLAMA_MODEL", "fixture:local")
    monkeypatch.setattr(ai, "cooldown", {})
    calls = []

    def request(url, **kwargs):
        calls.append(url)
        payload = (
            {"response": '{"meal":"time"}'}
            if "127.0.0.1" in url
            else {"error": {"status": "UNAVAILABLE"}}
        )
        return httpx.Response(
            200 if "127.0.0.1" in url else 503, request=httpx.Request("POST", url), json=payload
        )

    monkeypatch.setattr(httpx, "post", request)
    assert ai.approved_choices("Approved public choices", {"meal": {"time": "Approved"}}) == (
        {"meal": "time"},
        "ollama",
    )
    assert len(calls) == 3
    assert ai.approved_choices("Approved public choices", {"meal": {"time": "Approved"}})[1] == "ollama"
    assert len(calls) == 4


def test_missing_price_keeps_fallback_and_never_recommends_partial_basket(client, monkeypatch):
    from fastapi import HTTPException

    account(client, exclusions=[])
    budget(client)
    client.put("/food/context", json={"pincode": "560034"}).raise_for_status()

    def unavailable(*_):
        raise HTTPException(503, "Free grocery lookup quota is exhausted.")

    monkeypatch.setattr(grocery_provider, "search_packs", unavailable)
    monkeypatch.setattr(market_prices, "open_prices", lambda *_: [])
    response = (
        client.post(
            "/food/compare", json={"recipe_id": "apple-curd-oats", "refresh_prices": True, "cap": 10000}
        )
        .raise_for_status()
        .json()
    )
    assert response["price_status"] == ["Free grocery lookup quota is exhausted."]
    assert not any(option.get("recommended") for option in response["options"])
    assert any("Import a private cart" in option["reason"] for option in response["unavailable"])
