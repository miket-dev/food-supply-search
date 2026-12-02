"""CLI: uv run python -m scraper.search refresh (FS-25, see skills/coding.md)."""

import argparse
import sys

import psycopg

from .. import config
from .refresh import refresh_search


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m scraper.search")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("refresh", help="rebuild the web app's search views from offers")
    parser.parse_args(argv)

    with psycopg.connect(config.database_url()) as conn:
        seconds = refresh_search(conn)
    print(f"Поисковые представления обновлены за {seconds:.1f} с")
    return 0


if __name__ == "__main__":
    sys.exit(main())
