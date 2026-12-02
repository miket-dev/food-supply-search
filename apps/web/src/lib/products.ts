import "server-only";
import { Prisma } from "@fss/db";
import { cacheLife } from "next/cache";
import { categoryIds } from "./categories-db";
import { db, withSortMemory } from "./db";
import { freshnessDay, staleCutoffs } from "./freshness";
import { loadMarketReferences, type MarketReference } from "./market-prices";
import { listMatchFilters, OFFER_REGION_LABEL, OFFER_SEARCH, OFFER_SUPPLIER_KEY, OFFERS_WITH_KEYS } from "./offer-sql";
import {
  groupProductSuppliers,
  PRODUCT_PAGE_SIZE,
  similarityWords,
  type ProductHit,
  type ProductOfferRow,
  type ProductSort,
  type ProductSummary,
  type ProductSupplier,
} from "./product-results";
import { labelsForRegions } from "./search";
import { listFilters, type ListFilters, type SearchQuery } from "./search-params";

// The product slice (todo-FS-22). A product is a marketplace page: offers sharing source_url.
// On napolke one page has an offer per supplier × region (variant), on productcenter a page is one
// supplier's card. Products are not matched across marketplaces (no barcodes); categories link
// them (FS-20). Every value is a query parameter (lesson 7). Lists read the narrow offer_search
// view (product_id is the page's canonical id) and are cached for hours (todo-FS-25); the cards
// read offers.

/** Offer filters of a product search: the supplier search's filters, applied per offer. */
async function offerFilters(query: ListFilters): Promise<Prisma.Sql[]> {
  const filters = listMatchFilters(query.q, await categoryIds(query.category));
  if (query.regions.length) {
    const labels = await labelsForRegions(query.regions);
    filters.push(Prisma.sql`o.region_label = ANY(${labels}::text[])`);
  }
  if (query.pricedOnly) filters.push(Prisma.sql`o.price_from IS NOT NULL`);
  if (query.supplierType) filters.push(Prisma.sql`o.supplier_type = ${query.supplierType}`);
  if (query.entity === "ul") filters.push(Prisma.sql`o.entity_type = 'UL'`);
  if (query.entity === "ip") filters.push(Prisma.sql`o.entity_type IN ('IP', 'KFH')`);
  if (query.activeOnly) filters.push(Prisma.sql`o.is_active`);
  // Conditions of the offer's own supplier × region row (napolke); productcenter has none.
  if (query.maxMinOrder) filters.push(Prisma.sql`o.min_order_cost <= ${query.maxMinOrder}`);
  if (query.freeDelivery) filters.push(Prisma.sql`o.delivery_cost = 0`);
  return filters;
}

/**
 * CTE `keyed`: the matching offers with their supplier key; `lean` leaves out what only the list
 * shows (title, region, dates), which makes the summary's pass over all offers cheaper.
 */
async function keyedOffers(query: ListFilters, lean = false): Promise<Prisma.Sql> {
  const filters = await offerFilters(query);
  const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, " AND ")}` : Prisma.empty;
  const listColumns = lean ? Prisma.empty : Prisma.sql`o.title, o.category_id, o.currency, o.last_seen_at, o.edited_at, o.region_label,`;
  return Prisma.sql`keyed AS (
    SELECT o.id, o.product_id, o.source, o.price_from, o.price_unit, ${listColumns} o.skey
    FROM ${OFFER_SEARCH}
    ${where}
  )`;
}

type SummaryRow = {
  products: number;
  suppliers: number;
  priced: number;
  sources: { source: string; products: number }[] | null;
  unit_prices: { unit: string; products: number; min: number; max: number; median: number }[] | null;
};

export async function productSummary(query: SearchQuery): Promise<ProductSummary> {
  return cachedSummary(listFilters(query));
}

async function cachedSummary(query: ListFilters): Promise<ProductSummary> {
  "use cache";
  cacheLife("hours");
  const keyed = await keyedOffers(query, true);
  const [row] = await withSortMemory((tx) => tx.$queryRaw<SummaryRow[]>(Prisma.sql`
    WITH ${keyed},
    -- One pass over the offers per product; the counts below run over products, not offers.
    -- A product's price and unit are its cheapest offer's, as in the product list.
    products AS (
      SELECT product_id, min(source) AS source, min(price_from) AS price,
             (array_agg(price_unit ORDER BY price_from NULLS LAST, id))[1] AS unit
      FROM keyed
      GROUP BY product_id
    )
    SELECT (SELECT count(*)::int FROM products) AS products,
           (SELECT count(DISTINCT skey)::int FROM keyed) AS suppliers,
           (SELECT count(*)::int FROM products WHERE price IS NOT NULL) AS priced,
           (SELECT json_agg(json_build_object('source', source, 'products', n) ORDER BY n DESC)
              FROM (SELECT source, count(*)::int AS n FROM products GROUP BY source) s) AS sources,
           (SELECT json_agg(json_build_object('unit', unit, 'products', n, 'min', lo, 'max', hi, 'median', med))
              FROM (SELECT unit, count(*)::int AS n, min(price)::float8 AS lo, max(price)::float8 AS hi,
                           percentile_cont(0.5) WITHIN GROUP (ORDER BY price)::float8 AS med
                    FROM products WHERE price IS NOT NULL AND unit IS NOT NULL
                    GROUP BY unit ORDER BY count(*) DESC, unit LIMIT 1) u) AS unit_prices`));
  return {
    products: row.products,
    suppliers: row.suppliers,
    pricedProducts: row.priced,
    sources: row.sources ?? [],
    unitPrices: row.unit_prices?.[0] ?? null,
  };
}

type HitRow = {
  id: number;
  title: string;
  source: string;
  category_name: string | null;
  suppliers: number;
  min_price: number | null;
  max_price: number | null;
  unit: string | null;
  currency: string | null;
  regions: string[] | null;
  last_seen: Date;
  last_edited: Date | null;
  has_fresh: boolean;
};

const ORDER: Record<ProductSort, Prisma.Sql> = {
  suppliers: Prisma.sql`p.suppliers DESC, (p.min_price IS NULL), p.last_seen DESC, p.id`,
  price: Prisma.sql`p.min_price ASC NULLS LAST, p.suppliers DESC, p.id`,
  name: Prisma.sql`lower(p.title), p.id`,
};

/** One page of products for the search; `total` comes from productSummary. */
export async function searchProducts(query: SearchQuery, page: number, now: Date = new Date()): Promise<ProductHit[]> {
  return cachedProducts(listFilters(query), query.sort, page, freshnessDay(now));
}

async function cachedProducts(query: ListFilters, sort: ProductSort, page: number, day: string): Promise<ProductHit[]> {
  "use cache";
  cacheLife("hours");
  const cutoff = staleCutoffs(new Date(`${day}T00:00:00Z`));
  const keyed = await keyedOffers(query);
  const rows = await withSortMemory((tx) => tx.$queryRaw<HitRow[]>(Prisma.sql`
    WITH ${keyed},
    products AS (
      -- product_id is the canonical id: the smallest of all the page's offers (P3), not only of
      -- the matching ones.
      SELECT product_id AS id, min(source) AS source,
             (array_agg(title ORDER BY id))[1] AS title,
             (array_agg(category_id ORDER BY id))[1] AS category_id,
             count(DISTINCT skey)::int AS suppliers,
             min(price_from)::float8 AS min_price, max(price_from)::float8 AS max_price,
             (array_agg(price_unit ORDER BY price_from NULLS LAST, id))[1] AS unit,
             (array_agg(currency ORDER BY price_from NULLS LAST, id))[1] AS currency,
             array_agg(DISTINCT region_label) FILTER (WHERE region_label IS NOT NULL) AS regions,
             max(last_seen_at) AS last_seen, max(edited_at) AS last_edited,
             bool_or(last_seen_at >= ${cutoff.seen} AND (edited_at IS NULL OR edited_at >= ${cutoff.edited}::date)) AS has_fresh
      FROM keyed
      GROUP BY product_id
    ),
    page AS (
      SELECT * FROM products p
      ORDER BY ${ORDER[sort]}
      LIMIT ${PRODUCT_PAGE_SIZE} OFFSET ${(page - 1) * PRODUCT_PAGE_SIZE}
    )
    SELECT p.id, p.title, p.source, COALESCE(g.name || ' · ' || cat.name, cat.name) AS category_name, p.suppliers,
           p.min_price, p.max_price, p.unit, p.currency, p.regions, p.last_seen, p.last_edited, p.has_fresh
    FROM page p
    LEFT JOIN categories cat ON cat.id = p.category_id
    LEFT JOIN categories g ON g.id = cat.parent_id
    ORDER BY ${ORDER[sort]}`));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    source: r.source,
    categoryName: r.category_name,
    suppliers: r.suppliers,
    minPrice: r.min_price,
    maxPrice: r.max_price,
    unit: r.unit,
    currency: r.currency,
    regions: r.regions ?? [],
    lastSeenAt: new Date(r.last_seen),
    lastEditedAt: r.last_edited ? new Date(r.last_edited) : null,
    hasFreshOffer: r.has_fresh,
  }));
}

// --- product card ---------------------------------------------------------------------------

export type ProductCategory = { slug: string; name: string; groupSlug: string | null; groupName: string | null };

export type SimilarProduct = {
  id: number;
  title: string;
  source: string;
  suppliers: number;
  minPrice: number | null;
  unit: string | null;
  currency: string | null;
  /** Every offer of it comes from suppliers of the current product. */
  sameSupplier: boolean;
};

export type ProductCard = {
  id: number;
  title: string;
  source: string;
  sourceUrl: string;
  category: ProductCategory | null;
  categoryId: number | null;
  /** The marketplace's own category path. */
  marketplaceCategory: string | null;
  /** Card description or attributes (scraped text, shown as plain text). */
  description: string | null;
  priceText: string | null;
  fetchedAt: Date;
  suppliers: ProductSupplier[];
  market: MarketReference[];
  similar: SimilarProduct[];
};

/** Longest description shown on the product card. */
const DESCRIPTION_LIMIT = 3000;
const SIMILAR_LIMIT = 10;

type CardOfferRow = {
  id: number;
  source: string;
  source_url: string;
  title: string;
  category_path: string | null;
  category: string | null;
  category_id: number | null;
  cat_slug: string | null;
  cat_name: string | null;
  group_slug: string | null;
  group_name: string | null;
  description: string | null;
  price_from: number | null;
  price_text: string | null;
  price_unit: string | null;
  currency: string | null;
  min_batch: string | null;
  region_label: string | null;
  city: string | null;
  edited_at: Date | null;
  fetched_at: Date;
  last_seen_at: Date;
  skey: string;
  company_id: number | null;
  inn: string | null;
  marketplace_name: string | null;
  name_short: string | null;
  name_full: string | null;
  supplier_type: string | null;
  entity_type: string | null;
  is_active: boolean | null;
  company_city: string | null;
  min_order_cost: number | null;
  delivery_cost: number | null;
  nearest_delivery_date: Date | null;
  delivery_days: string | null;
};

/**
 * Resolves an offer id from the URL to its product (P3): null when unknown, otherwise the product's
 * page URL and canonical id (the smallest offer id of the page).
 */
export async function resolveProduct(offerId: number): Promise<{ sourceUrl: string; canonicalId: number } | null> {
  const [row] = await db().$queryRaw<{ source_url: string; canonical: number }[]>(Prisma.sql`
    SELECT o.source_url, (SELECT min(x.id) FROM offers x WHERE x.source_url = o.source_url) AS canonical
    FROM offers o WHERE o.id = ${offerId}`);
  return row ? { sourceUrl: row.source_url, canonicalId: row.canonical } : null;
}

/** The product card for a canonical offer id; null when there is no such offer. */
export async function loadProduct(offerId: number, regions: readonly string[], now: Date = new Date()): Promise<ProductCard | null> {
  const resolved = await resolveProduct(offerId);
  if (!resolved) return null;
  const rows = await db().$queryRaw<CardOfferRow[]>(Prisma.sql`
    SELECT o.id, o.source, o.source_url, o.title, o.category_path, o.category, o.category_id,
           cat.slug AS cat_slug, cat.name AS cat_name, g.slug AS group_slug, g.name AS group_name,
           left(o.description, ${DESCRIPTION_LIMIT + 1}) AS description, o.price_from::float8 AS price_from, o.price_text,
           o.price_unit, o.currency, o.min_batch, ${OFFER_REGION_LABEL} AS region_label, o.city,
           o.edited_at, o.fetched_at, o.last_seen_at, ${OFFER_SUPPLIER_KEY} AS skey,
           COALESCE(o.company_id, ms.company_id) AS company_id, COALESCE(o.supplier_inn, ms.inn) AS inn,
           COALESCE(ms.display_name, o.supplier_name, o.supplier_legal_name, ms.legal_name) AS marketplace_name,
           c.name_short, c.name_full, c.supplier_type::text, c.entity_type::text, c.is_active, c.city AS company_city,
           ms.min_order_cost::float8 AS min_order_cost, ms.delivery_cost::float8 AS delivery_cost,
           ms.nearest_delivery_date, ms.delivery_days
    FROM ${OFFERS_WITH_KEYS}
    LEFT JOIN companies c ON c.id = COALESCE(o.company_id, ms.company_id)
    LEFT JOIN categories cat ON cat.id = o.category_id
    LEFT JOIN categories g ON g.id = cat.parent_id
    WHERE o.source_url = ${resolved.sourceUrl}
    ORDER BY o.id`);
  if (!rows.length) return null;

  const first = rows[0];
  const offers: ProductOfferRow[] = rows.map((r) => ({
    id: r.id,
    supplierKey: r.skey,
    supplierName: (r.company_id !== null ? r.name_short || r.name_full : r.marketplace_name) || "Без названия",
    inRegistry: r.company_id !== null,
    inn: r.inn,
    supplierType: r.supplier_type,
    entityType: r.entity_type,
    isActive: r.company_id !== null ? r.is_active : null,
    place: r.company_city?.replace(/^г\.?\s*/, "") ?? r.city,
    priceFrom: r.price_from,
    priceUnit: r.price_unit,
    currency: r.currency,
    minBatch: r.min_batch,
    regionLabel: r.region_label,
    city: r.city,
    minOrderCost: r.min_order_cost,
    deliveryCost: r.delivery_cost,
    nearestDeliveryDate: r.nearest_delivery_date ? new Date(r.nearest_delivery_date) : null,
    deliveryDays: r.delivery_days,
    lastSeenAt: new Date(r.last_seen_at),
    editedAt: r.edited_at ? new Date(r.edited_at) : null,
  }));
  const suppliers = groupProductSuppliers(offers, regions, now);
  const category: ProductCategory | null =
    first.cat_slug && first.cat_name ? { slug: first.cat_slug, name: first.cat_name, groupSlug: first.group_slug, groupName: first.group_name } : null;

  const [market, similar] = await Promise.all([
    first.category_id !== null ? loadMarketReferences([first.category_id], regions[0] ?? null) : Promise.resolve([]),
    similarProducts(first.title, first.category_id, resolved.canonicalId, suppliers.map((s) => s.key)),
  ]);

  return {
    id: resolved.canonicalId,
    title: first.title,
    source: first.source,
    sourceUrl: first.source_url,
    category,
    categoryId: first.category_id,
    marketplaceCategory: first.category_path ?? first.category,
    description: first.description && first.description.length > DESCRIPTION_LIMIT ? `${first.description.slice(0, DESCRIPTION_LIMIT)}…` : first.description,
    priceText: first.price_text,
    fetchedAt: new Date(Math.max(...rows.map((r) => new Date(r.fetched_at).getTime()))),
    suppliers,
    market,
    similar,
  };
}

type SimilarRow = {
  id: number;
  title: string;
  source: string;
  suppliers: number;
  min_price: number | null;
  unit: string | null;
  currency: string | null;
  same_supplier: boolean;
};

/**
 * Similar products (P6): the same category and at least one word of the title in common (Russian
 * full-text, any word); other suppliers' and priced products first, then by relevance.
 */
export async function similarProducts(
  title: string,
  categoryId: number | null,
  productId: number,
  ownSupplierKeys: readonly string[],
): Promise<SimilarProduct[]> {
  const words = similarityWords(title);
  if (!words) return [];
  const sameCategory = categoryId !== null ? Prisma.sql`o.category_id = ${categoryId}` : Prisma.sql`true`;
  const rows = await db().$queryRaw<SimilarRow[]>(Prisma.sql`
    WITH q AS (
      -- plainto_tsquery joins the words with AND; any one word is enough here.
      SELECT replace(plainto_tsquery('russian', ${words})::text, '&', '|')::tsquery AS t
    ),
    hits AS (
      SELECT o.id, o.product_id, o.source, o.title, o.price_from, o.price_unit, o.currency,
             o.skey, ts_rank(to_tsvector('russian', o.title), q.t) AS rank
      FROM ${OFFER_SEARCH}
      CROSS JOIN q
      WHERE ${sameCategory} AND o.product_id <> ${productId} AND to_tsvector('russian', o.title) @@ q.t
    )
    SELECT product_id AS id,
           (array_agg(title ORDER BY id))[1] AS title, min(source) AS source,
           count(DISTINCT skey)::int AS suppliers, min(price_from)::float8 AS min_price,
           (array_agg(price_unit ORDER BY price_from NULLS LAST, id))[1] AS unit,
           (array_agg(currency ORDER BY price_from NULLS LAST, id))[1] AS currency,
           bool_and(skey = ANY(${[...ownSupplierKeys]}::text[])) AS same_supplier
    FROM hits
    GROUP BY product_id
    ORDER BY same_supplier, (min(price_from) IS NULL), max(rank) DESC, product_id
    LIMIT ${SIMILAR_LIMIT}`);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    source: r.source,
    suppliers: r.suppliers,
    minPrice: r.min_price,
    unit: r.unit,
    currency: r.currency,
    sameSupplier: r.same_supplier,
  }));
}

// --- categories -----------------------------------------------------------------------------

export type CategoryStats = { products: number; suppliers: number; pricedProducts: number };

type StatsRow = { id: number; products: number; suppliers: number; priced: number };

/**
 * Products and suppliers per category, all of Russia: one entry per subgroup and per group (its
 * own offers and its subgroups' together, suppliers counted once). The same for every visitor and
 * changed only by imports, so it is cached (default cache profile: revalidated every 15 minutes).
 */
export async function categoryStats(): Promise<Map<number, CategoryStats>> {
  const rows = await categoryStatsRows();
  return new Map(rows.map((r) => [r.id, { products: r.products, suppliers: r.suppliers, pricedProducts: r.priced }]));
}

async function categoryStatsRows(): Promise<StatsRow[]> {
  "use cache";
  return db().$queryRaw<StatsRow[]>(Prisma.sql`
    WITH keyed AS (
      SELECT o.product_id, o.price_from, o.category_id, COALESCE(cat.parent_id, cat.id) AS group_id, o.skey
      FROM ${OFFER_SEARCH}
      JOIN categories cat ON cat.id = o.category_id
    ),
    -- A product (marketplace page) has one category, so product counts add up from here.
    products AS (
      SELECT product_id, category_id, group_id, bool_or(price_from IS NOT NULL) AS priced
      FROM keyed GROUP BY product_id, category_id, group_id
    ),
    pairs AS (SELECT DISTINCT category_id, group_id, skey FROM keyed),
    subgroups AS (
      SELECT p.category_id AS id, count(*)::int AS products, count(*) FILTER (WHERE p.priced)::int AS priced,
             (SELECT count(*)::int FROM pairs s WHERE s.category_id = p.category_id) AS suppliers
      FROM products p WHERE p.category_id <> p.group_id
      GROUP BY p.category_id
    ),
    groups AS (
      SELECT p.group_id AS id, count(*)::int AS products, count(*) FILTER (WHERE p.priced)::int AS priced,
             (SELECT count(DISTINCT s.skey)::int FROM pairs s WHERE s.group_id = p.group_id) AS suppliers
      FROM products p
      GROUP BY p.group_id
    )
    SELECT id, products, suppliers, priced FROM subgroups
    UNION ALL
    SELECT id, products, suppliers, priced FROM groups`);
}
