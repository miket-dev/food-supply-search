"""Loader tests against the local test database (skipped when it isn't running)."""

import pytest
from conftest import make_archive

from scraper.rmsp.importer import run_import
from scraper.rmsp.load import OlderArchiveError


def rows(conn, sql, *params):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def without_document(xml: bytes, doc_id: str) -> bytes:
    text = xml.decode()
    start = text.index(f'<Документ ИдДок="{doc_id}"')
    end = text.index("</Документ>", start) + len("</Документ>")
    return (text[:start] + text[end:]).encode()


def test_import_writes_companies_children_and_run(db, sample_archive):
    summary = run_import(db, sample_archive)
    assert (summary.counts.inserted, summary.counts.updated, summary.counts.left_registry) == (
        8,
        0,
        0,
    )

    companies = {
        inn: (match, kind)
        for inn, match, kind in rows(
            db, "SELECT inn, okved_match::text, supplier_type::text FROM companies"
        )
    }
    assert companies == {
        "7700000001": ("main", "wholesale"),
        "6600000008": ("main", "wholesale"),
        "4700000003": ("extra", "other"),
        "780400000004": ("main", "wholesale"),
        "780400000005": ("extra", "other"),
        "5000000009": ("main", "producer"),
        "500000000010": ("main", "producer"),
        "5000000012": ("extra", "other"),
    }
    assert rows(db, "SELECT count(*) FROM company_okveds") == [(13,)]
    assert rows(db, "SELECT count(*) FROM company_okveds WHERE created_at IS NULL") == [(0,)]
    assert rows(db, "SELECT code, name FROM company_products") == [
        ("10.39.17", "Овощи консервированные")
    ]
    (run,) = rows(
        db,
        "SELECT status::text, docs_read, matched, inserted, data_date::text, "
        "source_url FROM import_runs",
    )
    assert run[:5] == ("success", 13, 8, 8, "2026-11-10")
    assert run[5].startswith("https://file.nalog.ru/")
    assert rows(db, "SELECT DISTINCT last_import_run_id FROM companies") == [(1,)]


def test_reimport_is_idempotent(db, sample_archive):
    run_import(db, sample_archive)
    before = rows(
        db,
        "SELECT inn, name_full, okved_match::text, in_msp_registry, first_seen_at "
        "FROM companies ORDER BY inn",
    )
    summary = run_import(db, sample_archive)
    assert (summary.counts.inserted, summary.counts.updated, summary.counts.left_registry) == (
        0,
        8,
        0,
    )
    after = rows(
        db,
        "SELECT inn, name_full, okved_match::text, in_msp_registry, first_seen_at "
        "FROM companies ORDER BY inn",
    )
    assert before == after
    assert rows(db, "SELECT count(*) FROM company_okveds") == [(13,)]
    assert rows(db, "SELECT count(*) FROM company_products") == [(1,)]


def test_company_missing_from_next_archive_is_marked_left(db, tmp_path, sample_xml):
    run_import(db, make_archive(tmp_path, {"p.xml": sample_xml}))

    second_dir = tmp_path / "2"
    second_dir.mkdir()
    second = make_archive(
        second_dir,
        {"p.xml": without_document(sample_xml, "d3")},
        name="data-10122026-structure-12052026.zip",
    )
    summary = run_import(db, second)
    assert summary.counts.left_registry == 1
    assert rows(
        db, "SELECT in_msp_registry, last_seen_at::text FROM companies WHERE inn = '4700000003'"
    ) == [(False, "2026-11-10")]
    assert rows(
        db, "SELECT in_msp_registry, last_seen_at::text FROM companies WHERE inn = '7700000001'"
    ) == [(True, "2026-12-10")]

    # it comes back next month
    third_dir = tmp_path / "3"
    third_dir.mkdir()
    third = make_archive(
        third_dir, {"p.xml": sample_xml}, name="data-10012027-structure-12052026.zip"
    )
    run_import(db, third)
    assert rows(
        db, "SELECT in_msp_registry, first_seen_at::text FROM companies WHERE inn = '4700000003'"
    ) == [(True, "2026-11-10")]


def test_exclude_ip_does_not_mark_ip_as_left(db, tmp_path, sample_xml):
    run_import(db, make_archive(tmp_path, {"p.xml": sample_xml}))
    later = tmp_path / "later"
    later.mkdir()
    summary = run_import(
        db,
        make_archive(later, {"p.xml": sample_xml}, name="data-10122026-structure-12052026.zip"),
        exclude_ip=True,
    )
    assert summary.counts.left_registry == 0
    assert rows(db, "SELECT count(*) FROM companies WHERE in_msp_registry") == [(8,)]


def test_company_that_changed_activity_gets_none(db, tmp_path, sample_xml):
    run_import(db, make_archive(tmp_path, {"p.xml": sample_xml}))
    changed = sample_xml.decode().replace('КодОКВЭД="46.3" ', 'КодОКВЭД="62.01" ').encode()
    later = tmp_path / "later"
    later.mkdir()
    run_import(
        db, make_archive(later, {"p.xml": changed}, name="data-10122026-structure-12052026.zip")
    )
    assert rows(
        db, "SELECT okved_match::text, in_msp_registry FROM companies WHERE inn = '6600000008'"
    ) == [("none", True)]


def test_older_archive_is_refused(db, tmp_path, sample_xml):
    run_import(
        db,
        make_archive(tmp_path, {"p.xml": sample_xml}, name="data-10122026-structure-12052026.zip"),
    )
    older = tmp_path / "older"
    older.mkdir()
    with pytest.raises(OlderArchiveError):
        run_import(db, make_archive(older, {"p.xml": sample_xml}))


def test_failed_parse_records_failed_run_and_writes_nothing(db, tmp_path):
    broken = make_archive(tmp_path, {"p.xml": "<?xml version='1.0'?><Файл><Документ".encode()})
    with pytest.raises(Exception):  # noqa: B017 - any parser error
        run_import(db, broken)
    assert rows(db, "SELECT status::text FROM import_runs") == [("failed",)]
    assert rows(db, "SELECT count(*) FROM companies") == [(0,)]


def signals(conn, source):
    return sorted(
        rows(
            conn,
            "SELECT c.inn, a.signal FROM company_activity_signals a "
            "JOIN companies c ON c.id = a.company_id WHERE a.source = %s",
            source,
        )
    )


def test_activity_signals_from_registry(db, tmp_path, sample_xml):
    archive = make_archive(tmp_path, {"p.xml": sample_xml})
    run_import(db, archive)
    found = signals(db, "rmsp")
    assert ("7700000001", "Среднесписочная численность — 42 чел. (реестр МСП)") in found
    assert ("4700000003", "Вновь созданная компания, в реестре МСП с 10.12.2024") in found
    assert not any(inn == "780400000004" for inn, _ in found)  # IP without headcount
    assert rows(
        db,
        "SELECT count(*) FROM company_activity_signals WHERE created_at IS NULL "
        "OR observed_at <> '2026-11-10' OR source_url NOT LIKE 'https://file.nalog.ru/%%'",
    ) == [(0,)]

    # re-import of the same month: no duplicates
    run_import(db, archive)
    assert signals(db, "rmsp") == found

    # next month without d3: its registry signals are replaced by "left"
    later = tmp_path / "later"
    later.mkdir()
    run_import(
        db,
        make_archive(
            later,
            {"p.xml": without_document(sample_xml, "d3")},
            name="data-10122026-structure-12052026.zip",
        ),
    )
    d3 = [signal for inn, signal in signals(db, "rmsp") if inn == "4700000003"]
    assert d3 == ["Выбыла из реестра МСП (последний раз в реестре — 10.11.2026)"]
