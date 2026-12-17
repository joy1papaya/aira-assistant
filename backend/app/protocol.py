"""Wire protocol for the backend WebSocket. Every message uses one JSON envelope.

Envelope: {"type": "request" | "response" | "error" | "event", "id": str,
           "ts": ISO 8601 UTC timestamp, "payload": {...}}

- request  payload: {"method": "system.ping" | "chat.send" | "chat.clear", "params": {...}}
- response payload: {"method": <same as request>, "result": {...}}
- error    payload: {"code": str, "message": str}
- event    payload: {"name": str, "data": {...}}

The full description is in docs/COMMUNICATION.md.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from typing import Any

PROTOCOL_VERSION = 1

TYPE_REQUEST = "request"
TYPE_RESPONSE = "response"
TYPE_ERROR = "error"
TYPE_EVENT = "event"
ENVELOPE_TYPES = (TYPE_REQUEST, TYPE_RESPONSE, TYPE_ERROR, TYPE_EVENT)

METHOD_PING = "system.ping"
METHOD_CHAT_SEND = "chat.send"
METHOD_CHAT_CLEAR = "chat.clear"
REQUEST_METHODS = (METHOD_PING, METHOD_CHAT_SEND, METHOD_CHAT_CLEAR)

EVENT_HELLO = "server.hello"

MAX_ID_LENGTH = 64
# Largest accepted WebSocket text frame (the chat message limit is 4000 characters).
MAX_ENVELOPE_BYTES = 16 * 1024

# Error codes
ERR_INVALID_JSON = "INVALID_JSON"
ERR_INVALID_ENVELOPE = "INVALID_ENVELOPE"
ERR_UNKNOWN_TYPE = "UNKNOWN_TYPE"
ERR_UNSUPPORTED_TYPE = "UNSUPPORTED_TYPE"
ERR_UNKNOWN_METHOD = "UNKNOWN_METHOD"
ERR_INVALID_PAYLOAD = "INVALID_PAYLOAD"
ERR_MESSAGE_TOO_LARGE = "MESSAGE_TOO_LARGE"
ERR_INTERNAL_ERROR = "INTERNAL_ERROR"

_ID_PATTERN = re.compile(r"^[A-Za-z0-9-]{1,%d}$" % MAX_ID_LENGTH)


class ProtocolError(Exception):
    """A validation or dispatch error that is sent back as an error envelope."""

    def __init__(self, code: str, message: str, request_id: str | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.request_id = request_id


def utc_now_iso() -> str:
    """Current time as ISO 8601 UTC, for example 2026-12-17T09:15:00.123Z."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def new_id() -> str:
    return str(uuid.uuid4())


def is_valid_id(value: object) -> bool:
    return isinstance(value, str) and bool(_ID_PATTERN.fullmatch(value))


def is_valid_timestamp(value: object) -> bool:
    if not isinstance(value, str) or not value:
        return False
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    return parsed.tzinfo is not None and parsed.utcoffset() == timezone.utc.utcoffset(None)


def make_envelope(
    msg_type: str,
    msg_id: str,
    payload: dict[str, Any],
    ts: str | None = None,
) -> dict[str, Any]:
    return {
        "type": msg_type,
        "id": msg_id,
        "ts": ts or utc_now_iso(),
        "payload": payload,
    }


def make_response(request_id: str, method: str, result: dict[str, Any]) -> dict[str, Any]:
    return make_envelope(TYPE_RESPONSE, request_id, {"method": method, "result": result})


def make_error(code: str, message: str, request_id: str | None = None) -> dict[str, Any]:
    return make_envelope(TYPE_ERROR, request_id or new_id(), {"code": code, "message": message})


def make_event(name: str, data: dict[str, Any]) -> dict[str, Any]:
    return make_envelope(TYPE_EVENT, new_id(), {"name": name, "data": data})


def dumps(envelope: dict[str, Any]) -> str:
    return json.dumps(envelope, ensure_ascii=False, separators=(",", ":"))


def parse_envelope(raw_text: str) -> dict[str, Any]:
    """Parse and validate a client request envelope. Raise ProtocolError on failure."""
    if not isinstance(raw_text, str):
        raise ProtocolError(ERR_INVALID_ENVELOPE, "Only text messages are accepted")
    if len(raw_text.encode("utf-8")) > MAX_ENVELOPE_BYTES:
        raise ProtocolError(
            ERR_MESSAGE_TOO_LARGE,
            f"Message is too large (max {MAX_ENVELOPE_BYTES} bytes)",
        )
    try:
        data = json.loads(raw_text)
    except ValueError:
        raise ProtocolError(ERR_INVALID_JSON, "Message is not valid JSON") from None

    if not isinstance(data, dict):
        raise ProtocolError(ERR_INVALID_ENVELOPE, "Message must be a JSON object")

    raw_id = data.get("id")
    request_id = raw_id if is_valid_id(raw_id) else None

    missing = [key for key in ("type", "id", "ts", "payload") if key not in data]
    if missing:
        raise ProtocolError(
            ERR_INVALID_ENVELOPE,
            "Missing field(s): " + ", ".join(missing),
            request_id,
        )

    msg_type = data["type"]
    if not isinstance(msg_type, str):
        raise ProtocolError(ERR_INVALID_ENVELOPE, "type must be a string", request_id)
    if msg_type not in ENVELOPE_TYPES:
        raise ProtocolError(ERR_UNKNOWN_TYPE, f"Unknown message type: {msg_type[:40]}", request_id)

    if request_id is None:
        raise ProtocolError(
            ERR_INVALID_ENVELOPE,
            f"id must be 1 to {MAX_ID_LENGTH} letters, digits or hyphens",
        )
    if not is_valid_timestamp(data["ts"]):
        raise ProtocolError(ERR_INVALID_ENVELOPE, "ts must be an ISO 8601 UTC timestamp", request_id)
    if not isinstance(data["payload"], dict):
        raise ProtocolError(ERR_INVALID_ENVELOPE, "payload must be a JSON object", request_id)
    if msg_type != TYPE_REQUEST:
        raise ProtocolError(
            ERR_UNSUPPORTED_TYPE,
            f"Client can only send {TYPE_REQUEST} messages",
            request_id,
        )

    payload = data["payload"]
    method = payload.get("method")
    if not isinstance(method, str) or not method:
        raise ProtocolError(
            ERR_INVALID_PAYLOAD,
            "payload.method must be a non-empty string",
            request_id,
        )
    if len(method) > 64:
        raise ProtocolError(ERR_UNKNOWN_METHOD, "Unknown method", request_id)
    if method not in REQUEST_METHODS:
        raise ProtocolError(ERR_UNKNOWN_METHOD, f"Unknown method: {method}", request_id)
    params = payload.get("params", {})
    if not isinstance(params, dict):
        raise ProtocolError(ERR_INVALID_PAYLOAD, "payload.params must be a JSON object", request_id)

    return {
        "type": msg_type,
        "id": request_id,
        "ts": data["ts"],
        "payload": {"method": method, "params": params},
    }
