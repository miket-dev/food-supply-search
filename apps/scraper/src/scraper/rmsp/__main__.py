"""CLI: uv run python -m scraper.rmsp import --archive PATH [--exclude-ip] [--dry-run]"""

import argparse
import os
import sys
import time
from pathlib import Path

import psycopg

from .. import config
from . import UnsupportedArchiveError
from .importer import ImportSummary, run_import
from .load import OlderArchiveError

SUBGROUPS = {
    "46.3": "46.3 (группа целиком)",
    "46.31": "фрукты и овощи",
    "46.32": "мясо",
    "46.33": "молочные продукты, яйца, масла",
    "46.34": "напитки",
    "46.36": "сахар, кондитерские изделия",
    "46.37": "кофе, чай, специи",
    "46.38": "прочие продукты, включая рыбу",
    "46.39": "неспециализированная",
    "10.1": "мясо и мясная продукция",
    "10.2": "рыба и морепродукты",
    "10.3": "переработка овощей и фруктов",
    "10.4": "масла и жиры",
    "10.5": "молочная продукция",
    "10.6": "мука, крупы, крахмал",
    "10.7": "хлеб, мучные кондитерские, макароны",
    "10.8": "прочие продукты (сахар, кондитерка, чай, кофе, специи, готовые блюда)",
    "11.0": "11.0 (группа целиком)",
    "11.01": "крепкие напитки",
    "11.02": "вино",
    "11.03": "сидр и плодовые вина",
    "11.04": "прочие сброженные напитки",
    "11.05": "пиво",
    "11.06": "солод",
    "11.07": "безалкогольные напитки, вода",
}
TYPES = {"wholesale": "оптовики", "producer": "производители", "other": "доп. список"}


def print_summary(summary: ImportSummary, elapsed: float, dry_run: bool) -> None:
    info = summary.info
    out = sys.stdout
    out.write(f"\nАрхив: {info.name} (реестр на {info.data_date:%d.%m.%Y})\n")
    out.write(f"Прочитано записей реестра: {summary.docs_read:,}\n".replace(",", " "))
    matched = summary.by_match["main"] + summary.by_match["extra"]
    out.write(f"Подходят под фильтр (46.3x, 10.1–10.8, 11): {matched:,}\n".replace(",", " "))
    out.write(f"  основной код: {summary.by_match['main']:,}\n".replace(",", " "))
    out.write(f"  только доп. коды: {summary.by_match['extra']:,}\n".replace(",", " "))
    if summary.by_match["none"]:
        out.write(f"Больше не подходят (были раньше): {summary.by_match['none']}\n")
    out.write(
        "По типу: " + ", ".join(f"{k} {v}" for k, v in summary.by_entity.most_common()) + "\n"
    )
    out.write(
        "По виду: "
        + ", ".join(f"{TYPES.get(k, k)} {v}" for k, v in summary.by_type.most_common())
        + "\n"
    )

    out.write("\nПодгруппы (основной код):\n")
    for code, count in sorted(summary.by_subgroup.items()):
        out.write(f"  {code:<6} {count:>8}  {SUBGROUPS.get(code, '')}\n")

    out.write("\nРегионы (основной и доп. список):\n")
    for (code, name), count in summary.by_region.most_common():
        out.write(f"  {code:>2} {count:>8}  {name}\n")

    if summary.counts:
        c = summary.counts
        out.write(
            f"\nБаза (запуск #{summary.run_id}): добавлено {c.inserted}, обновлено {c.updated}, "
            f"выбыло из реестра {c.left_registry}\n"
        )
    elif dry_run:
        out.write("\nDry run: в базу ничего не записано.\n")
    out.write(f"Время: {elapsed / 60:.1f} мин\n")


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m scraper.rmsp")
    sub = parser.add_subparsers(dest="command", required=True)
    imp = sub.add_parser("import", help="import a downloaded registry archive")
    imp.add_argument("--archive", type=Path, required=True, help="path to data-*.zip")
    imp.add_argument("--exclude-ip", action="store_true", help="skip IP and KFH records")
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
        if args.dry_run:
            summary = run_import(
                None, args.archive, exclude_ip=args.exclude_ip, workers=args.workers
            )
        else:
            with psycopg.connect(config.database_url()) as conn:
                summary = run_import(
                    conn, args.archive, exclude_ip=args.exclude_ip, workers=args.workers
                )
    except (UnsupportedArchiveError, OlderArchiveError) as exc:
        sys.stderr.write(f"Error: {exc}\n")
        return 2
    print_summary(summary, time.monotonic() - started, args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())
