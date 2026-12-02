// Ranking, paging and summary of search hits. Pure: no database, unit-tested.
import { formatNumber, formatPrice, plural, sourceLabel } from "./format";
import { rankingReasons, rankSuppliers, type RankingReason } from "./ranking";

export type Price = { price: number; unit: string | null; currency: string | null; source: string; title: string };

/**
 * A supplier's map point (FS-18 coordinates, todo-FS-21): a place from the city directory.
 * precision "region" means a village or settlement placed at its region centre; priceRegion marks
 * a marketplace supplier placed where its price list applies, not where it is (M3).
 */
export type SupplierPoint = {
  placeId: number;
  lat: number;
  lng: number;
  name: string;
  precision: "city" | "region";
  priceRegion: boolean;
};

export type SupplierHit = {
  key: string;
  name: string;
  inRegistry: boolean;
  inn: string | null;
  entityType: string | null;
  supplierType: string | null;
  isActive: boolean | null;
  city: string | null;
  regionCode: string | null;
  matchingOffers: number;
  pricedOffers: number;
  /** Cheapest matching offer with a price (any unit), and which product it is. */
  bestPrice: Price | null;
  /** Highest price among matching offers, for the price range. */
  maxPrice: number | null;
  /** Lowest price per stated unit among matching offers. */
  unitPrices: { unit: string; price: number }[];
  sources: string[];
  lastSeenAt: Date;
  lastEditedAt: Date | null;
  hasFreshOffer: boolean;
  hasContacts: boolean;
  hasConditions: boolean;
  minOrderCost: number | null;
  freeDelivery: boolean | null;
  /** Where to show the supplier on the map; empty when it has no coordinates. */
  points: SupplierPoint[];
};

export type RankedHit = SupplierHit & { score: number; reasons: RankingReason[] };

export type Median = { unit: string; value: number; suppliers: number };

export type SearchSummary = {
  total: number;
  withPrice: number;
  /** Median of suppliers' lowest prices for the most common stated unit; null if under MIN_FOR_MEDIAN. */
  median: Median | null;
  /** Suppliers per source, most first. */
  sources: { source: string; suppliers: number }[];
};

export const PAGE_SIZE = 50;
export const MIN_FOR_MEDIAN = 3;

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median price for the unit most suppliers state a price in. Prices without a unit never mix. */
export function unitMedian(hits: readonly Pick<SupplierHit, "unitPrices">[]): Median | null {
  const byUnit = new Map<string, number[]>();
  for (const hit of hits) {
    for (const { unit, price } of hit.unitPrices) {
      const list = byUnit.get(unit) ?? [];
      list.push(price);
      byUnit.set(unit, list);
    }
  }
  let best: [string, number[]] | null = null;
  for (const entry of byUnit) if (!best || entry[1].length > best[1].length) best = entry;
  if (!best || best[1].length < MIN_FOR_MEDIAN) return null;
  return { unit: best[0], value: median(best[1]), suppliers: best[1].length };
}

export function summarize(hits: readonly SupplierHit[]): SearchSummary {
  const sources = new Map<string, number>();
  for (const hit of hits) for (const s of hit.sources) sources.set(s, (sources.get(s) ?? 0) + 1);
  return {
    total: hits.length,
    withPrice: hits.filter((h) => h.pricedOffers > 0).length,
    median: unitMedian(hits),
    sources: [...sources].map(([source, suppliers]) => ({ source, suppliers })).sort((a, b) => b.suppliers - a.suppliers),
  };
}

export type SearchPage = {
  rows: RankedHit[];
  page: number;
  pageCount: number;
  summary: SearchSummary;
};

export function buildSearchPage(hits: readonly SupplierHit[], page: number): SearchPage {
  const ranked = rankSuppliers(hits);
  const pageCount = Math.max(1, Math.ceil(ranked.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pageCount);
  const rows = ranked
    .slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
    .map((h) => ({ ...h, reasons: rankingReasons(h) }));
  return { rows, page: current, pageCount, summary: summarize(hits) };
}

/**
 * Price cell: one priced offer → its price and which product it is; several → the price range,
 * how many products have a price, and the cheapest one. A bare "от X ₽" says too little.
 */
export function priceCell(row: Pick<SupplierHit, "bestPrice" | "maxPrice" | "pricedOffers">): { text: string; product: string | null; note: string; has: boolean } {
  const best = row.bestPrice;
  if (!best) return { text: "цена не указана", product: null, note: "уточнить при звонке", has: false };
  const unit = best.unit ? "" : " · ед. не указана";
  if (row.pricedOffers > 1 && row.maxPrice !== null && row.maxPrice > best.price) {
    return {
      text: `${formatNumber(best.price)} – ${formatPrice(row.maxPrice, { currency: best.currency, from: false })}`,
      product: `дешевле всего: ${best.title}`,
      note: `${row.pricedOffers} ${plural(row.pricedOffers, ["товар", "товара", "товаров"])} с ценой · ${sourceLabel(best.source)}${unit}`,
      has: true,
    };
  }
  return {
    text: formatPrice(best.price, { currency: best.currency, unit: best.unit }),
    product: best.title,
    note: `${sourceLabel(best.source)}${unit}`,
    has: true,
  };
}

/** priceCell input from a supplier's offers, for when the supplier is not among the search hits. */
export function priceInputFromOffers(
  offers: readonly { priceFrom: number | null; priceUnit: string | null; currency: string | null; source: string; title: string }[],
): Pick<SupplierHit, "bestPrice" | "maxPrice" | "pricedOffers"> {
  const priced = offers.filter((o) => o.priceFrom !== null).sort((a, b) => a.priceFrom! - b.priceFrom!);
  const best = priced[0];
  return {
    bestPrice: best ? { price: best.priceFrom!, unit: best.priceUnit, currency: best.currency, source: best.source, title: best.title } : null,
    maxPrice: priced.length ? priced[priced.length - 1].priceFrom : null,
    pricedOffers: priced.length,
  };
}
