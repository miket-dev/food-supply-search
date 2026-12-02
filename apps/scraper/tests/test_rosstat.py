"""Rosstat price workbooks: parsing three layouts (small xlsx built here) and loading (test DB)."""

from datetime import date
from decimal import Decimal

import openpyxl
import pytest

from scraper.rosstat.load import run_import
from scraper.rosstat.parse import (
    UnsupportedFileError,
    number,
    parse_file,
    per_kg,
    region_key,
    territory_level,
)

# --- helpers ------------------------------------------------------------------------------


def consumer_book(path):
    wb = openpyxl.Workbook()
    wb.active.title = "Содержание"
    for sheet, factor in (("09(2026)", 1), ("10(2026)", 2)):
        ws = wb.create_sheet(sheet)
        ws.append(["К содержанию", None, "Средние потребительские цены"])
        ws.append([])
        ws.append([None, None, None, "на конец периода, рублей за единицу"])
        ws.append(["Код территории", "Наименование территории", "111", "1001", "3601", "4052"])
        ws.append(
            [
                None,
                None,
                "Говядина бескостная, кг",
                "Яйца куриные, 10 шт.",
                "Обед в ресторане, на 1 человека",
                "Полотенце личное, шт.",
            ]
        )
        ws.append(["643", "Российская Федерация", 1000 * factor, 100, 3000, 400])
        ws.append(["30", "Центральный федеральный округ", 1100 * factor, "...", 3100, 410])
        ws.append(["14000000000", "Белгородская область", 900 * factor, 95, 2900, 390])
        ws.append(["14401000000", "Белгород", 910 * factor, 96, 2950, 395])  # a city: skipped
        ws.append(
            ["71001000000", "Тюменская область (кроме Ханты-Мансийского АО)", 950, 99, 3000, 400]
        )
    wb.save(path)
    return path


def producer_book(path, sheet_name, rows, unit_column=False):
    wb = openpyxl.Workbook()
    wb.active.title = "Содержание"
    ws = wb.create_sheet(sheet_name)
    ws.append(["Средние цены производителей"])
    ws.append(["на конец периода, рублей за тонну"])
    header = ["", "ОКПД2"] + (["Единицы измерения"] if unit_column else [])
    ws.append(
        header
        + [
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
    )
    for row in rows:
        ws.append(row)
    wb.save(path)
    return path


# --- small functions ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (761.13, Decimal("761.13")),
        ("12050,98", Decimal("12050.98")),
        ("131701)", Decimal("13170")),
        ("...", None),
        ("-", None),
        ("…", None),
        (None, None),
        (0, None),
    ],
)
def test_number(value, expected):
    assert number(value) == expected


@pytest.mark.parametrize(
    ("unit", "expected"),
    [
        ("кг", Decimal("100.00")),
        ("т", Decimal("0.10")),
        ("200 г", Decimal("500.00")),
        ("л", None),
        ("10 шт.", None),
        (None, None),
    ],
)
def test_price_per_kg(unit, expected):
    assert per_kg(Decimal(100), unit) == expected


@pytest.mark.parametrize(
    ("name", "code", "level"),
    [
        ("Российская Федерация", "643", "country"),
        ("Сибирский федеральный округ (с 03.11.2018)", "34", "district"),
        ("Белгородская область", "14000000000", "region"),
        ("Ненецкий автономный округ (Архангельская область)", "11100000000", "region"),
        ("Белгород", "14401000000", None),
        ("Навля", "15238551000", None),
        ("Ямало-Ненецкий автономный округ (Тюменская область)", "71140000000", "region"),
        ("Сургут", "71136000000", None),
        ("Нарьян-Мар", "11111000000", None),
        ("Тюменская область (кроме ХМАО и ЯНАО)", "71001000000", None),
        ("Белгородская область", None, "region"),
    ],
)
def test_territory_level(name, code, level):
    assert territory_level(name, code) == level


@pytest.mark.parametrize(
    ("names", "key"),
    [
        (["Республика Адыгея", "АДЫГЕЯ РЕСПУБЛИКА", "респ. Адыгея", "Адыгея Республика"], "адыгея"),
        (["Республика Саха (Якутия)", "Саха /Якутия/ Республика"], "саха"),
        (["г. Москва", "Москва г", "Город Москва"], "москва"),
        (["Чувашская Республика", "Чувашская Республика - Чувашия"], "чувашская"),
        (
            [
                "Ханты-Мансийский автономный округ - Югра (Тюменская область)",
                "Ханты-Мансийский Автономный округ - Югра",
            ],
            "ханты-мансийский",
        ),
        (["Кемеровская область - Кузбасс", "КЕМЕРОВСКАЯ ОБЛАСТЬ"], "кемеровская"),
    ],
)
def test_region_key(names, key):
    assert {region_key(n) for n in names} == {key}


def test_composite_region_has_no_key():
    assert region_key("Тюменская область (кроме Ханты-Мансийского АО)") is None


# --- layouts ------------------------------------------------------------------------------


def test_consumer_latest_month_food_regions(tmp_path):
    prices = parse_file(consumer_book(tmp_path / "sred_potreb_cen_10-2026.xlsx"))
    assert {p.period for p in prices} == {date(2026, 10, 1)}
    assert {p.product_code for p in prices} == {"111", "1001"}  # catering, towels out
    assert "Белгород" not in {p.territory_name for p in prices}
    beef = {p.territory_name: p for p in prices if p.product_code == "111"}
    assert beef["Российская Федерация"].price == Decimal("2000.00")
    assert beef["Российская Федерация"].territory_level == "country"
    assert beef["Белгородская область"].unit == "кг"
    assert beef["Белгородская область"].price_per_kg == Decimal("1800.00")
    assert beef["Белгородская область"].product_name == "Говядина бескостная"
    eggs = {p.territory_name for p in prices if p.product_code == "1001"}
    assert "Центральный федеральный округ" not in eggs  # "..." skipped


def test_agri_latest_filled_month_and_food_only(tmp_path):
    rows = [
        ["Молоко сырое крупного рогатого скота", "01.41.20"],
        [
            "Российская Федерация",
            None,
            30000,
            31000,
            32000,
            33000,
            34000,
            35000,
            36000,
            37000,
            38000,
        ],
        [
            "Сибирский федеральный округ (с 03.11.2018)",
            None,
            29000,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            "390001)",
        ],
        ["Белгородская область", None, 31000, None, None, None, None, None, None, None, "-"],
        ["Волокно льна-долгунца", "01.16.19.111"],
        ["Российская Федерация", None, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    ]
    prices = parse_file(producer_book(tmp_path / "cena_sx_09-2026.xlsx", "7.1", rows))
    assert {p.period for p in prices} == {date(2026, 9, 1)}
    assert {p.product_code for p in prices} == {"01.41.20"}
    by = {p.territory_name: p for p in prices}
    assert set(by) == {"Российская Федерация", "Сибирский федеральный округ"}
    assert by["Сибирский федеральный округ"].price == Decimal("39000.00")
    assert by["Российская Федерация"].unit == "т"
    assert by["Российская Федерация"].price_per_kg == Decimal("38.00")


def test_industrial_units_and_food_only(tmp_path):
    rows = [
        ["Говядина замороженная", "10.11.31.110", "тонн"],
        [
            "Российская Федерация",
            None,
            None,
            500000,
            510000,
            520000,
            530000,
            540000,
            550000,
            560000,
            570000,
            580000,
        ],
        ["Вина столовые", "11.02.12", "дкл"],
        ["Российская Федерация", None, None, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2100],
        ["Лесоматериалы хвойных пород", "02.20.11", "плотн.м3"],
        ["Российская Федерация", None, None, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3300],
    ]
    path = producer_book(tmp_path / "Proizvoditeli_Cena_09-2026.xlsx", "9", rows, unit_column=True)
    prices = {p.product_code: p for p in parse_file(path)}
    assert set(prices) == {"10.11.31.110", "11.02.12"}
    assert prices["10.11.31.110"].price_per_kg == Decimal("580.00")
    assert prices["11.02.12"].unit == "дкл" and prices["11.02.12"].price_per_kg is None


def test_unknown_file_is_refused(tmp_path):
    path = tmp_path / "prices.xlsx"
    openpyxl.Workbook().save(path)
    with pytest.raises(UnsupportedFileError):
        parse_file(path)


# --- loader (test database) ---------------------------------------------------------------


def rows(conn, sql, params=()):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@pytest.fixture
def registry_db(db):
    db.execute("DELETE FROM market_prices")
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO import_runs (source, source_url, archive_name, data_date,
                                        schema_version, status)
               VALUES ('rmsp', 'x', 'x', '2026-11-10', 'x', 'success') RETURNING id"""
        )
        (run_id,) = cur.fetchone()
        cur.execute(
            """INSERT INTO companies (inn, entity_type, name_full, okved_match, region_code,
                                      region, first_seen_at, last_seen_at, last_import_run_id)
               VALUES ('7700000001', 'UL', 'A', 'main', '31', 'БЕЛГОРОДСКАЯ ОБЛАСТЬ',
                       '2026-11-10', '2026-11-10', %s)""",
            (run_id,),
        )
    db.commit()
    return db


def test_load_matches_regions_and_replaces(registry_db, tmp_path):
    path = consumer_book(tmp_path / "sred_potreb_cen_10-2026.xlsx")
    summary = run_import(registry_db, path)
    assert summary.rows == 5  # 3 territories × beef + 2 × eggs ("..." and composites skipped)
    assert (summary.regions, summary.regions_matched) == (1, 1)
    region = rows(
        registry_db,
        """SELECT region_code, territory_level::text, price::text, period::text
             FROM market_prices WHERE product_code = '111' AND territory_name LIKE 'Белгород%%'""",
    )
    assert region == [("31", "region", "1800.00", "2026-10-01")]
    again = run_import(registry_db, path)
    assert again.replaced == 5
    assert rows(registry_db, "SELECT count(*) FROM market_prices") == [(5,)]
    (run,) = rows(
        registry_db,
        "SELECT status::text FROM import_runs WHERE source = 'rosstat' ORDER BY id DESC LIMIT 1",
    )
    assert run == ("success",)


def test_dry_run_writes_nothing(registry_db, tmp_path):
    path = consumer_book(tmp_path / "sred_potreb_cen_10-2026.xlsx")
    summary = run_import(registry_db, path, dry_run=True)
    assert summary.rows == 5
    assert rows(registry_db, "SELECT count(*) FROM market_prices") == [(0,)]
