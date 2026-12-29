from uuid import uuid4

import httpx
from test_cravo import account, budget
from test_phase3 import OATS, pantry

from cravo import ai


def test_openrouter_refuses_paid_model_and_checks_labels(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("CRAVO_OLLAMA_MODEL", raising=False)
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-only")
    monkeypatch.setenv("CRAVO_OPENROUTER_MODEL", "some/paid-model")
    assert list(ai.providers()) == []
    monkeypatch.setenv("CRAVO_OPENROUTER_MODEL", "openrouter/free")
    monkeypatch.setattr(ai, "cooldown", {})
    calls = []

    def post(url, **kwargs):
        calls.append((url, kwargs["json"]))
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": '{"meal":"checkout"}'}}]},
        )

    monkeypatch.setattr(httpx, "post", post)
    allowed = {"meal": {"checkout": "Within the allowance"}}
    assert ai.approved_choices("Approved meal and label", allowed) == ({"meal": "checkout"}, "openrouter")
    assert calls[0][0] == "https://openrouter.ai/api/v1/chat/completions"
    assert calls[0][1]["model"] == "openrouter/free"
    assert "models" not in calls[0][1]  # never silently try a paid fallback
    assert ai.approved_choices("Approved meal and label", {"meal": {"time": "Approved"}}) == ({}, "template")


def test_duplicate_model_keys_do_not_pass_validation(monkeypatch):
    monkeypatch.setattr(ai, "providers", lambda: [("fixture", "demo", "key")])
    monkeypatch.setattr(ai, "request_choices", lambda *args: '{"meal":"time","meal":"checkout"}')
    assert ai.approved_choices("Public labels", {"meal": {"checkout": "OK", "time": "OK"}}) == (
        {},
        "template",
    )


def test_primary_today_flow_selects_only_verified_reason_without_sending_request(client, monkeypatch):
    account(client, name="Private Test Name")
    budget(client)
    pantry(client, oats=500, banana=500, salt=50)
    captured = []

    def approved(prompt, allowed):
        captured.append((prompt, allowed))
        return {key: "pantry" if "pantry" in labels else "time" for key, labels in allowed.items()}, "gemini"

    monkeypatch.setattr(ai, "approved_choices", approved)
    request = {"message": "Banana kettle oats under ₹100 and 20 minutes"}
    decision = client.post("/food/decide", json=request).raise_for_status().json()
    assert decision["explanation_source"] == "gemini"
    choice = decision["choices"][0]
    assert choice["recommended"]["checkout"] == 0
    assert choice["recommended"]["feasible"]
    assert "pantry" in choice["reason"].lower()
    prompt, _ = captured[0]
    assert request["message"] not in prompt
    assert "Private Test Name" not in prompt
    assert "₹" not in prompt
    assert client.get("/expenses").json() == []
    excluded = client.post(
        "/food/decide", json={"message": "Banana kettle oats under ₹100, without banana"}
    ).raise_for_status().json()
    assert excluded["choices"][0]["recommended"] is None
    assert "reason" not in excluded["choices"][0]
    assert len(captured) == 1


def test_dadi_nutrition_does_not_guess_or_change_logs(client):
    first = account(client)
    text = client.post("/assistant", json={"message": "How many calories today?"}).raise_for_status().json()
    assert "haven't logged" in text["message"]
    assert text["actions"][0]["path"] == "/history"
    client.post("/logs", json={"recipe_id": OATS, "servings": 1, "request_key": str(uuid4())}).raise_for_status()
    reply = client.post("/assistant", json={"message": "How many calories today?"}).raise_for_status().json()
    assert "kcal" in reply["message"] and "protein" in reply["message"]
    assert len(client.get("/history").json()["logs"]) == 1
    assert client.get("/expenses").json() == []
    client.post("/auth/logout").raise_for_status()
    account(client)
    assert first["email"] != client.get("/me").json()["email"]
    reply = client.post("/assistant", json={"message": "How many calories today?"}).raise_for_status().json()
    assert "haven't logged" in reply["message"]
