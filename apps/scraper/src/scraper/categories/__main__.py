"""CLI: uv run python -m scraper.categories {seed,apply} (FS-20, see skills/coding.md)."""

import argparse
import sys

import psycopg

from .. import config
from ..search.refresh import refresh_search
from .load import NotEmptyError, run_apply, run_seed


def share(part: int, total: int) -> str:
    return f"{part:,} из {total:,} ({part / (total or 1):.0%})".replace(",", " ")


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m scraper.categories")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("seed", help="load the starting directory and rules into empty tables")
    sub.add_parser("apply", help="assign categories to offers, companies and Rosstat prices")
    args = parser.parse_args(argv)

    with psycopg.connect(config.database_url()) as conn:
        if args.command == "seed":
            try:
                s = run_seed(conn)
            except NotEmptyError as exc:
                sys.stderr.write(f"Error: {exc}\n")
                return 2
            print(f"Групп: {s.groups}, подгрупп: {s.subgroups}, правил: {s.rules}")
            return 0
        s = run_apply(conn)
        # Categories changed: rebuild the web app's search views (FS-25).
        seconds = refresh_search(conn)
    for source, total in s.offers_total.items():
        print(f"Предложения {source}: с категорией {share(s.offers[source], total)}")
    print(f"Цены Росстата: с категорией {share(s.prices, s.prices_total)}")
    print(
        f"Компании: по ОКВЭД {s.companies_okved:,}, по предложениям {s.companies_offers:,}".replace(
            ",", " "
        )
    )
    for what, items in s.unmatched.items():
        if items:
            print(f"\nБез категории ({what}), чаще всего:")
            for value, count in items:
                print(f"  {count:>7}  {value}")
    print(f"\nПоисковые представления обновлены за {seconds:.1f} с")
    return 0


if __name__ == "__main__":
    sys.exit(main())
