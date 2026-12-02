"""productcenter.ru parsers on saved real pages (tests/fixtures/productcenter, trimmed)."""

from datetime import date
from decimal import Decimal

import pytest
from conftest import FIXTURES

from scraper.common.crawler import looks_blocked
from scraper.productcenter.parse import (
    Contact,
    last_page_number,
    parse_card,
    parse_catalog,
    parse_price,
    valid_inn,
)

PC = FIXTURES / "productcenter"
SECTION = "https://productcenter.ru/products/catalog-produkty-pitaniia-45"
CARD_URL = "https://productcenter.ru/products/106513/solianka-kholmovaia-ekstrakt"
OLD_CARD_URL = "https://productcenter.ru/products/16106/pielmieni"


def page(name: str) -> bytes:
    return (PC / name).read_bytes()


def test_catalog_lists_cards_and_pagination():
    result = parse_catalog(page("catalog_page_150.html"), SECTION + "/page-150")
    assert len(result.card_urls) == 48
    assert (
        result.card_urls[0]
        == "https://productcenter.ru/products/30478/makaronnoie-izdieliie-viermishiel-dlinnaia"
    )
    assert all(u.startswith("https://productcenter.ru/products/") for u in result.card_urls)
    assert SECTION + "/page-151" in result.page_urls
    assert last_page_number(result.page_urls) == 295


def test_card_with_price_and_company_details():
    card = parse_card(page("card_106513.html"), CARD_URL)
    assert card.title == "Экстракт солянки холмовой в капсулах"
    assert card.external_id == "106513"
    assert (card.price_from, card.currency, card.price_text) == (
        Decimal("260"),
        "RUB",
        "Цена от 260 ₽",
    )
    assert card.min_batch == "от 1 шт"
    assert (card.region, card.city) == ("Алтайский край", "Барнаул")
    assert card.category == "Диетическое питание"
    assert card.category_path == "Продукты питания / Диетическое питание / БАД"
    assert card.supplier_inn == "2223045619"
    assert card.supplier_ogrn == "1042202063111"
    assert card.supplier_legal_name == 'ООО "НПФ "ПЧЕЛА И ЧЕЛОВЕК"'
    assert card.supplier_name == "Производитель продуктов пчеловодства «Пчела и человек»"
    assert (
        card.supplier_url == "https://productcenter.ru/producers/23708/pchiela-i-chieloviek-npf-ooo"
    )
    assert card.edited_at == date(2024, 9, 11)
    assert "оптом от 5000 руб" in card.min_order
    assert card.delivery.startswith("Доставка по России")
    assert Contact("phone", "+7 (923) 644-4275", "Телефон") in card.contacts
    assert Contact("messenger", "+7 (923) 644-4275", "WhatsApp") in card.contacts
    assert Contact("email", "beeandman@mail.ru", "Электронная почта") in card.contacts
    assert Contact("website", "www.beeandman.ru", "Официальный сайт") in card.contacts
    assert (
        Contact(
            "address",
            "656039, Алтайский край, г Барнаул, Железнодорожный р-н, Авиационный проезд, д 39",
            "Юридический адрес",
        )
        in card.contacts
    )


def test_old_card_without_price_or_company_details():
    card = parse_card(page("card_16106.html"), OLD_CARD_URL)
    assert card.title == "Пельмени"
    assert card.price_from is None and card.price_text == "Цена договорная"
    assert card.min_batch == "Опт"
    assert card.supplier_inn is None and card.supplier_ogrn is None
    phones = [c.value for c in card.contacts if c.kind == "phone"]
    assert phones == ["(3952) 347-600", "(3952) 374-601", "(3952) 75-69-59"]
    assert card.edited_at == date(2013, 12, 16)


def test_not_a_card():
    assert parse_card(page("not_found.html"), OLD_CARD_URL) is None


@pytest.mark.parametrize("name", ["card_106513.html", "card_16106.html", "catalog_page_150.html"])
def test_real_pages_do_not_look_blocked(name):
    assert looks_blocked(page(name)) is False


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Цена от 7,50 ₽", (Decimal("7.50"), "RUB", None)),
        ("Цена от 1 550 ₽", (Decimal("1550"), "RUB", None)),
        ("Цена от 1\xa0550\xa0₽/кг", (Decimal("1550"), "RUB", "кг")),
        ("Цена договорная", (None, None, None)),
        ("Цена от 0 ₽", (None, None, None)),
        (None, (None, None, None)),
    ],
)
def test_price(raw, expected):
    assert parse_price(raw) == expected


@pytest.mark.parametrize(
    ("inn", "ok"),
    [
        ("2223045619", True),
        ("2223045618", False),
        ("7707083893", True),
        ("500100732259", True),
        ("500100732258", False),
        ("12345", False),
        (None, False),
    ],
)
def test_inn_checksum(inn, ok):
    assert valid_inn(inn) is ok
