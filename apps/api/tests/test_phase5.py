from io import BytesIO
from uuid import uuid4

from PIL import Image
from test_cravo import account, budget

from cravo import discovery, grocery_vision
from cravo.config import today

IMPORT = "/food/inventory"
RECEIPT = f"""BLINKIT
Order ID: KITCHEN5
{today().isoformat()}
Plain oats 500 g  95.00
Bananas 2 x 150 g  40.00
Tata salt 100 g  10.00
Laundry detergent 1 kg  160.00
Amount paid  325.00
Delivery fee  20.00
"""


def preview(client, text=RECEIPT, image="a" * 64):
    result = client.post(
        IMPORT + "/preview", json={"method": "order", "pages": [text], "images": [image]}
    )
    result.raise_for_status()
    return result.json()


def approved(result, **kwargs):
    fields = {"name", "classification", "included", "ingredient_id", "quantity", "unit", "amount"}
    return dict(
        method="order",
        request_key=str(uuid4()),
        retailer=result["retailer"],
        order_id=result["order_id"],
        purchased_on=result["purchased_on"],
        confirmed_purchase=True,
        items=[{k: v for k, v in row.items() if k in fields} for row in result["items"]],
        **kwargs,
    )


def test_receipt_atomic_idempotent_and_pantry_meal(client):
    account(client, equipment=["kettle"])
    budget(client)
    draft = preview(client)
    assert draft["retailer"] == "Blinkit" and draft["totals"]["amount paid"] == 32500
    items = draft["items"]
    assert [(item["name"], item["quantity"], item["classification"]) for item in items] == [
        ("Plain oats", 500, "food"),
        ("Bananas", 300, "food"),
        ("Tata salt", 100, "food"),
        ("Laundry detergent", 1000, "nonfood"),
    ]
    body = approved(draft, images=["a" * 64], record_expense=True, expense_amount=14500)
    body["items"][0]["quantity"] = 450
    assert client.post(IMPORT + "/confirm", json={**body, "expense_amount": 32500}).status_code == 422
    assert client.get(IMPORT).json() == [] and client.get("/expenses").json() == []
    created = client.post(IMPORT + "/confirm", json=body).raise_for_status().json()
    assert created["stock_count"] == 3 and created["food_total"] == 14500
    replayed = client.post(IMPORT + "/confirm", json=body).raise_for_status().json()
    assert replayed == created
    assert (
        client.post(
            IMPORT + "/confirm", json={**body, "request_key": str(uuid4()), "images": ["b" * 64]}
        ).status_code
        == 409
    )
    assert preview(client)["existing_import"]
    assert sum(row["amount"] for row in client.get("/expenses").json()) == 14500
    raw = (
        client.post("/food/decide", json={"message": "What can I cook without spending anything?"})
        .raise_for_status()
        .json()
    )
    assert raw["cap"] == 0
    assert any(row["recommended"] and row["recommended"]["checkout"] == 0 for row in raw["choices"])
    log = (
        client.post(
            "/logs",
            json={
                "recipe_id": "banana-kettle-oats",
                "servings": 1,
                "use_pantry": True,
                "request_key": str(uuid4()),
            },
        )
        .raise_for_status()
        .json()
    )
    assert (
        next(row["quantity"] for row in client.get(IMPORT).json() if row["ingredient_id"] == "oats")
        == 390
    )
    restore = f"{IMPORT}/meals/{log['id']}/restore"
    assert client.post(restore).raise_for_status().json()["restored"] > 0
    assert client.post(restore).raise_for_status().json()["restored"] == 0
    assert sum(row["amount"] for row in client.get("/expenses").json()) == 14500
    client.post("/auth/logout").raise_for_status()
    account(client)
    assert client.get(IMPORT + "/imports").json() == [] and not preview(client)["existing_import"]
    assert client.post(restore).status_code == 404


def test_unconfirmed_cart_and_distinct_purchases(client):
    account(client)
    budget(client)
    cart = preview(client, "Your cart\n" + RECEIPT)
    assert cart["unconfirmed_status"] and not any(row["included"] for row in cart["items"])
    draft = preview(client)
    body = approved(draft, record_expense=True, expense_amount=14000, update_pantry=False)
    assert (
        client.post(IMPORT + "/confirm", json={**body, "confirmed_purchase": False}).status_code == 422
    )
    one = client.post(IMPORT + "/confirm", json=body).raise_for_status().json()
    second = {**body, "request_key": str(uuid4()), "order_id": "KITCHEN6"}
    assert client.post(IMPORT + "/confirm", json=second).status_code == 409
    repeat = (
        client.post(IMPORT + "/confirm", json={**second, "separate_payment": True})
        .raise_for_status()
        .json()
    )
    assert one["expense_id"] != repeat["expense_id"] and client.get(IMPORT).json() == []


def test_barcode_and_regional_manual_graph(client, monkeypatch):
    account(client)
    tamil = client.get("/food/graph/search?q=atta").raise_for_status().json()
    assert tamil["ingredients"][0]["name"] == "Whole-wheat flour (atta)"
    assert (
        client.get("/food/graph/search?q=तमाटर").raise_for_status().json()["ingredients"][0]["id"]
        == "tomato"
    )
    item = {
        "code": "3017620422003",
        "product_name": "Hazelnut cocoa spread",
        "brands": "Nutella",
        "quantity": "400 g",
        "allergens_tags": ["en:nuts"],
        "nutriments": {"proteins_100g": 6.3},
        "image_front_url": "https://images.openfoodfacts.org/images/products/example.jpg",
    }
    monkeypatch.setattr(
        discovery,
        "get_json",
        lambda url, *_args, **_kwargs: {"product": item} if item["code"] in url else {},
    )
    code = client.get("/food/graph/barcode/" + item["code"]).raise_for_status().json()
    assert code["pack"] == "400 g" and code["quantity"] == 400 and code["ingredient_id"] is None
    assert code["image"] and not code["allergens_verified"]
    assert client.get("/food/graph/barcode/00000000").status_code == 404
    assert client.get("/food/graph/barcode/3017620422004").status_code == 422


def test_photo_review_and_plan_cumulative_stock(client, monkeypatch):
    account(client, equipment=["kettle"])
    for key, grams in (("oats", 120), ("banana", 210), ("salt", 8)):
        client.put("/food/pantry/" + key, json={"grams": grams}).raise_for_status()
    raw = BytesIO()
    Image.new("RGB", (90, 100), "red").save(raw, format="JPEG")
    monkeypatch.setattr(
        grocery_vision,
        "identify_photo",
        lambda image: [grocery_vision.VisionItem(name="Tomato", pack=None)],
    )
    photo = client.post(
        IMPORT + "/photo", content=raw.getvalue(), headers={"content-type": "image/jpeg"}
    ).raise_for_status()
    row = photo.json()["items"][0]
    assert row["ingredient_id"] == "tomato" and row["quantity"] is None and row["confidence"] == "review"
    assert (
        client.post(
            IMPORT + "/photo", content=b"garbage", headers={"content-type": "image/jpeg"}
        ).status_code
        == 422
    )
    assert client.get(IMPORT).json() == []
    params = {"start": today().isoformat(), "days": 3, "mode": "pantry"}
    draft = client.post("/food/planning/preview", json=params).raise_for_status().json()
    assert len(draft["meals"]) == 2 and len(draft["skipped"]) == 1 and draft["loose_estimate"] == 0
    entries = [{"day": row["day"], "recipe_id": row["recipe_id"]} for row in draft["meals"]]
    client.post("/food/planning/confirm", json={**params, "accepted": entries}).raise_for_status()
    first = entries[0]["day"]
    client.put(f"/food/planning/{first}/dinner/lock", json={"locked": True}).raise_for_status()
    assert client.delete(f"/food/plan/{first}/dinner").status_code == 409
    assert client.get("/expenses").json() == []


def test_dadi_links_scanner_and_zero_spend(client):
    account(client)
    answer = (
        client.post("/assistant", json={"message": "Scan this grocery bill"}).raise_for_status().json()
    )
    assert answer["actions"][0]["path"] == "/pantry/import"
    assert answer["actions"][0]["query"]["method"] == "receipt"
    assert client.get(IMPORT).json() == []
    answer = (
        client.post("/assistant", json={"message": "What can I make for free today?"})
        .raise_for_status()
        .json()
    )
    assert "couldn’t verify" in answer["message"]
    assert answer["actions"][0]["path"] == "/today"
