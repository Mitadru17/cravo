from uuid import uuid4

from test_cravo import account, budget

from cravo.pantry_import import order_pack, order_price

# Synthetic receipt text: no order identifier, address, account name or image.
# Deliberately inconsistent line totals and bill totals exercise manual review.
ORDER = """Zepto
2 items in order
Mosambi Regular ₹128
1 kg (8 - 10 pcs) · 2 units ₹230
Pomegranate ₹249
2 pcs · 3 units ₹510
Bill Summary
Item Total ₹879 ₹417
Rain Fee ₹25 ₹0
Delivery Fee ₹30 ₹0
Total Bill ₹934 ₹417
Order Details
"""

OCR_NOISE = """2 items in order
© Mosambi Regular 2128
bot 1kg (8-10 pes) » 2units 2230
w Pomegranate 2249
2pes * 3 units 2510
Bill Summary
Item Total @ 2879 F417
Rain Fee 225 20
Delivery Fee 230 20
Total Bill 2934 2417
"""


def preview(client, text):
    return client.post(
        "/food/inventory/preview", json={"method": "order", "pages": [text]}
    ).raise_for_status().json()


def test_app_order_groups_pack_count_and_ignores_old_price(client):
    account(client)
    draft = preview(client, ORDER)
    rows = draft["items"]
    assert len(rows) == 2
    assert [(r["name"], r["quantity"], r["unit"], r["amount"]) for r in rows] == [
        ("Mosambi Regular", 2000, "g", 12800),
        ("Pomegranate", 6, "each", 24900),
    ]
    assert all(row["classification"] == "food" for row in rows)
    assert rows[0]["ingredient_id"] is None  # never substitute a different citrus fruit
    assert rows[1]["ingredient_id"] == "fdc-169134"
    assert draft["totals"]["item total"] == draft["totals"]["total bill"] == 41700
    assert draft["totals"]["rain fee"] == draft["totals"]["delivery fee"] == 0
    assert any("does not match" in message for message in draft["warnings"])
    assert client.get("/food/inventory").json() == []
    assert client.get("/expenses").json() == []


def test_ambiguous_ocr_does_not_invent_price_or_write_stock(client):
    account(client)
    draft = preview(client, OCR_NOISE)
    assert [(row["name"], row["quantity"], row["unit"]) for row in draft["items"]] == [
        ("Mosambi Regular", 2000, "g"),
        ("Pomegranate", 6, "each"),
    ]
    assert all(row["amount"] is None for row in draft["items"])
    assert draft["items"][0]["amount_candidates"] == [12800, 212800]
    assert draft["items"][1]["amount_candidates"] == [24900, 224900]
    assert draft["total_candidates"]["total bill"] == [41700, 241700]
    assert "rain fee" not in draft["total_candidates"] and "rain fee" not in draft["totals"]
    assert "delivery fee" not in draft["total_candidates"] and "delivery fee" not in draft["totals"]
    assert client.get("/food/inventory").json() == []


def test_pack_and_money_uncertainty():
    assert order_pack("1 kg (8-10 pcs) · 2 units") == (2000, "g")
    assert order_pack("2 pes * 3units") == (6, "each")
    assert order_pack("1 kg (8-10 pcs) · Zunits") == (None, None)
    assert order_pack("1g (8-10 pcs) · 2 units") == (None, None)
    assert order_price("Milk ₹2128")[0] == 212800
    assert order_price("Milk 2128")[1] == [12800, 212800]
    assert order_price("Milk 3249")[1] == [24900, 324900]


def test_explicit_price_and_qty_edits_can_save_without_inventing_bill_difference(client):
    account(client)
    budget(client)
    draft = preview(client, OCR_NOISE)
    fields = {"name", "classification", "included", "ingredient_id", "quantity", "unit", "amount"}
    reviewed = [{key: value for key, value in row.items() if key in fields} for row in draft["items"]]
    request = {
        "method": "order", "request_key": str(uuid4()), "confirmed_purchase": True,
        "items": reviewed, "record_expense": True, "expense_amount": 37700,
    }
    # The preview has no confirmed item prices; saving cannot pretend otherwise.
    assert client.post("/food/inventory/confirm", json=request).status_code == 422
    assert client.get("/food/inventory").json() == []
    assert client.get("/expenses").json() == []

    # A legitimate correction to the checked receipt is always accepted. The
    # scanned bill total is independent evidence, not silently added to food.
    reviewed[0].update(quantity=2000, unit="g", amount=12800)
    reviewed[1].update(quantity=6, unit="each", amount=24900)
    saved = client.post("/food/inventory/confirm", json=request).raise_for_status().json()
    assert saved["stock_count"] == 2
    assert saved["food_total"] == 37700
    assert sum(row["amount"] for row in client.get("/expenses").json()) == 37700
    stock = {row["name"]: row for row in client.get("/food/inventory").json()}
    assert stock["Mosambi Regular"]["quantity"] == 2000
    assert stock["Pomegranate"]["quantity"] == 6
