// Search state lives in the URL (/?q=…&cat=…&region=77,50&…). Values from the URL are untrusted:
// unknown or malformed ones are dropped, never passed on to SQL.
import { z } from "zod";
import { CATEGORY_SLUG } from "./categories";
import type { ProductSort } from "./product-results";
import { isRegionCode } from "./regions";
import { parseSupplierKey } from "./supplier-key";

export const MAX_QUERY_LENGTH = 100;
export const MAX_REGIONS = 10;
export const MAX_PAGE = 200;

export type SearchQuery = {
  q: string;
  category: string | null;
  regions: string[];
  supplierType: "wholesale" | "producer" | null;
  entity: "ul" | "ip" | null;
  pricedOnly: boolean;
  activeOnly: boolean;
  /** Marketplace supplier's minimum order, rubles: keep suppliers whose minimum is at most this. */
  maxMinOrder: number | null;
  freeDelivery: boolean;
  page: number;
  /** Row picked for the preview panel. */
  selected: string | null;
  /** Results as a list or on the map (todo-FS-21). */
  view: "list" | "map";
  /** Map point (places.id) whose suppliers are listed beside the map. */
  point: number | null;
  /** Order of the product list (todo-FS-22, P5); the supplier search ranks by score. */
  sort: ProductSort;
};

/**
 * What the supplier and product lists depend on (todo-FS-25: their cache key): not the page,
 * selection, view or map point, so clicking through results reuses one cached search.
 */
export type ListFilters = Pick<
  SearchQuery,
  "q" | "category" | "regions" | "supplierType" | "entity" | "pricedOnly" | "activeOnly" | "maxMinOrder" | "freeDelivery"
>;

export function listFilters(query: SearchQuery): ListFilters {
  return {
    q: query.q,
    category: query.category,
    regions: [...query.regions].sort(),
    supplierType: query.supplierType,
    entity: query.entity,
    pricedOnly: query.pricedOnly,
    activeOnly: query.activeOnly,
    maxMinOrder: query.maxMinOrder,
    freeDelivery: query.freeDelivery,
  };
}

type RawParams = Record<string, string | string[] | undefined>;

// The last value wins: the form sends a hidden "priced=0" before the checkbox's "priced=1".
function last(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[value.length - 1] : value;
}

const flag = z.preprocess((v) => v === "1", z.boolean());
// "Только с ценой" is on by default (user decision 2026-12-02); priced=0 turns it off.
const flagOnByDefault = z.preprocess((v) => v !== "0", z.boolean());

const schema = z.object({
  q: z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH) : ""),
    z.string(),
  ),
  // A slug only; unknown slugs are ignored by the search (categories live in the database).
  cat: z.preprocess((v) => (typeof v === "string" && CATEGORY_SLUG.test(v) ? v : null), z.string().nullable()),
  region: z.preprocess(
    (v) =>
      typeof v === "string"
        ? [...new Set(v.split(",").map((c) => c.trim()).filter(isRegionCode))].slice(0, MAX_REGIONS)
        : [],
    z.array(z.string()),
  ),
  type: z.enum(["wholesale", "producer"]).nullable().catch(null),
  entity: z.enum(["ul", "ip"]).nullable().catch(null),
  priced: flagOnByDefault,
  active: flag,
  minorder: z.coerce.number().int().positive().max(100_000_000).nullable().catch(null),
  freedelivery: flag,
  page: z.coerce.number().int().min(1).max(MAX_PAGE).catch(1),
  sel: z.preprocess((v) => (typeof v === "string" && parseSupplierKey(v) ? v : null), z.string().nullable()),
  view: z.enum(["list", "map"]).catch("list"),
  pt: z.coerce.number().int().positive().max(2_147_483_647).nullable().catch(null),
  sort: z.enum(["suppliers", "price", "name"]).catch("suppliers"),
});

export function parseSearchParams(raw: RawParams): SearchQuery {
  const input = Object.fromEntries(Object.keys(schema.shape).map((k) => [k, last(raw[k]) ?? null]));
  const p = schema.parse(input);
  return {
    q: p.q,
    category: p.cat,
    regions: p.region,
    supplierType: p.type,
    entity: p.entity,
    pricedOnly: p.priced,
    activeOnly: p.active,
    maxMinOrder: p.minorder,
    freeDelivery: p.freedelivery,
    page: p.page,
    selected: p.sel,
    view: p.view,
    point: p.pt,
    sort: p.sort,
  };
}


/**
 * URL of a search, with optional overrides; defaults are left out. `path` is the page: "/"
 * (suppliers), "/products" or a category page, which carries its category in the path (then
 * `fixedCategory` drops `cat` from the query string).
 */
export function searchHref(
  query: SearchQuery,
  overrides: Partial<SearchQuery> = {},
  { path = "/", fixedCategory = false }: { path?: string; fixedCategory?: boolean } = {},
): string {
  const s = { ...query, ...overrides };
  const params = new URLSearchParams();
  if (s.q) params.set("q", s.q);
  if (s.category && !fixedCategory) params.set("cat", s.category);
  if (s.regions.length) params.set("region", s.regions.join(","));
  if (s.supplierType) params.set("type", s.supplierType);
  if (s.entity) params.set("entity", s.entity);
  if (!s.pricedOnly) params.set("priced", "0");
  if (s.activeOnly) params.set("active", "1");
  if (s.maxMinOrder) params.set("minorder", String(s.maxMinOrder));
  if (s.freeDelivery) params.set("freedelivery", "1");
  if (s.page > 1) params.set("page", String(s.page));
  if (s.selected) params.set("sel", s.selected);
  if (s.view === "map") params.set("view", "map");
  if (s.point) params.set("pt", String(s.point));
  if (s.sort !== "suppliers") params.set("sort", s.sort);
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

/** The search context (product and region) carried to the card and compare pages. */
export function contextParams(query: Pick<SearchQuery, "q" | "category" | "regions">): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("cat", query.category);
  if (query.regions.length) params.set("region", query.regions.join(","));
  return params;
}
