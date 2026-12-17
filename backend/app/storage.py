"""Small JSON file store for settings and simple local data."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any


class JsonStore:
    """Read and write one JSON object file inside the data folder."""

    def __init__(self, data_dir: Path, filename: str) -> None:
        self.data_dir = Path(data_dir)
        self.path = self.data_dir / filename
        self._data: dict[str, Any] = {}
        self.load()

    def load(self) -> dict[str, Any]:
        try:
            loaded = json.loads(self.path.read_text(encoding="utf-8"))
            self._data = loaded if isinstance(loaded, dict) else {}
        except (OSError, ValueError):
            self._data = {}
        return self._data

    def save(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        temp_path = self.path.with_suffix(self.path.suffix + ".tmp")
        temp_path.write_text(
            json.dumps(self._data, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        temp_path.replace(self.path)

    def get(self, key: str, default: Any = None) -> Any:
        return self._data.get(key, default)

    def set(self, key: str, value: Any) -> None:
        self._data[key] = value
        self.save()

    def as_dict(self) -> dict[str, Any]:
        return dict(self._data)
