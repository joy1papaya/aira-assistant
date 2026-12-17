"""Start the Aira backend on its own: python -m app [options]."""

from __future__ import annotations

import argparse
import os
import secrets
import sys
from pathlib import Path

import uvicorn

from .config import (
    DEFAULT_HOST,
    DEFAULT_PORT,
    TOKEN_ENV,
    load_config,
    resolve_data_dir,
)
from .server import create_app

LOOPBACK_HOSTS = ("127.0.0.1", "localhost")
TOKEN_FILE_NAME = "session_token.txt"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m app",
        description="Run the Aira Python backend on 127.0.0.1 only.",
    )
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--host", default=DEFAULT_HOST)
    parser.add_argument(
        "--data-dir",
        default=None,
        help="Data folder. Defaults to %%APPDATA%%\\<dataFolder>.",
    )
    return parser.parse_args(argv)


def resolve_token(data_dir: Path) -> str:
    """Use the token from Electron (env). Else make one and save it for local use."""
    token = os.environ.get(TOKEN_ENV, "").strip()
    if token:
        return token
    token = secrets.token_urlsafe(32)
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / TOKEN_FILE_NAME).write_text(token, encoding="utf-8")
    return token


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.host not in LOOPBACK_HOSTS:
        print("The backend only binds to 127.0.0.1.", file=sys.stderr)
        return 2
    if not 1 <= args.port <= 65535:
        print("Port must be between 1 and 65535.", file=sys.stderr)
        return 2

    config = load_config()
    data_dir = resolve_data_dir(args.data_dir, config)
    data_dir.mkdir(parents=True, exist_ok=True)
    token = resolve_token(data_dir)

    app = create_app(token, data_dir, config)
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=args.port,
        log_level="warning",
        access_log=False,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
