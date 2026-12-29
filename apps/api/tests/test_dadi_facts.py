from test_cravo import account, budget
from test_phase3 import OATS, pantry

from cravo import ai


def test_dadi_answers_varied_grounded_questions_without_model_or_writes(client, monkeypatch):
    account(client)
    budget(client)
    pantry(client, oats=250)

    def no_model(*args):
        raise AssertionError("Direct factual answers must not invoke a model.")

    monkeypatch.setattr(ai, "approved_choices", no_model)

    def ask(message):
        return client.post("/assistant", json={"message": message}).raise_for_status().json()

    reply = ask("How many calories are in Banana kettle oats?")
    assert "Banana kettle oats" in reply["message"] and "kcal" in reply["message"]
    assert reply["actions"][0]["query"]["recipe"] == OATS
    assert "estimate" in reply["message"]
    reply = ask("How do I make Banana kettle oats?")
    assert "minutes" in reply["message"] and "1." in reply["message"]
    assert reply["actions"][0]["query"]["recipe"] == OATS
    reply = ask("Do I have oats?")
    assert "250 g" in reply["message"] and reply["actions"][0]["path"] == "/pantry"
    reply = ask("How much money do I have left?")
    assert "₹3000" in reply["message"] and reply["actions"][0]["path"] == "/budget"
    reply = ask("What is my protein intake today?")
    assert "haven't logged" in reply["message"]
    reply = ask("How many calories should I eat daily?")
    assert "does not prescribe" in reply["message"]
    assert client.get("/expenses").json() == []
    assert len(client.get("/assistant/history").json()) == 6


def test_dadi_clarifies_unknown_or_ambiguous_food_instead_of_inventing(client):
    account(client)
    for message in (
        "How many calories are in mystery mooncake?",
        "How much protein is in oats and paneer?",
    ):
        reply = client.post("/assistant", json={"message": message}).raise_for_status().json()
        assert "Which ingredient or recipe" in reply["message"]
        assert reply["result"] is None
