"""Handle one incoming WebSocket text message: validate, dispatch, send reply.

Every error is turned into a structured error envelope. No error crashes the server.
"""

from __future__ import annotations

from typing import Any

from fastapi import WebSocket

from ..models import validate_chat_text
from ..protocol import (
    ERR_INTERNAL_ERROR,
    ERR_INVALID_PAYLOAD,
    ERR_UNKNOWN_METHOD,
    METHOD_CHAT_CLEAR,
    METHOD_CHAT_SEND,
    METHOD_PING,
    ProtocolError,
    dumps,
    make_error,
    make_response,
    parse_envelope,
    utc_now_iso,
)
from .chat import build_test_reply


async def process_text(websocket: WebSocket, raw_text: str, state: Any) -> None:
    """Handle one raw text frame and send exactly one response or error envelope."""
    request_id: str | None = None
    try:
        envelope = parse_envelope(raw_text)
        request_id = envelope["id"]
        method = envelope["payload"]["method"]
        params = envelope["payload"]["params"]
        result = await dispatch(method, params, state, request_id)
        await _safe_send(websocket, make_response(request_id, method, result))
    except ProtocolError as error:
        await _safe_send(
            websocket,
            make_error(error.code, error.message, error.request_id or request_id),
        )
    except Exception:
        state.logger.exception("Unhandled backend error while handling a WebSocket message")
        await _safe_send(
            websocket,
            make_error(ERR_INTERNAL_ERROR, "Internal backend error", request_id),
        )


async def dispatch(
    method: str,
    params: dict[str, Any],
    state: Any,
    request_id: str | None = None,
) -> dict[str, Any]:
    """Run one request method and return its result object."""
    config = state.config

    if method == METHOD_PING:
        return {
            "pong": True,
            "app": config.name,
            "version": config.version,
            "time": utc_now_iso(),
        }

    if method == METHOD_CHAT_SEND:
        try:
            text = validate_chat_text(params.get("message"))
        except ValueError as error:
            raise ProtocolError(ERR_INVALID_PAYLOAD, str(error)) from None
        reply = build_test_reply(config.name, text)
        time = utc_now_iso()
        session = state.chat_session
        session.add("user", text, request_id, time)
        session.add("assistant", reply, request_id, time)
        state.logger.info("Test chat message handled over WebSocket (%d chars)", len(text))
        return {
            "reply": reply,
            "app": config.name,
            "time": time,
        }

    if method == METHOD_CHAT_CLEAR:
        cleared = state.chat_session.clear()
        state.logger.info("Chat session cleared (%d messages removed)", cleared)
        return {
            "cleared": cleared,
            "app": config.name,
            "time": utc_now_iso(),
        }

    raise ProtocolError(ERR_UNKNOWN_METHOD, f"Unknown method: {method}")


async def _safe_send(websocket: WebSocket, envelope: dict[str, Any]) -> None:
    try:
        await websocket.send_text(dumps(envelope))
    except Exception:
        # The client is gone. The connection loop cleans up.
        pass
