"""napolke: parsers on saved real API responses and an end-to-end run on a fake API (test DB)."""

import json
from datetime import date
from decimal import Decimal

import httpx
import pytest
from conftest import FIXTURES

from scraper.common.crawler import Crawler
from scraper.napolke import REGIONS as ALL_REGIONS
from scraper.napolke.crawl import location_cookie, run_crawl
from scraper.napolke.load import price_text, run_parse
from scraper.napolke.parse import (
    ApiError,
    food_category,
    load_json,
    parse_catalog_page,
    parse_categories,
    parse_supplier_info,
    parse_suppliers_in_region,
    parse_suppliers_page,
    weekdays,
)

NP = FIXTURES / "napolke"
MOSCOW = "0c5b2444-70a0-4932-980c-b4dc0d3f02b5"
SPB = "c2deb16a-0330-4f05-821f-1d09c93331e6"
DIST1 = "11-00000000000000001767"  # Тестовый дистрибьютор, ИНН 7700004564
DIST2 = "11-00000000000000004814"  # Второй дистрибьютор


def fixture(name: str) -> bytes:
    return (NP / name).read_bytes()


def data(name: str):
    return load_json(fixture(name))


# --- parsers ------------------------------------------------------------------------------


def test_suppliers_in_region_terms():
    terms = {t.external_id: t for t in parse_suppliers_in_region(data("suppliers_in_region.json"))}
    rosy = terms[DIST1]
    assert rosy.display_name == "Тестовый дистрибьютор"
    assert rosy.min_order_cost == Decimal("7000.00")
    assert rosy.delivery_cost == Decimal("0.00")
    assert rosy.delivery_days == "пн–сб"
    assert rosy.payment_types == "безналичный расчёт, наличные, кредит"
    assert rosy.deferment_days == 0
    assert rosy.vat is True
    assert rosy.rating == Decimal("4.59")
    assert rosy.unloading == "Разгрузка из машины, без заноса в точку"
    assert terms[DIST2].delivery_days == "ежедневно"
    assert terms[DIST2].vat is False


def test_supplier_info_legal_details():
    info = parse_supplier_info(data("supplier_info.json"))
    assert (info.legal_name, info.inn, info.ogrn, info.kpp) == (
        'ООО "ТЕСТОВЫЙ ДИСТРИБЬЮТОР"',
        "7700004564",
        "1027700000028",
        "770002001",
    )


def test_unsafe_supplier_ids_are_rejected():
    items = [
        {"id": "../../apps", "displayName": "X"},
        {"id": "C:/Users", "displayName": "Y"},
        {"id": "11-0001", "displayName": "OK"},
    ]
    assert [t.external_id for t in parse_suppliers_in_region(items)] == ["11-0001"]
    with pytest.raises(ApiError):
        parse_supplier_info({"id": "../x"})


def test_paths_outside_the_raw_copy_are_refused(tmp_path):
    from scraper.napolke.crawl import inside

    assert (
        inside(tmp_path, tmp_path / "prices" / "g" / "11-1") == tmp_path / "prices" / "g" / "11-1"
    )
    with pytest.raises(ApiError):
        inside(tmp_path, tmp_path / "prices" / ".." / ".." / "elsewhere")


def test_supplier_info_drops_bad_inn():
    info = parse_supplier_info({"id": "11-1", "inn": "5029155751", "ogrn": "12"})
    assert info.inn is None and info.ogrn is None


def test_catalog_page_products():
    categories = parse_categories(data("categories.json"))
    products = parse_catalog_page(data("catalog_page.json"), categories)
    assert len(products) == 3
    butter = products[0]
    assert butter.title == "Масло сладко-сливочное Брест-Литовск несоленое 82,5% 180 гр., обертка"
    assert butter.url.startswith("https://napolke.ru/catalog/product/maslo_sladko_slivochnoe_")
    assert (butter.supplier_id, butter.price, butter.unit, butter.pack) == (
        DIST1,
        Decimal("271.09"),
        "шт",
        "упак (10 шт)",
    )
    assert butter.category == "Молочные продукты, яйца"
    assert butter.category_path == "Молочные продукты, яйца / Сливочное масло, маргарины, спреды"
    assert butter.edited_at == date(2026, 12, 1)
    assert "страна: Беларусь" in butter.description
    assert "вес: 180 гр" in butter.description


def test_food_category_ignores_other_roots():
    categories = {166: ("Табак, спички, зажигалки", 166), 110: ("Сливочное масло", 107)}
    assert food_category([166], categories) is None
    assert food_category([166, 110], categories)[0] == "Молочные продукты, яйца"


@pytest.mark.parametrize(
    ("days", "expected"),
    [
        ({"monday": True, "tuesday": True, "wednesday": True}, "пн–ср"),
        ({"monday": True, "wednesday": True, "thursday": True}, "пн, ср, чт"),
        ({"saturday": True, "sunday": True}, "сб, вс"),
        ({}, None),
    ],
)
def test_weekdays(days, expected):
    assert weekdays(days) == expected


def test_price_text():
    assert price_text(Decimal("271.09"), "шт") == "271,09 ₽/шт"
    assert price_text(Decimal("1550.00"), "кг") == "1 550 ₽/кг"
    assert price_text(None, "шт") is None


@pytest.mark.parametrize(
    "body", [b"<!doctype html><html></html>", b'{"result": 1, "error_message": "x"}', b"[]"]
)
def test_unexpected_responses_raise(body):
    with pytest.raises(ApiError):
        load_json(body)


# --- end to end on a fake API -------------------------------------------------------------

REGIONS = {MOSCOW: ALL_REGIONS[MOSCOW], SPB: ALL_REGIONS[SPB]}


def suppliers_page(suppliers: list) -> bytes:
    """A /suppliers page as Next.js streams it: JSON-string chunks pushed to self.__next_f."""
    payload = '13:["$","$L2c",null,' + json.dumps({"suppliers": suppliers}) + "]\n"
    chunk = "self.__next_f.push([1," + json.dumps(payload) + "])"
    return f"<html><body><script>{chunk}</script></body></html>".encode()


def test_suppliers_page_is_parsed():
    suppliers = json.loads(fixture("suppliers_in_region.json"))["data"]
    terms = parse_suppliers_page(suppliers_page(suppliers))
    assert [t.display_name for t in terms] == ["Второй дистрибьютор", "Тестовый дистрибьютор"]
    with pytest.raises(ApiError):
        parse_suppliers_page(b"<html>no data</html>")


def test_location_cookie_names_the_address():
    cookie = location_cookie(SPB, ALL_REGIONS[SPB])
    assert cookie.startswith("location=%7B")
    assert SPB in cookie


class FakeApi:
    def __init__(self, html_instead_of_json: bool = False, status: int = 200):
        self.calls: list[tuple[str, dict | None]] = []
        self.html = html_instead_of_json
        self.status = status

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        body = json.loads(request.content) if request.content else None
        self.calls.append((path, body))
        if path == "/robots.txt":
            return httpx.Response(200, content=b"User-agent: *\nDisallow: /cart\n")
        if self.status != 200:
            return httpx.Response(self.status, content=b"no")
        if self.html:
            return httpx.Response(200, content=b"<!doctype html><html>app</html>")
        if path.endswith("/categories/get-all-categories"):
            return httpx.Response(200, content=fixture("categories.json"))
        if path == "/suppliers":
            suppliers = json.loads(fixture("suppliers_in_region.json"))["data"]
            if SPB in request.headers.get(
                "cookie", ""
            ):  # only test distributor delivers to St Petersburg
                suppliers = [s for s in suppliers if s["id"] == DIST1]
            return httpx.Response(200, content=suppliers_page(suppliers))
        if path.endswith("/supplier/get-info-for-client"):
            if body["supplierId"] == DIST1:
                return httpx.Response(200, content=fixture("supplier_info.json"))
            return httpx.Response(200, json={"result": 0, "data": {"id": DIST2, "name": "ИП"}})
        if path.endswith("/catalog-api/search/catalog"):
            if body["suppliers"] == [DIST1] and body["offset"] == 0:
                return httpx.Response(200, content=fixture("catalog_page.json"))
            return httpx.Response(200, content=fixture("catalog_empty.json"))
        return httpx.Response(404)


def crawl(conn, api: FakeApi, tmp_path, **kw):
    crawler = Crawler(
        "https://napolke.ru", transport=httpx.MockTransport(api), sleep=lambda s: None
    )
    return run_crawl(conn, crawler, regions=REGIONS, raw_root=tmp_path, log=lambda m: None, **kw)


def rows(conn, sql, params=()):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@pytest.fixture
def registry_db(db):
    """Тестовый дистрибьютор (ИНН 7700004564) is in companies."""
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
               VALUES ('7700004564', 'UL', 'ООО ТЕСТОВЫЙ ДИСТРИБЬЮТОР', 'main', '2026-11-10',
                       '2026-11-10', %s)""",
            (run_id,),
        )
    db.commit()
    return db


def test_crawl_requests(registry_db, tmp_path):
    api = FakeApi()
    summary = crawl(registry_db, api, tmp_path)
    assert summary.blocked is None
    assert summary.regions == {"Москва": 2, "Санкт-Петербург": 1}
    assert (summary.suppliers, summary.nationwide) == (2, 1)  # test distributor is in every region
    catalog_calls = [b for p, b in api.calls if p.endswith("/search/catalog")]
    # test distributor: once (Moscow), 2 pages; second distributor: 1 empty page
    assert len(catalog_calls) == 3
    assert all(b["category"] and b["limit"] == 60 for b in catalog_calls)
    assert (tmp_path / "prices" / MOSCOW / DIST1 / "000000.json.gz").is_file()


def test_parse_loads_suppliers_and_offers(registry_db, tmp_path):
    crawl(registry_db, FakeApi(), tmp_path)
    summary = run_parse(registry_db)
    # the test distributor is in both regions (nationwide): its 3 offers are in each region (D5)
    assert (summary.offers, summary.with_price, summary.inserted) == (6, 6, 6)
    assert summary.in_registry == 6
    assert (summary.suppliers, summary.suppliers_with_inn, summary.suppliers_in_registry) == (
        2,
        1,
        1,
    )
    assert summary.marketplace_suppliers == 3  # test distributor × 2 regions, second × Moscow

    (ms,) = rows(
        registry_db,
        """SELECT legal_name, inn, min_order_cost::text, delivery_days, payment_types, vat,
                  products_count, company_id IS NOT NULL
             FROM marketplace_suppliers WHERE external_id = %s AND region = 'Москва'""",
        (DIST1,),
    )
    assert ms == (
        'ООО "ТЕСТОВЫЙ ДИСТРИБЬЮТОР"',
        "7700004564",
        "7000.00",
        "пн–сб",
        "безналичный расчёт, наличные, кредит",
        True,
        3,
        True,
    )
    offer = rows(
        registry_db,
        """SELECT o.variant, o.price_from::text, o.price_text, o.price_unit, o.min_batch,
                  o.region, o.category, ms.min_order_cost::text
             FROM offers o JOIN marketplace_suppliers ms ON ms.id = o.marketplace_supplier_id
            WHERE o.title LIKE 'Масло сладко-сливочное%%' AND o.region = 'Москва'""",
    )
    assert offer == [
        (
            f"{DIST1}@{MOSCOW}",
            "271.09",
            "271,09 ₽/шт",
            "шт",
            "упак (10 шт)",
            "Москва",
            "Молочные продукты, яйца",
            "7000.00",
        )
    ]
    spb = rows(
        registry_db,
        """SELECT o.variant, ms.region FROM offers o
             JOIN marketplace_suppliers ms ON ms.id = o.marketplace_supplier_id
            WHERE o.title LIKE 'Масло сладко-сливочное%%' AND o.region = 'Санкт-Петербург'""",
    )
    assert spb == [(f"{DIST1}@{SPB}", "Санкт-Петербург")]  # nationwide supplier: copy in SPb
    (signal,) = rows(
        registry_db, "SELECT signal FROM company_activity_signals WHERE source = 'napolke'"
    )
    assert signal == (
        "Продаёт на napolke.ru: товаров — 3, регионов — 2, прайс обновлён — 01.12.2026",
    )


def test_parse_is_idempotent(registry_db, tmp_path):
    crawl(registry_db, FakeApi(), tmp_path)
    run_parse(registry_db)
    second = run_parse(registry_db)
    assert (second.inserted, second.updated) == (0, 6)
    assert rows(registry_db, "SELECT count(*) FROM marketplace_suppliers") == [(3,)]
    assert rows(registry_db, "SELECT count(*) FROM company_activity_signals") == [(1,)]


def test_fresh_price_lists_are_skipped(registry_db, tmp_path):
    crawl(registry_db, FakeApi(), tmp_path)
    api = FakeApi()
    summary = crawl(registry_db, api, tmp_path)
    assert (summary.price_lists_fetched, summary.price_lists_fresh) == (0, 2)
    assert not any(p.endswith("/search/catalog") for p, _ in api.calls)
    assert not any(p.endswith("/get-info-for-client") for p, _ in api.calls)


def test_limit(registry_db, tmp_path):
    summary = crawl(registry_db, FakeApi(), tmp_path, limit=1)
    assert summary.price_lists_fetched == 1


@pytest.mark.parametrize(
    ("api", "fragment"),
    [(FakeApi(status=403), "403"), (FakeApi(html_instead_of_json=True), "JSON")],
)
def test_stops_when_refused_or_changed(registry_db, tmp_path, api, fragment):
    summary = crawl(registry_db, api, tmp_path)
    assert summary.blocked and fragment in summary.blocked
