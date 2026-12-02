"""revexp: parser (no DB) and is_active loader (test database, skipped when not running)."""

import io
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from conftest import FIXTURES, make_archive
from lxml import etree

from scraper.common.archive import UnsupportedArchiveError
from scraper.common.runs import OlderArchiveError
from scraper.revexp import archive_info
from scraper.revexp.importer import band, run_import
from scraper.revexp.parse import is_active, parse_stream
from scraper.rmsp.importer import run_import as run_rmsp_import

ARCHIVE = "data-20261125-structure-20180110.zip"
KNOWN = frozenset({"7700000001", "4700000003", "6600000008", "7700000006"})


@pytest.fixture
def revexp_xml() -> bytes:
    return (FIXTURES / "revexp_sample.xml").read_bytes()


# --- parser -------------------------------------------------------------------------------


def test_parse_keeps_known_inns_with_exact_sums(revexp_xml):
    result = parse_stream(io.BytesIO(revexp_xml), KNOWN)
    assert result.docs_read == 5
    records = {r.inn: r for r in result.records}
    assert set(records) == {"7700000001", "4700000003", "6600000008"}  # unknown, malformed out
    assert records["7700000001"].revenue == Decimal("708000.00")
    assert records["6600000008"].revenue == Decimal("0.01")
    assert {r.year for r in records.values()} == {2025}


@pytest.mark.parametrize(
    ("revenue", "expected"), [("0.00", False), ("0.01", True), ("708000.00", True)]
)
def test_activity_rule(revenue, expected):
    assert is_active(Decimal(revenue)) is expected


def test_revenue_bands():
    assert band(Decimal(0)) == "0"
    assert band(Decimal("999999.99")) == "до 1 млн"
    assert band(Decimal(2_000_000_001)) == "больше 2 млрд"


def test_xxe_refused():
    xml = (
        '<?xml version="1.0"?><!DOCTYPE Файл [<!ENTITY x SYSTEM "file:///etc/passwd">]>'
        '<Файл><Документ ДатаСост="31.12.2025"><СведНП ИННЮЛ="&x;"/></Документ></Файл>'
    ).encode()
    with pytest.raises(etree.XMLSyntaxError):
        parse_stream(io.BytesIO(xml), KNOWN)


def test_archive_info_uses_yyyymmdd():
    info = archive_info(Path(ARCHIVE))
    assert info.data_date == date(2026, 11, 25)
    assert info.source_url.endswith("/7707329152-revexp/" + ARCHIVE)


@pytest.mark.parametrize(
    "name", ["data-20261125-structure-20200101.zip", "data-25112026-structure-20180110.zip"]
)
def test_archive_info_rejects(name):
    with pytest.raises(UnsupportedArchiveError):
        archive_info(Path(name))


# --- loader (test database) ---------------------------------------------------------------


def rows(conn, sql):
    with conn.cursor() as cur:
        cur.execute(sql)
        return cur.fetchall()


def activity(conn) -> dict[str, bool | None]:
    return dict(rows(conn, "SELECT inn, is_active FROM companies"))


@pytest.fixture
def companies_db(db, sample_archive):
    """Test database with the rmsp sample companies imported (5 UL, 2 IP, 1 KFH)."""
    run_rmsp_import(db, sample_archive)
    return db


def test_sets_activity_for_legal_entities_only(companies_db, tmp_path, revexp_xml):
    summary = run_import(companies_db, make_archive(tmp_path, {"p.xml": revexp_xml}, ARCHIVE))
    assert activity(companies_db) == {
        "7700000001": True,
        "4700000003": False,
        "6600000008": True,
        "780400000004": None,  # IP untouched
        "780400000005": None,  # KFH untouched
        "5000000009": None,  # legal entity without a revexp row: no data
        "500000000010": None,  # IP untouched
        "5000000012": None,  # legal entity without a revexp row: no data
    }
    assert (summary.counts.active, summary.counts.inactive, summary.counts.no_data) == (2, 1, 2)
    (run,) = rows(
        companies_db,
        "SELECT source, status::text, matched FROM import_runs WHERE source = 'revexp'",
    )
    assert run == ("revexp", "success", 3)


def test_reimport_is_idempotent(companies_db, tmp_path, revexp_xml):
    archive = make_archive(tmp_path, {"p.xml": revexp_xml}, ARCHIVE)
    run_import(companies_db, archive)
    before = activity(companies_db)
    run_import(companies_db, archive)
    assert activity(companies_db) == before
    assert rows(
        companies_db, "SELECT updated FROM import_runs WHERE source = 'revexp' ORDER BY id"
    ) == [(3,), (0,)]


def test_missing_from_next_archive_becomes_no_data(companies_db, tmp_path, revexp_xml):
    run_import(companies_db, make_archive(tmp_path, {"p.xml": revexp_xml}, ARCHIVE))
    without = revexp_xml.decode().replace('ИННЮЛ="7700000001"', 'ИННЮЛ="7700000098"').encode()
    later = tmp_path / "later"
    later.mkdir()
    run_import(
        companies_db,
        make_archive(later, {"p.xml": without}, "data-20261225-structure-20180110.zip"),
    )
    assert activity(companies_db)["7700000001"] is None


def test_dry_run_writes_nothing(companies_db, tmp_path, revexp_xml):
    summary = run_import(
        companies_db, make_archive(tmp_path, {"p.xml": revexp_xml}, ARCHIVE), dry_run=True
    )
    assert summary.found["main"] == 2 and summary.active["main"] == 2
    assert set(activity(companies_db).values()) == {None}
    assert rows(companies_db, "SELECT count(*) FROM import_runs WHERE source = 'revexp'") == [(0,)]


def test_older_archive_refused(companies_db, tmp_path, revexp_xml):
    run_import(
        companies_db,
        make_archive(tmp_path, {"p.xml": revexp_xml}, "data-20261225-structure-20180110.zip"),
    )
    older = tmp_path / "older"
    older.mkdir()
    with pytest.raises(OlderArchiveError):
        run_import(companies_db, make_archive(older, {"p.xml": revexp_xml}, ARCHIVE))


def test_failed_import_writes_nothing(companies_db, tmp_path):
    broken = make_archive(tmp_path, {"p.xml": "<Файл><Документ".encode()}, ARCHIVE)
    with pytest.raises(etree.XMLSyntaxError):
        run_import(companies_db, broken)
    assert rows(companies_db, "SELECT status::text FROM import_runs WHERE source = 'revexp'") == [
        ("failed",)
    ]
    assert set(activity(companies_db).values()) == {None}


def revexp_signals(conn):
    return sorted(
        rows(
            conn,
            "SELECT c.inn, a.signal, a.observed_at::text FROM company_activity_signals a "
            "JOIN companies c ON c.id = a.company_id WHERE a.source = 'revexp'",
        )
    )


def test_activity_signals_from_accounts(companies_db, tmp_path, revexp_xml):
    archive = make_archive(tmp_path, {"p.xml": revexp_xml}, ARCHIVE)
    run_import(companies_db, archive)
    expected = [
        ("4700000003", "Подаёт бухотчётность: доходы за 2025 год равны нулю", "2025-12-31"),
        ("6600000008", "Подаёт бухотчётность: доходы за 2025 год больше нуля", "2025-12-31"),
        ("7700000001", "Подаёт бухотчётность: доходы за 2025 год больше нуля", "2025-12-31"),
    ]
    assert revexp_signals(companies_db) == expected
    run_import(companies_db, archive)  # idempotent
    assert revexp_signals(companies_db) == expected
    # registry signals are not touched by revexp
    assert rows(
        companies_db, "SELECT count(*) > 0 FROM company_activity_signals WHERE source = 'rmsp'"
    ) == [(True,)]
