"""Request and response models. All input is validated here."""

from __future__ import annotations

from pydantic import BaseModel, Field, field_validator

MAX_MESSAGE_LENGTH = 4000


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
        text = value.strip()
        if not text:
            raise ValueError("message must not be blank")
        return text


class ChatMessageResponse(BaseModel):
    reply: str
    app: str
    time: str
