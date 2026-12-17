"""Build the FastAPI app. Routes are wired here. All routes need the auth token."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import Depends, FastAPI

from .auth import require_token
from .config import APP_CONFIG, AppConfig
from .logging_setup import setup_logging
from .routes import chat, health, ws
from .services.session import ChatSession
from .storage import JsonStore


def create_app(
    auth_token: str,
    data_dir: Path,
    config: AppConfig = APP_CONFIG,
) -> FastAPI:
    if not auth_token:
        raise ValueError("auth_token is required")

    data_dir = Path(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    logger = setup_logging(data_dir)

    settings_name = "settings.json"
    settings = JsonStore(data_dir, settings_name)
    if not (data_dir / settings_name).exists():
        settings.save()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        logger.info(
            "%s backend %s started. Data folder: %s",
            config.name,
            config.version,
            data_dir,
        )
        yield
        logger.info("%s backend stopped", config.name)

    app = FastAPI(
        title=f"{config.name} backend",
        version=config.version,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    app.state.config = config
    app.state.auth_token = auth_token
    app.state.data_dir = data_dir
    app.state.settings = settings
    app.state.logger = logger
    app.state.active_connections = set()
    app.state.chat_session = ChatSession()

    auth_dependency = [Depends(require_token)]
    app.include_router(health.router, dependencies=auth_dependency)
    app.include_router(chat.router, dependencies=auth_dependency)
    # The WebSocket route checks the token itself before accepting the handshake.
    app.include_router(ws.router)

    return app
