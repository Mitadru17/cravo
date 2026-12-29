import json
from datetime import date
from urllib.parse import parse_qs, urlsplit

from test_cravo import account

from cravo import location, public_prices

CHECKED = "2026-11-26T04:00:00+00:00"


def page_props(props):
    data = json.dumps({"props": {"pageProps": props}})
    return f'<script id="__NEXT_DATA__">{data}</script>', CHECKED


def test_public_grocery_prices_keep_pack_and_location_scope(client, monkeypatch):
    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560060"}).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 11, 26))
    monkeypatch.setattr(
        location,
        "postal_areas",
        lambda _: [
            {"pincode": "560060", "lat": 12.9155752, "lon": 77.4815823},
        ],
    )
    monkeypatch.setattr(public_prices, "catalog_sources", lambda *_: [])

    def page(url):
        if urlsplit(url).netloc == "blinkit.com":
            assert parse_qs(urlsplit(url).query) == {"lat": ["12.916"], "lon": ["77.482"]}
            data = json.dumps(
                {
                    "@type": "Product",
                    "sku": "329500",
                    "offers": {"price": "105", "priceCurrency": "INR"},
                }
            )
            return f'<script type="application/ld+json">{data}</script>', CHECKED
        return page_props(
            {
                "productDetails": {
                    "children": [
                        {
                            "id": 40096747,
                            "w": "200 g",
                            "pricing": {"discount": {"prim_price": {"sp": 76}}},
                        }
                    ]
                }
            }
        )

    monkeypatch.setattr(public_prices, "web_page", page)
    result = (
        client.get("/food/commerce/grocery-web", params={"q": "Paneer 200 g"}).raise_for_status().json()
    )
    prices = {row["vendor"]: row for row in result["items"]}
    assert {vendor: row["price"] for vendor, row in prices.items()} == {
        "Blinkit": 10500,
        "BigBasket": 7600,
        "Zepto": 9700,
    }
    assert prices["Blinkit"]["near_pin"] == "560060" and prices["BigBasket"]["near_pin"] == ""
    assert prices["Zepto"]["source"] == "indexed" and prices["Zepto"]["checked_at"] == ""
    assert all(row["pack_quantity"] == 200 for row in prices.values())
    wrong_pack = client.get("/food/commerce/grocery-web", params={"q": "Paneer 400 g"})
    assert wrong_pack.raise_for_status().json()["items"] == []
    basket = client.post(
        "/food/commerce/basket",
        json={
            "lines": [{"offers": [prices["Blinkit"]["id"]], "required": 200}],
        },
    )
    assert basket.status_code == 409


def test_public_menu_respects_budget_and_city_and_reads_nested_categories(client, monkeypatch):
    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560060"}).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 11, 26))

    def page(url):
        if "Example-Kitchen" not in url:
            return None
        items = [
            {"id": 1, "name": "Paneeer Biryani", "display_price": 120},
            {"id": 2, "name": "Kadhai Paneer Biryani", "display_price": 125, "in_stock": False},
        ]
        return page_props(
            {
                "merchantData": {"name": "Example Kitchen", "locality": "Kengeri"},
                "deliveryData": {"catalog": {"categories": [{"sub_categories": [{"items": items}]}]}},
            }
        )

    monkeypatch.setattr(public_prices, "web_page", page)
    monkeypatch.setattr(
        public_prices,
        "local_menus",
        lambda *_: ["https://magicpin.in/Bangalore/Kengeri/Restaurant/Example-Kitchen/store/1/delivery"],
    )
    response = client.get("/food/commerce/food-web", params={"q": "Paneer biryani under 200"})
    rows = response.raise_for_status().json()["items"]
    assert [(row["vendor"], row["price"], row["source"]) for row in rows] == [
        ("Magicpin", 12000, "web"),
        ("Swiggy", 15900, "indexed"),
    ]
    all_rows = client.get("/food/commerce/food-web", params={"q": "Paneer biryani"}).json()["items"]
    assert [(row["vendor"], row["price"]) for row in all_rows if row["restaurant"] == "Jio Foods"] == [
        ("Zomato", 24000),
        ("Swiggy", 25000),
        ("Zomato", 26000),
    ]
    assert not any(row["vendor"] == "Ownly" for row in all_rows)


def test_public_catalog_discovers_product_links_without_forwarding_customer_location(monkeypatch):
    responses = []

    def get_json(url, params):
        responses.append((url, params))
        if url.endswith("/search"):
            return {
                "data": {
                    "products": [
                        {
                            "name": "Whole Wheat Atta",
                            "packSize": "1 kg",
                            "slug": "whole-wheat-atta-123",
                            "retailers": ["bigbasket"],
                        }
                    ]
                }
            }
        return {"data": {"offers": [{"retailer": "bigbasket", "retailerSku": "123456"}]}}

    monkeypatch.setattr(public_prices.discovery, "get_json", get_json)
    monkeypatch.setattr(public_prices.discovery, "cached", lambda _, fetch, __: fetch())
    monkeypatch.setattr(public_prices.discovery, "reserve", lambda *_: None)
    sources = public_prices.catalog_sources("wheat atta", 1000, "g", lambda *_: True)
    assert sources[0]["url"] == "https://bbnow.bigbasket.com/pd/123456/"
    assert [params for _, params in responses] == [{"q": "wheat atta"}, {}]


def test_north_bengaluru_biryani_includes_approved_local_apps(client, monkeypatch):
    account(client)
    client.put(
        "/food/location", json={"city": "Bengaluru", "area": "Nagashettyhalli", "pincode": "560094"}
    ).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 11, 26))
    monkeypatch.setattr(public_prices, "web_page", lambda _: None)
    rows = (
        client.get("/food/commerce/food-web", params={"q": "Chicken biriyani"})
        .raise_for_status()
        .json()["items"]
    )
    assert [(row["vendor"], row["price"]) for row in rows] == [
        ("Swiggy", 17000),
        ("Swiggy", 18000),
        ("Zomato", 19000),
        ("Zomato", 19900),
        ("Zomato", 19900),
        ("Swiggy", 23000),
    ]
    assert all("Sanjay Nagar" in row["area"] for row in rows)
    within = (
        client.get("/food/commerce/food-web", params={"q": "Chicken biriyani under 200"})
        .raise_for_status()
        .json()["items"]
    )
    assert len(within) == 5 and max(row["price"] for row in within) <= 20000


def test_expired_menu_and_grocery_snapshots_remain_distinct_historical_references(client, monkeypatch):
    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560060"}).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(location, "map_centre", lambda _: (12.916, 77.482, "city centre"))
    monkeypatch.setattr(public_prices, "web_page", lambda _: None)
    monkeypatch.setattr(public_prices, "catalog_sources", lambda *_: [])
    meals = (
        client.get("/food/commerce/food-web", params={"q": "Paneer biryani"})
        .raise_for_status()
        .json()["items"]
    )
    historical = [row for row in meals if row["source"] == "historical"]
    assert historical and any(row["vendor"] == "Zomato" for row in historical)
    assert all(row["expires"] == "2026-12-10" and row["checked_at"] == "" for row in historical)
    assert all(row["checked_at"] == "2026-12-29" for row in meals if row["source"] == "indexed")
    packs = (
        client.get("/food/commerce/grocery-web", params={"q": "Paneer 200 g"})
        .raise_for_status()
        .json()["items"]
    )
    assert packs and all(row["source"] == "historical" and not row["near_pin"] for row in packs)
    assert all(row["expires"] == "2026-12-10" for row in packs)
    assert client.get("/expenses").json() == []


def test_restaurant_website_is_not_mislabeled_as_delivery_app(client, monkeypatch):
    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560060"}).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(location, "map_centre", lambda _: (12.916, 77.482, "city centre"))
    monkeypatch.setattr(public_prices, "web_page", lambda _: None)
    rows = (
        client.get("/food/commerce/food-web", params={"q": "Punjabi Thali"})
        .raise_for_status()
        .json()["items"]
    )
    assert [(row["vendor"], row["price"], row["checked_at"]) for row in rows] == [
        ("Restaurant websites", 34900, "2026-12-28")
    ]
    assert rows[0]["url"] == "https://sikorifoods.com/menu.html"
    assert rows[0]["source"] == "indexed"


def test_chicken_breast_estimate_and_public_pack_references(client, monkeypatch):
    from fastapi import HTTPException

    from cravo import commerce

    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560098"}).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))

    def failed(*args, **kwargs):
        raise HTTPException(503, "Live feed unavailable")

    monkeypatch.setattr(commerce, "retailer_prices", failed)
    monkeypatch.setattr(commerce, "nearby_groceries", lambda *args, **kwargs: None)
    result = (
        client.get("/food/commerce/groceries", params={"q": "chicken breast"}).raise_for_status().json()
    )
    assert result["state"] == "unavailable"
    assert result["items"] == []
    assert result["estimate"]["paise_per_kg"] == 33000
    assert result["estimate"]["modelled"] is True
    assert result["estimate"]["city"] == "Bengaluru"
    response = (
        client.get("/food/commerce/grocery-web", params={"q": "chicken breast"})
        .raise_for_status()
        .json()
    )
    rows = response["items"]
    assert len({row["id"] for row in rows}) == len(rows)
    assert {(row["vendor"], row["price"]) for row in rows} == {
        ("BigBasket", 18900),
        ("BigBasket", 11900),
        ("BigBasket", 40900),
        ("ChopChop", 27900),
        ("FreshToHome", 31900),
    }
    assert all(row["source"] == "indexed" and not row["near_pin"] for row in rows)
    fresh = next(row for row in rows if row["vendor"] == "FreshToHome")
    assert fresh["pack_quantity"] is None and (fresh["min_grams"], fresh["max_grams"]) == (480, 500)
    exact = (
        client.get("/food/commerce/grocery-web", params={"q": "chicken breast 500 g"})
        .raise_for_status()
        .json()["items"]
    )
    assert {row["vendor"] for row in exact} == {"BigBasket", "FreshToHome"}
    assert client.get("/food/commerce/groceries", params={"q": "madeup"}).json()["estimate"] is None


def test_aloo_paratha_uses_dated_benchmark_for_atta(client, monkeypatch):
    from datetime import date

    from cravo import acquisition, recommend
    from cravo.config import SessionLocal
    from cravo.models import Recipe

    day = date(2026, 12, 29)
    with SessionLocal() as db:
        prices = recommend.regional_prices(db, "Bengaluru", day)
        assert prices["atta"].paise_per_kg == 3819
        assert prices["atta"].city == "India"
        assert prices["atta"].observed_on == date(2026, 11, 25)
        meal = recommend.recipe_view(db.get(Recipe, "aloo-paratha"), prices, day)
        assert meal["pricing"] == "estimated"
        assert meal["cost"] is not None
        assert all(part["cost"] is not None for part in meal["ingredients"])
    account(client)
    monkeypatch.setattr(acquisition, "today", lambda: day)
    response = (
        client.post(
            "/food/compare",
            json={
                "recipe_id": "aloo-paratha",
                "cap": 20000,
                "minutes": 90,
                "local_minutes": 10,
            },
        )
        .raise_for_status()
        .json()
    )
    home = next(option for option in response["options"] if option["channel"] == "home")
    assert home["confidence"] == "estimate"
    assert home["checkout"] is not None
    assert home["per_serving"] is not None
    assert any("Department of Consumer Affairs" in (row["source"] or "") for row in home["rows"])
    monkeypatch.setattr(public_prices, "today", lambda: day)
    result = (
        client.get("/food/commerce/grocery-web", params={"q": "Whole-wheat flour"})
        .raise_for_status()
        .json()
    )
    assert result["estimate"]["city"] == "India"
    assert result["estimate"]["paise_per_kg"] == 3819
    assert any(row["vendor"] == "BigBasket" and row["price"] == 7148 for row in result["items"])


def test_usal_and_vada_pav_have_complete_dated_planning_costs(client, monkeypatch):
    from datetime import date

    from cravo import acquisition, recommend
    from cravo.config import SessionLocal
    from cravo.models import Recipe

    day = date(2026, 12, 29)
    with SessionLocal() as db:
        prices = recommend.regional_prices(db, "Bengaluru", day)
        for recipe_id in ("usal", "vada-pav", "aloo-paratha", "besan-chilla"):
            meal = recommend.recipe_view(db.get(Recipe, recipe_id), prices, day)
            assert meal["pricing"] == "estimated", (recipe_id, meal["ingredients"])
            assert meal["cost"] > 0
        for ingredient_id in (
            "dry-moong",
            "coconut",
            "fdc-170106",
            "besan",
            "mustard-seed",
            "curry-leaves",
        ):
            assert prices[ingredient_id].city == "India"
            assert "public pack snapshot" in prices[ingredient_id].source
        assert "fdc-174210" not in prices  # Unknown shrimp prices do not get fabricated.
    account(client)
    monkeypatch.setattr(acquisition, "today", lambda: day)
    for recipe_id in ("usal", "vada-pav"):
        response = (
            client.post(
                "/food/compare",
                json={
                    "recipe_id": recipe_id,
                    "cap": 20000,
                    "minutes": 90,
                    "local_minutes": 10,
                },
            )
            .raise_for_status()
            .json()
        )
        home = next(option for option in response["options"] if option["channel"] == "home")
        assert home["confidence"] == "estimate"
        assert home["checkout"] > 0
        assert home["per_serving"] > 0
        assert all(row["paise_per_kg"] is not None for row in home["rows"])


def test_arbitrary_canonical_search_and_other_pack_sizes(client, monkeypatch):
    from fastapi import HTTPException

    from cravo import commerce

    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560098"}).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(commerce, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(public_prices, "catalog_sources", lambda *_: [])
    monkeypatch.setattr(public_prices, "web_page", lambda _: None)
    monkeypatch.setattr(
        commerce, "retailer_prices", lambda *_: (_ for _ in ()).throw(HTTPException(503, "Unavailable"))
    )
    monkeypatch.setattr(commerce, "nearby_groceries", lambda *args, **kwargs: None)
    for term, key in [
        ("Coconut meat (fresh)", "coconut"),
        ("Red chilli (fresh)", "fdc-170106"),
        ("Fresh curry leaves", "curry-leaves"),
        ("Whole moong (dry)", "dry-moong"),
        ("Ground mustard seed", "mustard-seed"),
        ("Chickpea flour (besan)", "besan"),
        ("Whole-wheat flour (atta)", "atta"),
    ]:
        result = client.get("/food/commerce/grocery-web", params={"q": term}).raise_for_status().json()
        assert result["estimate"]["ingredient_id"] == key, term
        assert result["items"], term
        assert all(row["price"] > 0 and not row["near_pin"] for row in result["items"])
    wrong = (
        client.get("/food/commerce/grocery-web", params={"q": "Fresh curry leaves 10 g"})
        .raise_for_status()
        .json()
    )
    assert wrong["items"] == []
    assert wrong["alternatives"] and all(row["pack_quantity"] != 10 for row in wrong["alternatives"])
    unknown = (
        client.get("/food/commerce/grocery-web", params={"q": "imaginary dragon berries"})
        .raise_for_status()
        .json()
    )
    assert unknown["estimate"] is None and not unknown["items"] and not unknown["alternatives"]


def test_public_catalog_access_fails_closed_without_publish_permission(monkeypatch):
    monkeypatch.setattr(public_prices, "PRODUCTION", True)
    monkeypatch.delenv("REWALTO_PUBLIC_USE_CONFIRMED", raising=False)
    monkeypatch.setattr(
        public_prices.discovery,
        "get_json",
        lambda *_: (_ for _ in ()).throw(AssertionError("Unapproved request")),
    )
    assert public_prices.catalog_sources("some unfamiliar ingredient", None, None, lambda *_: True) == []


def test_generic_cook_comparison_keeps_partial_prices_honest(client, monkeypatch):
    from cravo import acquisition

    account(client)
    monkeypatch.setattr(acquisition, "today", lambda: date(2026, 12, 29))
    for recipe in ("matar-paneer", "bengali-chicken-curry"):
        result = (
            client.post(
                "/food/compare",
                json={"recipe_id": recipe, "cap": 30000, "minutes": 90, "local_minutes": 10},
            )
            .raise_for_status()
            .json()
        )
        home = next(option for option in result["options"] if option["channel"] == "home")
        assert home["checkout"] > 0
        assert home["confidence"] == "estimate"
    result = (
        client.post(
            "/food/compare",
            json={"recipe_id": "goan-prawn-curry", "cap": 30000, "minutes": 90, "local_minutes": 10},
        )
        .raise_for_status()
        .json()
    )
    home = next(option for option in result["options"] if option["channel"] == "home")
    assert home["checkout"] is None
    assert home["subtotal"] > 0 and home["missing"] and not home["feasible"]


def test_spinach_and_tomato_public_numeric_references(client, monkeypatch):
    account(client)
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(public_prices, "catalog_sources", lambda *_: [])
    for term, expected in [
        ("palak", {5300, 4500, 4800}),
        ("spinach", {5300, 4500, 4800}),
        ("tomato", {2560, 1600, 3900}),
        ("farm eggs", {3900}),
    ]:
        data = client.get("/food/commerce/grocery-web", params={"q": term}).raise_for_status().json()
        assert {row["price"] for row in data["items"]} == expected, term
        assert all(row["checked_at"] == "2026-12-29" and not row["near_pin"] for row in data["items"])


def test_home_time_minimum_without_pickup_and_complete_with_manual_pickup(client):
    account(client)
    payload = {"recipe_id": "aloo-paratha", "cap": 30000, "minutes": 90}
    data = client.post("/food/compare", json=payload).raise_for_status().json()
    home = next(row for row in data["options"] if row["channel"] == "home")
    assert home["minutes"] is None
    assert home["minutes_min"] == home["prep"] == 34
    assert "shopping time" in " ".join(home["reasons"])
    data = client.post("/food/compare", json={**payload, "local_minutes": 15}).raise_for_status().json()
    home = next(row for row in data["options"] if row["channel"] == "home")
    assert home["minutes_min"] == home["minutes"] == 49
    assert home["acquisition"] == 15


def test_restaurant_owned_menu_refs_are_citywide_not_delivery_quotes(client, monkeypatch):
    account(client)
    client.put(
        "/food/location", json={"city": "Bengaluru", "area": "Mylasandra", "pincode": "560098"}
    ).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(public_prices, "web_page", lambda _: None)
    monkeypatch.setattr(public_prices, "local_menus", lambda *_: [])
    rows = (
        client.get("/food/commerce/food-web", params={"q": "palak paneer"})
        .raise_for_status()
        .json()["items"]
    )
    cafe = next(row for row in rows if row["restaurant"] == "Shastry's Cafe")
    assert cafe["price"] == 18000 and cafe["source"] == "indexed"
    assert cafe["source_pincode"] == "560097"
    assert "Citywide menu reference" in cafe["area"]
    assert cafe["delivery_verified"] is False
    assert cafe["checked_at"] == "2026-12-29"
    assert cafe["url"] == "https://www.shastryscafe.com/menu/north-indian/palak-paneer"
    for dish in ("matar paneer", "aloo gobi", "masala dosa", "veg fried rice", "jeera rice"):
        results = (
            client.get("/food/commerce/food-web", params={"q": dish}).raise_for_status().json()["items"]
        )
        assert any(row["restaurant"] == "Shastry's Cafe" and row["price"] > 0 for row in results), dish
    rows = (
        client.get("/food/commerce/food-web", params={"q": "chicken biryani"})
        .raise_for_status()
        .json()["items"]
    )
    paradise = [row for row in rows if row["restaurant"] == "Paradise Biryani"]
    assert paradise and all(
        row["source"] == "historical" and not row["delivery_verified"] for row in paradise
    )
    assert all(row["source_pincode"] is None and "BEL Road" in row["area"] for row in paradise)
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 28))
    rows = (
        client.get("/food/commerce/food-web", params={"q": "palak paneer"})
        .raise_for_status()
        .json()["items"]
    )
    assert not any(row["restaurant"] == "Shastry's Cafe" for row in rows)


def test_offline_price_search_uses_stored_references_not_network(client, monkeypatch):
    from cravo import commerce, config, grocery_provider, market_prices, swiggy

    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560098"}).raise_for_status()
    monkeypatch.setattr(config, "OFFLINE", True, raising=False)
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 30))

    def fail(*args, **kwargs):
        raise AssertionError("Offline pricing must not attempt outbound requests")

    monkeypatch.setattr(public_prices, "web_page", fail)
    monkeypatch.setattr(public_prices, "catalog_sources", fail)
    monkeypatch.setattr(commerce, "retailer_prices", fail)
    monkeypatch.setattr(swiggy, "menu_items", fail)
    monkeypatch.setattr(grocery_provider.httpx, "get", fail)
    monkeypatch.setattr(grocery_provider.httpx, "stream", fail)
    monkeypatch.setenv("REWALTO_API_KEY", "unusable-offline-key")
    for query in ("chicken breast", "palak", "tomato", "paneer", "atta"):
        local = client.get("/food/commerce/groceries", params={"q": query}).raise_for_status().json()
        assert local["state"] == "offline" and not local["items"]
        assert local["estimate"] and local["estimate"]["source"]
        refs = client.get("/food/commerce/grocery-web", params={"q": query}).raise_for_status().json()
        assert refs["items"], query
        assert all(
            row["source"] == "historical" and row["url"] and not row["near_pin"] for row in refs["items"]
        )
    unknown = (
        client.get("/food/commerce/grocery-web", params={"q": "imaginary spice 987"})
        .raise_for_status()
        .json()
    )
    assert not unknown["items"] and unknown["estimate"] is None
    menu = client.get("/food/commerce/food-web", params={"q": "palak paneer"}).raise_for_status().json()
    assert any(row["price"] == 18000 and row["source"] == "historical" for row in menu["items"])
    assert all(row["source"] == "historical" and not row["delivery_verified"] for row in menu["items"])
    prepared = (
        client.get("/food/commerce/prepared", params={"q": "palak paneer"}).raise_for_status().json()
    )
    assert prepared["swiggy_status"] == "offline"
    assert all(not row["fresh"] and row["checkout"] is None for row in prepared["items"])
    assert grocery_provider.postal_directory("Bengaluru") == []
    assert market_prices.open_prices("Bengaluru") == []


def test_rr_nagar_menu_sources_and_excluded_venue(client, monkeypatch):
    from cravo import config

    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560098"}).raise_for_status()
    monkeypatch.setattr(config, "OFFLINE", True)
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 30))

    def rows(term):
        return (
            client.get("/food/commerce/food-web", params={"q": term}).raise_for_status().json()["items"]
        )

    assert any(
        row["restaurant"] == "The Ullal Cafe" and row["price"] == 8000 for row in rows("masala dosa")
    )
    assert any(
        row["restaurant"] == "Board 4 Bored" and row["price"] == 17850 and "Dine-in" in row["area"]
        for row in rows("fried rice")
    )
    assert any(
        row["restaurant"] == "The Rock’s Bar & Kitchen" and row["price"] == 32000
        for row in rows("chicken biryani")
    )
    assert any(
        row["restaurant"] == "Salad Days" and row["price"] == 32900
        for row in rows("chicken caesar salad")
    )
    assert not rows("Falthu Dhaba")
    assert any("Falthu Dhaba" == menu["restaurant"] for menu in public_prices.SOURCES["menus"])
    assert all(row["source"] == "historical" and not row["delivery_verified"] for row in rows("biryani"))


def test_rr_nagar_platform_menu_matches_various_dishes_and_location(monkeypatch):
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(public_prices, "web_page", lambda _: None)
    selected = {"city": "Bengaluru", "area": "Rajarajeshwarinagar", "pincode": "560098"}
    assert public_prices.menu_area(selected, []) == "Rajarajeshwari Nagar"
    for dish, expected in (
        (
            "butter chicken",
            {
                "Godavari": 15000,
                "Rajaratna Fine Dine Family Restaurant": 17000,
                "Chef Kitchen Food": 24900,
            },
        ),
        ("paneer tikka masala", {"Godavari": 15000, "Chef Kitchen Food": 22900}),
        ("jeera rice", {"Rajaratna Fine Dine Family Restaurant": 8000, "Chef Kitchen Food": 8900}),
    ):
        rows = public_prices.food_rows(dish, selected)
        found = {row["restaurant"]: row["price"] for row in rows if row["vendor"] == "Magicpin"}
        assert all(found.get(name) == price for name, price in expected.items()), (dish, found)
        assert all(row["url"] and not row.get("delivery_verified") for row in rows)
    assert public_prices.excluded_venue("Faltu Dhaba") and public_prices.excluded_venue("Falthu Dhaba")


def test_directory_discovery_uses_canonical_area_and_multiple_distinct_venues(monkeypatch):
    selected = {"city": "Bengaluru", "area": "Rajarajeshwarinagar", "pincode": "560098"}
    base = "/Bangalore/Rajarajeshwari-Nagar/Restaurant/"
    paths = [
        base + name + "/store/" + str(i) + "/delivery"
        for i, name in enumerate(
            ("Faltu-Dhaba", "Kudla", "Godavari", "Raj-Mess", "Platform-65", "Extra")
        )
    ]
    calls = []

    def page(url):
        calls.append(url)
        return " ".join('href="' + path + '"' for path in paths), "2026-12-29"

    monkeypatch.setattr(public_prices, "web_page", page)
    urls = public_prices.local_menus(selected, [])
    assert calls == ["https://magicpin.in/india/Bangalore/Rajarajeshwari-Nagar/Restaurant/"]
    assert len(urls) == 4 and "Faltu" not in " ".join(urls) and "Godavari" in " ".join(urls)


def test_paratha_search_multiple_restaurants_and_common_spelling(monkeypatch):
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(public_prices, "web_page", lambda _: None)
    selected = {"city": "Bengaluru", "area": "Rajarajeshwarinagar", "pincode": "560098"}
    rows = public_prices.food_rows("alu parantha", selected)
    prices = {
        (row["restaurant"], row["title"]): row["price"] for row in rows if row["vendor"] == "Magicpin"
    }
    assert prices[("Chef Kitchen Food", "Aloo Paratha")] == 3900
    assert prices[("Chai Chutney Chaat", "Aloo Paratha")] == 7500
    assert prices[("Kaaranji", "Aloo Paratha")] == 9500
    assert prices[("Chef Kitchen Food", "2 Aloo Paratha With Curd And Pickle")] == 10900


def test_multiple_grocery_retailers_for_apples_eggs_and_poppy(client, monkeypatch):
    from cravo import commerce, acquisition

    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560098"}).raise_for_status()
    monkeypatch.setattr(public_prices, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(commerce, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(acquisition, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(public_prices, "catalog_sources", lambda *_: [])
    monkeypatch.setattr(public_prices, "web_page", lambda _: None)
    for term in ("apples", "eggs", "poppy seeds", "posto", "milk"):
        rows = client.get("/food/commerce/grocery-web", params={"q": term}).raise_for_status().json()
        assert {"Blinkit", "BigBasket", "Zepto"} <= {row["vendor"] for row in rows["items"]}, term
        assert all(row["price"] > 0 and row["url"] and not row["near_pin"] for row in rows["items"]), term
        if term in {"poppy seeds", "posto"}:
            assert rows["estimate"]["ingredient_id"] == "fdc-171330"
            assert rows["estimate"]["paise_per_kg"] == 224100
    assert not commerce.grocery_match("apples", "Apple Cider Vinegar")
    assert not commerce.grocery_match("apples", "Custard Apple")
    assert not commerce.grocery_match("egg", "Egg curry pack")
    home = next(row for row in client.post("/food/compare", json={
        "recipe_id":"aloo-posto","cap":30000,"minutes":90,"local_minutes":10
    }).raise_for_status().json()["options"] if row["channel"] == "home")
    assert home["checkout"] > 0
    assert not home["missing"]


def test_local_market_quantity_estimate_and_shop_types(client, monkeypatch):
    from cravo import commerce, market_prices

    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560098"}).raise_for_status()
    monkeypatch.setattr(commerce, "today", lambda: date(2026, 12, 29))
    monkeypatch.setattr(market_prices, "refresh_retail", lambda *_: None)
    for term, preferred in [("apple", "Produce shop"), ("egg", "Grocery shop"), ("chicken breast", "Meat shop"), ("poppy seeds", "Grocery shop")]:
        data = client.get("/food/location/prices", params={"q": term}).raise_for_status().json()
        assert data["estimate"]["paise_per_kg"] > 0, term
        assert preferred in data["shop_types"], term
        assert "restaurant" not in str(data["shop_types"]).lower()
    unknown = client.get("/food/location/prices", params={"q":"fictional spice 123"}).raise_for_status().json()
    assert unknown["estimate"] is None and not unknown["shop_types"]
