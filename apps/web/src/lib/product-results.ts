// Product slice (todo-FS-22): types and pure helpers shared by the product list, the product card
// and the category pages. No database here; unit-tested.
import { formatNumber, formatPrice } from "./format";
import { isStale } from "./freshness";
import { regionCodeFromName } from "./regions";

/** How the product list is ordered (P5). */
export type ProductSort = "suppliers" | "price" | "name";

export const PRODUCT_PAGE_SIZE = 50;

/** One product in a list: a marketplace page (offers.source_url) with all its offers grouped. */
export type ProductHit = {
  /** Canonical offer id: the smallest id among the product's offers (P3). */
  id: number;
  title: string;
  source: string;
  categoryName: string | null;
  suppliers: number;
  minPrice: number | null;
  maxPrice: number | null;
  unit: string | null;
  currency: string | null;
  regions: string[];
  lastSeenAt: Date;
  lastEditedAt: Date | null;
  hasFreshOffer: boolean;
};

export type ProductSummary = {
  products: number;
  suppliers: number;
  pricedProducts: number;
  /** Products per source, most first. */
  sources: { source: string; products: number }[];
  /** Price range and median for the unit most products state a price in; null without prices. */
  unitPrices: { unit: string; products: number; min: number; max: number; median: number } | null;
};

/** One offer of a product as the product card loads it (a row per supplier × region on napolke). */
export type ProductOfferRow = {
  id: number;
  supplierKey: string;
  supplierName: string;
  inRegistry: boolean;
  inn: string | null;
  supplierType: string | null;
  entityType: string | null;
  isActive: boolean | null;
  /** Registry city of the company, else the offer's city. */
  place: string | null;
  priceFrom: number | null;
  priceUnit: string | null;
  currency: string | null;
  minBatch: string | null;
  regionLabel: string | null;
  city: string | null;
  minOrderCost: number | null;
  deliveryCost: number | null;
  nearestDeliveryDate: Date | null;
  deliveryDays: string | null;
  lastSeenAt: Date;
  editedAt: Date | null;
};

/** A supplier of a product: its offers (one per region on napolke) folded into one row (P4). */
export type ProductSupplier = {
  key: string;
  name: string;
  inRegistry: boolean;
  inn: string | null;
  supplierType: string | null;
  entityType: string | null;
  isActive: boolean | null;
  place: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  unit: string | null;
  currency: string | null;
  /** Regions the supplier sells the product in (price list regions on napolke). */
  regions: { label: string; code: string | null }[];
  /** Delivers to one of the chosen regions; true when no region is chosen. */
  inRegion: boolean;
  /** Conditions for the chosen regions, else the best over all regions. */
  minOrderCost: number | null;
  deliveryCost: number | null;
  nearestDeliveryDate: Date | null;
  deliveryDays: string | null;
  /** The conditions differ between the regions they were taken from. */
  conditionsVary: boolean;
  minBatch: string | null;
  lastSeenAt: Date;
  editedAt: Date | null;
  stale: boolean;
};

const minOf = (values: (number | null)[]): number | null => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? Math.min(...known) : null;
};

const maxOf = (values: (number | null)[]): number | null => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? Math.max(...known) : null;
};

/**
 * Folds a product's offers into one row per supplier (P4): price range over the relevant regions,
 * conditions of the chosen regions (or the best over all), suppliers delivering to the chosen
 * regions first, then cheapest first, suppliers without a price last.
 */
export function groupProductSuppliers(rows: readonly ProductOfferRow[], regions: readonly string[], now: Date = new Date()): ProductSupplier[] {
  const bySupplier = new Map<string, ProductOfferRow[]>();
  for (const r of rows) bySupplier.set(r.supplierKey, [...(bySupplier.get(r.supplierKey) ?? []), r]);

  const suppliers = [...bySupplier.values()].map((offers): ProductSupplier => {
    const withCodes = offers.map((o) => ({ o, code: regionCodeFromName(o.regionLabel, o.city) }));
    const inChosen = regions.length ? withCodes.filter((x) => x.code && regions.includes(x.code)).map((x) => x.o) : [];
    const relevant = inChosen.length ? inChosen : offers;
    const first = offers[0];
    const priced = relevant.filter((o) => o.priceFrom !== null).sort((a, b) => a.priceFrom! - b.priceFrom!);
    const conditionKeys = new Set(relevant.map((o) => `${o.minOrderCost}|${o.deliveryCost}`));
    const seen = new Map<string, { label: string; code: string | null }>();
    for (const { o, code } of withCodes) {
      const label = o.regionLabel ?? o.city;
      if (label && !seen.has(label)) seen.set(label, { label, code });
    }
    const lastSeenAt = new Date(Math.max(...offers.map((o) => o.lastSeenAt.getTime())));
    const edits = offers.map((o) => o.editedAt?.getTime() ?? null).filter((t): t is number => t !== null);
    const editedAt = edits.length ? new Date(Math.max(...edits)) : null;
    const dates = relevant.map((o) => o.nearestDeliveryDate?.getTime() ?? null);
    const nearest = minOf(dates);
    return {
      key: first.supplierKey,
      name: first.supplierName,
      inRegistry: first.inRegistry,
      inn: first.inn,
      supplierType: first.supplierType,
      entityType: first.entityType,
      isActive: first.isActive,
      place: first.place,
      minPrice: priced[0]?.priceFrom ?? null,
      maxPrice: maxOf(priced.map((o) => o.priceFrom)),
      unit: priced[0]?.priceUnit ?? first.priceUnit,
      currency: priced[0]?.currency ?? first.currency,
      regions: [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, "ru")),
      inRegion: !regions.length || inChosen.length > 0,
      minOrderCost: minOf(relevant.map((o) => o.minOrderCost)),
      deliveryCost: minOf(relevant.map((o) => o.deliveryCost)),
      nearestDeliveryDate: nearest === null ? null : new Date(nearest),
      deliveryDays: relevant.find((o) => o.deliveryDays)?.deliveryDays ?? null,
      conditionsVary: conditionKeys.size > 1,
      minBatch: relevant.find((o) => o.minBatch)?.minBatch ?? null,
      lastSeenAt,
      editedAt,
      stale: isStale({ lastSeenAt, editedAt }, now),
    };
  });

  return suppliers.sort(
    (a, b) =>
      Number(b.inRegion) - Number(a.inRegion) ||
      Number(a.minPrice === null) - Number(b.minPrice === null) ||
      (a.minPrice ?? 0) - (b.minPrice ?? 0) ||
      a.name.localeCompare(b.name, "ru"),
  );
}

/** Up to `shown` region names and how many more there are. */
export function regionsPreview(regions: readonly string[], shown = 3): { names: string[]; more: number } {
  const sorted = [...regions].sort((a, b) => a.localeCompare(b, "ru"));
  return { names: sorted.slice(0, shown), more: Math.max(0, sorted.length - shown) };
}

/**
 * Lexemes for the "similar products" query (P6): words of the title, letters only, at least three
 * characters, at most eight. Numbers (fat content, weight) would match unrelated products.
 */
export function similarityWords(title: string): string {
  const words = title.toLowerCase().match(/[a-zа-яё]{3,}/g) ?? [];
  return [...new Set(words)].slice(0, 8).join(" ");
}

/** "590 ₽/кг" or "120 – 180 ₽/шт"; null without a price. */
export function priceRange(minPrice: number | null, maxPrice: number | null, unit: string | null, currency: string | null): string | null {
  if (minPrice === null) return null;
  if (maxPrice !== null && maxPrice > minPrice) {
    return `${formatNumber(minPrice)} – ${formatPrice(maxPrice, { currency, unit, from: false })}`;
  }
  return formatPrice(minPrice, { currency, unit, from: false });
}
