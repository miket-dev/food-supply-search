"""Settings from the environment, with the repo-root .env as a fallback (local stack only)."""

import os
from pathlib import Path

from dotenv import load_dotenv

# apps/scraper/src/scraper/config.py -> repo root
REPO_ROOT = Path(__file__).resolve().parents[4]
DB_APP_DIR = REPO_ROOT / "apps" / "db"

load_dotenv(REPO_ROOT / ".env", override=False)


def database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise RuntimeError("DATABASE_URL is not set (copy .env.example to .env at the repo root)")
    return url


def test_database_url() -> str | None:
    return os.environ.get("TEST_DATABASE_URL")
