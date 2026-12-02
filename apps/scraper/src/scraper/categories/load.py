"""Seed and apply our categories (FS-20). The database is the source of truth (D2). All values
through COPY or bound parameters; `apply` is one transaction and can be rerun at any time."""

from collections import Counter
from dataclasses import dataclass, field

import psycopg
from psycopg import sql

from . import seed
from .match import Rule, RuleSet


class NotEmptyError(RuntimeError):
    pass


@dataclass
class SeedSummary:
    groups: int = 0
    subgroups: int = 0
    rules: int = 0


@dataclass
class ApplySummary:
    offers: Counter = field(default_factory=Counter)  # source -> with category
    offers_total: Counter = field(default_factory=Counter)
    prices: int = 0
    prices_total: int = 0
    companies_okved: int = 0
    companies_offers: int = 0
    unmatched: dict[str, list[tuple[str, int]]] = field(default_factory=dict)


def run_seed(conn: psycopg.Connection) -> SeedSummary:
    """Load the starting set into empty tables; refuses when categories already exist."""
    summary = SeedSummary()
    with conn.transaction(), conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM categories")
        if cur.fetchone()[0]:
            raise NotEmptyError("categories are not empty: the database is the source of truth")
        ids: dict[str, int] = {}
        for sort, (slug, name, subgroups) in enumerate(seed.GROUPS, 1):
            cur.execute(
                "INSERT INTO categories (slug, name, sort) VALUES (%s, %s, %s) RETURNING id",
                (slug, name, sort),
            )
            ids[slug] = cur.fetchone()[0]
            summary.groups += 1
            for sub_sort, (sub_slug, sub_name) in enumerate(subgroups, 1):
                cur.execute(
                    "INSERT INTO categories (slug, name, parent_id, sort) VALUES (%s, %s, %s, %s) "
                    "RETURNING id",
                    (sub_slug, sub_name, ids[slug], sub_sort),
                )
                ids[sub_slug] = cur.fetchone()[0]
                summary.subgroups += 1
        rows = seed.rules()
        unknown = sorted({slug for *_, slug in rows if slug not in ids})
        if unknown:
            raise ValueError(f"rules point to unknown categories: {unknown}")
        with cur.copy(
            "COPY category_rules (source, kind, value, category_id, note) FROM STDIN"
        ) as copy:
            for source, kind, value, slug in dict.fromkeys(rows):
                copy.write_row((source, kind, value, ids[slug], "seed"))
                summary.rules += 1
    return summary


def load_rules(conn: psycopg.Connection) -> RuleSet:
    with conn.cursor() as cur:
        cur.execute("SELECT source, kind, value, category_id FROM category_rules")
        return RuleSet([Rule(*row) for row in cur.fetchall()])


def _set(cur, table: str, column_rows: list[tuple[int, int | None]]) -> None:
    cur.execute("CREATE TEMP TABLE stage_cat (id int PRIMARY KEY, category_id int) ON COMMIT DROP")
    with cur.copy("COPY stage_cat (id, category_id) FROM STDIN") as copy:
        for row in column_rows:
            copy.write_row(row)
    cur.execute(
        sql.SQL(
            "UPDATE {} t SET category_id = s.category_id FROM stage_cat s "
            "WHERE t.id = s.id AND t.category_id IS DISTINCT FROM s.category_id"
        ).format(sql.Identifier(table))
    )
    cur.execute("DROP TABLE stage_cat")


def run_apply(conn: psycopg.Connection, top_unmatched: int = 10) -> ApplySummary:
    rules = load_rules(conn)
    summary = ApplySummary()
    conn.commit()  # end the read: the writes below are one transaction
    with conn.transaction(), conn.cursor() as cur:
        # Offers: by the marketplace category path.
        cur.execute("SELECT id, source, category_path FROM offers")
        rows, missing = [], Counter()
        for oid, source, path in cur.fetchall():
            cid = rules.path(source, path)
            rows.append((oid, cid))
            summary.offers_total[source] += 1
            if cid:
                summary.offers[source] += 1
            else:
                missing[f"{source}: {path or '—'}"] += 1
        _set(cur, "offers", rows)
        summary.unmatched["offers"] = missing.most_common(top_unmatched)

        # Rosstat prices: consumer goods by code, producer goods by ОКПД2 prefix.
        cur.execute("SELECT id, kind::text, product_code, product_name FROM market_prices")
        rows, missing = [], Counter()
        for pid, kind, code, name in cur.fetchall():
            cid = rules.rosstat(kind, code)
            rows.append((pid, cid))
            summary.prices_total += 1
            if cid:
                summary.prices += 1
            else:
                missing[f"{kind} {code} {name}"] += 1
        _set(cur, "market_prices", rows)
        summary.unmatched["rosstat"] = missing.most_common(top_unmatched)

        # Companies: main ОКВЭД and their offers (D3).
        cur.execute("DELETE FROM company_categories")
        cur.execute("SELECT id, okved_main FROM companies WHERE okved_main IS NOT NULL")
        companies = cur.fetchall()  # read before COPY: it reuses the cursor
        missing = Counter()
        with cur.copy(
            "COPY company_categories (company_id, category_id, source) FROM STDIN"
        ) as copy:
            for cid, okved in companies:
                found = rules.prefix("registry", okved)
                for category in found:
                    copy.write_row((cid, category, "okved_main"))
                if found:
                    summary.companies_okved += 1
                else:
                    missing[okved[:5]] += 1
        summary.unmatched["okved"] = missing.most_common(top_unmatched)
        cur.execute(
            """INSERT INTO company_categories (company_id, category_id, source)
               SELECT DISTINCT company_id, category_id, 'offers' FROM offers
                WHERE company_id IS NOT NULL AND category_id IS NOT NULL"""
        )
        cur.execute(
            "SELECT count(DISTINCT company_id) FROM company_categories WHERE source = 'offers'"
        )
        summary.companies_offers = cur.fetchone()[0]
    return summary
