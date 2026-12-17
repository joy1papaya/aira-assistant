"""WebSocket tests: auth, envelope validation, ordered replies, error handling."""

from __future__ import annotations

import time
import uuid

import pytest
from starlette.websockets import WebSocketDisconnect

from app.protocol import (
    MAX_ENVELOPE_BYTES,
    dumps,
    is_valid_id,
    is_valid_timestamp,
    utc_now_iso,
)
from app.services import ws_handler
from conftest import TEST_TOKEN


def make_request(method: str, params: dict | None = None, msg_id: str | None = None) -> dict:
    return {
        "type": "request",
        "id": msg_id or str(uuid.uuid4()),
        "ts": utc_now_iso(),
        "payload": {"method": method, "params": params or {}},
    }


def chat_request(text: object, msg_id: str | None = None) -> dict:
    return make_request("chat.send", {"message": text}, msg_id)


def clear_request(msg_id: str | None = None) -> dict:
    return make_request("chat.clear", {}, msg_id)


def open_socket(client, headers=None):
    return client.websocket_connect("/ws", headers=headers or {"X-Aira-Token": TEST_TOKEN})


def assert_valid_envelope(envelope: dict) -> None:
    assert set(envelope.keys()) == {"type", "id", "ts", "payload"}
    assert is_valid_id(envelope["id"])
    assert is_valid_timestamp(envelope["ts"])
    assert isinstance(envelope["payload"], dict)


# --- Auth -----------------------------------------------------------------


def test_ws_valid_token_accepted_and_hello_sent(client):
    with open_socket(client) as ws:
        hello = ws.receive_json()
    assert_valid_envelope(hello)
    assert hello["type"] == "event"
    assert hello["payload"]["name"] == "server.hello"
    assert hello["payload"]["data"]["app"] == "Aira"
    assert hello["payload"]["data"]["version"] == "0.3.0"
    assert hello["payload"]["data"]["connectionId"]


def test_ws_missing_token_rejected(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()


def test_ws_wrong_token_rejected(client):
    with pytest.raises(WebSocketDisconnect):
        with open_socket(client, {"X-Aira-Token": "wrong-token"}) as ws:
            ws.receive_json()


# --- Normal traffic -------------------------------------------------------


def test_ws_ping_round_trip(client):
    with open_socket(client) as ws:
        ws.receive_json()  # hello
        request = make_request("system.ping")
        ws.send_text(dumps(request))
        reply = ws.receive_json()
    assert_valid_envelope(reply)
    assert reply["type"] == "response"
    assert reply["id"] == request["id"]
    assert reply["payload"]["method"] == "system.ping"
    assert reply["payload"]["result"]["pong"] is True
    assert reply["payload"]["result"]["app"] == "Aira"


def test_ws_twenty_messages_in_order_with_matching_ids(client):
    sent_ids = []
    with open_socket(client) as ws:
        ws.receive_json()  # hello
        for index in range(20):
            request_id = f"req-{index:02d}-{uuid.uuid4().hex[:8]}"
            sent_ids.append(request_id)
            ws.send_text(dumps(chat_request(f"message {index}", request_id)))
        replies = [ws.receive_json() for _ in range(20)]

    assert len({reply["id"] for reply in replies}) == 20
    for index, reply in enumerate(replies):
        assert_valid_envelope(reply)
        assert reply["type"] == "response"
        assert reply["id"] == sent_ids[index]
        assert reply["payload"]["method"] == "chat.send"
        assert reply["payload"]["result"]["reply"] == f"Aira backend received: message {index}"
        assert reply["payload"]["result"]["time"]


def test_ws_strips_chat_text_like_http(client):
    with open_socket(client) as ws:
        ws.receive_json()
        ws.send_text(dumps(chat_request("  hello Aira  ")))
        reply = ws.receive_json()
    assert reply["payload"]["result"]["reply"] == "Aira backend received: hello Aira"


# --- Validation errors ----------------------------------------------------


def test_ws_invalid_json_rejected_and_connection_stays_open(client):
    with open_socket(client) as ws:
        ws.receive_json()
        ws.send_text("{not json")
        error = ws.receive_json()
        assert_valid_envelope(error)
        assert error["type"] == "error"
        assert error["payload"]["code"] == "INVALID_JSON"

        request = chat_request("still alive")
        ws.send_text(dumps(request))
        reply = ws.receive_json()
    assert reply["type"] == "response"
    assert reply["id"] == request["id"]


def test_ws_unknown_type_rejected_with_same_id(client):
    with open_socket(client) as ws:
        ws.receive_json()
        envelope = make_request("system.ping", msg_id="unknown-type-id")
        envelope["type"] = "bogus"
        ws.send_text(dumps(envelope))
        error = ws.receive_json()
    assert error["type"] == "error"
    assert error["id"] == "unknown-type-id"
    assert error["payload"]["code"] == "UNKNOWN_TYPE"


def test_ws_client_cannot_send_response_or_event(client):
    with open_socket(client) as ws:
        ws.receive_json()
        for msg_type in ("response", "error", "event"):
            envelope = make_request("system.ping", msg_id=f"wrong-kind-{msg_type}")
            envelope["type"] = msg_type
            ws.send_text(dumps(envelope))
            error = ws.receive_json()
            assert error["type"] == "error"
            assert error["id"] == f"wrong-kind-{msg_type}"
            assert error["payload"]["code"] == "UNSUPPORTED_TYPE"


def test_ws_missing_fields_rejected_with_same_id(client):
    with open_socket(client) as ws:
        ws.receive_json()
        ws.send_text(dumps({"type": "request", "id": "missing-fields-id"}))
        error = ws.receive_json()
    assert error["type"] == "error"
    assert error["id"] == "missing-fields-id"
    assert error["payload"]["code"] == "INVALID_ENVELOPE"
    assert "Missing field" in error["payload"]["message"]


def test_ws_wrong_field_types_rejected(client):
    with open_socket(client) as ws:
        ws.receive_json()

        wrong_payload = make_request("system.ping", msg_id="bad-payload-id")
        wrong_payload["payload"] = ["not", "an", "object"]
        ws.send_text(dumps(wrong_payload))
        error = ws.receive_json()
        assert error["id"] == "bad-payload-id"
        assert error["payload"]["code"] == "INVALID_ENVELOPE"

        wrong_ts = make_request("system.ping", msg_id="bad-ts-id")
        wrong_ts["ts"] = "yesterday"
        ws.send_text(dumps(wrong_ts))
        error = ws.receive_json()
        assert error["id"] == "bad-ts-id"
        assert error["payload"]["code"] == "INVALID_ENVELOPE"

        not_utc = make_request("system.ping", msg_id="not-utc-id")
        not_utc["ts"] = "2026-12-17T09:00:00+05:00"
        ws.send_text(dumps(not_utc))
        error = ws.receive_json()
        assert error["id"] == "not-utc-id"
        assert error["payload"]["code"] == "INVALID_ENVELOPE"

        bad_id = make_request("system.ping", msg_id="bad id!")
        ws.send_text(dumps(bad_id))
        error = ws.receive_json()
        assert error["payload"]["code"] == "INVALID_ENVELOPE"

        ws.send_text(dumps({"type": "request", "id": "x1", "ts": utc_now_iso(), "payload": []}))
        error = ws.receive_json()
        assert error["payload"]["code"] == "INVALID_ENVELOPE"


def test_ws_missing_and_unknown_method_rejected(client):
    with open_socket(client) as ws:
        ws.receive_json()

        no_method = make_request("system.ping", msg_id="no-method-id")
        no_method["payload"] = {"params": {}}
        ws.send_text(dumps(no_method))
        error = ws.receive_json()
        assert error["id"] == "no-method-id"
        assert error["payload"]["code"] == "INVALID_PAYLOAD"

        unknown = make_request("chat.delete", msg_id="unknown-method-id")
        ws.send_text(dumps(unknown))
        error = ws.receive_json()
        assert error["id"] == "unknown-method-id"
        assert error["payload"]["code"] == "UNKNOWN_METHOD"

        bad_params = make_request("chat.send", msg_id="bad-params-id")
        bad_params["payload"]["params"] = "hello"
        ws.send_text(dumps(bad_params))
        error = ws.receive_json()
        assert error["id"] == "bad-params-id"
        assert error["payload"]["code"] == "INVALID_PAYLOAD"


def test_ws_blank_and_wrong_type_message_rejected(client):
    with open_socket(client) as ws:
        ws.receive_json()

        ws.send_text(dumps(chat_request("   ", "blank-id")))
        error = ws.receive_json()
        assert error["id"] == "blank-id"
        assert error["payload"]["code"] == "INVALID_PAYLOAD"
        assert "blank" in error["payload"]["message"]

        ws.send_text(dumps(chat_request(123, "wrong-type-id")))
        error = ws.receive_json()
        assert error["id"] == "wrong-type-id"
        assert error["payload"]["code"] == "INVALID_PAYLOAD"

        ws.send_text(dumps(make_request("chat.send", {}, "no-message-id")))
        error = ws.receive_json()
        assert error["id"] == "no-message-id"
        assert error["payload"]["code"] == "INVALID_PAYLOAD"


def test_ws_message_over_length_limit_rejected(client):
    with open_socket(client) as ws:
        ws.receive_json()
        ws.send_text(dumps(chat_request("x" * 4001, "too-long-id")))
        error = ws.receive_json()
    assert error["id"] == "too-long-id"
    assert error["payload"]["code"] == "INVALID_PAYLOAD"
    assert "4000" in error["payload"]["message"]


def test_ws_limit_message_exactly_4000_accepted(client):
    with open_socket(client) as ws:
        ws.receive_json()
        request = chat_request("x" * 4000)
        ws.send_text(dumps(request))
        reply = ws.receive_json()
    assert reply["type"] == "response"
    assert reply["id"] == request["id"]


def test_ws_oversized_frame_rejected(client):
    with open_socket(client) as ws:
        ws.receive_json()
        big = chat_request("x" * (MAX_ENVELOPE_BYTES + 100))
        ws.send_text(dumps(big))
        error = ws.receive_json()
        assert error["type"] == "error"
        assert error["payload"]["code"] == "MESSAGE_TOO_LARGE"

        request = chat_request("small again")
        ws.send_text(dumps(request))
        reply = ws.receive_json()
    assert reply["type"] == "response"


# --- Graceful errors and connection tracking ------------------------------


def test_ws_handler_exception_returns_error_and_server_survives(client, app, monkeypatch):
    def explode(*_args, **_kwargs):
        raise RuntimeError("boom")

    monkeypatch.setattr(ws_handler, "build_test_reply", explode)
    with open_socket(client) as ws:
        ws.receive_json()
        request = chat_request("trigger failure", "explode-id")
        ws.send_text(dumps(request))
        error = ws.receive_json()
        assert error["type"] == "error"
        assert error["id"] == "explode-id"
        assert error["payload"]["code"] == "INTERNAL_ERROR"
        assert error["payload"]["message"] == "Internal backend error"

        monkeypatch.undo()
        second = chat_request("after failure")
        ws.send_text(dumps(second))
        reply = ws.receive_json()
    assert reply["type"] == "response"
    assert reply["id"] == second["id"]

    log_text = (app.state.data_dir / "logs" / "backend.log").read_text(encoding="utf-8")
    assert "Unhandled backend error" in log_text
    assert TEST_TOKEN not in log_text


def test_ws_backend_notices_client_gone(app, client):
    with open_socket(client) as ws:
        ws.receive_json()
        assert len(app.state.active_connections) == 1
    deadline = time.time() + 2
    while app.state.active_connections and time.time() < deadline:
        time.sleep(0.02)
    assert len(app.state.active_connections) == 0
    log_text = (app.state.data_dir / "logs" / "backend.log").read_text(encoding="utf-8")
    assert "WebSocket client connected (1 active)" in log_text
    assert "WebSocket client disconnected (0 active)" in log_text


# --- Chat session and chat.clear -----------------------------------------


def test_ws_chat_send_stores_messages_in_session(app, client):
    with open_socket(client) as ws:
        ws.receive_json()  # hello
        first = chat_request("first message", "session-id-1")
        ws.send_text(dumps(first))
        ws.receive_json()
        second = chat_request("second message", "session-id-2")
        ws.send_text(dumps(second))
        ws.receive_json()

    messages = app.state.chat_session.messages
    assert [entry["role"] for entry in messages] == ["user", "assistant", "user", "assistant"]
    assert [entry["text"] for entry in messages] == [
        "first message",
        "Aira backend received: first message",
        "second message",
        "Aira backend received: second message",
    ]
    assert messages[0]["requestId"] == "session-id-1"
    assert messages[3]["requestId"] == "session-id-2"
    assert messages[0]["time"]


def test_ws_chat_clear_empties_session_and_returns_count(app, client):
    with open_socket(client) as ws:
        ws.receive_json()
        for index in range(2):
            ws.send_text(dumps(chat_request(f"message {index}")))
            ws.receive_json()
        assert len(app.state.chat_session) == 4

        request = clear_request("clear-id-1")
        ws.send_text(dumps(request))
        reply = ws.receive_json()
        assert_valid_envelope(reply)
        assert reply["type"] == "response"
        assert reply["id"] == "clear-id-1"
        assert reply["payload"]["method"] == "chat.clear"
        result = reply["payload"]["result"]
        assert result["cleared"] == 4
        assert result["app"] == "Aira"
        assert is_valid_timestamp(result["time"])
        assert len(app.state.chat_session) == 0

        # The connection stays usable after a clear.
        after = chat_request("after clear")
        ws.send_text(dumps(after))
        reply = ws.receive_json()
        assert reply["type"] == "response"
        assert reply["id"] == after["id"]
        assert reply["payload"]["result"]["reply"] == "Aira backend received: after clear"
        assert len(app.state.chat_session) == 2


def test_ws_chat_clear_when_empty_returns_zero(app, client):
    with open_socket(client) as ws:
        ws.receive_json()
        request = clear_request()
        ws.send_text(dumps(request))
        reply = ws.receive_json()
    assert reply["type"] == "response"
    assert reply["id"] == request["id"]
    assert reply["payload"]["result"]["cleared"] == 0
    assert len(app.state.chat_session) == 0


def test_ws_chat_clear_internal_error_returns_error_and_connection_survives(
    app, client, monkeypatch
):
    def explode(*_args, **_kwargs):
        raise RuntimeError("session clear failed")

    monkeypatch.setattr(app.state.chat_session, "clear", explode)
    with open_socket(client) as ws:
        ws.receive_json()
        request = clear_request("clear-error-id")
        ws.send_text(dumps(request))
        error = ws.receive_json()
        assert error["type"] == "error"
        assert error["id"] == "clear-error-id"
        assert error["payload"]["code"] == "INTERNAL_ERROR"
        assert error["payload"]["message"] == "Internal backend error"

        monkeypatch.undo()
        second = clear_request()
        ws.send_text(dumps(second))
        reply = ws.receive_json()
    assert reply["type"] == "response"
    assert reply["id"] == second["id"]

    log_text = (app.state.data_dir / "logs" / "backend.log").read_text(encoding="utf-8")
    assert "Unhandled backend error" in log_text
    assert TEST_TOKEN not in log_text


def test_ws_chat_clear_ignores_extra_params_like_ping(app, client):
    with open_socket(client) as ws:
        ws.receive_json()
        request = make_request("chat.clear", {"unexpected": "value"}, "clear-params-id")
        ws.send_text(dumps(request))
        reply = ws.receive_json()
    assert reply["type"] == "response"
    assert reply["id"] == "clear-params-id"
    assert reply["payload"]["result"]["cleared"] == 0


def test_ws_rejected_token_is_logged_without_token(app, client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws", headers={"X-Aira-Token": "secret-wrong-token"}) as ws:
            ws.receive_json()
    log_text = (app.state.data_dir / "logs" / "backend.log").read_text(encoding="utf-8")
    assert "WebSocket connection rejected" in log_text
    assert "secret-wrong-token" not in log_text
    assert TEST_TOKEN not in log_text
