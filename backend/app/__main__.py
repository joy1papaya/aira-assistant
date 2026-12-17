"""Allow 'python -m app' from the backend folder."""

from .main import main

if __name__ == "__main__":
    raise SystemExit(main())
