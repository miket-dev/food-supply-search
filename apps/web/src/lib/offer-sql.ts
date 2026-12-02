import "server-only";
import { Prisma } from "@fss/db";

// SQL shared by search, supplier card and compare: how an offer row maps to a supplier key
// (see supplier-key.ts) and to a region label. Only fixed SQL here; values go in as parameters.

/**
 * Region label of an offer: the marketplace supplier's region (napolke) or the card's region, but
 * the city for federal cities, because productcenter files Moscow under "Московская область".
 * regions.ts maps labels to region codes.
 */
export const OFFER_REGION_LABEL = Prisma.sql`COALESCE(ms.region, CASE WHEN o.city IN ('Москва', 'Санкт-Петербург', 'Севастополь') THEN o.city ELSE o.region END)`;

/**
 * Supplier key of an offer row `o` joined to `ms` (marketplace_suppliers) and to the two key
 * tables below (`mk`, `ok`): c<company> → i<ИНН> → m<first marketplace supplier row> → o<first offer>.
 */
export const OFFER_SUPPLIER_KEY = Prisma.sql`CASE
  WHEN COALESCE(o.company_id, ms.company_id) IS NOT NULL THEN 'c' || COALESCE(o.company_id, ms.company_id)
  WHEN COALESCE(o.supplier_inn, ms.inn) IS NOT NULL THEN 'i' || COALESCE(o.supplier_inn, ms.inn)
  WHEN ms.id IS NOT NULL THEN 'm' || mk.key_id
  WHEN o.supplier_url IS NOT NULL THEN 'o' || ok.key_id
  ELSE 'o' || o.id
END`;

/** Marketplace supplier rows without ИНН and company share one key per (source, external_id). */
export const MARKETPLACE_KEY_IDS = Prisma.sql`SELECT source, external_id, min(id) AS key_id
  FROM marketplace_suppliers
  WHERE company_id IS NULL AND inn IS NULL
  GROUP BY source, external_id`;

/** productcenter suppliers without ИНН share one key per supplier page (source, supplier_url). */
export const OFFER_KEY_IDS = Prisma.sql`SELECT source, supplier_url, min(id) AS key_id
  FROM offers
  WHERE company_id IS NULL AND supplier_inn IS NULL AND marketplace_supplier_id IS NULL AND supplier_url IS NOT NULL
  GROUP BY source, supplier_url`;

/** FROM clause: offers with their marketplace supplier and key tables, aliases o, ms, mk, ok. */
export const OFFERS_WITH_KEYS = Prisma.sql`offers o
  LEFT JOIN marketplace_suppliers ms ON ms.id = o.marketplace_supplier_id
  LEFT JOIN (${MARKETPLACE_KEY_IDS}) mk ON mk.source = ms.source AND mk.external_id = ms.external_id
  LEFT JOIN (${OFFER_KEY_IDS}) ok ON ok.source = o.source AND ok.supplier_url = o.supplier_url`;

/**
 * Product match of an offer `o`: our category (todo-FS-20: the chosen category and its subgroups)
 * and text. Full-text
 * match handles word forms ("сыры" → "сыр"); ILIKE catches brands and parts of words.
 * Returns the conditions to AND together; empty when neither is given.
 */
export function productMatchFilters(q: string, categoryIds: readonly number[] | null): Prisma.Sql[] {
  return matchFilters(q, categoryIds, Prisma.sql`to_tsvector('russian', o.title || ' ' || COALESCE(o.category_path, '')) @@ plainto_tsquery('russian', ${q})`);
}

/**
 * FROM clause of the supplier and product lists (todo-FS-25): `offer_search`, a narrow
 * materialized copy of offers with the supplier key, region label, map point and supplier
 * filters precomputed (columns in the migration `*_offer_search`). Alias o.
 */
export const OFFER_SEARCH = Prisma.sql`offer_search o`;

/** productMatchFilters over OFFER_SEARCH: full text through offer_search_text and its GIN index. */
export function listMatchFilters(q: string, categoryIds: readonly number[] | null): Prisma.Sql[] {
  return matchFilters(q, categoryIds, Prisma.sql`o.id IN (SELECT t.id FROM offer_search_text t WHERE t.tsv @@ plainto_tsquery('russian', ${q}))`);
}

function matchFilters(q: string, categoryIds: readonly number[] | null, fullText: Prisma.Sql): Prisma.Sql[] {
  const filters: Prisma.Sql[] = [];
  if (categoryIds) filters.push(Prisma.sql`o.category_id = ANY(${[...categoryIds]}::int[])`);
  if (q) filters.push(q.length >= 3 ? Prisma.sql`(${fullText} OR o.title ILIKE ${likePattern(q)})` : fullText);
  return filters;
}

/** `%text%` for ILIKE with the pattern characters escaped. */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
