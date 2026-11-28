from uuid import uuid4


def test_api_prefix_routes_match_vercel_service_rewrites(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}

    body = {"email": f"vercel-{uuid4().hex[:12]}@example.com", "password": "correct horse battery"}
    created = client.post("/api/auth/register", json=body)
    assert created.status_code == 201

    me = client.get("/api/me")
    assert me.status_code == 200
    assert me.json()["email"] == body["email"]

    docs = client.get("/api/docs")
    assert docs.status_code == 200
    assert "/api/openapi.json" in docs.text

