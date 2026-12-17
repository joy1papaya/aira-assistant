"""App settings read from the shared root config file (app.config.json)."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_FILE = REPO_ROOT / "app.config.json"

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8765
TOKEN_ENV = "AIRA_AUTH_TOKEN"


@dataclass(frozen=True)
class AppConfig:
    """Name, version and data folder name. Change the app name in app.config.json."""

    name: str
    version: str
    data_folder: str


def load_config(path: Path = CONFIG_FILE) -> AppConfig:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raw = {}
    if not isinstance(raw, dict):
        raw = {}
    name = str(raw.get("name", "Aira"))
    return AppConfig(
        name=name,
        version=str(raw.get("version", "0.3.0")),
        data_folder=str(raw.get("dataFolder") or f"{name}-Python"),
    )


def resolve_data_dir(override: str | None, config: AppConfig) -> Path:
    """Return the data folder. Electron can pass one; else use %APPDATA%."""
    if override:
        return Path(override).expanduser()
    appdata = os.environ.get("APPDATA")
    base = Path(appdata) if appdata else Path.home()
    return base / config.data_folder


APP_CONFIG = load_config()
