"""Test chat replies. No AI API is called in this milestone."""

from __future__ import annotations


def build_test_reply(app_name: str, text: str) -> str:
    """Echo the message back with a clear prefix for the test chat panel."""
    return f"{app_name} backend received: {text}"
