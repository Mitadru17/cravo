from types import SimpleNamespace

from test_cravo import account

from cravo import discovery, location


def sample(identity, tag, kind, name):
    return {
        "type": "node",
        "id": identity,
        "lat": 12.916,
        "lon": 77.516,
        "tags": {tag: kind, "name": name},
    }


def test_overpass_search_includes_eateries_and_separate_bounded_outputs(monkeypatch):
    captured = {}
    monkeypatch.setattr(discovery, "cached", lambda key, callback, ttl: callback())
    monkeypatch.setattr(discovery, "reserve", lambda *args: None)

    def fetch(url, **kwargs):
        captured.update(kwargs)
        return SimpleNamespace(
            raise_for_status=lambda: None,
            json=lambda: {
                "elements": [
                    sample(1, "shop", "supermarket", "Grocery"),
                    sample(2, "amenity", "restaurant", "Local Mess"),
                    sample(3, "amenity", "fast_food", "Local Snacks"),
                    sample(4, "amenity", "cafe", "Local Cafe"),
                    sample(5, "amenity", "canteen", "College Canteen"),
                    sample(6, "shop", "clothes", "Clothing Store"),
                ]
            },
        )

    monkeypatch.setattr(location.httpx, "get", fetch)
    rows = location.nearby_places(12.916, 77.516, 2500)
    query = captured["params"]["data"]
    for kind in ("restaurant", "fast_food", "cafe", "canteen", "supermarket"):
        assert kind in query
    assert ".groceries out center 100" in query and ".eateries out center 100" in query
    assert captured["timeout"] == 7
    assert [row["group"] for row in rows] == ["groceries"] + ["eateries"] * 4
    assert all(row["url"].startswith(location.OSM) for row in rows)


def test_market_cap_does_not_hide_groceries_in_dense_eatery_area(client, monkeypatch):
    account(client)
    rows = [
        location.normalize_place(sample(i, "amenity", "restaurant", f"Restaurant {i}"))
        for i in range(70)
    ]
    rows.append(location.normalize_place(sample(200, "shop", "supermarket", "Grocery")))
    rows.append(rows[0])
    monkeypatch.setattr(location, "nearby_places", lambda *args: rows)
    result = (
        client.get("/food/location/markets", params={"lat": 12.916, "lon": 77.516, "radius": 2500})
        .raise_for_status()
        .json()
    )
    assert result["counts"] == {"groceries": 1, "eateries": 60}
    assert len(result["places"]) == len({row["id"] for row in result["places"]}) == 61
    assert all(row["distance"] <= 2.5 for row in result["places"])
    assert result["coverage"].startswith("Partial")


def test_reported_unverifiable_homemart_node_is_suppressed_without_name_blacklist(client, monkeypatch):
    old = sample(2587475453, "amenity", "marketplace", "Homemart")
    assert location.normalize_place(old) is None
    separate_store = location.normalize_place(sample(99213, "shop", "supermarket", "Home Mart"))
    assert separate_store is not None
    # Even a previous cached normalized result must not return the reported node.
    stale = {**separate_store, "id": "node/2587475453", "name": "Homemart"}
    monkeypatch.setattr(location, "nearby_places", lambda *_: [stale, separate_store])
    account(client)
    result = (
        client.get("/food/location/markets", params={"lat": 12.916, "lon": 77.516})
        .raise_for_status()
        .json()
    )
    assert [row["id"] for row in result["places"]] == ["node/99213"]
