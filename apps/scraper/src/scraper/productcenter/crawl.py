"""Crawl productcenter.ru: catalog listing pages every run, then due product cards (todo-FS-13).

Raw pages go to data/raw/productcenter/ (gzip); the queue and fetch state to crawl_pages.
"""

import re
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import psycopg

from .. import config
from ..common import crawl_queue
from ..common.crawler import BlockedError, Crawler, RefusedError, save_raw
from . import BASE_URL, FOOD_SECTION, SOURCE
from .parse import CARD_PATH, last_page_number, parse_card, parse_catalog

RAW_ROOT = config.REPO_ROOT / "data" / "raw" / SOURCE
SECTION_RE = re.compile(r"^catalog-[a-z0-9-]+-\d+$")


@dataclass
class CrawlSummary:
    catalog_pages: int = 0
    cards_listed: int = 0
    cards_new: int = 0
    cards_fetched: int = 0
    cards_gone: int = 0
    cards_failed: int = 0
    cards_skipped: int = 0
    blocked: str | None = None


def section_url(section: str) -> str:
    if not SECTION_RE.match(section):
        raise ValueError(f"not a catalog section slug: {section!r} (e.g. {FOOD_SECTION})")
    return f"{BASE_URL}/products/{section}"


def stored_path(path: Path) -> str:
    """raw_path as stored in the database: relative to the repo root when inside it."""
    try:
        return path.relative_to(config.REPO_ROOT).as_posix()
    except ValueError:
        return path.as_posix()


def _now() -> datetime:
    return datetime.now(UTC)


def _catalog_file(url: str) -> str:
    slug = url.rsplit("/products/", 1)[1].replace("/", "_")
    return f"catalog/{slug}.html.gz"


def crawl_catalog(
    conn: psycopg.Connection,
    crawler: Crawler,
    start_url: str,
    raw_root: Path,
    summary: CrawlSummary,
    log: Callable[[str], None],
) -> None:
    """Fetch every page of the listing and queue the cards it lists (refreshing last_seen_at)."""
    queue = [start_url]
    seen = {start_url}
    last = 1
    while queue:
        url = queue.pop(0)
        result = crawler.fetch(url)
        fetched_at = _now()
        if result.status != 200:
            crawl_queue.record_fetch(
                conn,
                url,
                source=SOURCE,
                kind="catalog",
                status="failed",
                http_status=result.status,
                fetched_at=fetched_at,
            )
            log(f"  catalog {url}: HTTP {result.status}, pagination stops here")
            continue
        path = save_raw(raw_root, _catalog_file(url), result.body)
        crawl_queue.record_fetch(
            conn,
            url,
            source=SOURCE,
            kind="catalog",
            status="done",
            http_status=200,
            raw_path=stored_path(path),
            fetched_at=fetched_at,
        )
        page = parse_catalog(result.body, url)
        summary.catalog_pages += 1
        summary.cards_listed += len(page.card_urls)
        summary.cards_new += crawl_queue.enqueue(conn, SOURCE, "card", page.card_urls, fetched_at)
        # Pagination shows only nearby pages and the last one: queue the whole range.
        last = max(last, last_page_number(page.page_urls))
        base = start_url
        for n in range(2, last + 1):
            page_url = f"{base}/page-{n}"
            if page_url not in seen:
                seen.add(page_url)
                queue.append(page_url)
        if summary.catalog_pages % 25 == 0:
            log(f"  catalog: {summary.catalog_pages}/{last} pages, {summary.cards_new} new cards")


def crawl_cards(
    conn: psycopg.Connection,
    crawler: Crawler,
    raw_root: Path,
    max_age_days: int,
    limit: int | None,
    summary: CrawlSummary,
    log: Callable[[str], None],
) -> None:
    due = crawl_queue.due_cards(conn, SOURCE, max_age_days, limit)
    log(f"  cards due: {len(due)}")
    started = time.monotonic()
    for i, page in enumerate(due, 1):
        common = {"source": SOURCE, "kind": "card"}
        if not crawler.allowed(page.url):
            crawl_queue.record_fetch(conn, page.id, status="skipped", error="robots.txt", **common)
            summary.cards_skipped += 1
            continue
        result = crawler.fetch(page.url)
        fetched_at = _now()
        if result.status in (404, 410):
            crawl_queue.record_fetch(
                conn,
                page.id,
                status="failed",
                http_status=result.status,
                error="gone",
                fetched_at=fetched_at,
                **common,
            )
            summary.cards_gone += 1
        elif result.status != 200:
            crawl_queue.record_fetch(
                conn,
                page.id,
                status="failed",
                http_status=result.status,
                error=f"HTTP {result.status}",
                fetched_at=fetched_at,
                **common,
            )
            summary.cards_failed += 1
        elif parse_card(result.body, page.url) is None:
            crawl_queue.record_fetch(
                conn,
                page.id,
                status="failed",
                http_status=200,
                error="not a product card",
                fetched_at=fetched_at,
                **common,
            )
            summary.cards_failed += 1
        else:
            card_id = CARD_PATH.match(page.url.removeprefix(BASE_URL)).group(1)
            path = save_raw(raw_root, f"cards/{card_id}.html.gz", result.body)
            crawl_queue.record_fetch(
                conn,
                page.id,
                status="done",
                http_status=200,
                raw_path=stored_path(path),
                fetched_at=fetched_at,
                **common,
            )
            summary.cards_fetched += 1
        if i % 50 == 0:
            rate = (time.monotonic() - started) / i
            log(f"  cards: {i}/{len(due)}, ~{rate * (len(due) - i) / 60:.0f} min left")


def run_crawl(
    conn: psycopg.Connection,
    crawler: Crawler,
    *,
    section: str = FOOD_SECTION,
    limit: int | None = None,
    max_age_days: int = 30,
    skip_catalog: bool = False,
    raw_root: Path = RAW_ROOT,
    log: Callable[[str], None] = lambda m: print(m, file=sys.stderr, flush=True),
) -> CrawlSummary:
    """Crawl one catalog section. Stops cleanly on blocking; progress is kept in crawl_pages."""
    summary = CrawlSummary()
    try:
        crawler.load_robots()
        if not skip_catalog:
            log(f"Catalog: {section_url(section)}")
            crawl_catalog(conn, crawler, section_url(section), raw_root, summary, log)
        crawl_cards(conn, crawler, raw_root, max_age_days, limit, summary, log)
    except BlockedError as exc:
        conn.rollback()
        summary.blocked = str(exc)
    except RefusedError as exc:
        conn.rollback()
        summary.blocked = f"refused: {exc}"
    return summary
