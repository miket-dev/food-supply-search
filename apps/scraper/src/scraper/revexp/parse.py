"""Parse revexp XML into (INN, year, revenue) records for known companies. No database access."""

from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import IO

from ..common.xmlzip import iter_documents, map_members


@dataclass(frozen=True, slots=True)
class FinanceRecord:
    inn: str
    year: int  # reporting year, from ДатаСост (31.12.YYYY)
    revenue: Decimal  # СумДоход, roubles; used only to derive is_active, not stored


@dataclass(frozen=True, slots=True)
class MemberResult:
    docs_read: int
    records: list[FinanceRecord]


def is_active(revenue: Decimal) -> bool:
    """The activity rule (todo-FS-2, D4): revenue for the reporting year above zero."""
    return revenue > 0


def _decimal(value: str | None) -> Decimal | None:
    if value in (None, ""):
        return None
    try:
        return Decimal(value)
    except InvalidOperation:
        return None


def parse_stream(source: IO[bytes], known_inns: frozenset[str] | set[str]) -> MemberResult:
    """Parse one revexp XML file; keep records whose INN is in known_inns."""
    docs_read = 0
    records: list[FinanceRecord] = []
    for doc in iter_documents(source, "Документ"):
        docs_read += 1
        taxpayer = doc.find("СведНП")
        if taxpayer is None:
            continue
        inn = taxpayer.get("ИННЮЛ")
        if not inn or inn not in known_inns:
            continue
        sums = doc.find("СведДохРасх")
        revenue = _decimal(sums.get("СумДоход")) if sums is not None else None
        state_date = doc.get("ДатаСост")
        if revenue is None or not state_date:
            continue
        year = datetime.strptime(state_date, "%d.%m.%Y").year
        records.append(FinanceRecord(inn=inn, year=year, revenue=revenue))
    return MemberResult(docs_read=docs_read, records=records)


def parse_archive(
    archive: Path, known_inns: Iterable[str], workers: int = 1
) -> Iterator[MemberResult]:
    """Yield one result per XML member. workers > 1 parses members in separate processes."""
    return map_members(archive, parse_stream, {"known_inns": frozenset(known_inns)}, workers)
