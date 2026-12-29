from test_cravo import account


def test_masala_chaas_has_exact_local_credited_photo(client):
    account(client)
    response = client.get("/food/catalogue/masala-chaas").raise_for_status().json()
    assert response["name"] == "Masala chaas"
    assert response["image"] == "/food/masala-chaas.webp"
    assert response["image_credit"]["author"] == "Nithyasrm"
    assert response["image_credit"]["license"] == "CC BY-SA 4.0"
    assert (
        response["image_credit"]["source"] == "https://commons.wikimedia.org/wiki/File:Masala_chaas.JPG"
    )
