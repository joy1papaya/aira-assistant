"""Request and response models. All input is validated here."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field, field_validator

MAX_MESSAGE_LENGTH = 4000


def validate_chat_text(value: Any) -> str:
    """Return the clean chat text, or raise ValueError. Shared by HTTP and WebSocket."""
    if not isinstance(value, str):
        raise ValueError("message must be a string")
    text = value.strip()
    if not text:
        raise ValueError("message must not be blank")
    if len(text) > MAX_MESSAGE_LENGTH:
        raise ValueError(f"message is too long (max {MAX_MESSAGE_LENGTH} characters)")
    return text


class HealthResponse(BaseModel):
    status: str
    app: str
    version: str
    time: str


class ChatMessageRequest(BaseModel):
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_LENGTH)

    @field_validator("message")
    @classmethod
    def not_blank(cls, value: str) -> str:
        return validate_chat_text(value)


class ChatMessageResponse(BaseModel):
    reply: str
    app: str
    time: str
