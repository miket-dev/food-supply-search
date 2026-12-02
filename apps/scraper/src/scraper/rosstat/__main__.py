"""CLI: uv run python -m scraper.rosstat import --file <xlsx> [--file <xlsx> ...] [--dry-run]"""

import argparse
import sys
import time
from pathlib import Path

import psycopg

from .. import config
from .load import run_import
from .parse import UnsupportedFileError

KINDS = {
    "consumer": "средние потребительские цены",
    "producer_agri": "цены производителей сельхозпродукции",
    "producer_industrial": "цены производителей промышленных товаров",
}


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m scraper.rosstat")
    sub = parser.add_subparsers(dest="command", required=True)
    imp = sub.add_parser("import", help="import one Rosstat price workbook (latest month)")
    imp.add_argument(
        "--file", type=Path, required=True, action="append", help="xlsx file; repeat for several"
    )
    imp.add_argument("--dry-run", action="store_true", help="parse and count, write nothing")
    args = parser.parse_args(argv)

    out = sys.stdout
    for path in args.file:
        if not path.is_file():
            parser.error(f"file not found: {path}")
        started = time.monotonic()
        try:
            if args.dry_run:
                s = run_import(None, path, dry_run=True)
            else:
                with psycopg.connect(config.database_url()) as conn:
                    s = run_import(conn, path)
        except UnsupportedFileError as exc:
            sys.stderr.write(f"Error: {exc}\n")
            return 2
        out.write(f"\n{path.name}: {KINDS[s.kind]}, месяц {s.period}\n")
        out.write(f"  цен: {s.rows}, товаров: {s.products}, территорий: {s.territories}\n")
        if not args.dry_run:
            out.write(f"  регионов: {s.regions}, сопоставлено с реестром: {s.regions_matched}\n")
            if s.unmatched:
                out.write(f"  не сопоставлены: {', '.join(s.unmatched)}\n")
            out.write(f"  база (запуск #{s.run_id}): заменено строк {s.replaced}\n")
        out.write(f"  время: {time.monotonic() - started:.1f} с\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
