"""Map points (FS-18): city directory parsing, matching, geocoding on the test database."""

import pytest

from scraper.places.load import geocode, import_places
from scraper.places.parse import Geocoder, parse_city_csv, place_key

HEADER = (
    "address,postal_code,country,federal_district,region_type,region,area_type,area,city_type,"
    "city,settlement_type,settlement,kladr_id,fias_id,fias_level,capital_marker,okato,oktmo,"
    "tax_office,timezone,geo_lat,geo_lon,population,foundation_year\n"
)
ROWS = [
    # address, region_type, region, city, fias_id, fias_level, capital_marker, lat, lon, population
    (
        "г Москва",
        "г",
        "Москва",
        "",
        "0c5b2444-70a0-4932-980c-b4dc0d3f02b5",
        "1",
        "0",
        "55.754",
        "37.620",
        "12655050",
    ),
    (
        "Белгородская обл, г Белгород",
        "обл",
        "Белгородская",
        "Белгород",
        "02e9c019-ab4d-4fa0-928e-d6c0a41dc256",
        "4",
        "2",
        "50.596",
        "36.588",
        "384425",
    ),
    (
        "Белгородская обл, г Губкин",
        "обл",
        "Белгородская",
        "Губкин",
        "a5f1e7c6-0000-4000-8000-000000000001",
        "4",
        "1",
        "51.284",
        "37.546",
        "86000",
    ),
    (
        "Чукотский АО, г Анадырь",
        "АО",
        "Чукотский",
        "Анадырь",
        "a5f1e7c6-0000-4000-8000-000000000002",
        "4",
        "2",
        "64.733",
        "177.509",
        "15000",
    ),
    (
        "Тверская обл, г Королёв",
        "обл",
        "Тверская",
        "Королёв",
        "a5f1e7c6-0000-4000-8000-000000000003",
        "4",
        "0",
        "56.0",
        "36.0",
        "1000",
    ),
    (
        "broken",
        "обл",
        "Тверская",
        "Нигде",
        "a5f1e7c6-0000-4000-8000-000000000004",
        "4",
        "0",
        "0",
        "0",
        "",
    ),
]


def city_csv(tmp_path):
    path = tmp_path / "city.csv"
    lines = [HEADER]
    for addr, rtype, region, city, fias, level, cap, lat, lon, pop in ROWS:
        lines.append(
            f'"{addr}",,Россия,,{rtype},{region},,,г,{city},,,,{fias},{level},{cap},,,,,'
            f"{lat},{lon},{pop},\n"
        )
    path.write_text("".join(lines), encoding="utf-8")
    return path


@pytest.mark.parametrize(
    ("name", "key"),
    [
        ("г. Калининград", "калининград"),
        ("пгт Свердловский", "свердловский"),
        ("Королёв", "королев"),
        ("с. Чигири", "чигири"),
        (None, None),
        ("", None),
    ],
)
def test_place_key(name, key):
    assert place_key(name) == key


def test_city_csv(tmp_path):
    rows = {r.name: r for r in parse_city_csv(city_csv(tmp_path))}
    assert "Нигде" not in rows  # coordinates outside Russia
    assert rows["Москва"].is_region_centre and rows["Москва"].region_key == "москва"
    assert rows["Белгород"].is_region_centre and not rows["Губкин"].is_region_centre
    assert rows["Белгород"].region_key == "белгородская"


def test_geocoder_city_region_and_federal():
    geo = Geocoder(
        [
            (1, "31", "Белгород", True, 50.6, 36.6, 384425),
            (2, "31", "Губкин", False, 51.3, 37.5, 86000),
            (3, "77", "Москва", True, 55.75, 37.62, 12655050),
            (4, "69", "Королёв", False, 56.0, 36.0, 1000),  # no centre marked: most populous
        ]
    )
    assert geo.locate("31", "г. Губкин").place_id == 2
    assert geo.locate("31", "г. Губкин").precision == "city"
    assert geo.locate("31", None, "с. Чигири").precision == "region"  # village -> centre
    assert geo.locate("31", None, "с. Чигири").place_id == 1
    assert geo.locate("77", None, None).precision == "city"  # federal city
    assert geo.locate("69", "Тверь").place_id == 4
    assert geo.locate("99") is None and geo.locate(None, "Губкин") is None


# --- test database ------------------------------------------------------------------------


def rows(conn, sql, params=()):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@pytest.fixture
def geo_db(db):
    db.execute("DELETE FROM places")
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO import_runs (source, source_url, archive_name, data_date,
                                        schema_version, status)
               VALUES ('rmsp', 'x', 'x', '2026-11-10', 'x', 'success') RETURNING id"""
        )
        (run_id,) = cur.fetchone()
        for inn, code, region, city, locality in [
            ("7700000001", "31", "БЕЛГОРОДСКАЯ ОБЛАСТЬ", "г. Губкин", None),
            ("7700000002", "31", "Белгородская обл.", None, "с. Чигири"),
            ("7700000003", "77", "г. Москва", None, None),
            ("7700000004", "93", "Донецкая Народная Республика", "г. Донецк", None),
        ]:
            cur.execute(
                """INSERT INTO companies (inn, entity_type, name_full, okved_match, region_code,
                                          region, city, locality, first_seen_at, last_seen_at,
                                          last_import_run_id)
                   VALUES (%s, 'UL', 'X', 'main', %s, %s, %s, %s, '2026-11-10', '2026-11-10',
                           %s)""",
                (inn, code, region, city, locality, run_id),
            )
        cur.execute(
            """INSERT INTO offers (source, source_url, title, region, city, fetched_at, raw_path,
                                   import_run_id, first_seen_at, last_seen_at)
               VALUES ('productcenter', 'https://pc.test/1', 'Товар', 'Белгородская область',
                       'Губкин', now(), 'x', %s, now(), now()),
                      ('productcenter', 'https://pc.test/2', 'Товар', 'Московская область',
                       'Москва', now(), 'x', %s, now(), now())""",
            (run_id, run_id),
        )
        cur.execute(
            """INSERT INTO marketplace_suppliers (source, external_id, region_geo_id, region,
                                                  display_name, source_url, fetched_at,
                                                  import_run_id)
               VALUES ('napolke', '11-1', 'g1', 'Белгородская область', 'D', 'x', now(), %s),
                      ('napolke', '11-2', 'g2', 'Москва', 'D', 'x', now(), %s)""",
            (run_id, run_id),
        )
    db.commit()
    return db


def test_import_and_geocode(geo_db, tmp_path):
    summary = import_places(geo_db, city_csv(tmp_path))
    assert summary.places == 5
    assert "обл Белгородская" not in summary.unmatched_regions
    again = import_places(geo_db, city_csv(tmp_path))  # idempotent
    assert again.places == 5
    assert rows(geo_db, "SELECT count(*) FROM places") == [(5,)]

    result = geocode(geo_db)
    assert result.companies == {"city": 2, "region": 1, "none": 1}
    points = dict(
        rows(
            geo_db,
            """SELECT c.inn, p.name || '/' || c.geo_precision::text FROM companies c
                 JOIN places p ON p.id = c.place_id""",
        )
    )
    assert points == {
        "7700000001": "Губкин/city",
        "7700000002": "Белгород/region",
        "7700000003": "Москва/city",
    }
    offers = dict(
        rows(
            geo_db,
            """SELECT o.source_url, p.name || '/' || o.geo_precision::text
                                    FROM offers o JOIN places p ON p.id = o.place_id""",
        )
    )
    # Moscow under "Московская область" on the marketplace is still the city of Moscow
    assert offers == {"https://pc.test/1": "Губкин/city", "https://pc.test/2": "Москва/city"}
    ms = dict(rows(geo_db, "SELECT external_id, geo_precision::text FROM marketplace_suppliers"))
    assert ms == {"11-1": "region", "11-2": "city"}
