"""Health endpoint used by Electron to check that the backend is ready."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Request

from ..models import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health(request: Request) -> HealthResponse:
    config = request.app.state.config
    return HealthResponse(
        status="ok",
        app=config.name,
        version=config.version,
        time=datetime.now(timezone.utc).isoformat(),
    )
