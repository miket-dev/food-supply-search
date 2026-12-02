import Link from "next/link";
import { type CategoryGroup, categoryLabel } from "@/lib/categories";
import { formatRubles } from "@/lib/format";
import { REGION_PRESETS, regionName } from "@/lib/regions";
import { searchHref, type SearchQuery } from "@/lib/search-params";

/** Removable chips for every active condition. */
export function ActiveConditions({
  query,
  tree,
  place = {},
}: {
  query: SearchQuery;
  tree: readonly CategoryGroup[];
  /** The page the chips link back to (todo-FS-22); a category page keeps its category. */
  place?: { path?: string; fixedCategory?: boolean };
}) {
  const reset = { page: 1, selected: null, point: null };
  const href = (q: SearchQuery, o: Partial<SearchQuery>) => searchHref(q, o, place);
  const chips: { k: string; v: string; href: string }[] = [];
  if (query.q) chips.push({ k: "товар", v: query.q, href: href(query, { ...reset, q: "" }) });
  const category = categoryLabel(tree, query.category);
  if (category && !place.fixedCategory) chips.push({ k: "категория", v: category, href: href(query, { ...reset, category: null }) });
  if (query.regions.length) {
    const preset = REGION_PRESETS.find((p) => p.codes.join(",") === query.regions.join(","));
    const label = preset?.label ?? query.regions.map((c) => regionName(c)).join(", ");
    chips.push({ k: "где", v: label, href: href(query, { ...reset, regions: [] }) });
  }
  if (query.supplierType) chips.push({ k: "тип", v: query.supplierType === "wholesale" ? "оптовики" : "производители", href: href(query, { ...reset, supplierType: null }) });
  if (query.entity) chips.push({ k: "форма", v: query.entity === "ul" ? "юрлица" : "ИП и КФХ", href: href(query, { ...reset, entity: null }) });
  if (query.pricedOnly) chips.push({ k: "цена", v: "только с ценой", href: href(query, { ...reset, pricedOnly: false }) });
  if (query.activeOnly) chips.push({ k: "отчётность", v: "активные", href: href(query, { ...reset, activeOnly: false }) });
  if (query.maxMinOrder) chips.push({ k: "мин. заказ", v: `до ${formatRubles(query.maxMinOrder)}`, href: href(query, { ...reset, maxMinOrder: null }) });
  if (query.freeDelivery) chips.push({ k: "доставка", v: "бесплатно", href: href(query, { ...reset, freeDelivery: false }) });
  if (!chips.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {chips.map((c) => (
        <span key={c.k} className="inline-flex h-8 items-center gap-2 rounded-full border border-line-2 bg-white pr-1.5 pl-3 text-[13px]">
          <span className="tnum text-[11px] text-muted">{c.k}</span>
          {c.v}
          <Link href={c.href} aria-label={`Убрать условие: ${c.k}`} className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-chip text-xs no-underline">
            ×
          </Link>
        </span>
      ))}
      {chips.length > 1 && (
        <Link href={place.path ?? "/"} className="text-[13px] text-muted">
          сбросить всё
        </Link>
      )}
    </div>
  );
}
