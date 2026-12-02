"""Pure parsers for napolke.ru API responses (JSON). Responses are untrusted: only known fields
are read, every text is length-capped, numbers are validated."""

import json
import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from ..common.inn import valid_inn
from . import BASE_URL, FOOD_ROOTS

MAX_TEXT = 500
WEEKDAYS = [
    ("monday", "пн"),
    ("tuesday", "вт"),
    ("wednesday", "ср"),
    ("thursday", "чт"),
    ("friday", "пт"),
    ("saturday", "сб"),
    ("sunday", "вс"),
]
PAY_TYPES = {
    "CASHLESS": "безналичный расчёт",
    "CASH": "наличные",
    "CREDIT_OFFLINE": "кредит",
    "CARD": "картой",
}
SEO_NAME = re.compile(r"^[a-z0-9_-]{1,300}$")
# Supplier ids become file and folder names of the raw copy: anything else is rejected.
SUPPLIER_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def supplier_id(value: object) -> str | None:
    return value if isinstance(value, str) and SUPPLIER_ID.match(value) else None


class ApiError(RuntimeError):
    """The API answered something other than its usual JSON (changed or refused)."""


@dataclass(frozen=True)
class SupplierTerms:
    external_id: str
    display_name: str
    min_order_cost: Decimal | None
    delivery_cost: Decimal | None
    nearest_delivery_date: date | None
    delivery_days: str | None
    unloading: str | None
    payment_types: str | None
    deferment_days: int | None
    vat: bool | None
    rating: Decimal | None


@dataclass(frozen=True)
class SupplierInfo:
    external_id: str
    display_name: str | None
    legal_name: str | None
    inn: str | None
    ogrn: str | None
    kpp: str | None


@dataclass(frozen=True)
class Product:
    external_id: str
    title: str
    url: str
    supplier_id: str
    price: Decimal | None
    unit: str | None
    pack: str | None
    category: str | None
    category_path: str | None
    description: str | None
    edited_at: date | None


def load_json(body: bytes) -> list | dict:
    """The `data` of a successful response; ApiError for anything else."""
    try:
        doc = json.loads(body)
    except ValueError as exc:
        raise ApiError("not JSON (the API may have changed)") from exc
    if not isinstance(doc, dict) or doc.get("result") != 0 or "data" not in doc:
        raise ApiError(f"unexpected response: {str(doc)[:200]}")
    return doc["data"]


def text(value: object, limit: int = MAX_TEXT) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = re.sub(r"\s+", " ", value).strip()
    return cleaned[:limit] or None


def money(value: object) -> Decimal | None:
    if isinstance(value, dict):
        value = value.get("amount")
    if value is None or isinstance(value, bool):
        return None
    try:
        amount = Decimal(str(value))
    except InvalidOperation:
        return None
    return amount if Decimal(0) <= amount < Decimal("1e12") else None


def day(value: object) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value).date()
    except ValueError:
        return None


def weekdays(days: object) -> str | None:
    """{"monday": true, ..., "sunday": false} -> "пн–сб"; all days -> "ежедневно"."""
    if not isinstance(days, dict):
        return None
    on = [i for i, (key, _) in enumerate(WEEKDAYS) if days.get(key) is True]
    if not on:
        return None
    if len(on) == 7:
        return "ежедневно"
    runs: list[list[int]] = []
    for i in on:
        if runs and runs[-1][-1] == i - 1:
            runs[-1].append(i)
        else:
            runs.append([i])
    parts = []
    for run in runs:
        first, last = WEEKDAYS[run[0]][1], WEEKDAYS[run[-1]][1]
        if len(run) == 1:
            parts.append(first)
        elif len(run) == 2:
            parts.append(f"{first}, {last}")
        else:
            parts.append(f"{first}–{last}")
    return ", ".join(parts)


def pay_types(payment: object) -> tuple[str | None, int | None]:
    if not isinstance(payment, dict):
        return None, None
    types = [t for t in payment.get("payTypes") or [] if isinstance(t, str)]
    order = list(PAY_TYPES)
    types.sort(key=lambda t: order.index(t) if t in order else len(order))  # stable output
    names = [PAY_TYPES.get(t, t.lower()) for t in types]
    deferment = payment.get("defermentPeriod")
    deferment = deferment if isinstance(deferment, int) and 0 <= deferment < 1000 else None
    return text(", ".join(dict.fromkeys(names))), deferment


# --- categories ---------------------------------------------------------------------------


def parse_categories(data: list) -> dict[int, tuple[str, int]]:
    """id -> (name, root id)."""
    out: dict[int, tuple[str, int]] = {}
    for item in data if isinstance(data, list) else []:
        cid, parents, name = item.get("id"), item.get("allParentIds") or [0], text(item.get("name"))
        if isinstance(cid, int) and name:
            root = parents[1] if len(parents) > 1 and isinstance(parents[1], int) else cid
            out[cid] = (name, root)
    return out


def food_category(ids: object, categories: dict[int, tuple[str, int]]) -> tuple[str, str] | None:
    """(root name, path) of the first food category of a product; None if not food."""
    for cid in ids if isinstance(ids, list) else []:
        known = categories.get(cid)
        root = known[1] if known else (cid if cid in FOOD_ROOTS else None)
        if root in FOOD_ROOTS:
            leaf = known[0] if known else FOOD_ROOTS[root]
            path = FOOD_ROOTS[root] if cid == root else f"{FOOD_ROOTS[root]} / {leaf}"
            return FOOD_ROOTS[root], path
    return None


# --- suppliers ----------------------------------------------------------------------------


def parse_suppliers_in_region(data: list) -> list[SupplierTerms]:
    out = []
    for item in data if isinstance(data, list) else []:
        sid, name = supplier_id(item.get("id")), text(item.get("displayName"), 200)
        if not sid or not name:
            continue
        delivery = item.get("deliveryInfo") or {}
        payment, deferment = pay_types(delivery.get("paymentInfo"))
        unloading = "; ".join(
            u["name"] for u in delivery.get("unloading_terms") or [] if text(u.get("name"))
        )
        tax = item.get("taxationSystem") or {}
        rating = money(item.get("supplier_user_rating"))
        out.append(
            SupplierTerms(
                external_id=sid,
                display_name=name,
                min_order_cost=money(item.get("minOrderCostDetails") or item.get("minOrderCost")),
                delivery_cost=money(delivery.get("deliveryPriceDetails")),
                nearest_delivery_date=day(delivery.get("nearestDeliveryDate")),
                delivery_days=weekdays(delivery.get("deliveryDays")),
                unloading=text(unloading),
                payment_types=payment,
                deferment_days=deferment,
                vat=tax.get("vatTaxation") if isinstance(tax.get("vatTaxation"), bool) else None,
                rating=rating if rating is not None and rating <= 5 else None,
            )
        )
    return out


_NEXT_PUSH = re.compile(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)')


def parse_suppliers_page(body: bytes) -> list[SupplierTerms]:
    """Suppliers of the chosen region from the /suppliers page: Next.js streams the page data as
    JSON-string chunks (`self.__next_f.push([1, "..."])`) holding `{"suppliers": [...]}`."""
    html = body.decode("utf-8", "replace")
    try:
        stream = "".join(json.loads(f'"{chunk}"') for chunk in _NEXT_PUSH.findall(html))
    except ValueError as exc:
        raise ApiError("unreadable page data on /suppliers") from exc
    found = re.search(r'\{"suppliers":\s*\[', stream)
    if not found:
        raise ApiError("no supplier list on /suppliers (the page may have changed)")
    try:
        items, _ = json.JSONDecoder().raw_decode(stream, found.end() - 1)
    except ValueError as exc:
        raise ApiError("broken supplier list on /suppliers") from exc
    return parse_suppliers_in_region(items)


def parse_supplier_info(data: dict) -> SupplierInfo:
    if not isinstance(data, dict) or not supplier_id(data.get("id")):
        raise ApiError("supplier info without a valid id")
    inn = text(data.get("inn"), 12)
    ogrn = text(data.get("ogrn"), 15)
    kpp = text(data.get("kpp"), 9)
    return SupplierInfo(
        external_id=data["id"],
        display_name=text(data.get("displayName"), 200),
        legal_name=text(data.get("name"), 300),
        inn=inn if valid_inn(inn) else None,
        ogrn=ogrn if ogrn and ogrn.isdigit() and len(ogrn) in (13, 15) else None,
        kpp=kpp if kpp and kpp.isdigit() and len(kpp) == 9 else None,
    )


# --- price list ---------------------------------------------------------------------------


def _unit(value: object) -> str | None:
    unit = text(value, 20)
    return unit.rstrip(".") if unit else None


def _describe(item: dict) -> str | None:
    attrs = item.get("attributes") or {}
    parts = []
    if text(item.get("brand_name")):
        parts.append(f"бренд: {text(item['brand_name'], 100)}")
    country = (attrs.get("country") or {}).get("val")
    if text(country):
        parts.append(f"страна: {text(country, 60)}")
    for key, label in (("weight", "вес"), ("expiration", "срок годности")):
        a = attrs.get(key) or {}
        if isinstance(a.get("val"), int | float) and text(a.get("ui_um")):
            parts.append(f"{label}: {a['val']:g} {text(a['ui_um'], 10)}")
    temperature = ((attrs.get("logistics") or {}).get("ui") or {}).get("temperature")
    if text(temperature):
        parts.append(f"хранение: {text(temperature, 30)}")
    return text("; ".join(parts)) if parts else None


def parse_catalog_page(data: list, categories: dict[int, tuple[str, int]]) -> list[Product]:
    """Products of one price list page; each carries the requested supplier's offer."""
    out = []
    for item in data if isinstance(data, list) else []:
        offer = item.get("offer_with_min_price") or {}
        uuid, title = text(item.get("uuid"), 64), text(item.get("name"), 300)
        seo, supplier = item.get("seo_name"), supplier_id(offer.get("supplier_id"))
        if (
            not uuid
            or not title
            or not supplier
            or not (isinstance(seo, str) and SEO_NAME.match(seo))
        ):
            continue
        food = food_category(item.get("category_ids"), categories)
        pack = offer.get("deliveryUnit") or {}
        mult = pack.get("mult")
        out.append(
            Product(
                external_id=uuid,
                title=title,
                url=f"{BASE_URL}/catalog/product/{seo}",
                supplier_id=supplier,
                price=money(offer.get("priceDetails") or item.get("priceDetails")),
                unit=_unit((item.get("deliveryUnit") or {}).get("um")),
                pack=text(pack.get("um"), 40) if isinstance(mult, int) and mult > 1 else None,
                category=food[0] if food else None,
                category_path=food[1] if food else None,
                description=_describe(item),
                edited_at=day(offer.get("pricelist_updated_date")),
            )
        )
    return out
