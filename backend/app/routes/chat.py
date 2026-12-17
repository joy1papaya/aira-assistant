"""Test chat endpoint. It returns a real reply from the local backend."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Request

from ..models import ChatMessageRequest, ChatMessageResponse
from ..services.chat import build_test_reply

router = APIRouter(prefix="/api/chat", tags=["chat"])


@router.post("/message", response_model=ChatMessageResponse)
async def send_message(
    payload: ChatMessageRequest,
    request: Request,
) -> ChatMessageResponse:
    config = request.app.state.config
    logger = request.app.state.logger
    reply = build_test_reply(config.name, payload.message)
    logger.info("Test chat message handled (%d chars)", len(payload.message))
    return ChatMessageResponse(
        reply=reply,
        app=config.name,
        time=datetime.now(timezone.utc).isoformat(),
    )
