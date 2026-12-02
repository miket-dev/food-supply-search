import os
import shutil
import subprocess
import zipfile
from pathlib import Path

import psycopg
import pytest

from scraper import config

FIXTURES = Path(__file__).parent / "fixtures"
ARCHIVE_NAME = "data-10112026-structure-12052026.zip"


def make_archive(directory: Path, xml_files: dict[str, bytes], name: str = ARCHIVE_NAME) -> Path:
    path = directory / name
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
        for member, data in xml_files.items():
            zf.writestr(member, data)
    return path


@pytest.fixture
def sample_xml() -> bytes:
    return (FIXTURES / "rmsp_sample.xml").read_bytes()


@pytest.fixture
def sample_archive(tmp_path: Path, sample_xml: bytes) -> Path:
    return make_archive(tmp_path, {"part1.xml": sample_xml})


@pytest.fixture(scope="session")
def test_db_url() -> str:
    """The test database with migrations applied. Skips DB tests when it isn't reachable."""
    url = config.test_database_url()
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set")
    try:
        psycopg.connect(url, connect_timeout=3).close()
    except psycopg.OperationalError as exc:
        pytest.skip(f"test database not reachable (run `npm run db:up`): {exc}")
    npx = shutil.which("npx")
    if npx is None:
        pytest.skip("npx not found; needed to apply Prisma migrations")
    subprocess.run(  # noqa: S603 - fixed command, URL from local config
        [npx, "prisma", "migrate", "deploy"],
        cwd=config.DB_APP_DIR,
        stdin=subprocess.DEVNULL,
        env={**os.environ, "DATABASE_URL": url},
        check=True,
        capture_output=True,
    )
    return url


@pytest.fixture
def db(test_db_url: str):
    with psycopg.connect(test_db_url) as conn:
        conn.execute(
            "TRUNCATE company_products, company_okveds, companies, import_runs, crawl_pages, "
            "categories, places "
            "RESTART IDENTITY CASCADE"
        )
        conn.commit()
        yield conn
