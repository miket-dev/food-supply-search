"""CLI: uv run python -m scraper.places {import,geocode} (FS-18, see skills/coding.md)."""

import argparse
import sys
from pathlib import Path

import psycopg

from .. import config
from ..search.refresh import refresh_search
from .load import geocode, import_places

DEFAULT_FILE = config.REPO_ROOT / "data" / "raw" / "places" / "city.csv"
LABELS = {"city": "город", "region": "центр региона", "none": "без точки"}


def counts(counter) -> str:
    total = sum(counter.values()) or 1
    return ", ".join(
        f"{LABELS[k]} {v:,} ({v / total:.0%})".replace(",", " ")
        for k, v in sorted(counter.items(), key=lambda kv: list(LABELS).index(kv[0]))
    )


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m scraper.places")
    sub = parser.add_subparsers(dest="command", required=True)
    imp = sub.add_parser("import", help="load hflabs/city.csv into places")
    imp.add_argument("--file", type=Path, default=DEFAULT_FILE)
    sub.add_parser("geocode", help="set map points of companies, offers, marketplace suppliers")
    args = parser.parse_args(argv)

    with psycopg.connect(config.database_url()) as conn:
        if args.command == "import":
            if not args.file.is_file():
                parser.error(f"file not found: {args.file} (bash scripts/download-places.sh)")
            s = import_places(conn, args.file)
            print(f"Мест: {s.places}, центров регионов: {s.centres}")
            print(f"Регионов сопоставлено с реестром: {s.regions_matched}")
            if s.unmatched_regions:
                print(f"Не сопоставлены: {', '.join(s.unmatched_regions)}")
        else:
            s = geocode(conn)
            print(f"Компании: {counts(s.companies)}")
            print(f"Предложения без компании: {counts(s.offers)}")
            print(f"Поставщики площадок: {counts(s.marketplace_suppliers)}")
            # Map points changed: rebuild the web app's search views (FS-25).
            print(f"Поисковые представления обновлены за {refresh_search(conn):.1f} с")
    return 0


if __name__ == "__main__":
    sys.exit(main())
