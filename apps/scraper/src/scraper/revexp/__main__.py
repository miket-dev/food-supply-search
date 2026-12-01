"""CLI: uv run python -m scraper.revexp import --archive PATH [--dry-run] [--workers N]"""

import argparse
import os
import sys
import time
from pathlib import Path

import psycopg

from .. import config
from ..common.archive import UnsupportedArchiveError
from ..common.runs import OlderArchiveError
from .importer import BANDS, ImportSummary, run_import

LISTS = [
    ("main", "основной список"),
    ("extra", "дополнительный список"),
    ("none", "больше не подходят"),
]


def _n(value: int) -> str:
    return f"{value:,}".replace(",", " ")


def print_summary(summary: ImportSummary, elapsed: float, dry_run: bool) -> None:
    out = sys.stdout
    out.write(f"\nАрхив: {summary.info.name} (публикация {summary.info.data_date:%d.%m.%Y})\n")
    years = ", ".join(f"{y}: {_n(c)}" for y, c in sorted(summary.years.items()))
    out.write(f"Записей в датасете: {_n(summary.docs_read)}; отчётный год — {years or 'нет'}\n")

    out.write("\nЮрлица в базе (активные — доходы > 0):\n")
    for key, title in LISTS:
        known = summary.known[key]
        if not known:
            continue
        found, active = summary.found[key], summary.active[key]
        out.write(
            f"  {title}: {_n(known)}; есть отчётность {_n(found)}; активных {_n(active)}; "
            f"с нулевыми доходами {_n(found - active)}; нет данных {_n(known - found)}\n"
        )

    out.write("\nДоходы за отчётный год (найденные юрлица):\n")
    out.write(f"  {'':<16}{'основной':>12}{'дополнит.':>12}\n")
    for name, _ in BANDS:
        main, extra = summary.bands[("main", name)], summary.bands[("extra", name)]
        out.write(f"  {name:<16}{_n(main):>12}{_n(extra):>12}\n")

    if summary.counts:
        c = summary.counts
        out.write(
            f"\nБаза (запуск #{summary.run_id}): юрлиц активных {_n(c.active)}, неактивных "
            f"{_n(c.inactive)}, нет данных {_n(c.no_data)}\n"
        )
    elif dry_run:
        out.write("\nDry run: в базу ничего не записано.\n")
    out.write(f"Время: {elapsed / 60:.1f} мин\n")


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m scraper.revexp")
    sub = parser.add_subparsers(dest="command", required=True)
    imp = sub.add_parser("import", help="set companies.is_active from a revexp archive")
    imp.add_argument("--archive", type=Path, required=True, help="path to data-*.zip")
    imp.add_argument("--dry-run", action="store_true", help="parse and count, write nothing")
    imp.add_argument(
        "--workers",
        type=int,
        default=max(1, (os.cpu_count() or 2) - 1),
        help="parallel parser processes (default: CPU count - 1)",
    )
    args = parser.parse_args(argv)
    if not args.archive.is_file():
        parser.error(f"archive not found: {args.archive}")

    started = time.monotonic()
    try:
        with psycopg.connect(config.database_url()) as conn:
            summary = run_import(conn, args.archive, workers=args.workers, dry_run=args.dry_run)
    except (UnsupportedArchiveError, OlderArchiveError) as exc:
        sys.stderr.write(f"Error: {exc}\n")
        return 2
    print_summary(summary, time.monotonic() - started, args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())
