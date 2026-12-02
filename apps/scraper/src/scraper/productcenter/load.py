"""Parse the saved productcenter cards and load offers, contacts and activity signals.

One transaction per import. All values go through COPY or bound parameters.
"""

from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

import psycopg

from .. import config
from ..common.archive import ArchiveInfo
from ..common.crawler import read_raw
from ..common.runs import fail_run, finish_run, start_run
from . import BASE_URL, SOURCE
from .parse import Card, parse_card

PARSER_VERSION = "productcenter-html-1"


@dataclass(frozen=True)
class SavedCard:
    url: str
    raw_path: str
    fetched_at: datetime
    last_seen_at: datetime


@dataclass
class LoadSummary:
    pages: int = 0
    parsed: int = 0
    unparsed: int = 0
    with_price: int = 0
    with_inn: int = 0
    inserted: int = 0
    updated: int = 0
    in_registry: int = 0
    suppliers: int = 0
    suppliers_in_registry: int = 0
    contacts: int = 0
    signals: int = 0
    run_id: int | None = None


_STAGE_DDL = """
CREATE TEMP TABLE stage_offers (
    source_url text PRIMARY KEY, external_id text, title text, category text,
    category_path text, price_from numeric(14, 2), price_text text, currency text,
    price_unit text, min_batch text, min_order text, delivery text, description text,
    region text, city text, supplier_name text, supplier_legal_name text, supplier_inn text,
    supplier_ogrn text, supplier_url text, edited_at date, fetched_at timestamptz,
    raw_path text, last_seen_at timestamptz
) ON COMMIT DROP;
CREATE TEMP TABLE stage_contacts (
    supplier_key text, supplier_inn text, kind text, label text, value text,
    is_person boolean, source_url text, fetched_at timestamptz
) ON COMMIT DROP;
"""

_OFFER_COLUMNS = (
    "source_url, external_id, title, category, category_path, price_from, price_text, currency, "
    "price_unit, min_batch, min_order, delivery, description, region, city, supplier_name, "
    "supplier_legal_name, supplier_inn, supplier_ogrn, supplier_url, edited_at, fetched_at, "
    "raw_path, last_seen_at"
)

_UPSERT_OFFERS = """
WITH up AS (
    INSERT INTO offers (
        source, source_url, external_id, title, category, category_path, price_from,
        price_text, currency, price_unit, min_batch, min_order, delivery, description, region,
        city, supplier_name, supplier_legal_name, supplier_inn, supplier_ogrn, supplier_url,
        edited_at, fetched_at, raw_path, last_seen_at, company_id, import_run_id, first_seen_at,
        updated_at
    )
    SELECT %(source)s, s.source_url, s.external_id, s.title, s.category, s.category_path,
           s.price_from, s.price_text, s.currency, s.price_unit, s.min_batch, s.min_order,
           s.delivery, s.description, s.region, s.city, s.supplier_name, s.supplier_legal_name,
           s.supplier_inn, s.supplier_ogrn, s.supplier_url, s.edited_at, s.fetched_at,
           s.raw_path, s.last_seen_at, c.id, %(run_id)s, s.last_seen_at, now()
      FROM stage_offers s LEFT JOIN companies c ON c.inn = s.supplier_inn
    ON CONFLICT (source_url, variant) DO UPDATE SET
        external_id = EXCLUDED.external_id, title = EXCLUDED.title,
        category = EXCLUDED.category, category_path = EXCLUDED.category_path,
        price_from = EXCLUDED.price_from, price_text = EXCLUDED.price_text,
        currency = EXCLUDED.currency, price_unit = EXCLUDED.price_unit,
        min_batch = EXCLUDED.min_batch, min_order = EXCLUDED.min_order,
        delivery = EXCLUDED.delivery, description = EXCLUDED.description,
        region = EXCLUDED.region, city = EXCLUDED.city, supplier_name = EXCLUDED.supplier_name,
        supplier_legal_name = EXCLUDED.supplier_legal_name,
        supplier_inn = EXCLUDED.supplier_inn, supplier_ogrn = EXCLUDED.supplier_ogrn,
        supplier_url = EXCLUDED.supplier_url, edited_at = EXCLUDED.edited_at,
        fetched_at = EXCLUDED.fetched_at, raw_path = EXCLUDED.raw_path,
        company_id = EXCLUDED.company_id, import_run_id = EXCLUDED.import_run_id,
        last_seen_at = greatest(offers.last_seen_at, EXCLUDED.last_seen_at),
        updated_at = now()
    RETURNING (xmax = 0) AS was_inserted, company_id
)
SELECT count(*) FILTER (WHERE was_inserted), count(*) FILTER (WHERE NOT was_inserted),
       count(*) FILTER (WHERE company_id IS NOT NULL)
  FROM up
"""

# Contacts: the latest card of each supplier wins; the source replaces the contacts of every
# supplier it saw in this import (todo-FS-13 D8).
_DELETE_CONTACTS = """
DELETE FROM supplier_contacts sc
 WHERE sc.source = %(source)s
   AND sc.supplier_key IN (SELECT DISTINCT supplier_key FROM stage_contacts)
"""
_INSERT_CONTACTS = """
INSERT INTO supplier_contacts (supplier_key, supplier_inn, company_id, kind, label, value,
                               is_person, source, source_url, fetched_at, import_run_id)
SELECT DISTINCT ON (s.supplier_key, s.kind, s.value)
       s.supplier_key, s.supplier_inn, c.id, s.kind::contact_kind, s.label, s.value,
       s.is_person, %(source)s, s.source_url, s.fetched_at, %(run_id)s
  FROM stage_contacts s LEFT JOIN companies c ON c.inn = s.supplier_inn
 ORDER BY s.supplier_key, s.kind, s.value, s.fetched_at DESC
"""

# Activity signal per registry company with offers on the marketplace (todo-FS-2 A3, FS-13).
_DELETE_SIGNALS = "DELETE FROM company_activity_signals WHERE source = %(source)s"
_INSERT_SIGNALS = """
INSERT INTO company_activity_signals (company_id, signal, source, source_url, observed_at)
SELECT o.company_id,
       'Размещает товары на продажу на productcenter.ru: карточек — ' || count(*)
       || ', с ценой — ' || count(o.price_from)
       || coalesce(', последнее редактирование карточки — '
                   || to_char(max(o.edited_at), 'DD.MM.YYYY'), ''),
       %(source)s, min(o.supplier_url), max(o.last_seen_at)::date
  FROM offers o
 WHERE o.source = %(source)s AND o.company_id IS NOT NULL
 GROUP BY o.company_id
"""


def saved_cards(conn: psycopg.Connection) -> list[SavedCard]:
    with conn.cursor() as cur:
        cur.execute(
            """SELECT url, raw_path, fetched_at, greatest(fetched_at, last_seen_at)
                 FROM crawl_pages
                WHERE source = %s AND kind = 'card' AND status = 'done' AND raw_path IS NOT NULL
                ORDER BY id""",
            (SOURCE,),
        )
        return [SavedCard(*row) for row in cur.fetchall()]


def resolve(raw_path: str) -> Path:
    path = Path(raw_path)
    return path if path.is_absolute() else config.REPO_ROOT / path


def supplier_key(card: Card) -> str:
    return card.supplier_inn or card.supplier_url or card.url


def parse_saved(saved: list[SavedCard], summary: LoadSummary) -> list[tuple[SavedCard, Card]]:
    cards = []
    for item in saved:
        summary.pages += 1
        try:
            card = parse_card(read_raw(resolve(item.raw_path)), item.url)
        except FileNotFoundError:
            card = None
        if card is None:
            summary.unparsed += 1
            continue
        summary.parsed += 1
        summary.with_price += card.price_from is not None
        summary.with_inn += card.supplier_inn is not None
        cards.append((item, card))
    return cards


def _offer_row(item: SavedCard, c: Card) -> tuple:
    return (
        c.url,
        c.external_id,
        c.title,
        c.category,
        c.category_path,
        c.price_from,
        c.price_text,
        c.currency,
        c.price_unit,
        c.min_batch,
        c.min_order,
        c.delivery,
        c.description,
        c.region,
        c.city,
        c.supplier_name,
        c.supplier_legal_name,
        c.supplier_inn,
        c.supplier_ogrn,
        c.supplier_url,
        c.edited_at,
        item.fetched_at,
        item.raw_path,
        item.last_seen_at,
    )


def load(
    conn: psycopg.Connection, run_id: int, cards: list[tuple[SavedCard, Card]], summary: LoadSummary
) -> None:
    params = {"source": SOURCE, "run_id": run_id}
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(_STAGE_DDL)
        with cur.copy("COPY stage_offers (" + _OFFER_COLUMNS + ") FROM STDIN") as copy:
            for item, card in cards:
                copy.write_row(_offer_row(item, card))
        with cur.copy(
            "COPY stage_contacts (supplier_key, supplier_inn, kind, label, value, is_person, "
            "source_url, fetched_at) FROM STDIN"
        ) as copy:
            for item, card in cards:
                for ct in card.contacts:
                    copy.write_row(
                        (
                            supplier_key(card),
                            card.supplier_inn,
                            ct.kind,
                            ct.label,
                            ct.value,
                            ct.is_person,
                            card.url,
                            item.fetched_at,
                        )
                    )
        cur.execute(_UPSERT_OFFERS, params)
        summary.inserted, summary.updated, summary.in_registry = cur.fetchone()
        cur.execute(_DELETE_CONTACTS, params)
        cur.execute(_INSERT_CONTACTS, params)
        cur.execute(_DELETE_SIGNALS, params)
        cur.execute(_INSERT_SIGNALS, params)
        summary.signals = cur.rowcount
        cur.execute("SELECT count(*) FROM supplier_contacts WHERE source = %s", (SOURCE,))
        (summary.contacts,) = cur.fetchone()
        cur.execute(
            """SELECT count(DISTINCT coalesce(supplier_inn, supplier_url, source_url)),
                      count(DISTINCT company_id)
                 FROM offers WHERE source = %s""",
            (SOURCE,),
        )
        summary.suppliers, summary.suppliers_in_registry = cur.fetchone()
        finish_run(
            cur,
            run_id,
            docs_read=summary.pages,
            matched=summary.in_registry,
            inserted=summary.inserted,
            updated=summary.updated,
        )


def run_parse(conn: psycopg.Connection, *, dry_run: bool = False) -> LoadSummary:
    """Parse every saved card; unless dry_run, load them in one transaction and log the run."""
    summary = LoadSummary()
    saved = saved_cards(conn)
    if dry_run:
        parse_saved(saved, summary)
        return summary
    info = ArchiveInfo(
        path=Path(f"data/raw/{SOURCE}"),
        name=f"data/raw/{SOURCE}",
        data_date=date.today(),
        structure=PARSER_VERSION,
        source_url=BASE_URL,
    )
    run_id = start_run(conn, SOURCE, info, {"cards": len(saved)})
    try:
        cards = parse_saved(saved, summary)
        load(conn, run_id, cards, summary)
    except BaseException as exc:
        fail_run(conn, run_id, f"{type(exc).__name__}: {exc}")
        raise
    summary.run_id = run_id
    return summary
