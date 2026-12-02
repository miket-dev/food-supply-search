import "server-only";
import { Prisma } from "@fss/db";
import { categoryById } from "./categories";
import { db } from "./db";
import { EDITED_MONTHS, NOT_SEEN_DAYS } from "./freshness";
import { OFFER_REGION_LABEL, OFFER_SUPPLIER_KEY, OFFERS_WITH_KEYS, productMatchFilters } from "./offer-sql";
import { regionCodeFromName } from "./regions";
import type { SearchQuery } from "./search-params";
import type { SupplierHit, SupplierPoint } from "./search-results";

// Search over marketplace offers only (todo-FS-6, D4): an offer matches by category and text,
// its supplier is found through the supplier key, and registry data is joined for display,
// filters and ranking. Every value is a query parameter (lesson 7).

/** Distinct offer region labels with their region codes; a short list (one per region spelling). */
async function regionLabels(): Promise<{ label: string; code: string | null }[]> {
  const rows = await db().$queryRaw<{ label: string }[]>(Prisma.sql`
    SELECT DISTINCT ${OFFER_REGION_LABEL} AS label
    FROM offers o LEFT JOIN marketplace_suppliers ms ON ms.id = o.marketplace_supplier_id
    WHERE ${OFFER_REGION_LABEL} IS NOT NULL`);
  return rows.map((r) => ({ label: r.label, code: regionCodeFromName(r.label) }));
}

/** Labels to filter offers by for the chosen region codes (empty when nothing matches). */
export async function labelsForRegions(codes: readonly string[]): Promise<string[]> {
  const wanted = new Set(codes);
  return (await regionLabels()).filter((r) => r.code && wanted.has(r.code)).map((r) => r.label);
}

type HitRow = {
  skey: string;
  matching_offers: number;
  priced_offers: number;
  sources: string[];
  has_fresh: boolean;
  last_seen: Date;
  last_edited: Date | null;
  best_price: { price: number; unit: string | null; currency: string | null; source: string; title: string } | null;
  max_price: number | null;
  unit_prices: { unit: string; price: number }[] | null;
  company_id: number | null;
  inn: string | null;
  marketplace_name: string | null;
  offer_city: string | null;
  offer_region: string | null;
  name_short: string | null;
  name_full: string | null;
  entity_type: string | null;
  supplier_type: string | null;
  is_active: boolean | null;
  company_city: string | null;
  company_region_code: string | null;
  has_contacts: boolean;
  has_conditions: boolean;
  min_order_cost: number | null;
  free_delivery: boolean | null;
  points: SupplierPoint[] | null;
};

/** All suppliers matching the search, unranked. The caller ranks, counts and pages them. */
export async function searchSuppliers(query: SearchQuery, now: Date = new Date()): Promise<SupplierHit[]> {
  const offerFilters = productMatchFilters(query.q, categoryById(query.category)?.offerCategories ?? null);

  if (query.regions.length) {
    const labels = await labelsForRegions(query.regions);
    offerFilters.push(Prisma.sql`${OFFER_REGION_LABEL} = ANY(${labels}::text[])`);
  }

  if (query.pricedOnly) offerFilters.push(Prisma.sql`o.price_from IS NOT NULL`);

  const supplierFilters: Prisma.Sql[] = [];
  if (query.supplierType) supplierFilters.push(Prisma.sql`c.supplier_type::text = ${query.supplierType}`);
  if (query.entity === "ul") supplierFilters.push(Prisma.sql`c.entity_type = 'UL'`);
  if (query.entity === "ip") supplierFilters.push(Prisma.sql`c.entity_type IN ('IP', 'KFH')`);
  if (query.activeOnly) supplierFilters.push(Prisma.sql`c.is_active`);
  if (query.maxMinOrder) supplierFilters.push(Prisma.sql`cond.min_order_cost <= ${query.maxMinOrder}`);
  if (query.freeDelivery) supplierFilters.push(Prisma.sql`cond.free_delivery`);

  const seenCutoff = new Date(now.getTime() - NOT_SEEN_DAYS * 24 * 60 * 60 * 1000);
  const editedCutoff = new Date(now);
  editedCutoff.setMonth(editedCutoff.getMonth() - EDITED_MONTHS);

  const where = (filters: Prisma.Sql[]) =>
    filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, " AND ")}` : Prisma.empty;

  const rows = await db().$queryRaw<HitRow[]>(Prisma.sql`
    WITH keyed AS (
      SELECT o.id, o.source, o.title, o.price_from, o.price_unit, o.currency, o.last_seen_at, o.edited_at,
             o.marketplace_supplier_id, o.supplier_url, o.city, ${OFFER_REGION_LABEL} AS region_label,
             COALESCE(o.company_id, ms.company_id) AS company_id,
             COALESCE(o.supplier_inn, ms.inn) AS inn,
             COALESCE(ms.display_name, o.supplier_name, o.supplier_legal_name, ms.legal_name) AS marketplace_name,
             ${OFFER_SUPPLIER_KEY} AS skey,
             -- Map point (todo-FS-21): the registry company's city; else the marketplace supplier's
             -- price region (napolke, M3); else the offer's city (productcenter).
             CASE WHEN pc.id IS NOT NULL THEN pc.place_id WHEN ms.id IS NOT NULL THEN ms.place_id ELSE o.place_id END AS point_place,
             CASE WHEN pc.id IS NOT NULL THEN pc.geo_precision WHEN ms.id IS NOT NULL THEN ms.geo_precision ELSE o.geo_precision END::text AS point_precision,
             (pc.id IS NULL AND ms.id IS NOT NULL) AS point_price_region
      FROM ${OFFERS_WITH_KEYS}
      LEFT JOIN companies pc ON pc.id = COALESCE(o.company_id, ms.company_id)
      ${where(offerFilters)}
    ),
    points AS (
      -- Distinct supplier × place first: JSON for a few thousand rows, not for every offer.
      SELECT d.skey,
             json_agg(json_build_object('placeId', p.id, 'lat', p.lat, 'lng', p.lng, 'name', p.name,
                                        'precision', d.point_precision, 'priceRegion', d.point_price_region)) AS points
      FROM (SELECT DISTINCT skey, point_place, point_precision, point_price_region
            FROM keyed WHERE point_place IS NOT NULL) d
      JOIN places p ON p.id = d.point_place
      GROUP BY d.skey
    ),
    agg AS (
      SELECT skey,
             count(*)::int AS matching_offers,
             count(price_from)::int AS priced_offers,
             array_agg(DISTINCT source) AS sources,
             bool_or(last_seen_at >= ${seenCutoff} AND (edited_at IS NULL OR edited_at >= ${editedCutoff}::date)) AS has_fresh,
             max(last_seen_at) AS last_seen,
             max(edited_at) AS last_edited,
             (array_agg(json_build_object('price', price_from::float8, 'unit', price_unit, 'currency', currency, 'source', source, 'title', title)
                ORDER BY price_from) FILTER (WHERE price_from IS NOT NULL))[1] AS best_price,
             max(price_from)::float8 AS max_price,
             min(company_id) AS company_id,
             min(inn) AS inn,
             min(supplier_url) AS supplier_url,
             array_agg(DISTINCT marketplace_supplier_id) FILTER (WHERE marketplace_supplier_id IS NOT NULL) AS ms_ids,
             (array_agg(marketplace_name ORDER BY id) FILTER (WHERE marketplace_name IS NOT NULL))[1] AS marketplace_name,
             (array_agg(city ORDER BY id) FILTER (WHERE city IS NOT NULL))[1] AS offer_city,
             (array_agg(region_label ORDER BY id) FILTER (WHERE region_label IS NOT NULL))[1] AS offer_region
      FROM keyed
      GROUP BY skey
    ),
    unit_prices AS (
      SELECT skey, json_agg(json_build_object('unit', price_unit, 'price', price)) AS unit_prices
      FROM (SELECT skey, price_unit, min(price_from)::float8 AS price
            FROM keyed WHERE price_from IS NOT NULL AND price_unit IS NOT NULL
            GROUP BY skey, price_unit) u
      GROUP BY skey
    )
    SELECT a.skey, a.matching_offers, a.priced_offers, a.sources, a.has_fresh, a.last_seen, a.last_edited,
           a.best_price, a.max_price, up.unit_prices, a.company_id, a.inn, a.marketplace_name, a.offer_city, a.offer_region,
           c.name_short, c.name_full, c.entity_type::text, c.supplier_type::text, c.is_active,
           c.city AS company_city, c.region_code AS company_region_code,
           (a.company_id IN (SELECT company_id FROM supplier_contacts WHERE company_id IS NOT NULL)
             OR a.inn IN (SELECT supplier_inn FROM supplier_contacts WHERE supplier_inn IS NOT NULL)
             OR a.supplier_url IN (SELECT supplier_key FROM supplier_contacts)) IS TRUE AS has_contacts,
           COALESCE(cond.has_conditions, false) AS has_conditions,
           cond.min_order_cost, cond.free_delivery, pt.points
    FROM agg a
    LEFT JOIN companies c ON c.id = a.company_id
    LEFT JOIN unit_prices up ON up.skey = a.skey
    LEFT JOIN points pt ON pt.skey = a.skey
    LEFT JOIN LATERAL (
      SELECT bool_or(x.min_order_cost IS NOT NULL OR x.delivery_cost IS NOT NULL OR x.delivery_days IS NOT NULL
                     OR x.nearest_delivery_date IS NOT NULL OR x.payment_types IS NOT NULL) AS has_conditions,
             min(x.min_order_cost)::float8 AS min_order_cost,
             bool_or(x.delivery_cost = 0) AS free_delivery
      FROM marketplace_suppliers x
      WHERE x.id = ANY(a.ms_ids)
    ) cond ON true
    ${where(supplierFilters)}`);

  return rows.map(toHit);
}

function toHit(r: HitRow): SupplierHit {
  const inRegistry = r.company_id !== null;
  return {
    key: r.skey,
    name: (inRegistry ? r.name_short || r.name_full : r.marketplace_name) || "Без названия",
    inRegistry,
    inn: r.inn,
    entityType: r.entity_type,
    supplierType: r.supplier_type,
    isActive: inRegistry ? r.is_active : null,
    city: r.offer_city ?? r.company_city?.replace(/^г\.?\s*/, "") ?? null,
    regionCode: regionCodeFromName(r.offer_region, r.offer_city) ?? r.company_region_code,
    matchingOffers: r.matching_offers,
    pricedOffers: r.priced_offers,
    bestPrice: r.best_price,
    maxPrice: r.max_price,
    unitPrices: r.unit_prices ?? [],
    sources: r.sources,
    lastSeenAt: new Date(r.last_seen),
    lastEditedAt: r.last_edited ? new Date(r.last_edited) : null,
    hasFreshOffer: r.has_fresh,
    hasContacts: r.has_contacts,
    hasConditions: r.has_conditions,
    minOrderCost: r.min_order_cost,
    freeDelivery: r.free_delivery,
    points: r.points ?? [],
  };
}
