"""Crawl napolke.ru (todo-FS-14): categories, suppliers of every region (the /suppliers page,
allowed by robots.txt, with the region's delivery address chosen as a visitor does), supplier
details and each supplier's food price list per region through the catalog API, page by page.

Raw responses go to data/raw/napolke/ (gzip); the fetch state to crawl_pages, one row per request
kind (the URL fragment names the supplier / region; API requests are POSTs).
"""

import json
import shutil
import sys
import urllib.parse
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

import psycopg

from .. import config
from ..common import crawl_queue
from ..common.crawler import BlockedError, Crawler, FetchResult, RefusedError, save_raw
from . import API, API_HEADERS, API_QUERY, BASE_URL, FOOD_ROOTS, REGIONS, SOURCE, Region
from .parse import ApiError, load_json, parse_suppliers_page

RAW_ROOT = config.REPO_ROOT / "data" / "raw" / SOURCE
PAGE_SIZE = 60
MAX_PAGES = 2000  # safety stop for one price list (120 000 products)

CATEGORIES_URL = f"{API}/site-api/categories/get-all-categories"
SUPPLIERS_URL = f"{BASE_URL}/suppliers"
SUPPLIER_INFO_URL = f"{API}/site-api/api/supplier/get-info-for-client"
CATALOG_URL = f"{API}/catalog-api/search/catalog"


def region_key(geo: str) -> str:
    return f"{SUPPLIERS_URL}#region={geo}"


def supplier_key(supplier: str) -> str:
    return f"{SUPPLIER_INFO_URL}#supplier={supplier}"


def price_list_key(supplier: str, geo: str) -> str:
    return f"{CATALOG_URL}#supplier={supplier}&region={geo}"


def region_body(geo: str, region: Region) -> dict:
    return {"levels": [geo, None, None], "lat": region.lat, "lng": region.lng}


def location_cookie(geo: str, region: Region) -> str:
    """The site's `location` cookie: the delivery address a visitor picks."""
    value = {
        "id": None,
        "address": f"{region.locality}, {region.street}, д {region.house}",
        "longitude": region.lng,
        "latitude": region.lat,
        "geoLevelFirst": geo,
        "geoLevelSecond": None,
        "geoLevelThird": None,
        "region": None,
        "area": "",
        "locality": region.locality,
        "street": region.street,
        "timezone": None,
        "house": region.house,
    }
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return "location=" + urllib.parse.quote(text)


def catalog_body(supplier: str, geo: str, region: Region, offset: int) -> dict:
    return {
        "tradepoint_type": 0,
        "sale_only": False,
        "supplier_attributes": {},
        "suppliers": [supplier],
        "text": "",
        "limit": PAGE_SIZE,
        "manufacturer": [],
        "brand": [],
        "category": sorted(FOOD_ROOTS),
        "region": region_body(geo, region),
        "offset": offset,
        "order": [{"type": "rating"}],
    }


@dataclass
class CrawlSummary:
    regions: dict[str, int] = field(default_factory=dict)  # region name -> suppliers
    suppliers: int = 0
    nationwide: int = 0
    infos_fetched: int = 0
    price_lists_fetched: int = 0
    price_lists_fresh: int = 0
    products: int = 0
    blocked: str | None = None


def inside(root: Path, path: Path) -> Path:
    """The path, refusing anything that resolves outside the raw copy (ids come from the site)."""
    if not path.resolve().is_relative_to(root.resolve()):
        raise ApiError(f"refusing a path outside {root}: {path}")
    return path


def stored_path(path: Path) -> str:
    try:
        return path.relative_to(config.REPO_ROOT).as_posix()
    except ValueError:
        return path.as_posix()


def _now() -> datetime:
    return datetime.now(UTC)


def _post(crawler: Crawler, url: str, body: dict) -> FetchResult:
    result = crawler.post_json(url + API_QUERY, body, API_HEADERS)
    if result.status != 200:
        raise ApiError(f"HTTP {result.status} for {url}")
    return result


def run_crawl(
    conn: psycopg.Connection,
    crawler: Crawler,
    *,
    regions: dict[str, Region] = REGIONS,
    limit: int | None = None,
    max_age_days: int = 7,
    raw_root: Path = RAW_ROOT,
    log: Callable[[str], None] = lambda m: print(m, file=sys.stderr, flush=True),
) -> CrawlSummary:
    """Crawl all regions. Price lists fetched less than max_age_days ago are skipped; `limit`
    caps the number of price lists fetched in this run. Stops cleanly on blocking."""
    summary = CrawlSummary()
    try:
        crawler.load_robots()
        _crawl(conn, crawler, regions, limit, max_age_days, raw_root, summary, log)
    except (BlockedError, RefusedError, ApiError) as exc:
        conn.rollback()
        summary.blocked = f"{type(exc).__name__}: {exc}"
    return summary


def _record(conn, key: str, kind: str, path: Path | None, fetched_at: datetime) -> None:
    crawl_queue.record_fetch(
        conn,
        key,
        source=SOURCE,
        kind=kind,
        status="done",
        http_status=200,
        raw_path=stored_path(path) if path else None,
        fetched_at=fetched_at,
    )


def _crawl(conn, crawler, regions, limit, max_age_days, raw_root, summary, log) -> None:
    # Categories (one GET, refreshed every run): parse needs them to name product categories.
    result = crawler.fetch(CATEGORIES_URL + API_QUERY + "&tradepoint_type=0", API_HEADERS)
    if result.status != 200:
        raise ApiError(f"HTTP {result.status} for {CATEGORIES_URL}")
    load_json(result.body)
    path = save_raw(raw_root, "categories.json.gz", result.body)
    _record(conn, CATEGORIES_URL, "catalog", path, _now())

    # Suppliers of each region (refreshed every run).
    pairs: dict[str, list[str]] = {}  # supplier -> regions
    for geo, region in regions.items():
        result = crawler.fetch(SUPPLIERS_URL, {"Cookie": location_cookie(geo, region)})
        if result.status != 200:
            raise ApiError(f"HTTP {result.status} for {SUPPLIERS_URL}")
        terms = parse_suppliers_page(result.body)
        path = save_raw(raw_root, f"regions/{geo}.html.gz", result.body)
        _record(conn, region_key(geo), "catalog", path, _now())
        summary.regions[region.name] = len(terms)
        for t in terms:
            pairs.setdefault(t.external_id, []).append(geo)
        log(f"  {region.name}: {len(terms)} suppliers")

    # Suppliers present in every region deliver nationwide: crawl their price list once, in the
    # first region, instead of once per region.
    if len(regions) > 1:
        first = next(iter(regions))
        for supplier, geos in pairs.items():
            if len(geos) == len(regions):
                pairs[supplier] = [first]
                summary.nationwide += 1
    summary.suppliers = len(pairs)

    # Supplier details: legal name and ИНН.
    for supplier in pairs:
        key = supplier_key(supplier)
        if crawl_queue.fresh(conn, key, max_age_days):
            continue
        geo = pairs[supplier][0]
        body = {"supplierId": supplier, "region": region_body(geo, regions[geo])}
        result = _post(crawler, SUPPLIER_INFO_URL, body)
        load_json(result.body)
        path = save_raw(
            raw_root,
            inside(raw_root, raw_root / "suppliers" / f"{supplier}.json.gz")
            .relative_to(raw_root)
            .as_posix(),
            result.body,
        )
        _record(conn, key, "card", path, _now())
        summary.infos_fetched += 1

    # Price lists, page by page until an empty page.
    todo = [(s, g) for s, geos in pairs.items() for g in geos]
    log(f"  price lists: {len(todo)} (supplier × region)")
    for supplier, geo in todo:
        key = price_list_key(supplier, geo)
        if crawl_queue.fresh(conn, key, max_age_days):
            summary.price_lists_fresh += 1
            continue
        if limit is not None and summary.price_lists_fetched >= limit:
            break
        folder = inside(raw_root, raw_root / "prices" / geo / supplier)
        shutil.rmtree(folder, ignore_errors=True)  # stale pages must not survive a refetch
        offset = 0
        for _ in range(MAX_PAGES):
            body = catalog_body(supplier, geo, regions[geo], offset)
            result = _post(crawler, CATALOG_URL, body)
            data = load_json(result.body)
            if not data:
                break
            save_raw(folder, f"{offset:06d}.json.gz", result.body)
            summary.products += len(data)
            offset += PAGE_SIZE
        _record(conn, key, "card", folder, _now())
        summary.price_lists_fetched += 1
        log(f"  {regions[geo].name} · {supplier}: {offset // PAGE_SIZE} pages")
