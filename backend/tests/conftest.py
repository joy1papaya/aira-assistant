"""Shared pytest fixtures for the Aira backend tests."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import AppConfig  # noqa: E402
from app.server import create_app  # noqa: E402

TEST_TOKEN = "test-token-123"


@pytest.fixture
def app(tmp_path):
    config = AppConfig(name="Aira", version="0.1.0", data_folder="Aira-Python")
    return create_app(TEST_TOKEN, tmp_path / "data", config)


@pytest.fixture
def client(app):
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def auth_headers():
    return {"X-Aira-Token": TEST_TOKEN}
