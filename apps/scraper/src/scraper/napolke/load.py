"""Parse saved napolke API responses and load marketplace suppliers, offers and activity signals.

One transaction per import. All values go through COPY or bound parameters.
"""

import sys
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

import psycopg

from .. import config
from ..common.archive import ArchiveInfo
from ..common.crawler import read_raw
from ..common.runs import fail_run, finish_run, start_run
from . import BASE_URL, REGIONS, SOURCE
from .crawl import CATALOG_URL, CATEGORIES_URL, SUPPLIER_INFO_URL, SUPPLIERS_URL
from .parse import (
    ApiError,
    Product,
    SupplierInfo,
    SupplierTerms,
    load_json,
    parse_catalog_page,
    parse_categories,
    parse_supplier_info,
    parse_suppliers_page,
)

PARSER_VERSION = "napolke-api-1"


@dataclass(frozen=True)
class Saved:
    url: str
    raw_path: str
    fetched_at: datetime


@dataclass
class LoadSummary:
    price_lists: int = 0
    pages: int = 0
    offers: int = 0
    with_price: int = 0
    inserted: int = 0
    updated: int = 0
    in_registry: int = 0
    suppliers: int = 0
    suppliers_with_inn: int = 0
    suppliers_in_registry: int = 0
    marketplace_suppliers: int = 0
    signals: int = 0
    skipped_files: int = 0
    run_id: int | None = None


def resolve(raw_path: str) -> Path:
    path = Path(raw_path)
    return path if path.is_absolute() else config.REPO_ROOT / path


def region_name(geo: str) -> str | None:
    region = REGIONS.get(geo)
    return region.name if region else None


def supplier_url(supplier: str) -> str:
    return f"{BASE_URL}/catalog?suppliers[0]={supplier}"


def price_text(price: Decimal | None, unit: str | None) -> str | None:
    if price is None:
        return None
    amount = f"{price:,.2f}".replace(",", " ").replace(".", ",").removesuffix(",00")
    return f"{amount} ₽" + (f"/{unit}" if unit else "")


def saved(conn: psycopg.Connection) -> list[Saved]:
    with conn.cursor() as cur:
        cur.execute(
            """SELECT url, raw_path, fetched_at FROM crawl_pages
                WHERE source = %s AND status = 'done' AND raw_path IS NOT NULL ORDER BY id""",
            (SOURCE,),
        )
        return [Saved(*row) for row in cur.fetchall()]


@dataclass
class Parsed:
    terms: dict[tuple[str, str], tuple[SupplierTerms, Saved]]  # (supplier, region) -> terms
    infos: dict[str, SupplierInfo]
    offers: dict[tuple[str, str], tuple[Product, str, Saved, str]]  # (url, variant) -> ...
    counts: dict[tuple[str, str], int]


def parse_saved(rows: list[Saved], summary: LoadSummary) -> Parsed:
    categories: dict[int, tuple[str, int]] = {}
    for row in rows:
        if row.url == CATEGORIES_URL:
            categories = parse_categories(load_json(read_raw(resolve(row.raw_path))))
    parsed = Parsed(terms={}, infos={}, offers={}, counts={})
    for row in rows:
        path = resolve(row.raw_path)
        try:
            if row.url.startswith(SUPPLIERS_URL + "#region="):
                geo = row.url.split("#region=", 1)[1]
                for t in parse_suppliers_page(read_raw(path)):
                    parsed.terms[(t.external_id, geo)] = (t, row)
            elif row.url.startswith(SUPPLIER_INFO_URL + "#supplier="):
                info = parse_supplier_info(load_json(read_raw(path)))
                parsed.infos[info.external_id] = info
            elif row.url.startswith(CATALOG_URL + "#supplier="):
                supplier, geo = row.url.split("#supplier=", 1)[1].split("&region=", 1)
                summary.price_lists += 1
                count = 0
                for page in sorted(path.glob("*.json.gz")):
                    summary.pages += 1
                    for p in parse_catalog_page(load_json(read_raw(page)), categories):
                        if p.supplier_id != supplier:
                            continue  # the API returned another supplier's offer
                        variant = f"{supplier}@{geo}"
                        if (p.url, variant) not in parsed.offers:
                            count += 1
                        parsed.offers[(p.url, variant)] = (p, geo, row, _stored(page))
                parsed.counts[(supplier, geo)] = count
        except (FileNotFoundError, ApiError) as exc:
            summary.skipped_files += 1
            print(f"  skipped {row.raw_path}: {exc}", file=sys.stderr)
    spread_nationwide(parsed)
    summary.offers = len(parsed.offers)
    summary.with_price = sum(1 for p, *_ in parsed.offers.values() if p.price is not None)
    return parsed


def spread_nationwide(parsed: Parsed) -> None:
    """Suppliers present in every loaded region deliver nationwide; the crawl fetches their price
    list once (first region). Copy those offers to every other region where the supplier has
    terms, so a region filter finds them (todo-FS-14 D5)."""
    regions = {geo for _, geo in parsed.terms}
    if len(regions) < 2:
        return
    geos_of: dict[str, set[str]] = {}
    for supplier, geo in parsed.terms:
        geos_of.setdefault(supplier, set()).add(geo)
    nationwide = {s for s, geos in geos_of.items() if geos == regions}
    for (url, _variant), (product, geo, row, page) in list(parsed.offers.items()):
        supplier = product.supplier_id
        if supplier not in nationwide:
            continue
        for other in geos_of[supplier] - {geo}:
            key = (url, f"{supplier}@{other}")
            if key not in parsed.offers:
                parsed.offers[key] = (product, other, row, page)
                parsed.counts[(supplier, other)] = parsed.counts.get((supplier, other), 0) + 1


def _stored(path: Path) -> str:
    try:
        return path.relative_to(config.REPO_ROOT).as_posix()
    except ValueError:
        return path.as_posix()


_STAGE_DDL = """
CREATE TEMP TABLE stage_ms (
    external_id text, region_geo_id text, region text, display_name text, legal_name text,
    inn text, ogrn text, kpp text, min_order_cost numeric(14, 2), delivery_cost numeric(14, 2),
    nearest_delivery_date date, delivery_days text, unloading text, payment_types text,
    deferment_days integer, vat boolean, rating numeric(3, 2), products_count integer,
    source_url text, fetched_at timestamptz, PRIMARY KEY (external_id, region_geo_id)
) ON COMMIT DROP;
CREATE TEMP TABLE stage_np_offers (
    source_url text, variant text, external_id text, title text, category text,
    category_path text, price_from numeric(14, 2), price_text text, price_unit text,
    min_batch text, description text, region text, supplier_name text, supplier_legal_name text,
    supplier_inn text, supplier_ogrn text, supplier_url text, edited_at date,
    fetched_at timestamptz, raw_path text, ms_external_id text, ms_region text,
    PRIMARY KEY (source_url, variant)
) ON COMMIT DROP;
"""

_MS_COLUMNS = (
    "external_id, region_geo_id, region, display_name, legal_name, inn, ogrn, kpp, "
    "min_order_cost, delivery_cost, nearest_delivery_date, delivery_days, unloading, "
    "payment_types, deferment_days, vat, rating, products_count, source_url, fetched_at"
)
_OFFER_COLUMNS = (
    "source_url, variant, external_id, title, category, category_path, price_from, price_text, "
    "price_unit, min_batch, description, region, supplier_name, supplier_legal_name, "
    "supplier_inn, supplier_ogrn, supplier_url, edited_at, fetched_at, raw_path, ms_external_id, "
    "ms_region"
)

_UPSERT_MS = """
INSERT INTO marketplace_suppliers (
    source, external_id, region_geo_id, region, display_name, legal_name, inn, ogrn, kpp,
    company_id, min_order_cost, delivery_cost, nearest_delivery_date, delivery_days, unloading,
    payment_types, deferment_days, vat, rating, products_count, source_url, fetched_at,
    import_run_id, updated_at
)
SELECT %(source)s, s.external_id, s.region_geo_id, s.region, s.display_name, s.legal_name,
       s.inn, s.ogrn, s.kpp, c.id, s.min_order_cost, s.delivery_cost, s.nearest_delivery_date,
       s.delivery_days, s.unloading, s.payment_types, s.deferment_days, s.vat, s.rating,
       s.products_count, s.source_url, s.fetched_at, %(run_id)s, now()
  FROM stage_ms s LEFT JOIN companies c ON c.inn = s.inn
ON CONFLICT (source, external_id, region_geo_id) DO UPDATE SET
    region = EXCLUDED.region, display_name = EXCLUDED.display_name,
    legal_name = EXCLUDED.legal_name, inn = EXCLUDED.inn, ogrn = EXCLUDED.ogrn,
    kpp = EXCLUDED.kpp, company_id = EXCLUDED.company_id,
    min_order_cost = EXCLUDED.min_order_cost, delivery_cost = EXCLUDED.delivery_cost,
    nearest_delivery_date = EXCLUDED.nearest_delivery_date,
    delivery_days = EXCLUDED.delivery_days, unloading = EXCLUDED.unloading,
    payment_types = EXCLUDED.payment_types, deferment_days = EXCLUDED.deferment_days,
    vat = EXCLUDED.vat, rating = EXCLUDED.rating,
    products_count = coalesce(EXCLUDED.products_count, marketplace_suppliers.products_count),
    source_url = EXCLUDED.source_url, fetched_at = EXCLUDED.fetched_at,
    import_run_id = EXCLUDED.import_run_id, updated_at = now()
"""

_UPSERT_OFFERS = """
WITH up AS (
    INSERT INTO offers (
        source, source_url, variant, external_id, title, category, category_path, price_from,
        price_text, currency, price_unit, min_batch, description, region, supplier_name,
        supplier_legal_name, supplier_inn, supplier_ogrn, supplier_url, company_id,
        marketplace_supplier_id, edited_at, fetched_at, raw_path, import_run_id, first_seen_at,
        last_seen_at, updated_at
    )
    SELECT %(source)s, s.source_url, s.variant, s.external_id, s.title, s.category,
           s.category_path, s.price_from, s.price_text,
           CASE WHEN s.price_from IS NULL THEN NULL ELSE 'RUB' END, s.price_unit, s.min_batch,
           s.description, s.region, s.supplier_name, s.supplier_legal_name, s.supplier_inn,
           s.supplier_ogrn, s.supplier_url, c.id, ms.id, s.edited_at, s.fetched_at, s.raw_path,
           %(run_id)s, s.fetched_at, s.fetched_at, now()
      FROM stage_np_offers s
      LEFT JOIN companies c ON c.inn = s.supplier_inn
      LEFT JOIN marketplace_suppliers ms
             ON ms.source = %(source)s AND ms.external_id = s.ms_external_id
            AND ms.region_geo_id = s.ms_region
    ON CONFLICT (source_url, variant) DO UPDATE SET
        external_id = EXCLUDED.external_id, title = EXCLUDED.title,
        category = EXCLUDED.category, category_path = EXCLUDED.category_path,
        price_from = EXCLUDED.price_from, price_text = EXCLUDED.price_text,
        currency = EXCLUDED.currency, price_unit = EXCLUDED.price_unit,
        min_batch = EXCLUDED.min_batch, description = EXCLUDED.description,
        region = EXCLUDED.region, supplier_name = EXCLUDED.supplier_name,
        supplier_legal_name = EXCLUDED.supplier_legal_name,
        supplier_inn = EXCLUDED.supplier_inn, supplier_ogrn = EXCLUDED.supplier_ogrn,
        supplier_url = EXCLUDED.supplier_url, company_id = EXCLUDED.company_id,
        marketplace_supplier_id = EXCLUDED.marketplace_supplier_id,
        edited_at = EXCLUDED.edited_at, fetched_at = EXCLUDED.fetched_at,
        raw_path = EXCLUDED.raw_path, import_run_id = EXCLUDED.import_run_id,
        last_seen_at = greatest(offers.last_seen_at, EXCLUDED.last_seen_at), updated_at = now()
    RETURNING (xmax = 0) AS was_inserted, company_id
)
SELECT count(*) FILTER (WHERE was_inserted), count(*) FILTER (WHERE NOT was_inserted),
       count(*) FILTER (WHERE company_id IS NOT NULL)
  FROM up
"""

_DELETE_SIGNALS = "DELETE FROM company_activity_signals WHERE source = %(source)s"
_INSERT_SIGNALS = """
INSERT INTO company_activity_signals (company_id, signal, source, source_url, observed_at)
SELECT o.company_id,
       'Продаёт на napolke.ru: товаров — ' || count(DISTINCT o.external_id)
       || ', регионов — ' || count(DISTINCT o.region)
       || coalesce(', прайс обновлён — ' || to_char(max(o.edited_at), 'DD.MM.YYYY'), ''),
       %(source)s, min(o.supplier_url), max(o.last_seen_at)::date
  FROM offers o
 WHERE o.source = %(source)s AND o.company_id IS NOT NULL
 GROUP BY o.company_id
"""


def load(conn: psycopg.Connection, run_id: int, parsed: Parsed, summary: LoadSummary) -> None:
    params = {"source": SOURCE, "run_id": run_id}
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(_STAGE_DDL)
        with cur.copy("COPY stage_ms (" + _MS_COLUMNS + ") FROM STDIN") as copy:
            for (supplier, geo), (t, row) in parsed.terms.items():
                info = parsed.infos.get(supplier)
                copy.write_row(
                    (
                        supplier,
                        geo,
                        region_name(geo),
                        t.display_name,
                        info.legal_name if info else None,
                        info.inn if info else None,
                        info.ogrn if info else None,
                        info.kpp if info else None,
                        t.min_order_cost,
                        t.delivery_cost,
                        t.nearest_delivery_date,
                        t.delivery_days,
                        t.unloading,
                        t.payment_types,
                        t.deferment_days,
                        t.vat,
                        t.rating,
                        parsed.counts.get((supplier, geo)),
                        supplier_url(supplier),
                        row.fetched_at,
                    )
                )
        with cur.copy("COPY stage_np_offers (" + _OFFER_COLUMNS + ") FROM STDIN") as copy:
            for (url, variant), (p, geo, row, page) in parsed.offers.items():
                info = parsed.infos.get(p.supplier_id)
                terms = parsed.terms.get((p.supplier_id, geo))
                copy.write_row(
                    (
                        url,
                        variant,
                        p.external_id,
                        p.title,
                        p.category,
                        p.category_path,
                        p.price,
                        price_text(p.price, p.unit),
                        p.unit,
                        p.pack,
                        p.description,
                        region_name(geo),
                        terms[0].display_name if terms else None,
                        info.legal_name if info else None,
                        info.inn if info else None,
                        info.ogrn if info else None,
                        supplier_url(p.supplier_id),
                        p.edited_at,
                        row.fetched_at,
                        page,
                        p.supplier_id,
                        geo,
                    )
                )
        cur.execute(_UPSERT_MS, params)
        summary.marketplace_suppliers = cur.rowcount
        cur.execute(_UPSERT_OFFERS, params)
        summary.inserted, summary.updated, summary.in_registry = cur.fetchone()
        cur.execute(_DELETE_SIGNALS, params)
        cur.execute(_INSERT_SIGNALS, params)
        summary.signals = cur.rowcount
        cur.execute(
            """SELECT count(DISTINCT external_id),
                      count(DISTINCT external_id) FILTER (WHERE inn IS NOT NULL),
                      count(DISTINCT external_id) FILTER (WHERE company_id IS NOT NULL)
                 FROM marketplace_suppliers WHERE source = %s""",
            (SOURCE,),
        )
        summary.suppliers, summary.suppliers_with_inn, summary.suppliers_in_registry = (
            cur.fetchone()
        )
        finish_run(
            cur,
            run_id,
            docs_read=summary.pages,
            matched=summary.in_registry,
            inserted=summary.inserted,
            updated=summary.updated,
        )


def run_parse(conn: psycopg.Connection, *, dry_run: bool = False) -> LoadSummary:
    summary = LoadSummary()
    rows = saved(conn)
    if dry_run:
        parse_saved(rows, summary)
        return summary
    info = ArchiveInfo(
        path=Path(f"data/raw/{SOURCE}"),
        name=f"data/raw/{SOURCE}",
        data_date=date.today(),
        structure=PARSER_VERSION,
        source_url=BASE_URL,
    )
    run_id = start_run(conn, SOURCE, info, {"responses": len(rows)})
    try:
        parsed = parse_saved(rows, summary)
        load(conn, run_id, parsed, summary)
    except BaseException as exc:
        fail_run(conn, run_id, f"{type(exc).__name__}: {exc}")
        raise
    summary.run_id = run_id
    return summary
