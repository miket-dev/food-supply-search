import "server-only";
import { Prisma } from "@fss/db";
import { categoryIds } from "./categories-db";
import { db } from "./db";
import { isStale } from "./freshness";
import { loadMarketReferences, type MarketReference } from "./market-prices";
import { OFFER_REGION_LABEL, OFFER_SUPPLIER_KEY, OFFERS_WITH_KEYS, productMatchFilters } from "./offer-sql";
import { regionCodeFromName } from "./regions";
import { formatSupplierKey, parseSupplierKey, type SupplierKey } from "./supplier-key";

// Everything the supplier card and compare page show about one supplier, with provenance
// (source, URL, date) on each value. Missing data is null / empty, never an error.

export type SupplierOffer = {
  id: number;
  source: string;
  sourceUrl: string;
  title: string;
  category: string | null;
  categoryPath: string | null;
  /** Our category (todo-FS-20), "Группа · Подгруппа"; null when unmapped. */
  ourCategory: string | null;
  ourCategoryId: number | null;
  /** Card description (scraped text, shown as plain text), cut to DESCRIPTION_LIMIT characters. */
  description: string | null;
  priceFrom: number | null;
  priceText: string | null;
  priceUnit: string | null;
  currency: string | null;
  minBatch: string | null;
  minOrder: string | null;
  delivery: string | null;
  regionCode: string | null;
  regionLabel: string | null;
  city: string | null;
  editedAt: Date | null;
  fetchedAt: Date;
  lastSeenAt: Date;
  stale: boolean;
  /** Matches the search the user came from (product and category). */
  matches: boolean;
  supplierName: string | null;
  supplierLegalName: string | null;
  supplierInn: string | null;
  supplierOgrn: string | null;
  supplierUrl: string | null;
  /** marketplace_suppliers row (napolke): the supplier's conditions in this offer's region. */
  marketplaceSupplierId: number | null;
  /** Product card id (todo-FS-22): the smallest offer id of the same marketplace page. */
  productId: number;
  /** Regions the supplier sells this product in: one row per product, not per region (P7). */
  regions: string[];
  /** Other suppliers of the same product on the marketplace (napolke). */
  otherSuppliers: number;
};

/** The supplier's offers, one per product, with how many there are in all. */
export type OfferPage = { offers: SupplierOffer[]; total: number; matching: number };

/** A category of the supplier's offers with the number of its products (P7 filter). */
export type OfferCategory = { id: number; name: string; products: number };

export type SupplierContact = {
  kind: string;
  label: string | null;
  value: string;
  isPerson: boolean;
  source: string;
  sourceUrl: string;
  fetchedAt: Date;
};

export type ActivitySignal = { signal: string; source: string; sourceUrl: string | null; observedAt: Date | null };

/** Supply conditions a marketplace states for a supplier in one region (marketplace_suppliers). */
export type MarketplaceConditions = {
  id: number;
  source: string;
  region: string | null;
  regionCode: string | null;
  displayName: string;
  minOrderCost: number | null;
  deliveryCost: number | null;
  nearestDeliveryDate: Date | null;
  deliveryDays: string | null;
  unloading: string | null;
  paymentTypes: string | null;
  defermentDays: number | null;
  vat: boolean | null;
  rating: number | null;
  productsCount: number | null;
  sourceUrl: string;
  fetchedAt: Date;
};

export type RegistryCompany = {
  id: number;
  inn: string;
  ogrn: string | null;
  nameFull: string;
  nameShort: string | null;
  entityType: string;
  supplierType: string;
  regionCode: string | null;
  region: string | null;
  city: string | null;
  locality: string | null;
  mspCategory: number | null;
  mspIncludedAt: Date | null;
  employees: number | null;
  okvedMain: string | null;
  okvedMainName: string | null;
  isActive: boolean | null;
  /** Registry date of the last archive that listed the company. */
  registryDate: Date;
  inMspRegistry: boolean;
};

export type SupplierCard = {
  key: string;
  name: string;
  inRegistry: boolean;
  company: RegistryCompany | null;
  /** ИНН / ОГРН / legal name: from the registry, otherwise as the marketplace shows them. */
  inn: string | null;
  ogrn: string | null;
  legalName: string | null;
  /** Up to OFFER_LIMIT offers, matching ones first: for the header price, preview and compare. */
  offers: SupplierOffer[];
  /** All products of the supplier and those matching the search (not capped). */
  offerCount: number;
  matchingCount: number;
  contacts: SupplierContact[];
  signals: ActivitySignal[];
  conditions: MarketplaceConditions[];
  /** Rosstat reference prices for the categories of the offers (todo-FS-11, FS-20). */
  market: MarketReference[];
};

type OfferRow = {
  id: number;
  source: string;
  source_url: string;
  title: string;
  category: string | null;
  category_path: string | null;
  our_category: string | null;
  category_id: number | null;
  description: string | null;
  price_from: number | null;
  price_text: string | null;
  price_unit: string | null;
  currency: string | null;
  min_batch: string | null;
  min_order: string | null;
  delivery: string | null;
  region_label: string | null;
  city: string | null;
  edited_at: Date | null;
  fetched_at: Date;
  last_seen_at: Date;
  matches: boolean;
  supplier_name: string | null;
  supplier_legal_name: string | null;
  supplier_inn: string | null;
  supplier_ogrn: string | null;
  supplier_url: string | null;
  marketplace_supplier_id: number | null;
  ms_display_name: string | null;
  ms_legal_name: string | null;
  ms_inn: string | null;
  ms_ogrn: string | null;
  product_id: number;
  regions: string[] | null;
  other_suppliers: number;
  total: number;
  matching: number;
};

/** Longest offer description shown on the card. */
export const DESCRIPTION_LIMIT = 3000;

/** A cheap indexed pre-filter per key kind; the exact match is the supplier key itself. */
function keyPrefilter(key: SupplierKey): Prisma.Sql {
  switch (key.kind) {
    case "company":
      return Prisma.sql`(o.company_id = ${key.id} OR ms.company_id = ${key.id})`;
    case "inn":
      return Prisma.sql`(o.supplier_inn = ${key.inn} OR ms.inn = ${key.inn})`;
    case "offer":
      return Prisma.sql`o.supplier_url = (SELECT supplier_url FROM offers WHERE id = ${key.id}) OR o.id = ${key.id}`;
    case "marketplace":
      return Prisma.sql`(ms.source, ms.external_id) = (SELECT source, external_id FROM marketplace_suppliers WHERE id = ${key.id})`;
  }
}

/** Offers loaded with the card (header price, preview, compare); the card's table pages through all. */
const OFFER_LIMIT = 500;
export const OFFER_PAGE_SIZE = 50;

/**
 * The supplier's offers, one row per product (P7: a napolke product sold in several regions is one
 * row, its cheapest region's offer, with the regions listed), matching the search first.
 */
export async function loadOfferPage(
  key: SupplierKey,
  context: { q: string; category: string | null },
  opts: { limit: number; offset: number; categoryId?: number | null },
  now: Date = new Date(),
): Promise<OfferPage> {
  const match = productMatchFilters(context.q, await categoryIds(context.category));
  const matches = match.length ? Prisma.join(match, " AND ") : Prisma.sql`false`;
  const inCategory = opts.categoryId ? Prisma.sql`AND o.category_id = ${opts.categoryId}` : Prisma.empty;
  const rows = await db().$queryRaw<OfferRow[]>(Prisma.sql`
    WITH own AS (
      SELECT o.id, o.source, o.source_url, o.title, o.category, o.category_path, o.category_id,
             left(o.description, ${DESCRIPTION_LIMIT + 1}) AS description, o.price_from, o.price_text,
             o.price_unit, o.currency, o.min_batch, o.min_order, o.delivery, ${OFFER_REGION_LABEL} AS region_label,
             o.city, o.edited_at, o.fetched_at, o.last_seen_at,
             (${matches}) IS TRUE AS matches,
             o.supplier_name, o.supplier_legal_name, o.supplier_inn, o.supplier_ogrn, o.supplier_url,
             o.marketplace_supplier_id, ms.display_name AS ms_display_name, ms.legal_name AS ms_legal_name, ms.inn AS ms_inn, ms.ogrn AS ms_ogrn
      FROM ${OFFERS_WITH_KEYS}
      WHERE (${keyPrefilter(key)}) AND ${OFFER_SUPPLIER_KEY} = ${formatSupplierKey(key)} ${inCategory}
    ),
    products AS (
      SELECT DISTINCT ON (source_url) *,
             array_agg(region_label) FILTER (WHERE region_label IS NOT NULL) OVER (PARTITION BY source_url) AS regions,
             bool_or(matches) OVER (PARTITION BY source_url) AS any_match
      FROM own
      ORDER BY source_url, price_from NULLS LAST, id
    ),
    page AS (
      SELECT *, (count(*) OVER ())::int AS total, (count(*) FILTER (WHERE any_match) OVER ())::int AS matching
      FROM products
      ORDER BY any_match DESC, (price_from IS NULL), last_seen_at DESC, id
      LIMIT ${opts.limit} OFFSET ${opts.offset}
    )
    SELECT p.id, p.source, p.source_url, p.title, p.category, p.category_path, p.category_id, p.description,
           p.price_from::float8 AS price_from, p.price_text, p.price_unit, p.currency, p.min_batch, p.min_order, p.delivery,
           p.region_label, p.city, p.edited_at, p.fetched_at, p.last_seen_at, p.any_match AS matches,
           p.supplier_name, p.supplier_legal_name, p.supplier_inn, p.supplier_ogrn, p.supplier_url,
           p.marketplace_supplier_id, p.ms_display_name, p.ms_legal_name, p.ms_inn, p.ms_ogrn, p.regions, p.total, p.matching,
           (SELECT COALESCE(g.name || ' · ' || c.name, c.name) FROM categories c
              LEFT JOIN categories g ON g.id = c.parent_id WHERE c.id = p.category_id) AS our_category,
           (SELECT min(x.id) FROM offers x WHERE x.source_url = p.source_url) AS product_id,
           CASE WHEN p.marketplace_supplier_id IS NULL THEN 0 ELSE
             (SELECT count(DISTINCT ms2.external_id)::int - 1 FROM offers o2
                JOIN marketplace_suppliers ms2 ON ms2.id = o2.marketplace_supplier_id
              WHERE o2.source_url = p.source_url) END AS other_suppliers
    FROM page p
    ORDER BY p.any_match DESC, (p.price_from IS NULL), p.last_seen_at DESC, p.id`);
  const offers = rows.map((r): SupplierOffer => {
    const offer = { lastSeenAt: new Date(r.last_seen_at), editedAt: r.edited_at ? new Date(r.edited_at) : null };
    return {
      id: r.id,
      source: r.source,
      sourceUrl: r.source_url,
      title: r.title,
      category: r.category,
      categoryPath: r.category_path,
      ourCategory: r.our_category,
      ourCategoryId: r.category_id,
      description: r.description && r.description.length > DESCRIPTION_LIMIT ? `${r.description.slice(0, DESCRIPTION_LIMIT)}…` : r.description,
      priceFrom: r.price_from,
      priceText: r.price_text,
      priceUnit: r.price_unit,
      currency: r.currency,
      minBatch: r.min_batch,
      minOrder: r.min_order,
      delivery: r.delivery,
      regionLabel: r.region_label,
      regionCode: regionCodeFromName(r.region_label, r.city),
      city: r.city,
      editedAt: offer.editedAt,
      fetchedAt: new Date(r.fetched_at),
      lastSeenAt: offer.lastSeenAt,
      stale: isStale(offer, now),
      matches: r.matches,
      supplierName: r.ms_display_name ?? r.supplier_name,
      supplierLegalName: r.supplier_legal_name ?? r.ms_legal_name,
      supplierInn: r.supplier_inn ?? r.ms_inn,
      supplierOgrn: r.supplier_ogrn ?? r.ms_ogrn,
      supplierUrl: r.supplier_url,
      marketplaceSupplierId: r.marketplace_supplier_id,
      productId: r.product_id,
      regions: [...new Set(r.regions ?? [])].sort((a, b) => a.localeCompare(b, "ru")),
      otherSuppliers: Math.max(0, r.other_suppliers),
    };
  });
  // Past the last page there are no rows to carry the totals.
  return { offers, total: rows[0]?.total ?? 0, matching: rows[0]?.matching ?? 0 };
}

/** Categories of the supplier's products with counts, most products first (P7). */
export async function loadOfferCategories(rawKey: string): Promise<OfferCategory[]> {
  const key = parseSupplierKey(rawKey);
  if (!key) return [];
  return db().$queryRaw<OfferCategory[]>(Prisma.sql`
    SELECT c.id, COALESCE(g.name || ' · ' || c.name, c.name) AS name, count(DISTINCT o.source_url)::int AS products
    FROM ${OFFERS_WITH_KEYS}
    JOIN categories c ON c.id = o.category_id
    LEFT JOIN categories g ON g.id = c.parent_id
    WHERE (${keyPrefilter(key)}) AND ${OFFER_SUPPLIER_KEY} = ${formatSupplierKey(key)}
    GROUP BY c.id, g.name, c.name
    ORDER BY products DESC, name`);
}

/** One page of the card's offer table (P7); null for an invalid key. */
export async function loadSupplierOffers(
  rawKey: string,
  context: { q: string; category: string | null },
  page: number,
  categoryId: number | null,
  now: Date = new Date(),
): Promise<OfferPage | null> {
  const key = parseSupplierKey(rawKey);
  if (!key) return null;
  return loadOfferPage(key, context, { limit: OFFER_PAGE_SIZE, offset: (page - 1) * OFFER_PAGE_SIZE, categoryId }, now);
}

type ConditionsRow = {
  id: number;
  source: string;
  external_id: string;
  region: string | null;
  display_name: string;
  min_order_cost: number | null;
  delivery_cost: number | null;
  nearest_delivery_date: Date | null;
  delivery_days: string | null;
  unloading: string | null;
  payment_types: string | null;
  deferment_days: number | null;
  vat: boolean | null;
  rating: number | null;
  products_count: number | null;
  source_url: string;
  fetched_at: Date;
};

// marketplace_suppliers is read with SQL until its model is in the generated client (FS-14).
async function loadConditions(where: Prisma.Sql): Promise<ConditionsRow[]> {
  return db().$queryRaw<ConditionsRow[]>(Prisma.sql`
    SELECT id, source, external_id, region, display_name, min_order_cost::float8 AS min_order_cost,
           delivery_cost::float8 AS delivery_cost, nearest_delivery_date, delivery_days, unloading, payment_types,
           deferment_days, vat, rating::float8 AS rating, products_count, source_url, fetched_at
    FROM marketplace_suppliers
    WHERE ${where}
    ORDER BY region NULLS LAST, id
    LIMIT 200`);
}

function toConditions(r: ConditionsRow): MarketplaceConditions {
  return {
    id: r.id,
    source: r.source,
    region: r.region,
    regionCode: regionCodeFromName(r.region),
    displayName: r.display_name,
    minOrderCost: r.min_order_cost,
    deliveryCost: r.delivery_cost,
    nearestDeliveryDate: r.nearest_delivery_date ? new Date(r.nearest_delivery_date) : null,
    deliveryDays: r.delivery_days,
    unloading: r.unloading,
    paymentTypes: r.payment_types,
    defermentDays: r.deferment_days,
    vat: r.vat,
    rating: r.rating,
    productsCount: r.products_count,
    sourceUrl: r.source_url,
    fetchedAt: new Date(r.fetched_at),
  };
}

const CONTACT_SELECT = {
  kind: true,
  label: true,
  value: true,
  isPerson: true,
  source: true,
  sourceUrl: true,
  fetchedAt: true,
} as const;

/** The supplier card for a key, or null when the key names nothing (unknown id, no offers). */
export async function loadSupplier(
  rawKey: string,
  context: { q: string; category: string | null } = { q: "", category: null },
  now: Date = new Date(),
): Promise<SupplierCard | null> {
  const card = await loadSupplierCard(rawKey, context, now);
  if (!card) return null;
  // Categories of the offers that match the search first, then the rest, most frequent first.
  const counts = new Map<number, number>();
  for (const o of card.offers) {
    if (o.ourCategoryId !== null) counts.set(o.ourCategoryId, (counts.get(o.ourCategoryId) ?? 0) + (o.matches ? 1000 : 1));
  }
  const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const region = card.company?.regionCode ?? card.offers.find((o) => o.regionCode)?.regionCode ?? null;
  return { ...card, market: await loadMarketReferences(ordered, region) };
}

async function loadSupplierCard(
  rawKey: string,
  context: { q: string; category: string | null },
  now: Date,
): Promise<Omit<SupplierCard, "market"> | null> {
  const key = parseSupplierKey(rawKey);
  if (!key) return null;
  const client = db();

  if (key.kind === "company") {
    const c = await client.company.findUnique({ where: { id: key.id } });
    if (!c) return null;
    const [offerPage, contacts, signals, conditions] = await Promise.all([
      loadOfferPage(key, context, { limit: OFFER_LIMIT, offset: 0 }, now),
      client.supplierContact.findMany({
        where: { OR: [{ companyId: c.id }, { supplierInn: c.inn }] },
        select: CONTACT_SELECT,
        orderBy: [{ source: "asc" }, { kind: "asc" }, { id: "asc" }],
      }),
      client.companyActivitySignal.findMany({
        where: { companyId: c.id },
        select: { signal: true, source: true, sourceUrl: true, observedAt: true },
        orderBy: [{ source: "asc" }, { id: "asc" }],
      }),
      loadConditions(Prisma.sql`company_id = ${c.id} OR inn = ${c.inn}`),
    ]);
    return {
      key: rawKey,
      name: c.nameShort || c.nameFull,
      inRegistry: true,
      company: {
        id: c.id,
        inn: c.inn,
        ogrn: c.ogrn,
        nameFull: c.nameFull,
        nameShort: c.nameShort,
        entityType: c.entityType,
        supplierType: c.supplierType,
        regionCode: c.regionCode,
        region: c.region,
        city: c.city,
        locality: c.locality,
        mspCategory: c.mspCategory,
        mspIncludedAt: c.mspIncludedAt,
        employees: c.employees,
        okvedMain: c.okvedMain,
        okvedMainName: c.okvedMainName,
        isActive: c.isActive,
        registryDate: c.lastSeenAt,
        inMspRegistry: c.inMspRegistry,
      },
      inn: c.inn,
      ogrn: c.ogrn,
      legalName: c.nameFull,
      offers: offerPage.offers,
      offerCount: offerPage.total,
      matchingCount: offerPage.matching,
      contacts: dedupeContacts(contacts),
      signals,
      conditions: conditions.map(toConditions),
    };
  }

  // Not in the registry: the marketplace data is all there is.
  let conditionRows: ConditionsRow[] = [];
  if (key.kind === "inn") conditionRows = await loadConditions(Prisma.sql`inn = ${key.inn} AND company_id IS NULL`);
  if (key.kind === "marketplace") {
    conditionRows = await loadConditions(
      Prisma.sql`company_id IS NULL AND inn IS NULL AND (source, external_id) = (SELECT source, external_id FROM marketplace_suppliers WHERE id = ${key.id})`,
    );
  }
  const offerPage = await loadOfferPage(key, context, { limit: OFFER_LIMIT, offset: 0 }, now);
  const offers = offerPage.offers;
  if (!offers.length && !conditionRows.length) return null;

  const first = offers[0];
  const firstConditions = conditionRows[0];
  const inn = key.kind === "inn" ? key.inn : null;
  const contactKeys: string[] = [];
  if (inn) contactKeys.push(inn);
  for (const o of offers) if (o.supplierUrl && !contactKeys.includes(o.supplierUrl)) contactKeys.push(o.supplierUrl);
  // TODO(FS-14): check which supplier_key napolke contacts use; source_url and external_id are guesses.
  for (const r of conditionRows) contactKeys.push(r.source_url, r.external_id);

  const contacts = await client.supplierContact.findMany({
    where: { OR: [...(inn ? [{ supplierInn: inn }] : []), { supplierKey: { in: contactKeys } }] },
    select: CONTACT_SELECT,
    orderBy: [{ source: "asc" }, { kind: "asc" }, { id: "asc" }],
  });

  return {
    key: rawKey,
    name: first?.supplierName ?? firstConditions?.display_name ?? first?.supplierLegalName ?? "Без названия",
    inRegistry: false,
    company: null,
    inn,
    ogrn: offers.find((o) => o.supplierOgrn)?.supplierOgrn ?? null,
    legalName: offers.find((o) => o.supplierLegalName)?.supplierLegalName ?? null,
    offers,
    offerCount: offerPage.total,
    matchingCount: offerPage.matching,
    contacts: dedupeContacts(contacts),
    signals: [],
    conditions: conditionRows.map(toConditions),
  };
}

/** One row per (kind, value): the same phone from two sources is shown once, first source wins. */
function dedupeContacts(contacts: SupplierContact[]): SupplierContact[] {
  const seen = new Set<string>();
  return contacts.filter((c) => {
    const id = `${c.kind}\u0000${c.value.trim().toLowerCase()}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
