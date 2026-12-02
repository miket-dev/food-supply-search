"""Parse the SME registry archive into company records. Pure functions: no database access.

The archive holds thousands of XML files (~23 GB unpacked); they are streamed straight from
the ZIP (see common/xmlzip.py), nothing is extracted to disk.
"""

from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import IO

from lxml import etree

from ..common.xmlzip import iter_documents, map_members

# ВидСубМСП: 1 legal entity, 2 individual entrepreneur, 3 head of a peasant farm
ENTITY_TYPES = {"1": "UL", "2": "IP", "3": "KFH"}
NAME_PREFIX = {"IP": "ИП", "KFH": "Глава КФХ"}

# Address element types written before the name ("г. Москва"); the rest go after it
# ("Ленинградская обл.", "Всеволожский р-н").
_PREFIX_ADDRESS_TYPES = {"г.", "г", "Респ.", "респ.", "Респ", "город"}


# The import filter (todo-FS-1, D3 and E1). Codes are matched by prefix; exclusions win.
WHOLESALE_PREFIXES = ("46.3",)  # wholesale of food and beverages
PRODUCER_PREFIXES = tuple(f"10.{i}" for i in range(1, 9)) + ("11.",)  # food 10.1–10.8, drinks 11
EXCLUDED_PREFIXES = ("46.35",)  # wholesale of tobacco (10.9 animal feed is simply not listed)


def supplier_type_for(code: str) -> str | None:
    """'wholesale' or 'producer' if the ОКВЭД code is in the import filter, else None."""
    if code.startswith(EXCLUDED_PREFIXES):
        return None
    if code.startswith(WHOLESALE_PREFIXES):
        return "wholesale"
    if code.startswith(PRODUCER_PREFIXES):
        return "producer"
    return None


def matches_filter(code: str) -> bool:
    return supplier_type_for(code) is not None


@dataclass(frozen=True, slots=True)
class OkvedRecord:
    kind: str  # declared | reported
    code: str
    name: str | None
    is_main: bool
    version: str | None


@dataclass(frozen=True, slots=True)
class ProductRecord:
    code: str
    name: str
    innovative: bool


@dataclass(frozen=True, slots=True)
class CompanyRecord:
    inn: str
    entity_type: str  # UL | IP | KFH
    ogrn: str | None
    name_full: str
    name_short: str | None
    region_code: str | None
    region: str | None
    district: str | None
    city: str | None
    locality: str | None
    msp_category: int | None
    msp_included_at: date | None
    is_new_msp: bool
    employees: int | None
    okved_main: str | None
    okved_main_name: str | None
    okved_match: str  # main | extra | none
    supplier_type: str  # wholesale | producer | other
    okveds: tuple[OkvedRecord, ...]
    products: tuple[ProductRecord, ...]


@dataclass(frozen=True, slots=True)
class MemberResult:
    docs_read: int
    companies: list[CompanyRecord]


def _date(value: str | None) -> date | None:
    return datetime.strptime(value, "%d.%m.%Y").date() if value else None


def _int(value: str | None) -> int | None:
    return int(value) if value not in (None, "") else None


def _clean(value: str | None) -> str | None:
    """Collapse whitespace (product names contain tabs and line breaks)."""
    if value is None:
        return None
    text = " ".join(value.split())
    return text or None


def _address_part(parent: etree._Element, tag: str, prefix_default: bool) -> str | None:
    el = parent.find(tag)
    if el is None:
        return None
    name, kind = _clean(el.get("Наим")), _clean(el.get("Тип"))
    if not name:
        return None
    if not kind:
        return name
    prefix = kind in _PREFIX_ADDRESS_TYPES or (prefix_default and kind not in {"р-н"})
    return f"{kind} {name}" if prefix else f"{name} {kind}"


def _okveds(block: etree._Element | None, kind: str) -> list[OkvedRecord]:
    if block is None:
        return []
    result: list[OkvedRecord] = []
    seen: set[str] = set()
    for el in block:
        if el.tag not in ("СвОКВЭДОсн", "СвОКВЭДДоп"):
            continue
        code = el.get("КодОКВЭД")
        if not code or code in seen:
            continue
        seen.add(code)
        result.append(
            OkvedRecord(
                kind=kind,
                code=code,
                name=_clean(el.get("НаимОКВЭД")),
                is_main=el.tag == "СвОКВЭДОсн",
                version=el.get("ВерсОКВЭД"),
            )
        )
    return result


def parse_document(
    doc: etree._Element, known_inns: frozenset[str] | set[str], exclude_ip: bool
) -> CompanyRecord | None:
    """Return a record when the business matches the filter or was imported before, else None.

    Matching uses the declared codes (СвОКВЭД) only; reported codes are stored, not matched.
    """
    entity_type = ENTITY_TYPES.get(doc.get("ВидСубМСП", ""))
    if entity_type is None or (exclude_ip and entity_type != "UL"):
        return None

    if entity_type == "UL":
        org = doc.find("ОргВклМСП")
        if org is None:
            return None
        inn, ogrn = org.get("ИННЮЛ"), org.get("ОГРН")
        name_full = _clean(org.get("НаимОрг"))
        name_short = _clean(org.get("НаимОргСокр"))
    else:
        person = doc.find("ИПВклМСП")
        if person is None:
            return None
        inn, ogrn = person.get("ИННФЛ"), person.get("ОГРНИП")
        fio = person.find("ФИОИП")
        parts = [] if fio is None else [fio.get(k) for k in ("Фамилия", "Имя", "Отчество")]
        name_full = " ".join([NAME_PREFIX[entity_type], *[p for p in parts if p]])
        name_short = None
    if not inn or not name_full:
        return None

    declared = _okveds(doc.find("СвОКВЭД"), "declared")
    main = next((o for o in declared if o.is_main), None)
    main_type = supplier_type_for(main.code) if main is not None else None
    if main_type is not None:
        okved_match, supplier_type = "main", main_type
    elif any(matches_filter(o.code) for o in declared if not o.is_main):
        okved_match, supplier_type = "extra", "other"
    elif inn in known_inns:
        okved_match, supplier_type = "none", "other"
    else:
        return None

    reported = _okveds(doc.find("СвОКВЭДотч"), "reported")
    products = tuple(
        ProductRecord(
            code=p.get("КодПрод", ""),
            name=_clean(p.get("НаимПрод")) or "",
            innovative=p.get("ПрОтнПрод") == "1",
        )
        for p in doc.iterfind("СвПрод")
        if p.get("КодПрод")
    )

    place = doc.find("СведМН")
    if place is None:
        region_code = region = district = city = locality = None
    else:
        region_code = place.get("КодРегион")
        region = _address_part(place, "Регион", prefix_default=False)
        district = _address_part(place, "Район", prefix_default=False)
        city = _address_part(place, "Город", prefix_default=True)
        locality = _address_part(place, "НаселПункт", prefix_default=True)

    return CompanyRecord(
        inn=inn,
        entity_type=entity_type,
        ogrn=ogrn,
        name_full=name_full,
        name_short=name_short,
        region_code=region_code,
        region=region,
        district=district,
        city=city,
        locality=locality,
        msp_category=_int(doc.get("КатСубМСП")),
        msp_included_at=_date(doc.get("ДатаВклМСП")),
        is_new_msp=doc.get("ПризНовМСП") == "1",
        employees=_int(doc.get("ССЧР")),
        okved_main=main.code if main else None,
        okved_main_name=main.name if main else None,
        okved_match=okved_match,
        supplier_type=supplier_type,
        okveds=tuple(declared + reported),
        products=products,
    )


def parse_stream(
    source: IO[bytes], known_inns: frozenset[str] | set[str], exclude_ip: bool
) -> MemberResult:
    """Parse one registry XML file."""
    docs_read = 0
    companies: list[CompanyRecord] = []
    for doc in iter_documents(source, "Документ"):
        docs_read += 1
        record = parse_document(doc, known_inns, exclude_ip)
        if record is not None:
            companies.append(record)
    return MemberResult(docs_read=docs_read, companies=companies)


def parse_archive(
    archive: Path,
    known_inns: Iterable[str] = (),
    exclude_ip: bool = False,
    workers: int = 1,
) -> Iterator[MemberResult]:
    """Yield one result per XML member. workers > 1 parses members in separate processes."""
    context = {"known_inns": frozenset(known_inns), "exclude_ip": exclude_ip}
    return map_members(archive, parse_stream, context, workers)
