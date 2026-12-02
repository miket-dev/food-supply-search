"""productcenter end to end on a fake site: crawl -> raw pages -> parse -> offers (test DB)."""

import httpx
import pytest
from conftest import FIXTURES

from scraper.common.crawler import Crawler
from scraper.productcenter.crawl import run_crawl
from scraper.productcenter.load import run_parse

PC = FIXTURES / "productcenter"
BASE = "https://productcenter.ru"
SECTION = "catalog-test-1"
CARD = "/products/106513/solianka-kholmovaia-ekstrakt"
OLD_CARD = "/products/16106/pielmieni"
GONE = "/products/999/gone"
DISALLOWED = "/products/777/s-cenoy"


def catalog(*cards: str, pages: int = 1) -> bytes:
    items = "".join(
        f'<div class="card_item product"><a class="link" href="{c}">x</a></div>' for c in cards
    )
    nav = "".join(f'<a href="/products/{SECTION}/page-{n}">{n}</a>' for n in range(2, pages + 1))
    return f'<html><body><div class="cards">{items}</div>{nav}</body></html>'.encode()


class FakeSite:
    def __init__(self, pages: dict[str, tuple[int, bytes]]):
        self.pages = {
            "/robots.txt": (200, b"User-agent: *\nDisallow: /*/s-cenoy\n"),
            CARD: (200, (PC / "card_106513.html").read_bytes()),
            OLD_CARD: (200, (PC / "card_16106.html").read_bytes()),
            DISALLOWED: (200, (PC / "card_16106.html").read_bytes()),
            **pages,
        }
        self.hits: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.hits.append(request.url.path)
        status, body = self.pages.get(request.url.path, (404, b"<html>404</html>"))
        return httpx.Response(status, content=body)


def default_site() -> FakeSite:
    return FakeSite(
        {
            f"/products/{SECTION}": (200, catalog(CARD, OLD_CARD, pages=2)),
            f"/products/{SECTION}/page-2": (200, catalog(GONE, DISALLOWED)),
        }
    )


def crawl(conn, site: FakeSite, tmp_path, **kw):
    crawler = Crawler(BASE, transport=httpx.MockTransport(site), sleep=lambda s: None)
    return run_crawl(conn, crawler, section=SECTION, raw_root=tmp_path, log=lambda m: None, **kw)


def rows(conn, sql, params=()):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@pytest.fixture
def registry_db(db):
    """The supplier of card 106513 is in companies; the supplier of 16106 has no ИНН at all."""
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO import_runs (source, source_url, archive_name, data_date,
                                        schema_version, status)
               VALUES ('rmsp', 'x', 'x', '2026-11-10', 'x', 'success') RETURNING id"""
        )
        (run_id,) = cur.fetchone()
        cur.execute(
            """INSERT INTO companies (inn, entity_type, name_full, okved_match, first_seen_at,
                                      last_seen_at, last_import_run_id)
               VALUES ('2223045619', 'UL', 'ООО НПФ ПЧЕЛА И ЧЕЛОВЕК', 'extra', '2026-11-10',
                       '2026-11-10', %s)""",
            (run_id,),
        )
    db.commit()
    return db


def test_crawl_fetches_cards_and_saves_raw_pages(registry_db, tmp_path):
    site = default_site()
    summary = crawl(registry_db, site, tmp_path)
    assert summary.blocked is None
    assert (summary.catalog_pages, summary.cards_listed, summary.cards_new) == (2, 4, 4)
    assert (summary.cards_fetched, summary.cards_gone, summary.cards_skipped) == (2, 1, 1)
    assert DISALLOWED not in site.hits  # robots.txt respected
    cards = rows(registry_db, "SELECT url, status::text FROM crawl_pages WHERE kind = 'card'")
    assert set(cards) == {
        (BASE + OLD_CARD, "done"),
        (BASE + DISALLOWED, "skipped"),
        (BASE + CARD, "done"),
        (BASE + GONE, "failed"),
    }
    assert (tmp_path / "cards" / "106513.html.gz").is_file()
    assert (tmp_path / "catalog" / f"{SECTION}.html.gz").is_file()


def test_parse_loads_offers_contacts_and_signal(registry_db, tmp_path):
    crawl(registry_db, default_site(), tmp_path)
    summary = run_parse(registry_db)
    assert (summary.parsed, summary.with_price, summary.with_inn) == (2, 1, 1)
    assert (summary.inserted, summary.updated, summary.in_registry) == (2, 0, 1)
    assert (summary.suppliers, summary.suppliers_in_registry) == (2, 1)

    (offer,) = rows(
        registry_db,
        """SELECT o.title, o.price_from::text, o.supplier_inn, c.inn, o.raw_path, o.import_run_id
             FROM offers o LEFT JOIN companies c ON c.id = o.company_id
            WHERE o.source_url = %s""",
        (BASE + CARD,),
    )
    assert offer[:4] == (
        "Экстракт солянки холмовой в капсулах",
        "260.00",
        "2223045619",
        "2223045619",
    )
    assert offer[4].endswith("cards/106513.html.gz") and offer[5] == summary.run_id
    old = rows(
        registry_db, "SELECT company_id FROM offers WHERE source_url = %s", (BASE + OLD_CARD,)
    )
    assert old == [(None,)]  # no ИНН: kept without a company (D3)

    contacts = rows(
        registry_db,
        "SELECT kind::text, value FROM supplier_contacts WHERE supplier_inn = '2223045619'",
    )
    assert ("email", "beeandman@mail.ru") in contacts
    assert ("phone", "+7 (923) 644-4275") in contacts
    # the supplier without ИНН is keyed by its marketplace page
    no_inn_phones = rows(
        registry_db,
        "SELECT count(*) FROM supplier_contacts WHERE supplier_inn IS NULL AND kind = 'phone'",
    )
    assert no_inn_phones == [(3,)]

    (signal,) = rows(
        registry_db,
        "SELECT signal FROM company_activity_signals WHERE source = 'productcenter'",
    )
    assert signal == (
        "Размещает товары на продажу на productcenter.ru: карточек — 1, с ценой — 1, "
        "последнее редактирование карточки — 11.09.2024",
    )
    runs = rows(registry_db, "SELECT status::text FROM import_runs WHERE source = 'productcenter'")
    assert runs == [("success",)]


def test_parse_is_idempotent(registry_db, tmp_path):
    crawl(registry_db, default_site(), tmp_path)
    run_parse(registry_db)
    before = rows(registry_db, "SELECT source_url, first_seen_at FROM offers ORDER BY 1")
    second = run_parse(registry_db)
    assert (second.inserted, second.updated) == (0, 2)
    assert rows(registry_db, "SELECT source_url, first_seen_at FROM offers ORDER BY 1") == before
    assert rows(registry_db, "SELECT count(*) FROM supplier_contacts")[0][0] == second.contacts
    assert rows(registry_db, "SELECT count(*) FROM company_activity_signals") == [(1,)]


def test_fresh_cards_are_not_refetched(registry_db, tmp_path):
    crawl(registry_db, default_site(), tmp_path)
    site = default_site()
    summary = crawl(registry_db, site, tmp_path)  # max age 30 days
    assert summary.cards_fetched == 0
    assert CARD not in site.hits and OLD_CARD not in site.hits
    assert f"/products/{SECTION}" in site.hits  # the catalog is fetched every run
    again = crawl(registry_db, default_site(), tmp_path, max_age_days=0, skip_catalog=True)
    assert again.cards_fetched == 2


def test_card_gone_from_catalog_is_kept(registry_db, tmp_path):
    crawl(registry_db, default_site(), tmp_path)
    run_parse(registry_db)
    before = dict(rows(registry_db, "SELECT source_url, last_seen_at FROM offers"))
    crawl(registry_db, FakeSite({f"/products/{SECTION}": (200, catalog(CARD))}), tmp_path)
    run_parse(registry_db)
    after = dict(rows(registry_db, "SELECT source_url, last_seen_at FROM offers"))
    assert set(after) == set(before)
    assert after[BASE + OLD_CARD] == before[BASE + OLD_CARD]
    assert after[BASE + CARD] > before[BASE + CARD]


def test_limit(registry_db, tmp_path):
    summary = crawl(registry_db, default_site(), tmp_path, limit=1)
    assert summary.cards_fetched + summary.cards_gone + summary.cards_skipped == 1


def test_blocked_crawl_stops_cleanly(registry_db, tmp_path):
    site = FakeSite({f"/products/{SECTION}": (403, b"forbidden")})
    summary = crawl(registry_db, site, tmp_path)
    assert summary.blocked and "403" in summary.blocked
    assert site.hits == ["/robots.txt", f"/products/{SECTION}"]
