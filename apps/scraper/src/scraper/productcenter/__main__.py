"""CLI: uv run python -m scraper.productcenter {crawl,parse,status} (see skills/coding.md)."""

import argparse
import sys
import time

import psycopg

from .. import config
from ..common.crawler import BROWSER_USER_AGENT, Crawler
from . import BASE_URL, FOOD_SECTION, SOURCE
from .crawl import run_crawl
from .load import run_parse


def n(value: int) -> str:
    return f"{value:,}".replace(",", " ")


def cmd_crawl(args: argparse.Namespace) -> int:
    started = time.monotonic()
    with (
        psycopg.connect(config.database_url()) as conn,
        Crawler(BASE_URL, user_agent=args.user_agent, delay=args.delay, jitter=args.jitter) as c,
    ):
        s = run_crawl(
            conn,
            c,
            section=args.section,
            limit=args.limit,
            max_age_days=args.max_age_days,
            skip_catalog=args.skip_catalog,
        )
        requests = c.requests
    out = sys.stdout
    out.write(f"\nСтраниц каталога: {n(s.catalog_pages)}, карточек в них: {n(s.cards_listed)}")
    out.write(f" (новых в очереди: {n(s.cards_new)})\n")
    out.write(
        f"Карточки: скачано {n(s.cards_fetched)}, удалены с сайта {n(s.cards_gone)}, "
        f"ошибки {n(s.cards_failed)}, запрещены robots.txt {n(s.cards_skipped)}\n"
    )
    out.write(f"Запросов: {n(requests)}, время: {(time.monotonic() - started) / 60:.1f} мин\n")
    if s.blocked:
        out.write(f"\nОСТАНОВЛЕНО: {s.blocked}\nОбход защиты не делаем; см. todo-FS-13 D4.\n")
        return 3
    return 0


def cmd_parse(args: argparse.Namespace) -> int:
    started = time.monotonic()
    with psycopg.connect(config.database_url()) as conn:
        s = run_parse(conn, dry_run=args.dry_run)
    out = sys.stdout
    out.write(f"\nСохранённых карточек: {n(s.pages)}, разобрано {n(s.parsed)}")
    out.write(f", не разобрано {n(s.unparsed)}\n")
    out.write(f"С ценой: {n(s.with_price)}, с ИНН поставщика: {n(s.with_inn)}\n")
    if args.dry_run:
        out.write("Dry run: в базу ничего не записано.\n")
    else:
        out.write(
            f"База (запуск #{s.run_id}): предложений добавлено {n(s.inserted)}, "
            f"обновлено {n(s.updated)}; из них поставщик в реестре: {n(s.in_registry)}\n"
            f"Поставщиков: {n(s.suppliers)}, найдено в реестре: {n(s.suppliers_in_registry)}\n"
            f"Контактов: {n(s.contacts)}, признаков активности: {n(s.signals)}\n"
        )
    out.write(f"Время: {(time.monotonic() - started) / 60:.1f} мин\n")
    return 0


def cmd_status(_: argparse.Namespace) -> int:
    with psycopg.connect(config.database_url()) as conn, conn.cursor() as cur:
        cur.execute(
            """SELECT kind::text, status::text, count(*) FROM crawl_pages WHERE source = %s
                GROUP BY 1, 2 ORDER BY 1, 2""",
            (SOURCE,),
        )
        queue = cur.fetchall()
        cur.execute(
            """SELECT count(*), count(price_from), count(supplier_inn), count(company_id),
                      count(DISTINCT company_id), max(last_seen_at)
                 FROM offers WHERE source = %s""",
            (SOURCE,),
        )
        total, priced, with_inn, matched, companies, last_seen = cur.fetchone()
        cur.execute(
            """SELECT coalesce(category, '—'), count(*), count(price_from) FROM offers
                WHERE source = %s GROUP BY 1 ORDER BY 2 DESC""",
            (SOURCE,),
        )
        categories = cur.fetchall()
    out = sys.stdout
    out.write("Очередь обхода:\n")
    for kind, status, count in queue:
        out.write(f"  {kind:<8} {status:<8} {n(count):>8}\n")
    out.write(
        f"\nПредложений: {n(total)}, с ценой {n(priced)}, с ИНН {n(with_inn)}, "
        f"поставщик в реестре {n(matched)} ({n(companies)} компаний)\n"
        f"Последний раз видели в каталоге: {last_seen:%d.%m.%Y %H:%M}\n"
        if total
        else "\nПредложений пока нет (запустите crawl, затем parse).\n"
    )
    if categories:
        out.write("\nКатегории (предложений / с ценой):\n")
        for name, count, priced_count in categories:
            out.write(f"  {n(count):>7} {n(priced_count):>7}  {name}\n")
    return 0


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m scraper.productcenter")
    sub = parser.add_subparsers(dest="command", required=True)

    crawl = sub.add_parser("crawl", help="fetch catalog pages and due product cards")
    crawl.add_argument("--section", default=FOOD_SECTION, help=f"default: {FOOD_SECTION}")
    crawl.add_argument("--limit", type=int, help="fetch at most N cards in this run")
    crawl.add_argument("--max-age-days", type=int, default=30, help="refetch older cards")
    crawl.add_argument("--skip-catalog", action="store_true", help="only fetch queued cards")
    crawl.add_argument("--delay", type=float, default=1.0, help="seconds between requests")
    crawl.add_argument("--jitter", type=float, default=0.3, help="random ± seconds")
    crawl.add_argument("--user-agent", default=BROWSER_USER_AGENT)
    crawl.set_defaults(func=cmd_crawl)

    parse = sub.add_parser("parse", help="parse saved cards and load offers into the database")
    parse.add_argument("--dry-run", action="store_true", help="parse and count, write nothing")
    parse.set_defaults(func=cmd_parse)

    status = sub.add_parser("status", help="crawl queue and offers summary")
    status.set_defaults(func=cmd_status)

    args = parser.parse_args(argv)
    if getattr(args, "delay", 1.0) < 0.5:
        parser.error("--delay below 0.5 s is not allowed")
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
