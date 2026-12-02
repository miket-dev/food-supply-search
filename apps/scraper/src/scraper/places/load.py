"""Load the city directory into places and set map points (FS-18). All values through COPY or
bound parameters; each step is one transaction and can be rerun."""

from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import psycopg
from psycopg import sql

from ..rosstat.load import registry_regions
from ..rosstat.parse import region_key
from .parse import Geocoder, parse_city_csv, place_key

# Marketplaces put Moscow under "Московская область" (and so on): a federal city named in the
# offer is its own region.
FEDERAL_CITY_REGION = {"москва": "77", "санкт-петербург": "78", "севастополь": "92"}


@dataclass
class ImportSummary:
    places: int = 0
    centres: int = 0
    regions_matched: int = 0
    unmatched_regions: list[str] = field(default_factory=list)


@dataclass
class GeocodeSummary:
    companies: Counter = field(default_factory=Counter)  # precision -> count
    offers: Counter = field(default_factory=Counter)
    marketplace_suppliers: Counter = field(default_factory=Counter)


def import_places(conn: psycopg.Connection, path: Path) -> ImportSummary:
    rows = parse_city_csv(path)
    regions = registry_regions(conn)
    summary = ImportSummary(places=len(rows), centres=sum(r.is_region_centre for r in rows))
    names = {r.region: regions.get(r.region_key or "") for r in rows}
    summary.regions_matched = sum(1 for code in names.values() if code)
    summary.unmatched_regions = sorted(n for n, code in names.items() if not code)
    conn.commit()  # end the read so the write below is its own transaction (temp tables drop)
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "CREATE TEMP TABLE stage_places (fias_id text PRIMARY KEY, name text, region text, "
            "region_code text, is_region_centre boolean, lat float8, lng float8, population int) "
            "ON COMMIT DROP"
        )
        with cur.copy(
            "COPY stage_places (fias_id, name, region, region_code, is_region_centre, lat, lng, "
            "population) FROM STDIN"
        ) as copy:
            seen = set()
            for r in rows:
                if r.fias_id in seen:
                    continue
                seen.add(r.fias_id)
                copy.write_row(
                    (
                        r.fias_id,
                        r.name,
                        r.region,
                        names.get(r.region),
                        r.is_region_centre,
                        r.lat,
                        r.lng,
                        r.population,
                    )
                )
        cur.execute(
            """INSERT INTO places (fias_id, name, region, region_code, is_region_centre, lat, lng,
                                   population, updated_at)
               SELECT fias_id, name, region, region_code, is_region_centre, lat, lng, population,
                      now()
                 FROM stage_places
               ON CONFLICT (fias_id) DO UPDATE SET
                   name = EXCLUDED.name, region = EXCLUDED.region,
                   region_code = EXCLUDED.region_code,
                   is_region_centre = EXCLUDED.is_region_centre, lat = EXCLUDED.lat,
                   lng = EXCLUDED.lng, population = EXCLUDED.population, updated_at = now()"""
        )
    return summary


def load_geocoder(conn: psycopg.Connection) -> Geocoder:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, region_code, name, is_region_centre, lat, lng, population FROM places"
        )
        return Geocoder(cur.fetchall())


def _apply(cur, table: str, points: list[tuple]) -> None:
    """points: (id, lat, lng, precision, place_id); rows not listed get NULL."""
    cur.execute(
        "CREATE TEMP TABLE stage_geo (id int PRIMARY KEY, lat float8, lng float8, "
        "geo_precision text, place_id int) ON COMMIT DROP"
    )
    with cur.copy("COPY stage_geo (id, lat, lng, geo_precision, place_id) FROM STDIN") as copy:
        for row in points:
            copy.write_row(row)
    cur.execute(
        sql.SQL(
            """UPDATE {} t SET lat = g.lat, lng = g.lng,
                      geo_precision = g.geo_precision::geo_precision, place_id = g.place_id
                 FROM stage_geo g WHERE t.id = g.id"""
        ).format(sql.Identifier(table))
    )
    cur.execute("DROP TABLE stage_geo")


def geocode(conn: psycopg.Connection) -> GeocodeSummary:
    geo = load_geocoder(conn)
    regions = registry_regions(conn)
    summary = GeocodeSummary()

    def code_of(region_name: str | None) -> str | None:
        return regions.get(region_key(region_name or "") or "") if region_name else None

    conn.commit()  # end the reads: the updates below commit as one transaction
    with conn.transaction(), conn.cursor() as cur:
        cur.execute("SELECT id, region_code, city, locality FROM companies")
        points = []
        for cid, code, city, locality in cur.fetchall():
            point = geo.locate(code, city, locality)
            summary.companies[point.precision if point else "none"] += 1
            if point:
                points.append((cid, point.lat, point.lng, point.precision, point.place_id))
        _apply(cur, "companies", points)

        # Offers whose supplier is not in companies: the card's city, else its region centre.
        cur.execute(
            "SELECT id, region, city FROM offers WHERE company_id IS NULL AND region IS NOT NULL"
        )
        points = []
        for oid, region, city in cur.fetchall():
            code = FEDERAL_CITY_REGION.get(place_key(city) or "") or code_of(region)
            point = geo.locate(code, city)
            summary.offers[point.precision if point else "none"] += 1
            if point:
                points.append((oid, point.lat, point.lng, point.precision, point.place_id))
        _apply(cur, "offers", points)

        # Marketplace suppliers: the centre of the price list region.
        cur.execute("SELECT id, region FROM marketplace_suppliers WHERE region IS NOT NULL")
        points = []
        for mid, region in cur.fetchall():
            code = code_of(region)
            point = geo.centres.get(code) if code else None
            if point and code in ("77", "78", "92"):
                point = geo.locate(code)
            summary.marketplace_suppliers[point.precision if point else "none"] += 1
            if point:
                points.append((mid, point.lat, point.lng, point.precision, point.place_id))
        _apply(cur, "marketplace_suppliers", points)
    return summary
