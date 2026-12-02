"""Load Rosstat prices into market_prices: each import replaces the rows of its own kind (only the
latest month is kept, todo-FS-11 D2). One transaction; all values through COPY or parameters."""

from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import psycopg

from ..common.archive import ArchiveInfo
from ..common.runs import fail_run, finish_run, start_run
from . import BASE_URL, SOURCE
from .parse import Price, kind_of, parse_file, region_key

PARSER_VERSION = "rosstat-xlsx-1"


@dataclass
class LoadSummary:
    kind: str
    period: str | None = None
    rows: int = 0
    products: int = 0
    territories: int = 0
    regions: int = 0
    regions_matched: int = 0
    unmatched: list[str] | None = None
    replaced: int = 0
    run_id: int | None = None


def registry_regions(conn: psycopg.Connection) -> dict[str, str]:
    """region key -> registry region code, from the spellings found in companies."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT region_code, region, count(*) FROM companies "
            "WHERE region_code IS NOT NULL AND region IS NOT NULL GROUP BY 1, 2"
        )
        votes: dict[str, Counter] = {}
        for code, name, count in cur.fetchall():
            key = region_key(name)
            if key:
                votes.setdefault(key, Counter())[code] += count
    return {key: counter.most_common(1)[0][0] for key, counter in votes.items()}


def summarize(prices: list[Price], kind: str) -> LoadSummary:
    summary = LoadSummary(kind=kind, rows=len(prices))
    if prices:
        summary.period = f"{prices[0].period:%m.%Y}"
    summary.products = len({p.product_code for p in prices})
    summary.territories = len({p.territory_name for p in prices})
    return summary


def run_import(
    conn: psycopg.Connection | None, path: Path, *, dry_run: bool = False
) -> LoadSummary:
    kind = kind_of(path)
    prices = parse_file(path)
    summary = summarize(prices, kind)
    if dry_run or conn is None:
        return summary

    regions = registry_regions(conn)
    names = {p.territory_name for p in prices if p.territory_level == "region"}
    codes = {name: regions.get(region_key(name) or "") for name in names}
    summary.regions = len(names)
    summary.regions_matched = sum(1 for c in codes.values() if c)
    summary.unmatched = sorted(n for n, c in codes.items() if not c)

    period = prices[0].period if prices else None
    info = ArchiveInfo(
        path=path,
        name=path.name,
        data_date=period,
        structure=PARSER_VERSION,
        source_url=f"{BASE_URL}/{path.name}",
    )
    if period is None:
        raise ValueError(f"no prices found in {path.name}")
    run_id = start_run(conn, SOURCE, info, {"kind": kind})
    try:
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(
                "DELETE FROM market_prices WHERE source = %s AND kind = %s::market_price_kind",
                (SOURCE, kind),
            )
            summary.replaced = cur.rowcount
            with cur.copy(
                "COPY market_prices (source, kind, product_code, product_name, unit, price, "
                "price_per_kg, territory_code, territory_name, territory_level, region_code, "
                "period, source_url, file_name, import_run_id) FROM STDIN"
            ) as copy:
                seen = set()
                for p in prices:
                    key = (p.product_code, p.territory_name)
                    if key in seen:  # a product listed twice in a table: keep the first
                        continue
                    seen.add(key)
                    region_code = (
                        codes.get(p.territory_name) if p.territory_level == "region" else None
                    )
                    copy.write_row(
                        (
                            SOURCE,
                            p.kind,
                            p.product_code,
                            p.product_name,
                            p.unit,
                            p.price,
                            p.price_per_kg,
                            p.territory_code,
                            p.territory_name,
                            p.territory_level,
                            region_code,
                            p.period,
                            info.source_url,
                            path.name,
                            run_id,
                        )
                    )
            finish_run(
                cur,
                run_id,
                docs_read=len(prices),
                matched=summary.regions_matched,
                inserted=len(seen),
            )
    except BaseException as exc:
        fail_run(conn, run_id, f"{type(exc).__name__}: {exc}")
        raise
    summary.run_id = run_id
    return summary
