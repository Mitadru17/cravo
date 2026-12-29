from datetime import date, timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

from fastapi import HTTPException
from test_cravo import account

from cravo import commerce, discovery, grocery_provider, ledger, location, market_prices, swiggy
from cravo.models import now


def test_dadi_links_shopping_requests_to_the_correct_search(client):
    account(client)
    for question, mode, term in [
        ("Compare paneer prices", None, "paneer"),
        ("Find biryani for delivery", "prepared", "biryani"),
    ]:
        reply = client.post("/assistant", json={"message": question}).raise_for_status().json()
        action = reply["actions"][0]
        assert action["path"] == "/compare"
        assert action["query"].get("mode") == mode and action["query"]["q"] == term


def test_shopping_navigation_skips_budget_and_full_profile_but_keeps_history(client, monkeypatch):
    from test_cravo import credentials

    query = {"message": "Compare paneer prices"}
    assert client.post("/assistant", json=query).status_code == 401
    assert client.post("/auth/register", json=credentials()).status_code == 201
    assert client.post("/assistant", json=query).status_code == 409
    account(client)

    def unnecessary_read(*_args, **_kwargs):
        raise AssertionError("A deterministic shopping action exceeded its data requirements.")

    monkeypatch.setattr("cravo.main.require_profile", unnecessary_read)
    monkeypatch.setattr(ledger, "period_for", unnecessary_read)
    monkeypatch.setattr(ledger, "summarize", unnecessary_read)
    monkeypatch.setattr("cravo.companion.evaluate", unnecessary_read)
    reply = client.post("/assistant", json=query).raise_for_status().json()
    assert reply["actions"] == [
        {
            "type": "navigate",
            "path": "/compare",
            "label": "Compare grocery prices",
            "query": {"q": "paneer"},
        }
    ]
    assert client.get("/assistant/history").raise_for_status().json() == [
        {"question": query["message"], **reply}
    ]
    assert client.delete("/assistant/history").status_code == 204
    assert client.get("/assistant/history").json() == []


def test_retailer_specific_lookup_checks_the_requested_source(client, monkeypatch):
    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560098"}).raise_for_status()
    calls = []
    monkeypatch.setattr(
        grocery_provider,
        "postal_directory",
        lambda _: [
            {"city": "Bengaluru", "pincode": "560098", "lat": 12.91, "lng": 77.51},
            {
                "city": "Bengaluru",
                "pincode": "560001",
                "lat": 12.94,
                "lng": 77.56,
                "kept": {"retailers": ["zepto"]},
            },
        ],
    )

    def packs(term, pin, *, retailer=None):
        calls.append((term, pin, retailer))
        if pin == "560098":
            return []
        return [
            grocery_provider.normalize_listing(
                {
                    "id": "fixture-zepto-milk",
                    "retailer": "zepto",
                    "title": "Toned Milk",
                    "latest": {
                        "priceMinor": 2700,
                        "currency": "INR",
                        "observedAt": now().isoformat(),
                        "pincode": pin,
                    },
                },
                pin,
                now(),
            )
        ]

    monkeypatch.setattr(grocery_provider, "search_packs", packs)
    exact = (
        client.get("/food/commerce/groceries?q=milk&retailer=zepto&same_pin=true")
        .raise_for_status()
        .json()
    )
    assert calls == [("milk", "560098", "zepto")] and exact["nearby"] is None
    calls.clear()
    response = client.get("/food/commerce/groceries?q=milk&retailer=zepto").raise_for_status().json()
    assert calls == [("milk", "560098", "zepto"), ("milk", "560001", "zepto")]
    assert not response["items"] and response["nearby"]["items"][0]["price"] == 2700
    assert response["nearby"]["items"][0]["pincode"] == "560001"


def test_swiggy_menu_connection_is_per_session_and_menu_price_excludes_checkout(client, monkeypatch):
    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560098"}).raise_for_status()
    monkeypatch.setattr(swiggy, "client_id", lambda _: "test-client")
    monkeypatch.setattr(swiggy, "credentials", lambda _: {"access_token": "sample", "expires_in": 60})
    monkeypatch.setattr(location, "map_centre", lambda _: (12.916, 77.516, "postal area"))
    monkeypatch.setattr(
        swiggy,
        "search_menu",
        lambda *_: [
            {
                "name": "Veg Biryani",
                "restaurant_name": "Test kitchen",
                "restaurant_id": "123",
                "menu_item_id": "456",
                "inStock": 1,
                "price": 249.5,
            },
        ],
    )
    start = client.post("/food/swiggy/connect?q=biryani", headers={"Origin": "http://127.0.0.1:3000"})
    auth = parse_qs(urlsplit(start.raise_for_status().json()["url"]).query)
    assert auth["code_challenge_method"] == ["S256"]
    callback = client.get(
        "/food/swiggy/callback",
        params={"state": auth["state"][0], "code": "one-time"},
        follow_redirects=False,
    )
    assert callback.status_code == 303 and "swiggy=connected" in callback.headers["location"]
    repeated = client.get(
        "/food/swiggy/callback",
        params={"state": auth["state"][0], "code": "one-time"},
        follow_redirects=False,
    )
    assert repeated.status_code == 400
    menu = client.get("/food/commerce/prepared?q=biryani").raise_for_status().json()
    assert menu["swiggy_status"] == "connected" and menu["items"][0]["price"] == 24950
    assert menu["items"][0]["checkout"] is None and menu["items"][0]["evidence"]["approximate"]
    assert client.delete("/food/swiggy/connection").status_code == 204
    assert client.get("/food/commerce/prepared?q=biryani").json()["items"] == []


def test_video_recommends_the_most_viewed_embeddable_match(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-key")
    ids = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"]

    def youtube(url, params, _):
        if url.endswith("/search"):
            return {
                "items": [
                    {
                        "id": {"videoId": identity},
                        "snippet": {"title": "Banana oats in an electric kettle"},
                    }
                    for identity in ids
                ]
            }
        assert "statistics" in params["part"]
        return {
            "items": [
                {
                    "id": identity,
                    "status": {"embeddable": identity != ids[2], "privacyStatus": "public"},
                    "statistics": {"viewCount": str((index + 1) * 500)},
                }
                for index, identity in enumerate(ids)
            ]
        }

    monkeypatch.setattr(discovery, "get_json", youtube)
    recipe = SimpleNamespace(
        id="test-kettle-video", name="Banana oats", equipment=[SimpleNamespace(id="kettle")]
    )
    payload = discovery.videos(recipe, "en")
    assert [(row["id"], row["views"]) for row in payload["videos"]] == [(ids[1], 1000), (ids[0], 500)]


def test_retailer_images_and_links_match_the_current_provider_fields():
    instant = now()
    row = {
        "retailer": "jiomart",
        "retailerSku": "7538434",
        "title": "Amul Fresh Paneer 200 g",
        "url": "amul-fresh-paneer-200-g-pack-mffn86-7538434",
        "packSizeRaw": "Amul Paneer : 200 g",
        "imageUrl": "https://cdn1.jiomartjcp.com/amul-paneer.jpg",
        "latest": {
            "pincode": "560001",
            "observedAt": instant.isoformat(),
            "priceMinor": 10400,
            "currency": "INR",
        },
    }
    offer = grocery_provider.normalize_listing(row, "560001", instant)
    assert offer["image"] == row["imageUrl"]
    assert offer["url"] == "https://www.jiomart.com/product/" + row["url"]
    assert offer["pack_quantity"] == 200
    assert grocery_provider.normalize_listing(row, "560098", instant) is None


def test_plain_milk_filters_cosmetics_and_keeps_full_cream_milk():
    assert commerce.grocery_match("milk", "Amul Gold Full Cream Milk")
    for title in ("VLCC Sandal Cleansing Milk", "Sebamed Baby Body-Milk", "Tirtir Milk Skin Toner"):
        assert not commerce.grocery_match("milk", title)


def test_rr_nagar_location_finds_named_kirana_and_uses_pincode(client, monkeypatch):
    account(client)
    pins = client.get("/food/location/pincodes", params={"city": "Bengaluru", "q": "RR Nagar"})
    assert pins.raise_for_status().json() == [{"area": "Rajarajeshwarinagar", "pincode": "560098"}]
    client.put("/food/location", json={"city": "Bengaluru", **pins.json()[0]}).raise_for_status()
    monkeypatch.setattr(location, "map_centre", lambda _: (12.916, 77.516, "postal area"))
    monkeypatch.setattr(location, "nearby_places", lambda *_: [])
    result = client.get("/food/location/markets", params={"radius": 5000}).raise_for_status().json()
    assert result["location"]["pincode"] == "560098"
    assert any(
        "Kirana" in shop["category"] and shop["url"].startswith(location.OSM)
        for shop in result["places"]
    )


def test_location_shared_with_existing_settings_and_map(client, monkeypatch):
    account(client)
    requests = []

    def reverse(kind, params):
        requests.append((kind, params["lat"], params["lon"]))
        return {
            "address": {
                "country_code": "in",
                "city": "Bengaluru",
                "suburb": "Adugodi",
                "postcode": "560095",
            }
        }

    monkeypatch.setattr(location, "osm_geo", reverse)
    monkeypatch.setattr(location, "nearby_places", lambda *_: [])
    detected = (
        client.post("/food/location/resolve", json={"lat": 12.93531, "lon": 77.61588, "accuracy": 45})
        .raise_for_status()
        .json()
    )
    assert requests == [("reverse", 12.935, 77.616)]
    assert detected["pincode"] == "560095"
    client.put("/food/location", json=detected).raise_for_status()
    assert client.get("/food/context").json()["pincode"] == "560095"
    maps = client.get("/food/location/markets", params={"radius": 1000}).raise_for_status().json()
    assert maps["centre"] == {"lat": 12.935, "lon": 77.616} and maps["scope"] == "detected area"
    assert maps["places"] and all(row["distance"] <= 1 for row in maps["places"])
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560034"}).raise_for_status()
    previous = client.get("/food/location").json()["previous"]
    assert previous["pincode"] == "560095" and previous["point"] is None
    client.put("/food/context", json={"pincode": "560102"}).raise_for_status()
    current = client.get("/food/location").json()
    assert current["pincode"] == "560102" and current["point"] is None


def test_rough_location_suggests_a_pin_and_finds_prices_nearby(client, monkeypatch):
    account(client)
    address = {"country_code": "in", "city": "Bengaluru", "suburb": "Nagashettyhalli"}
    monkeypatch.setattr(location, "osm_geo", lambda *_: {"address": address})
    monkeypatch.setattr(
        grocery_provider,
        "postal_directory",
        lambda _: [
            {"city": "Bengaluru", "pincode": "560094", "lat": 13.037, "lng": 77.577},
            {"city": "Delhi", "pincode": "110001", "lat": 13.036, "lng": 77.578},
            {
                "city": "Bengaluru",
                "pincode": "560024",
                "lat": 13.043,
                "lng": 77.589,
                "area": "H A Farm",
                "kept": {"retailers": ["blinkit"]},
            },
            {
                "city": "Bengaluru",
                "pincode": "560034",
                "lat": 12.927,
                "lng": 77.626,
                "kept": {"retailers": ["blinkit"]},
            },
        ],
    )
    point = {"lat": 13.036, "lon": 77.578, "accuracy": 1800}
    detected = client.post("/food/location/resolve", json=point).raise_for_status().json()
    assert detected["pincode"] == "560094" and detected["pincode_approximate"]
    address["postcode"] = "560094"
    assert client.post("/food/location/resolve", json=point).json()["pincode"] == "560094"
    saved = client.put("/food/location", json=detected).raise_for_status().json()
    assert saved["pincode_approximate"]

    calls = []

    def rows(term, pin):
        calls.append(pin)
        return [
            grocery_provider.normalize_listing(
                {
                    "id": "neighbouring-milk",
                    "title": "Toned Milk" if pin == "560024" else "Milk Cake",
                    "retailer": "blinkit",
                    "packSizeRaw": "500 ml",
                    "latest": {
                        "pincode": pin,
                        "observedAt": now().isoformat(),
                        "priceMinor": 2700,
                        "currency": "INR",
                        "inStock": True,
                    },
                },
                pin,
                now(),
            ),
        ]

    monkeypatch.setattr(grocery_provider, "search_packs", rows)
    result = client.get("/food/commerce/groceries?q=milk").raise_for_status().json()
    assert calls == ["560094", "560024", "560034"]
    assert result["state"] == "nearby" and not result["items"]
    assert result["nearby"]["pincode"] == "560024" and result["nearby"]["distance_km"] < 2
    assert result["nearby"]["items"][0]["price"] == 2700
    assert client.get("/food/location").json()["pincode"] == "560094"
    assert (
        client.post(
            "/food/commerce/basket", json={"lines": [{"offers": ["neighbouring-milk"], "required": 500}]}
        ).status_code
        == 409
    )


def test_grocery_selection_prices_whole_packs_and_keeps_observations_pin_scoped(client, monkeypatch):
    account(client)
    assert client.get("/food/commerce/groceries?q=curd").json()["state"] == "needs_location"
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560034"}).raise_for_status()

    def rows(term, pin):
        assert pin == "560034"
        sample = [
            ("curd", "zepto", "Curd", "200 g", 2300),
            ("curd", "blinkit", "Curd", "500 g", 5300),
            ("milk", "zepto", "Milk", "2 x 500 ml", 5600),
            ("curd", "blinkit", "Ghee made from curd", "500 g", 8900),
        ]
        offers = []
        for i, (product, store, name, pack, price) in enumerate(sample):
            if product != term:
                continue
            offers.append(
                grocery_provider.normalize_listing(
                    {
                        "id": str(i),
                        "title": name,
                        "productId": product,
                        "retailer": store,
                        "packSizeRaw": pack,
                        "latest": {
                            "pincode": pin,
                            "observedAt": (now() - timedelta(hours=1)).isoformat(),
                            "priceMinor": price,
                            "currency": "INR",
                            "inStock": True,
                        },
                    },
                    pin,
                    now(),
                )
            )
        return offers

    monkeypatch.setattr(grocery_provider, "search_packs", rows)
    curd = client.get("/food/commerce/groceries", params={"q": "curd 500 g"}).raise_for_status().json()
    assert [row["pack_quantity"] for row in curd["items"]] == [500, 200]
    milk = client.get("/food/commerce/groceries?q=milk").raise_for_status().json()["items"][0]
    assert milk["pack_quantity"] == 1000 and milk["pack_unit"] == "ml"
    body = {"lines": [{"offers": ["0", "1"], "required": 420}, {"offers": ["2"], "required": 250}]}
    result = client.post("/food/commerce/basket", json=body).raise_for_status().json()["items"]
    baskets = {row["vendor"]: row for row in result}
    assert baskets["Zepto"]["complete"] and baskets["Zepto"]["subtotal"] == 12500
    assert baskets["Zepto"]["rows"][0]["leftover"] == 180
    assert not baskets["Blinkit"]["complete"] and baskets["Blinkit"]["missing"] == ["Milk"]
    assert baskets["Split retailers"]["complete"] and baskets["Split retailers"]["subtotal"] == 10900
    assert all(row["checkout"] is None for row in result) and client.get("/expenses").json() == []
    monkeypatch.setattr(grocery_provider, "search_packs", lambda *_: [])
    saved = client.get("/food/commerce/groceries?q=milk").raise_for_status().json()
    assert saved["state"] == "saved" and saved["items"] == [milk]
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560102"}).raise_for_status()
    assert client.post("/food/commerce/basket", json=body).status_code == 409


def test_grocery_empty_pincode_has_a_reference_price_and_distinct_provider_failure(client, monkeypatch):
    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560060"}).raise_for_status()
    monkeypatch.setattr(grocery_provider, "search_packs", lambda *_: [])
    monkeypatch.setattr(market_prices, "today", lambda: date(2026, 11, 26))
    empty = client.get("/food/commerce/groceries?q=milk").raise_for_status().json()
    assert empty["state"] == "empty" and not empty["items"] and "560060" in empty["message"]
    assert empty["references"] == [
        {
            "name": "Milk",
            "date": "2026-11-25",
            "unit": "L",
            "price": 6228,
            "scope": "India retail average",
            "source": "Department of Consumer Affairs",
            "url": market_prices.CONSUMER_RETAIL,
        }
    ]
    assert (
        not client.get("/food/commerce/groceries?q=almond+milk").raise_for_status().json()["references"]
    )

    def unavailable(*_):
        raise HTTPException(503, "The retailer feed is temporarily unavailable.")

    monkeypatch.setattr(grocery_provider, "search_packs", unavailable)
    error = client.get("/food/commerce/groceries?q=milk").raise_for_status().json()
    assert error["state"] == "unavailable" and "temporarily unavailable" in error["message"]
    assert error["references"] == empty["references"]


def test_standalone_prepared_menu_uses_title_budget_and_location(client):
    account(client)
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560043"}).raise_for_status()
    quote = {
        "channel": "nearby",
        "vendor": "Private test venue",
        "title": "Punjabi Thali",
        "price": 34900,
        "quantity": 1,
        "observed_at": now().isoformat(),
        "evidence": {"kind": "menu"},
    }
    client.post("/food/quotes", json=quote).raise_for_status()
    found = (
        client.get("/food/commerce/prepared", params={"q": "Thali under ₹360"})
        .raise_for_status()
        .json()["items"]
    )
    assert len(found) == 1 and found[0]["checkout"] is None and found[0]["observed_total"] is None
    assert not client.get("/food/commerce/prepared", params={"q": "Thali under ₹340"}).json()["items"]
    client.put("/food/location", json={"city": "Bengaluru", "pincode": "560034"}).raise_for_status()
    assert not client.get("/food/commerce/prepared?q=Thali").json()["items"]
    assert client.get("/expenses").json() == []


def test_catalogue_count_and_page_boundaries_with_filters(client):
    account(client)
    records = []
    for offset in (0, 12, 24):
        page = client.get("/food/catalogue", params={"offset": offset}).raise_for_status().json()
        assert page["total"] >= 190 and len(page["items"]) == 12
        records.extend(row["id"] for row in page["items"])
    assert len(set(records)) == 36
    cuisines = client.get("/food/catalogue/cuisines").raise_for_status().json()
    assert "Bengali" in cuisines
    page = (
        client.get("/food/catalogue", params={"cuisine": "Bengali", "diet": "vegan"})
        .raise_for_status()
        .json()
    )
    assert page["items"] and all(
        row["cuisine"] == "Bengali" and row["diet"] == "vegan" for row in page["items"]
    )


def test_catalogue_query_time_and_region_combination(client):
    account(client)
    groups = client.get("/food/catalogue/cuisines").raise_for_status().json()
    assert {"North India", "South India", "East India", "Northeast India"} <= set(groups)
    # URL query parameters arrive as strings, unlike strict JSON request fields.
    for cuisine in ("Bengali", "East India", "South India", "Northeast India"):
        result = client.get("/food/catalogue", params={"cuisine": cuisine, "minutes": 15}).raise_for_status().json()
        assert all(row["minutes"] <= 15 for row in result["items"])
    east = client.get("/food/catalogue", params={"cuisine": "East India"}).raise_for_status().json()
    assert east["items"] and all(row["cuisine"] in {"Bengali", "Bengali-inspired", "Odisha", "Bihar", "Bihari"} for row in east["items"])
    assert client.get("/food/catalogue", params={"minutes": "15 mins"}).status_code == 422
    assert client.get("/food/catalogue", params={"minutes": 181}).status_code == 422


def test_hosted_swiggy_shows_approval_required_before_starting_oauth(client, monkeypatch):
    account(client)
    monkeypatch.setattr(swiggy, "PRODUCTION", True)
    monkeypatch.setattr(swiggy, "HOSTED", True)
    monkeypatch.delenv("CRAVO_SWIGGY_APPROVED", raising=False)
    monkeypatch.setattr(
        swiggy, "client_id", lambda _: (_ for _ in ()).throw(AssertionError("Unapproved access"))
    )
    connection = client.get("/food/swiggy/connection").raise_for_status().json()
    assert connection == {"connected": False, "status": "approval_required", "can_connect": False}
    assert (
        client.post(
            "/food/swiggy/connect?q=palak", headers={"Origin": "http://127.0.0.1:3000"}
        ).status_code
        == 403
    )
    monkeypatch.setenv("CRAVO_SWIGGY_APPROVED", "1")
    monkeypatch.setenv("CRAVO_SWIGGY_ORIGIN", "https://cravo.example")
    monkeypatch.setattr(swiggy, "ORIGINS", ["https://cravo.example"])
    assert client.get("/food/swiggy/connection").json()["status"] == "deployment_not_ready"


def test_video_picks_regional_and_english_with_observed_creator_engagement(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-key")
    discovery.cache.clear()
    discovery.quotas.clear()
    regional = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"]
    english = ["ddddddddddd", "eeeeeeeeeee", "fffffffffff"]
    calls = []

    def youtube(url, params, _):
        calls.append((url, params))
        if url.endswith("/search"):
            ids = regional if params["relevanceLanguage"] == "kn" else english
            return {
                "items": [
                    {
                        "id": {"videoId": identity},
                        "snippet": {
                            "title": "Banana oats in an electric kettle",
                            "channelTitle": "Cook",
                            "channelId": "channel-" + identity,
                        },
                    }
                    for identity in ids
                ]
            }
        if url.endswith("/videos"):
            return {
                "items": [
                    {
                        "id": identity,
                        "snippet": {
                            "channelId": "channel-" + identity,
                            "defaultAudioLanguage": "kn" if identity in regional else "en",
                        },
                        "status": {"embeddable": identity != regional[2], "privacyStatus": "public"},
                        "statistics": {
                            "viewCount": "9000" if identity == regional[0] else "1000",
                            "commentCount": "25",
                        },
                    }
                    for identity in regional + english
                ]
            }
        assert url.endswith("/commentThreads")
        identity = params["videoId"]
        assert "authorChannelId/value" in params["fields"]
        author = "channel-" + identity if identity == regional[1] else "another-channel"
        return {
            "items": [{"replies": {"comments": [{"snippet": {"authorChannelId": {"value": author}}}]}}]
        }

    monkeypatch.setattr(discovery, "get_json", youtube)
    recipe = SimpleNamespace(
        id="test-language-video", name="Banana oats", equipment=[SimpleNamespace(id="kettle")]
    )
    result = discovery.videos(recipe, "kn")
    rows = result["videos"]
    assert len(rows) == 4 and len({row["id"] for row in rows}) == 4
    assert rows[0]["id"] == regional[1] and rows[0]["creator_reply_threads"] == 1
    assert rows[0]["sampled_threads"] == 1 and rows[0]["origin"] == "Regional · Kannada audio"
    assert rows[1]["audio_language"] == "en" and rows[1]["origin"] == "English audio"
    assert regional[2] not in {row["id"] for row in rows}
    assert len([call for call in calls if call[0].endswith("/search")]) == 2
    assert len([call for call in calls if call[0].endswith("/videos")]) == 1
    assert len([call for call in calls if call[0].endswith("/commentThreads")]) <= 6
    before = len(calls)
    assert discovery.videos(recipe, "kn") == result and len(calls) == before


def test_video_city_profile_picks_regional_language(client, monkeypatch):
    account(client, city="Bengaluru")
    seen = []
    monkeypatch.setattr(
        discovery,
        "videos",
        lambda recipe, language, *args: seen.append(language) or {"videos": [], "status": "empty"},
    )
    assert client.get("/food/videos/banana-kettle-oats").raise_for_status().json()["status"] == "empty"
    assert seen == ["kn"]
