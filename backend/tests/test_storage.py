"""Storage and config helper tests."""

from __future__ import annotations

from app.config import AppConfig, resolve_data_dir
from app.storage import JsonStore


def test_json_store_persists_across_instances(tmp_path):
    store = JsonStore(tmp_path, "settings.json")
    store.set("owner_name", "Anuj")
    store.set("theme", "dark")

    reloaded = JsonStore(tmp_path, "settings.json")
    assert reloaded.get("owner_name") == "Anuj"
    assert reloaded.get("theme") == "dark"
    assert reloaded.get("missing", "fallback") == "fallback"


def test_json_store_reads_broken_file_as_empty(tmp_path):
    (tmp_path / "settings.json").write_text("{not json", encoding="utf-8")
    store = JsonStore(tmp_path, "settings.json")
    assert store.as_dict() == {}


def test_resolve_data_dir_uses_override(tmp_path):
    config = AppConfig(name="Aira", version="0.1.0", data_folder="Aira-Python")
    resolved = resolve_data_dir(str(tmp_path / "custom"), config)
    assert resolved == tmp_path / "custom"


def test_resolve_data_dir_uses_appdata(tmp_path, monkeypatch):
    monkeypatch.setenv("APPDATA", str(tmp_path))
    config = AppConfig(name="Aira", version="0.1.0", data_folder="Aira-Python")
    assert resolve_data_dir(None, config) == tmp_path / "Aira-Python"
