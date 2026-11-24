from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event

import httpx
from test_cravo import account
from test_phase3 import OATS

from cravo import discovery
from cravo.config import today


def test_intent_keeps_pantry_checkout_and_request_limits(client):
    client.post("/auth/demo", json={"scenario": "campus"}).raise_for_status()
    before = client.get("/expenses").json()
    natural = client.post(
        "/food/decide", json={"message": "I have ₹120 and 20 minutes. Suggest something tasty."}
    ).json()
    assert natural["choices"] and natural["cap"] <= 12_000 and natural["minutes"] == 20
    for choice in natural["choices"]:
        picked = choice["recommended"]
        assert picked and picked["minutes"] <= 20 or choice["conditional"]
    result = client.post(
        "/food/decide", json={"message": "Banana kettle oats under ₹100 and 20 minutes"}
    ).json()
    option = result["choices"][0]
    assert option["meal"]["id"] == OATS
    assert option["recommended"]["checkout"] == 0
    assert option["recommended"]["per_serving"] == 1793
    assert any(row["checkout"] == 4200 for row in option["comparison"]["options"])
    excluded = client.post(
        "/food/decide", json={"message": "Banana kettle oats under ₹100, without banana"}
    ).json()["choices"][0]
    assert excluded["recommended"] is None
    repeat = client.post(
        "/food/compare",
        json={"recipe_id": OATS, "cap": 10_000, "context": excluded["comparison"]["request_context"]},
    ).json()
    assert all(not row["feasible"] for row in repeat["options"])
    mixed = client.post(
        "/food/decide", json={"message": "Should I order or cook Banana kettle oats tonight?"}
    ).json()
    assert mixed["choices"][0]["recommended"]["channel"] == "home"
    assert client.get("/expenses").json() == before


def test_catalogue_saved_external_and_private_recipe(client, monkeypatch):
    account(client)
    external = discovery.recipe_summary(
        {
            "idMeal": "773114",
            "strMeal": "Okonomiyaki",
            "strArea": "Japanese",
            "strMealThumb": "https://www.themealdb.com/images/media/meals/example.jpg",
            "strIngredient1": "Tomato",
            "strMeasure1": "1 large",
            "strInstructions": "Mix. Cook.",
        }
    )
    monkeypatch.setattr(discovery, "discover", lambda query, kind: [external])
    found = client.get("/food/catalogue", params={"scope": "external", "q": "Okonomiyaki"}).json()
    item = found["items"][0]
    assert item["status"] == "source" and item["diet"] is None and item["cost"] is None
    assert item["nutrition"] is None and item["ingredients"][0]["measure"] == "1 large"
    assert client.put("/food/saved/" + item["id"]).status_code == 200
    saved = client.get("/food/catalogue?scope=saved").json()["items"]
    assert saved[0]["id"] == item["id"] and saved[0]["saved"]
    action = client.post("/assistant", json={"message": "Show my saved recipes"}).json()["actions"][0]
    assert action["path"] == "/recipes" and action["query"] == {"view": "saved"}
    action = client.post(
        "/assistant", json={"message": "Find a cooking video", "recipe_id": OATS}
    ).json()
    assert action["actions"][0]["query"] == {"recipe": OATS, "media": "1"}
    data = dict(name="Sam's noodles", ingredients=["100 g noodles"], instructions=["Cook."], servings=2)
    created = client.post("/food/catalogue", json=data)
    assert created.status_code == 201
    key = created.json()["id"]
    assert client.get("/food/catalogue/" + key).json()["status"] == "personal"
    client.post("/auth/logout").raise_for_status()
    account(client)
    assert client.get("/food/catalogue/" + key).status_code == 404
    assert client.put("/food/saved/" + key).status_code == 404
    assert client.get("/food/catalogue?scope=saved").json()["items"] == []


def test_catalogue_paginates_and_identifies_ingredient_sources(client):
    account(client)
    first = client.get("/food/catalogue?limit=3").json()
    second = client.get("/food/catalogue", params={"limit": 3, "offset": first["next_offset"]}).json()
    assert len(first["items"]) == len(second["items"]) == 3
    assert {row["id"] for row in first["items"]}.isdisjoint(row["id"] for row in second["items"])
    item = client.get("/food/catalogue/ingredients/oats").json()
    assert item["image"] == "/ingredients/oats.webp"
    assert item["nutrition_url"].startswith("https://fdc.nal.usda.gov/")
    assert item["nutrients"]["protein"] > 0 and item["price"]["source"]
    assert any(row["id"] == OATS for row in item["recipes"])


def test_rewalto_paid_balance_blocks_listings(client, monkeypatch):
    account(client)
    client.put("/food/context", json={"pincode": "560034"}).raise_for_status()
    monkeypatch.setenv("REWALTO_API_KEY", "test-fixture-key")
    seen = []

    def provider(url, **kwargs):
        seen.append(url)
        return httpx.Response(
            200,
            request=httpx.Request("GET", url),
            json={"free": {"remaining": 1000}, "paid": {"available": 1, "held": 0}, "unlimited": False},
        )

    monkeypatch.setattr(httpx, "get", provider)
    for _ in range(2):
        assert client.get("/food/packs?q=oats").status_code == 503
    assert len(seen) == 1 and seen[0].endswith("/credits/balance")


def test_concurrent_reads_coalesce_provider_requests():
    entered, release = Event(), Event()
    count = []

    def fetch():
        count.append(True)
        entered.set()
        assert release.wait(3)
        return ["result"]

    with ThreadPoolExecutor(2) as pool:
        a = pool.submit(discovery.cached, ("fixture",), fetch, 60)
        assert entered.wait(3)
        b = pool.submit(discovery.cached, ("fixture",), fetch, 60)
        release.set()
        assert a.result() == b.result() == ["result"]
    assert len(count) == 1


def test_wikibooks_reference_falls_into_canonical_catalogue(client, monkeypatch):
    account(client)
    monkeypatch.setattr(discovery, "discover", lambda query, kind: [])
    monkeypatch.setattr(
        discovery,
        "get_json",
        lambda *args, **kwargs: {
            "query": {
                "search": [
                    {"title": "Cookbook:Pad Thai", "pageid": 17921},
                    {"title": "Cookbook:Cuisine of Thailand", "pageid": 501},
                ]
            },
        },
    )
    response = client.get("/food/catalogue?scope=external&q=pad%20thai").raise_for_status().json()
    assert len(response["items"]) == 1
    item = response["items"][0]
    assert item["id"] == "wikibooks--17921"
    assert item["source_url"] == "https://en.wikibooks.org/?curid=17921"
    assert item["ingredients"] == [] and item["nutrition"] is None
    assert client.put("/food/saved/" + item["id"]).status_code == 200


def test_expiring_pantry_notice_stays_account_scoped(client):
    account(client)
    client.put("/food/context", json={"quiet_start": "00:00", "quiet_end": "00:00"}).raise_for_status()
    client.put(
        "/food/pantry/oats", json={"grams": 150, "expires_on": (today() + timedelta(days=1)).isoformat()}
    ).raise_for_status()
    notices = client.post("/food/notices/refresh").raise_for_status().json()["notices"]
    assert any(
        row["path"] == "/pantry" and row["title"] == "1 pantry ingredient expires within 2 days."
        for row in notices
    )
    client.post("/auth/logout").raise_for_status()
    account(client)
    assert not any(item["path"] == "/pantry" for item in client.get("/food/notices").json())


def test_paneer_respects_milk_exclusion(client):
    account(client, equipment=["stove"], exclusions=["milk"])
    item = client.get("/food/catalogue/ingredients/paneer").raise_for_status().json()
    assert item["allergens"] == ["dairy"]
    outcome = (
        client.post("/food/decide", json={"message": "Paneer bhurji under ₹100 and 20 minutes"})
        .raise_for_status()
        .json()
    )
    assert outcome["choices"][0]["recommended"] is None
    assert (
        "Ingredient or allergen details conflict with your profile"
        in (outcome["choices"][0]["comparison"]["options"][0]["reasons"])
    )
