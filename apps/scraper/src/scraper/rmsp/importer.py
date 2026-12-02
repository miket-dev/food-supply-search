"""Import one registry archive: parse it, load it, return a summary."""

from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import psycopg

from ..common.runs import check_not_older, fail_run, start_run
from . import SOURCE, ArchiveInfo, archive_info
from .load import LoadCounts, known_inns, load_companies
from .parse import CompanyRecord, parse_archive


def subgroup(code: str) -> str:
    """Summary bucket: 46.31…46.39, 10.1…10.8, 11.01…11.07."""
    return code[:4] if code.startswith("10.") else code[:5]


@dataclass
class ImportSummary:
    info: ArchiveInfo
    docs_read: int = 0
    by_entity: Counter = field(default_factory=Counter)
    by_match: Counter = field(default_factory=Counter)
    by_type: Counter = field(default_factory=Counter)  # supplier_type, main and extra matches
    by_subgroup: Counter = field(default_factory=Counter)  # main-code subgroup, main matches
    by_region: Counter = field(default_factory=Counter)  # main and extra matches
    run_id: int | None = None
    counts: LoadCounts | None = None

    def add(self, company: CompanyRecord) -> None:
        self.by_match[company.okved_match] += 1
        if company.okved_match == "none":
            return
        self.by_entity[company.entity_type] += 1
        self.by_type[company.supplier_type] += 1
        self.by_region[(company.region_code or "??", company.region or "?")] += 1
        if company.okved_match == "main" and company.okved_main:
            self.by_subgroup[subgroup(company.okved_main)] += 1


def parse_all(
    info: ArchiveInfo, known: set[str], exclude_ip: bool, workers: int
) -> tuple[list[CompanyRecord], ImportSummary]:
    summary = ImportSummary(info=info)
    companies: dict[str, CompanyRecord] = {}
    for result in parse_archive(info.path, known, exclude_ip, workers):
        summary.docs_read += result.docs_read
        for company in result.companies:
            companies[company.inn] = company  # an INN appears once per registry; keep the last
    for company in companies.values():
        summary.add(company)
    return list(companies.values()), summary


def run_import(
    conn: psycopg.Connection | None,
    archive: Path,
    *,
    exclude_ip: bool = False,
    workers: int = 1,
) -> ImportSummary:
    """Import the archive. With conn=None this is a dry run: parse and count only."""
    info = archive_info(archive)
    if conn is None:
        _, summary = parse_all(info, set(), exclude_ip, workers)
        return summary

    check_not_older(conn, SOURCE, info)
    known = known_inns(conn, exclude_ip)
    run_id = start_run(conn, SOURCE, info, {"exclude_ip": exclude_ip})
    try:
        companies, summary = parse_all(info, known, exclude_ip, workers)
        summary.counts = load_companies(
            conn, run_id, info, companies, summary.docs_read, exclude_ip
        )
    except BaseException as exc:
        fail_run(conn, run_id, f"{type(exc).__name__}: {exc}")
        raise
    summary.run_id = run_id
    return summary
