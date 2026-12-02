"""Pure parsers for productcenter.ru pages: catalog listing and product card.

Pages are untrusted input: only text is extracted (no scripts run, no links followed here),
every value is length-capped, and the HTML parser never touches the network.
"""

import json
import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, InvalidOperation
from urllib.parse import urljoin, urlsplit

from lxml import html

BASE_URL = "https://productcenter.ru"
CARD_PATH = re.compile(r"^/products/(\d+)/[^/?#]+$")
MAX_TEXT = 4000
MAX_SHORT = 500

_PARSER = html.HTMLParser(encoding="utf-8", no_network=True, remove_comments=True)
_SPACES = re.compile(r"\s+")
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]")
_PRICE = re.compile(r"от\s*([\d\s]+(?:[.,]\d+)?)\s*₽\s*(?:/\s*([^\s<]{1,15}))?", re.IGNORECASE)
_EDITED = re.compile(r"Последнее редактирование:\s*(\d{4}-\d{2}-\d{2})")
_SENTENCE = re.compile(r"(?<=[.!?])\s+")
_MIN_ORDER = re.compile(
    r"минимальн\w*\s+(?:заказ|сумм|парти|объ[её]м)|заказ\w*\s+от\s|оптом\s+от\s", re.IGNORECASE
)
_DELIVERY = re.compile(r"доставк|самовывоз", re.IGNORECASE)

MESSENGERS = ("whatsapp", "telegram", "viber", "vk", "вконтакте", "skype")


@dataclass(frozen=True)
class Contact:
    kind: str  # phone | email | website | address | messenger | person | other
    value: str
    label: str | None = None
    is_person: bool = False


@dataclass
class Card:
    url: str
    external_id: str | None
    title: str
    category: str | None = None
    category_path: str | None = None
    price_from: Decimal | None = None
    price_text: str | None = None
    currency: str | None = None
    price_unit: str | None = None
    min_batch: str | None = None
    min_order: str | None = None
    delivery: str | None = None
    description: str | None = None
    region: str | None = None
    city: str | None = None
    supplier_name: str | None = None
    supplier_legal_name: str | None = None
    supplier_inn: str | None = None
    supplier_ogrn: str | None = None
    supplier_url: str | None = None
    edited_at: date | None = None
    contacts: list[Contact] = field(default_factory=list)


@dataclass(frozen=True)
class CatalogPage:
    card_urls: list[str]
    page_urls: list[str]  # other pages of the same listing, as linked by its pagination


def text(value: str | None, limit: int = MAX_SHORT) -> str | None:
    if value is None:
        return None
    cleaned = _SPACES.sub(" ", _CONTROL.sub("", value).replace("\xa0", " ")).strip()
    return cleaned[:limit] or None


def _el_text(el, limit: int = MAX_SHORT) -> str | None:
    return text(el.text_content(), limit) if el is not None else None


def _first(tree, xpath: str):
    found = tree.xpath(xpath)
    return found[0] if found else None


def absolute(href: str) -> str:
    return urljoin(BASE_URL + "/", href)


# --- catalog ------------------------------------------------------------------------------


def parse_catalog(body: bytes, page_url: str) -> CatalogPage:
    tree = html.fromstring(body, parser=_PARSER)
    cards: list[str] = []
    for href in tree.xpath(
        "//div[contains(concat(' ', @class, ' '), ' card_item ')]//a[@class='link']/@href"
    ):
        path = urlsplit(href).path
        if CARD_PATH.match(path):
            cards.append(absolute(path))
    listing = urlsplit(page_url).path
    listing = re.sub(r"/page-\d+$", "", listing)
    page_re = re.compile(re.escape(listing) + r"/page-(\d+)$")
    pages = sorted(
        {absolute(urlsplit(h).path) for h in tree.xpath("//a/@href") if page_re.match(h)},
        key=lambda u: int(u.rsplit("-", 1)[1]),
    )
    return CatalogPage(card_urls=list(dict.fromkeys(cards)), page_urls=pages)


def last_page_number(pages: list[str]) -> int:
    return max((int(u.rsplit("-", 1)[1]) for u in pages), default=1)


# --- card ---------------------------------------------------------------------------------


def parse_price(raw: str | None) -> tuple[Decimal | None, str | None, str | None]:
    """'Цена от 7,50 ₽' -> (7.50, 'RUB', None); 'Цена от 1 550 ₽/кг' -> (1550, 'RUB', 'кг');
    'Цена договорная' -> (None, None, None)."""
    if not raw:
        return None, None, None
    match = _PRICE.search(raw.replace("\xa0", " "))
    if not match:
        return None, None, None
    number = re.sub(r"\s", "", match.group(1)).replace(",", ".")
    try:
        value = Decimal(number)
    except InvalidOperation:
        return None, None, None
    if value <= 0 or value >= Decimal("1e12"):
        return None, None, None
    return value, "RUB", match.group(2)


def valid_inn(inn: str | None) -> bool:
    """Check digits of a 10-digit (legal entity) or 12-digit (individual) ИНН."""
    if not inn or not inn.isdigit() or len(inn) not in (10, 12):
        return False
    digits = [int(c) for c in inn]

    def check(weights: list[int], upto: int) -> int:
        return sum(w * d for w, d in zip(weights, digits[:upto], strict=True)) % 11 % 10

    if len(inn) == 10:
        return check([2, 4, 10, 3, 5, 9, 4, 6, 8], 9) == digits[9]
    return (
        check([7, 2, 4, 10, 3, 5, 9, 4, 6, 8], 10) == digits[10]
        and check([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8], 11) == digits[11]
    )


def _digits(value: str) -> int:
    return sum(c.isdigit() for c in value)


def _sentences(description: str | None, pattern: re.Pattern) -> str | None:
    if not description:
        return None
    found = [s for s in _SENTENCE.split(description) if pattern.search(s)]
    return text(" ".join(found)) if found else None


def _table(rows) -> list[tuple[str, object]]:
    out = []
    for tr in rows:
        tds = tr.xpath("./td")
        if len(tds) == 2:
            label = text(tds[0].text_content())
            if label:
                out.append((label, tds[1]))
    return out


def _contacts(tree) -> list[Contact]:
    contacts: list[Contact] = []
    rows = tree.xpath(
        "//div[@class='contact_information']/table[not(contains(@class, 'company_data'))]//tr"
    )
    for label, cell in _table(rows):
        name = label.lower()
        value = _el_text(cell)
        if not value:
            continue
        if name.startswith("телефон"):
            for part in re.split(r"[,;]", value):
                part = part.strip()
                if _digits(part) >= 6:
                    contacts.append(Contact("phone", part, label))
        elif any(m in name for m in MESSENGERS):
            if _digits(value) >= 6 or re.fullmatch(r"@?[\w.]{4,}", value):
                contacts.append(Contact("messenger", value, label))
        elif "почта" in name or "e-mail" in name or "email" in name:
            if re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
                contacts.append(Contact("email", value.lower(), label))
        elif "сайт" in name:
            contacts.append(Contact("website", value, label))
        elif "адрес" in name:
            value = value.strip(" ,")
            if value:
                contacts.append(Contact("address", value, label))
        elif "контактное лицо" in name or "менеджер" in name:
            contacts.append(Contact("person", value, label, is_person=True))
        else:
            contacts.append(Contact("other", value, label))
    return contacts


def _crumbs(tree) -> tuple[str | None, str | None, list[str]]:
    region = city = None
    categories: list[str] = []
    # Each crumb also holds a dropdown of sibling links: read only its itemprop link.
    for link in tree.xpath("//li[@itemprop='itemListElement']//a[@itemprop='item']"):
        href = link.get("href") or ""
        name = text(_first(link, ".//meta[@itemprop='name']/@content") or link.text_content())
        if not name or not href:
            continue
        if href.startswith("/products/catalog-"):
            categories.append(name)
        elif re.match(r"^/products/r-[^/]+/c-[^/]+$", href):
            city = name
        elif re.match(r"^/products/r-[^/]+$", href):
            region = name
    return region, city, categories


def _json_ld(tree) -> dict:
    for script in tree.xpath("//script[@type='application/ld+json']/text()"):
        try:
            data = json.loads(script)
        except ValueError:
            continue
        if isinstance(data, dict) and data.get("@type") == "Product":
            return data
    return {}


def parse_card(body: bytes, url: str) -> Card | None:
    """None when the page is not a product card (no title)."""
    tree = html.fromstring(body, parser=_PARSER)
    content = _first(tree, "//div[@class='iv_content']")
    title = _el_text(_first(content, "./h1")) if content is not None else None
    if not title:
        return None
    match = CARD_PATH.match(urlsplit(url).path)
    card = Card(url=url, external_id=match.group(1) if match else None, title=title)

    region, city, categories = _crumbs(tree)
    card.region, card.city = region, city
    if categories:
        card.category = categories[1] if len(categories) > 1 else categories[0]
        card.category_path = text(" / ".join(categories))

    card.price_text = _el_text(_first(tree, "//div[@class='iv_item_order']//div[@class='price']"))
    card.price_from, card.currency, card.price_unit = parse_price(card.price_text)
    card.min_batch = _el_text(_first(tree, "//span[contains(@class, 'min_party')]/b"))

    ld = _json_ld(tree)
    card.description = text(ld.get("description"), MAX_TEXT) if ld else None
    card.min_order = _sentences(card.description, _MIN_ORDER)
    card.delivery = _sentences(card.description, _DELIVERY)

    firm = _first(tree, "//div[@class='contact_firm_id']//a[@class='link']")
    if firm is not None:
        card.supplier_name = _el_text(firm)
        if firm.get("href"):
            card.supplier_url = absolute(urlsplit(firm.get("href")).path)

    details = dict(
        _table(tree.xpath("//div[@class='contact_information']/table[@class='company_data']//tr"))
    )
    inn = _el_text(details.get("ИНН"))
    card.supplier_inn = inn if valid_inn(inn) else None
    ogrn = _el_text(details.get("ОГРН"))
    card.supplier_ogrn = ogrn if ogrn and ogrn.isdigit() and len(ogrn) in (13, 15) else None
    card.supplier_legal_name = _el_text(details.get("Наименование"))

    card.contacts = _contacts(tree)
    legal_address = _el_text(details.get("Юридический адрес"))
    if legal_address:
        card.contacts.append(Contact("address", legal_address, "Юридический адрес"))

    edited = _EDITED.search(tree.text_content())
    if edited:
        try:
            card.edited_at = date.fromisoformat(edited.group(1))
        except ValueError:
            card.edited_at = None
    return card
