"""Parse Rosstat price workbooks (openpyxl, read-only, values only — no formulas or macros).

Three layouts:
- consumer prices (`sred_potreb_cen_MM-YYYY.xlsx`): one sheet per month `MM(YYYY)`; rows are
  territories (ОКАТО code, name), columns are goods (code row, then "name, unit" row);
- agricultural producer prices (`cena_sx_MM-YYYY.xlsx`, sheet `7.1`) and industrial producer
  prices (`Proizvoditeli_Cena_MM-YYYY.xlsx`, sheet `9`): blocks of a product row (name, ОКПД2
  code[, unit]) followed by territory rows with one column per month.

Only the latest month is returned (todo-FS-11 D2), only food and drinks (D1), only Russia,
federal districts and regions (D4).
"""

import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path

import openpyxl

MONTHS = [
    "январь",
    "февраль",
    "март",
    "апрель",
    "май",
    "июнь",
    "июль",
    "август",
    "сентябрь",
    "октябрь",
    "ноябрь",
    "декабрь",
]
MAX_TEXT = 300
CONSUMER_FOOD_MAX_CODE = 3600  # 36xx and above: catering, textiles, other non-food goods
# Agricultural products that are not food: fibre, fodder, horses, wool, pelts.
AGRI_NOT_FOOD = ("01.16", "01.19", "01.43", "01.45.30", "01.49.19.00")
# Industrial 10.*/11.* items that are not food: animal feed, feed meal, oilcake, molasses, pulp,
# services.
INDUSTRIAL_NOT_FOOD = (
    "10.91",
    "10.92",
    "10.20.41",
    "10.13.16",
    "10.41.41",
    "10.81.14",
    "10.81.20",
    "10.81.9",
)


class UnsupportedFileError(ValueError):
    pass


@dataclass(frozen=True)
class Price:
    kind: str  # consumer | producer_agri | producer_industrial
    product_code: str
    product_name: str
    unit: str | None
    price: Decimal
    price_per_kg: Decimal | None
    territory_code: str | None
    territory_name: str
    territory_level: str  # country | district | region
    period: date


def text(value: object, limit: int = MAX_TEXT) -> str | None:
    if value is None:
        return None
    cleaned = re.sub(r"\s+", " ", str(value)).strip()
    return cleaned[:limit] or None


def number(value: object) -> Decimal | None:
    """Rosstat cells: numbers, '...', '-', '…', footnote marks ('131701)')."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        amount = Decimal(str(value))
    else:
        raw = str(value).strip().replace(" ", "").replace(",", ".")
        match = re.fullmatch(r"(\d+(?:\.\d+)?)(?:\d\))?", raw)
        if not match:
            return None
        try:
            amount = Decimal(match.group(1))
        except InvalidOperation:
            return None
    return amount.quantize(Decimal("0.01")) if Decimal(0) < amount < Decimal("1e11") else None


def per_kg(price: Decimal, unit: str | None) -> Decimal | None:
    """Price per kg for weight units: 'кг', '200 г', 'т', 'тонн'."""
    if not unit:
        return None
    match = re.fullmatch(r"(\d+(?:[.,]\d+)?)?\s*(кг|г|т|тонн|тонна)\.?", unit.strip().lower())
    if not match:
        return None
    amount = Decimal(match.group(1).replace(",", ".")) if match.group(1) else Decimal(1)
    kg = {"кг": Decimal(1), "г": Decimal("0.001")}.get(match.group(2), Decimal(1000)) * amount
    return (price / kg).quantize(Decimal("0.01")) if kg else None


def district_name(name: str) -> str:
    """'Сибирский федеральный округ (с 03.11.2018)' -> 'Сибирский федеральный округ'."""
    return re.sub(r"\s*\(с \d{2}\.\d{2}\.\d{4}\)", "", name).strip()


def territory_level(name: str, code: str | None = None) -> str | None:
    """country / district / region; None for cities and towns (not loaded, D4)."""
    lowered = name.lower()
    if code == "643" or lowered == "российская федерация":
        return "country"
    if "федеральный округ" in lowered and "(" not in lowered.split("федеральный округ")[0]:
        return "district"
    if code is None:
        # Producer tables list Russia, districts and regions; "X (кроме Y)" composites repeat the
        # plain region rows and are dropped.
        return None if "кроме" in lowered else "region"
    # ОКАТО: regions end with nine zeros; autonomous okrugs inside an oblast look like XX1Y0000000
    # (11100…, 71100…, 71140…). Cities and towns (11111…, 71131…) and "X (кроме Y)" composites
    # (11001…, 71001…) are not loaded: the plain region rows cover them.
    if code.endswith("000000000") or (code[2] == "1" and code[4] == "0" and code[5:] == "000000"):
        return "region"
    return None


def _period_from_name(path: Path) -> tuple[int, int]:
    match = re.search(r"_(\d{2})-(\d{4})\.xlsx$", path.name)
    if not match:
        raise UnsupportedFileError(f"expected <name>_MM-YYYY.xlsx, got {path.name}")
    return int(match.group(1)), int(match.group(2))


def kind_of(path: Path) -> str:
    name = path.name.lower()
    if name.startswith("sred_potreb_cen_"):
        return "consumer"
    if name.startswith("cena_sx_"):
        return "producer_agri"
    if name.startswith("proizvoditeli_cena_"):
        return "producer_industrial"
    raise UnsupportedFileError(f"unknown Rosstat file: {path.name}")


def parse_file(path: Path) -> list[Price]:
    kind = kind_of(path)
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if kind == "consumer":
            return parse_consumer(workbook)
        sheet = "7.1" if kind == "producer_agri" else "9"
        if sheet not in workbook.sheetnames:
            raise UnsupportedFileError(f"sheet {sheet} not found in {path.name}")
        return parse_producer(workbook[sheet], kind, _period_from_name(path)[1])
    finally:
        workbook.close()


# --- consumer prices ----------------------------------------------------------------------


def parse_consumer(workbook) -> list[Price]:
    months = []
    for name in workbook.sheetnames:
        match = re.fullmatch(r"(\d{2})\((\d{4})\)", name)
        if match:
            months.append((int(match.group(2)), int(match.group(1)), name))
    if not months:
        raise UnsupportedFileError("no MM(YYYY) sheets")
    year, month, sheet = max(months)
    rows = workbook[sheet].iter_rows(values_only=True)
    codes = names = None
    for row in rows:
        if row and text(row[0]) == "Код территории":
            codes, names = row, next(rows)
            break
    if codes is None:
        raise UnsupportedFileError(f"no header row in sheet {sheet}")
    goods = []
    for col, (code, name) in enumerate(zip(codes, names, strict=False)):
        code_text = text(code, 20)
        if col < 2 or not code_text or not code_text.isdigit():
            continue
        if int(code_text) >= CONSUMER_FOOD_MAX_CODE:
            continue
        full = text(name) or code_text
        product, _, unit = full.rpartition(", ")
        goods.append((col, code_text, product or full, unit or None))
    period = date(year, month, 1)
    out = []
    for row in rows:
        code, name = text(row[0], 20), text(row[1]) if len(row) > 1 else None
        if not code or not name:
            continue
        level = territory_level(name, code)
        if level is None:
            continue
        if level == "district":
            name = district_name(name)
        for col, product_code, product, unit in goods:
            price = number(row[col]) if col < len(row) else None
            if price is not None:
                out.append(
                    Price(
                        "consumer",
                        product_code,
                        product,
                        unit,
                        price,
                        per_kg(price, unit),
                        code,
                        name,
                        level,
                        period,
                    )
                )
    return out


# --- producer prices ----------------------------------------------------------------------


def parse_producer(sheet, kind: str, year: int) -> list[Price]:
    rows = sheet.iter_rows(values_only=True)
    month_cols: dict[int, int] = {}
    unit_col = None
    for row in rows:
        cells = [(text(c) or "").lower() for c in row]
        found = {i: MONTHS.index(c) + 1 for i, c in enumerate(cells) if c in MONTHS}
        if found:
            month_cols = found
            unit_col = next((i for i, c in enumerate(cells) if c.startswith("единиц")), None)
            break
    if not month_cols:
        raise UnsupportedFileError("no month header")
    default_unit = "т" if kind == "producer_agri" else None  # agri tables are per tonne

    blocks: list[tuple[str, str, str | None, list[tuple]]] = []
    for row in rows:
        name = text(row[0]) if row else None
        code = text(row[1], 40) if len(row) > 1 else None
        if not name:
            continue
        if code:
            unit = text(row[unit_col], 30) if unit_col is not None and unit_col < len(row) else None
            blocks.append((code, name, unit or default_unit, []))
        elif blocks:
            blocks[-1][3].append(row)

    def is_food(code: str) -> bool:
        if kind == "producer_industrial":
            return code.startswith(("10.", "11.")) and not code.startswith(INDUSTRIAL_NOT_FOOD)
        return not code.startswith(AGRI_NOT_FOOD)

    # The latest month with any value in the sheet
    filled = [
        m
        for col, m in month_cols.items()
        if any(number(r[col]) for _, _, _, rs in blocks for r in rs if col < len(r))
    ]
    if not filled:
        return []
    month = max(filled)
    col = next(c for c, m in month_cols.items() if m == month)
    period = date(year, month, 1)
    out = []
    for code, product, unit, territory_rows in blocks:
        if not is_food(code):
            continue
        unit_text = "т" if unit in ("тонн", "тонна") else unit
        for row in territory_rows:
            name = text(row[0])
            level = territory_level(name) if name else None
            price = number(row[col]) if col < len(row) else None
            if not level or price is None:
                continue
            if level == "district":
                name = district_name(name)
            out.append(
                Price(
                    kind,
                    code,
                    product,
                    unit_text,
                    price,
                    per_kg(price, unit_text),
                    None,
                    name,
                    level,
                    period,
                )
            )
    return out


# --- regions ------------------------------------------------------------------------------

_STOP = {
    "республика",
    "респ",
    "область",
    "обл",
    "край",
    "автономный",
    "автономная",
    "округ",
    "ао",
    "аобл",
    "город",
    "г",
    "федерального",
    "значения",
    "чувашия",
    "югра",
    "алания",
}


def region_key(name: str) -> str | None:
    """A matching key for region names written differently by Rosstat and the registry:
    'Республика Адыгея' / 'АДЫГЕЯ РЕСПУБЛИКА' / 'респ. Адыгея' -> 'адыгея'. Composite rows
    ('Тюменская область (кроме …)') get no key: they are not a region of the registry."""
    lowered = name.lower().replace("ё", "е")
    if "кроме" in lowered:
        return None
    lowered = re.sub(r"\(.*?\)|/.*?/", " ", lowered)
    words = [w for w in re.findall(r"[а-яa-z]+(?:-[а-яa-z]+)*", lowered) if w not in _STOP]
    return words[0] if words else None
