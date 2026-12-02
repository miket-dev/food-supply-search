"""CLI: uv run python -m scraper.napolke {crawl,parse,status} (see skills/coding.md).

NOT FOR PRODUCTION USE (todo-FS-14 D0).
"""

import argparse
import sys
import time

import psycopg

from .. import config
from ..common.crawler import BROWSER_USER_AGENT, Crawler
from . import BASE_URL, REGIONS, SOURCE
from .crawl import run_crawl
from .load import run_parse


def n(value: int) -> str:
    return f"{value:,}".replace(",", " ")


def cmd_crawl(args: argparse.Namespace) -> int:
    regions = REGIONS
    if args.region:
        regions = {g: r for g, r in REGIONS.items() if args.region.lower() in r.name.lower()}
        if not regions:
            names = ", ".join(r.name for r in REGIONS.values())
            sys.stderr.write(f"no region matches {args.region!r}: {names}\n")
            return 2
    started = time.monotonic()
    with (
        psycopg.connect(config.database_url()) as conn,
        Crawler(BASE_URL, user_agent=args.user_agent, delay=args.delay, jitter=args.jitter) as c,
    ):
        s = run_crawl(conn, c, regions=regions, limit=args.limit, max_age_days=args.max_age_days)
        requests = c.requests
    out = sys.stdout
    out.write("\nПоставщики по регионам: ")
    out.write(", ".join(f"{name} {count}" for name, count in s.regions.items()) + "\n")
    out.write(f"Разных поставщиков: {s.suppliers} (по всей стране: {s.nationwide})\n")
    out.write(
        f"Прайсов скачано: {s.price_lists_fetched}, свежих пропущено: {s.price_lists_fresh}; "
        f"товаров: {n(s.products)}; реквизитов поставщиков: {s.infos_fetched}\n"
    )
    out.write(f"Запросов: {n(requests)}, время: {(time.monotonic() - started) / 60:.1f} мин\n")
    if s.blocked:
        out.write(f"\nОСТАНОВЛЕНО: {s.blocked}\nОбход защиты не делаем; см. todo-FS-14.\n")
        return 3
    return 0


def cmd_parse(args: argparse.Namespace) -> int:
    started = time.monotonic()
    with psycopg.connect(config.database_url()) as conn:
        s = run_parse(conn, dry_run=args.dry_run)
    out = sys.stdout
    out.write(f"\nПрайсов: {s.price_lists}, страниц: {n(s.pages)}, предложений: {n(s.offers)}")
    out.write(f", с ценой: {n(s.with_price)}; пропущено файлов: {s.skipped_files}\n")
    if args.dry_run:
        out.write("Dry run: в базу ничего не записано.\n")
    else:
        out.write(
            f"База (запуск #{s.run_id}): предложений добавлено {n(s.inserted)}, "
            f"обновлено {n(s.updated)}; поставщик в реестре: {n(s.in_registry)}\n"
            f"Поставщиков: {s.suppliers}, с ИНН: {s.suppliers_with_inn}, "
            f"в реестре: {s.suppliers_in_registry}; строк условий (поставщик × регион): "
            f"{s.marketplace_suppliers}; признаков активности: {s.signals}\n"
        )
    out.write(f"Время: {(time.monotonic() - started) / 60:.1f} мин\n")
    return 0


def cmd_status(_: argparse.Namespace) -> int:
    with psycopg.connect(config.database_url()) as conn, conn.cursor() as cur:
        cur.execute(
            """SELECT region, count(DISTINCT marketplace_supplier_id), count(*), count(price_from)
                 FROM offers WHERE source = %s GROUP BY 1 ORDER BY 3 DESC""",
            (SOURCE,),
        )
        regions = cur.fetchall()
        cur.execute(
            """SELECT coalesce(category, '—'), count(*) FROM offers WHERE source = %s
                GROUP BY 1 ORDER BY 2 DESC""",
            (SOURCE,),
        )
        categories = cur.fetchall()
    out = sys.stdout
    if not regions:
        out.write("Предложений пока нет (запустите crawl, затем parse).\n")
        return 0
    out.write("Регионы (поставщиков / предложений / с ценой):\n")
    for region, suppliers, offers, priced in regions:
        out.write(f"  {suppliers:>4} {n(offers):>8} {n(priced):>8}  {region}\n")
    out.write("\nКатегории:\n")
    for name, count in categories:
        out.write(f"  {n(count):>8}  {name}\n")
    return 0


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m scraper.napolke")
    sub = parser.add_subparsers(dest="command", required=True)

    crawl = sub.add_parser("crawl", help="fetch suppliers and price lists through the API")
    crawl.add_argument("--region", help="only regions whose name contains this text")
    crawl.add_argument("--limit", type=int, help="fetch at most N price lists in this run")
    crawl.add_argument("--max-age-days", type=int, default=7, help="refetch older price lists")
    crawl.add_argument("--delay", type=float, default=1.0, help="seconds between requests")
    crawl.add_argument("--jitter", type=float, default=0.3, help="random ± seconds")
    crawl.add_argument("--user-agent", default=BROWSER_USER_AGENT)
    crawl.set_defaults(func=cmd_crawl)

    parse = sub.add_parser("parse", help="parse saved responses and load them into the database")
    parse.add_argument("--dry-run", action="store_true", help="parse and count, write nothing")
    parse.set_defaults(func=cmd_parse)

    status = sub.add_parser("status", help="offers by region and category")
    status.set_defaults(func=cmd_status)

    args = parser.parse_args(argv)
    if getattr(args, "delay", 1.0) < 0.5:
        parser.error("--delay below 0.5 s is not allowed")
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
