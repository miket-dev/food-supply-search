// Search hits grouped into map points (todo-FS-21, M1): coordinates are city-level, so suppliers of
// one city share a point and the map shows one marker per point. Pure: no database, unit-tested.
import { rankingReasons, rankSuppliers } from "./ranking";
import type { Price, RankedHit, SupplierHit, SupplierPoint } from "./search-results";

/** A supplier at a point, with how it got there. */
export type PointSupplier = {
  hit: RankedHit;
  /** Village or settlement placed at its region centre. */
  approximate: boolean;
  /** Marketplace supplier placed in its price region (napolke), not at its own address. */
  priceRegion: boolean;
};

export type MapPoint = {
  placeId: number;
  lat: number;
  lng: number;
  name: string;
  /** Suppliers in ranking order. */
  suppliers: PointSupplier[];
  /** Cheapest price among the point's suppliers (any unit). */
  minPrice: Price | null;
};

export type MapPoints = {
  /** Most suppliers first. */
  points: MapPoint[];
  /** Suppliers with no coordinates at all. */
  withoutPoint: number;
};

export function groupByPoint(hits: readonly SupplierHit[]): MapPoints {
  const byPlace = new Map<number, MapPoint>();
  let withoutPoint = 0;

  for (const ranked of rankSuppliers(hits)) {
    const hit: RankedHit = { ...ranked, reasons: rankingReasons(ranked) };
    if (!hit.points.length) {
      withoutPoint += 1;
      continue;
    }
    // One entry per place even if two of the supplier's rows point there.
    const seen = new Map<number, SupplierPoint[]>();
    for (const p of hit.points) seen.set(p.placeId, [...(seen.get(p.placeId) ?? []), p]);

    for (const [placeId, rows] of seen) {
      const first = rows[0];
      let point = byPlace.get(placeId);
      if (!point) {
        point = { placeId, lat: first.lat, lng: first.lng, name: first.name, suppliers: [], minPrice: null };
        byPlace.set(placeId, point);
      }
      point.suppliers.push({
        hit,
        approximate: rows.every((r) => r.precision === "region"),
        priceRegion: rows.every((r) => r.priceRegion),
      });
      if (hit.bestPrice && (!point.minPrice || hit.bestPrice.price < point.minPrice.price)) point.minPrice = hit.bestPrice;
    }
  }

  const points = [...byPlace.values()].sort((a, b) => b.suppliers.length - a.suppliers.length || a.name.localeCompare(b.name, "ru"));
  return { points, withoutPoint };
}
