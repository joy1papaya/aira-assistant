"""Per-launch auth token check for every backend request."""

from __future__ import annotations

import secrets

from fastapi import Header, HTTPException, Request, status

TOKEN_HEADER = "X-Aira-Token"


def require_token(
    request: Request,
    x_aira_token: str | None = Header(default=None),
) -> None:
    """Reject the request when the X-Aira-Token header is missing or wrong."""
    expected: str = request.app.state.auth_token
    provided = x_aira_token or ""
    if not provided or not secrets.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing auth token",
        )
