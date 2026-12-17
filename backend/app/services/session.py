"""Chat session list kept in memory by the backend.

It is a simple record of the current conversation (user and assistant messages).
No AI is called. `chat.clear` empties the list. The oldest entries are dropped
when the list reaches MAX_SESSION_MESSAGES to keep RAM use small.
"""

from __future__ import annotations

MAX_SESSION_MESSAGES = 400


class ChatSession:
    """In-memory message list for the current conversation."""

    def __init__(self, max_messages: int = MAX_SESSION_MESSAGES) -> None:
        self._max_messages = max_messages
        self._messages: list[dict[str, str]] = []

    def add(self, role: str, text: str, request_id: str | None, ts: str) -> None:
        entry = {"role": role, "text": text, "time": ts}
        if request_id:
            entry["requestId"] = request_id
        self._messages.append(entry)
        overflow = len(self._messages) - self._max_messages
        if overflow > 0:
            del self._messages[:overflow]

    def clear(self) -> int:
        """Remove all messages and return how many were removed."""
        removed = len(self._messages)
        self._messages.clear()
        return removed

    @property
    def messages(self) -> list[dict[str, str]]:
        return list(self._messages)

    def __len__(self) -> int:
        return len(self._messages)
