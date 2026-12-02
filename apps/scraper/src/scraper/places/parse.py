"""Parse hflabs/city.csv and match place names. Pure functions, no database."""

import csv
import re
from dataclasses import dataclass
from pathlib import Path

from ..rosstat.parse import region_key

# Russia's bounding box (with Kaliningrad and Chukotka): rejects broken coordinates.
LAT_RANGE = (41.0, 82.0)
LNG_RANGE = (19.0, 191.0)
_PREFIX = re.compile(
    r"^(г|гор|город|пгт|рп|кп|дп|п|пос|поселок|с|село|д|дер|деревня|ст|ст-ца|станица|х|хутор|"
    r"аул|сл|слобода|мкр|м)\.?\s+"
)


@dataclass(frozen=True)
class PlaceRow:
    fias_id: str
    name: str
    region: str  # as in the file, e.g. "Респ Адыгея", "г Москва"
    region_key: str | None
    is_region_centre: bool
    lat: float
    lng: float
    population: int | None


def place_key(name: str | None) -> str | None:
    """'г. Калининград' / 'пгт Свердловский' / 'Королёв' -> 'калининград' / 'свердловский' /
    'королев'."""
    if not name:
        return None
    key = name.lower().replace("ё", "е").strip()
    key = _PREFIX.sub("", key)
    key = re.sub(r"\s+", " ", key).strip(" .,")
    return key or None


def _float(value: str) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def parse_city_csv(path: Path) -> list[PlaceRow]:
    rows = []
    with path.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            lat, lng = _float(r.get("geo_lat")), _float(r.get("geo_lon"))
            fias = (r.get("fias_id") or "").strip()
            if lat is None or lng is None or not fias:
                continue
            if lng < 0:
                lng += 360  # Chukotka east of 180°
            if not (LAT_RANGE[0] <= lat <= LAT_RANGE[1] and LNG_RANGE[0] <= lng <= LNG_RANGE[1]):
                continue
            region = f"{r.get('region_type', '')} {r.get('region', '')}".strip()
            federal = r.get("fias_level") == "1"  # Moscow, St Petersburg, Sevastopol, Baikonur
            name = (r.get("city") or r.get("settlement") or "").strip()
            if not name:
                if not federal:
                    # area-level rows ("Московская обл, Ленинский р-н, г Видное"): last part
                    name = (r.get("address") or "").rsplit(",", 1)[-1].strip()
                else:
                    name = (r.get("region") or "").strip()
            name = re.sub(r"^(г|пгт|рп|п|с)\s+", "", name)[:200]
            population = r.get("population", "").strip()
            rows.append(
                PlaceRow(
                    fias_id=fias[:36],
                    name=name,
                    region=region[:200],
                    region_key=region_key(region),
                    is_region_centre=federal or r.get("capital_marker") == "2",
                    lat=lat,
                    lng=lng,
                    population=int(population) if population.isdigit() else None,
                )
            )
    return rows


@dataclass(frozen=True)
class Point:
    place_id: int
    lat: float
    lng: float
    precision: str  # city | region


class Geocoder:
    """City-level geocoder over the loaded places: (region code, city) -> city centre; region
    code alone (federal cities, villages) -> region centre."""

    def __init__(self, places: list[tuple[int, str | None, str, bool, float, float, int | None]]):
        # rows: (id, region_code, name, is_region_centre, lat, lng, population)
        self.by_city: dict[tuple[str, str], Point] = {}
        centres: dict[str, tuple[int, Point]] = {}
        for pid, code, name, centre, lat, lng, population in places:
            if not code:
                continue
            key = place_key(name)
            if key:
                self.by_city.setdefault((code, key), Point(pid, lat, lng, "city"))
            # the region centre, or the most populous city if the file marks no centre
            rank = (1 if centre else 0, population or 0)
            if code not in centres or rank > centres[code][0]:
                centres[code] = (rank, Point(pid, lat, lng, "region"))
        self.centres = {code: point for code, (_, point) in centres.items()}

    def locate(self, region_code: str | None, *names: str | None) -> Point | None:
        if not region_code:
            return None
        for name in names:
            key = place_key(name)
            if key and (region_code, key) in self.by_city:
                return self.by_city[(region_code, key)]
        centre = self.centres.get(region_code)
        if centre is None:
            return None
        # Federal cities: the region is the city itself.
        if region_code in FEDERAL_CITIES:
            return Point(centre.place_id, centre.lat, centre.lng, "city")
        return centre


FEDERAL_CITIES = {"77", "78", "92"}  # Moscow, St Petersburg, Sevastopol (registry region codes)
