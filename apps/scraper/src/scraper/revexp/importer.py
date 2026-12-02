"""Import one revexp archive: derive is_active for known legal entities, return a summary."""

from collections import Counter
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path

import psycopg

from ..common.runs import check_not_older, fail_run, start_run
from . import SOURCE, ArchiveInfo, archive_info
from .load import LoadCounts, known_legal_entities, load_activity
from .parse import FinanceRecord, is_active, parse_archive

# Revenue bands for the summary only (raw sums are not stored, todo-FS-2 D3)
BANDS: list[tuple[str, Decimal | None]] = [
    ("0", Decimal(0)),
    ("до 1 млн", Decimal(1_000_000)),
    ("1–10 млн", Decimal(10_000_000)),
    ("10–100 млн", Decimal(100_000_000)),
    ("100 млн–2 млрд", Decimal(2_000_000_000)),
    ("больше 2 млрд", None),
]


def band(revenue: Decimal) -> str:
    for name, upper in BANDS:
        if upper is None or revenue <= upper:
            return name
    raise AssertionError("unreachable")


@dataclass
class ImportSummary:
    info: ArchiveInfo
    docs_read: int = 0
    known: Counter = field(default_factory=Counter)  # okved_match -> legal entities in DB
    found: Counter = field(default_factory=Counter)  # okved_match -> found in dataset
    active: Counter = field(default_factory=Counter)  # okved_match -> active
    bands: Counter = field(default_factory=Counter)  # (okved_match, band) -> count
    years: Counter = field(default_factory=Counter)
    run_id: int | None = None
    counts: LoadCounts | None = None


def collect(
    info: ArchiveInfo, known: dict[str, str], workers: int
) -> tuple[dict[str, tuple[bool, int]], ImportSummary]:
    summary = ImportSummary(info=info, known=Counter(known.values()))
    latest: dict[str, FinanceRecord] = {}
    for result in parse_archive(info.path, known.keys(), workers):
        summary.docs_read += result.docs_read
        for record in result.records:
            current = latest.get(record.inn)
            if current is None or record.year >= current.year:
                latest[record.inn] = record
    flags: dict[str, tuple[bool, int]] = {}
    for inn, record in latest.items():
        match = known[inn]
        active = is_active(record.revenue)
        flags[inn] = (active, record.year)
        summary.found[match] += 1
        summary.active[match] += active
        summary.bands[(match, band(record.revenue))] += 1
        summary.years[record.year] += 1
    return flags, summary


def run_import(
    conn: psycopg.Connection, archive: Path, *, workers: int = 1, dry_run: bool = False
) -> ImportSummary:
    """Import the archive. dry_run reads companies from the database but writes nothing."""
    info = archive_info(archive)
    known = known_legal_entities(conn)
    if dry_run:
        _, summary = collect(info, known, workers)
        return summary

    check_not_older(conn, SOURCE, info)
    run_id = start_run(conn, SOURCE, info, {})
    try:
        flags, summary = collect(info, known, workers)
        summary.counts = load_activity(conn, run_id, flags, summary.docs_read, info.source_url)
    except BaseException as exc:
        fail_run(conn, run_id, f"{type(exc).__name__}: {exc}")
        raise
    summary.run_id = run_id
    return summary
