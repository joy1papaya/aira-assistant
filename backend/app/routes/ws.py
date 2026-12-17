"""WebSocket endpoint. The auth token is checked before the handshake is accepted."""

from __future__ import annotations

import secrets

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..auth import TOKEN_HEADER
from ..protocol import (
    ERR_INVALID_ENVELOPE,
    EVENT_HELLO,
    dumps,
    make_error,
    make_event,
    new_id,
    utc_now_iso,
)
from ..services.ws_handler import process_text

router = APIRouter()

WS_CLOSE_UNAUTHORIZED = 4401


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    state = websocket.app.state
    provided = websocket.headers.get(TOKEN_HEADER.lower(), "")
    expected: str = state.auth_token

    if not provided or not secrets.compare_digest(provided, expected):
        state.logger.warning("WebSocket connection rejected: invalid or missing auth token")
        await websocket.close(code=WS_CLOSE_UNAUTHORIZED)
        return

    await websocket.accept()
    connection_id = new_id()
    state.active_connections.add(websocket)
    state.logger.info("WebSocket client connected (%d active)", len(state.active_connections))

    try:
        hello = make_event(
            EVENT_HELLO,
            {
                "app": state.config.name,
                "version": state.config.version,
                "connectionId": connection_id,
                "time": utc_now_iso(),
            },
        )
        await websocket.send_text(dumps(hello))

        while True:
            message = await websocket.receive()
            if message.get("type") == "websocket.disconnect":
                break
            raw_text = message.get("text")
            if raw_text is None:
                await websocket.send_text(
                    dumps(make_error(ERR_INVALID_ENVELOPE, "Only text JSON messages are accepted"))
                )
                continue
            await process_text(websocket, raw_text, state)
    except WebSocketDisconnect:
        pass
    except Exception:
        state.logger.exception("WebSocket connection closed after an error")
    finally:
        state.active_connections.discard(websocket)
        state.logger.info(
            "WebSocket client disconnected (%d active)", len(state.active_connections)
        )
