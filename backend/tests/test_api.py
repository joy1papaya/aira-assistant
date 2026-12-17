"""API tests: health, auth token check, test chat round trip, safe logs."""

from __future__ import annotations

from conftest import TEST_TOKEN


def test_health_ok(client, auth_headers):
    response = client.get("/health", headers=auth_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["app"] == "Aira"
    assert body["version"] == "0.1.0"
    assert body["time"]


def test_health_no_token_rejected(client):
    response = client.get("/health")
    assert response.status_code == 401


def test_health_wrong_token_rejected(client):
    response = client.get("/health", headers={"X-Aira-Token": "wrong-token"})
    assert response.status_code == 401


def test_chat_round_trip(client, auth_headers):
    response = client.post(
        "/api/chat/message",
        json={"message": "hello Aira"},
        headers=auth_headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["reply"] == "Aira backend received: hello Aira"
    assert body["app"] == "Aira"


def test_chat_ping(client, auth_headers):
    response = client.post(
        "/api/chat/message",
        json={"message": "ping"},
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["reply"] == "Aira backend received: ping"


def test_chat_wrong_token_rejected(client):
    response = client.post(
        "/api/chat/message",
        json={"message": "ping"},
        headers={"X-Aira-Token": "wrong-token"},
    )
    assert response.status_code == 401


def test_chat_blank_message_rejected(client, auth_headers):
    response = client.post(
        "/api/chat/message",
        json={"message": "   "},
        headers=auth_headers,
    )
    assert response.status_code == 422


def test_chat_too_long_message_rejected(client, auth_headers):
    response = client.post(
        "/api/chat/message",
        json={"message": "x" * 4001},
        headers=auth_headers,
    )
    assert response.status_code == 422


def test_log_file_has_no_token(app, client, auth_headers):
    client.get("/health", headers=auth_headers)
    client.post("/api/chat/message", json={"message": "hi"}, headers=auth_headers)
    log_file = app.state.data_dir / "logs" / "backend.log"
    content = log_file.read_text(encoding="utf-8")
    assert TEST_TOKEN not in content
    assert "Test chat message handled" in content


def test_settings_file_created(app):
    settings_file = app.state.data_dir / "settings.json"
    assert settings_file.exists()
