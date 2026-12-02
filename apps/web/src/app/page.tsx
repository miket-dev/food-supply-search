import Link from "next/link";
import { Suspense } from "react";
import { SearchForm } from "@/components/SearchForm";
import { SearchResults } from "@/components/SearchResults";
import { type CategoryGroup, categoryLabel } from "@/lib/categories";
import { loadCategoryTree } from "@/lib/categories-db";
import { formatRubles } from "@/lib/format";
import { REGION_PRESETS, regionName } from "@/lib/regions";
import { parseSearchParams, searchHref, type SearchQuery } from "@/lib/search-params";

export default function SearchPage({ searchParams }: PageProps<"/">) {
  return (
    <main className="flex flex-col gap-7 px-4 pt-6 pb-28 md:px-10 md:pt-8">
      <Suspense fallback={<div className="h-[140px] max-w-[1080px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <Search searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Search({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const [query, tree] = await Promise.all([searchParams.then(parseSearchParams), loadCategoryTree()]);
  // Picking a supplier or a map point keeps the results mounted (the map keeps its zoom).
  const resultsKey = searchHref({ ...query, selected: null, point: null });
  return (
    <>
      <section className="flex max-w-[1080px] flex-col gap-3.5">
        <div className="text-[13px] text-muted">Закупки · Поиск поставщиков</div>
        <SearchForm key={resultsKey} query={query} categories={tree} />
        <ActiveConditions query={query} tree={tree} />
      </section>
      {/* Without a product or category the page lists every supplier in the database (user decision 2026-12-02). */}
      <Suspense key={resultsKey} fallback={<ResultsFallback />}>
        <SearchResults query={query} />
      </Suspense>
    </>
  );
}

/** Removable chips for every active condition. */
function ActiveConditions({ query, tree }: { query: SearchQuery; tree: readonly CategoryGroup[] }) {
  const reset = { page: 1, selected: null, point: null };
  const chips: { k: string; v: string; href: string }[] = [];
  if (query.q) chips.push({ k: "товар", v: query.q, href: searchHref(query, { ...reset, q: "" }) });
  const category = categoryLabel(tree, query.category);
  if (category) chips.push({ k: "категория", v: category, href: searchHref(query, { ...reset, category: null }) });
  if (query.regions.length) {
    const preset = REGION_PRESETS.find((p) => p.codes.join(",") === query.regions.join(","));
    const label = preset?.label ?? query.regions.map((c) => regionName(c)).join(", ");
    chips.push({ k: "где", v: label, href: searchHref(query, { ...reset, regions: [] }) });
  }
  if (query.supplierType) chips.push({ k: "тип", v: query.supplierType === "wholesale" ? "оптовики" : "производители", href: searchHref(query, { ...reset, supplierType: null }) });
  if (query.entity) chips.push({ k: "форма", v: query.entity === "ul" ? "юрлица" : "ИП и КФХ", href: searchHref(query, { ...reset, entity: null }) });
  if (query.pricedOnly) chips.push({ k: "цена", v: "только с ценой", href: searchHref(query, { ...reset, pricedOnly: false }) });
  if (query.activeOnly) chips.push({ k: "отчётность", v: "активные", href: searchHref(query, { ...reset, activeOnly: false }) });
  if (query.maxMinOrder) chips.push({ k: "мин. заказ", v: `до ${formatRubles(query.maxMinOrder)}`, href: searchHref(query, { ...reset, maxMinOrder: null }) });
  if (query.freeDelivery) chips.push({ k: "доставка", v: "бесплатно", href: searchHref(query, { ...reset, freeDelivery: false }) });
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
        <Link href="/" className="text-[13px] text-muted">
          сбросить всё
        </Link>
      )}
    </div>
  );
}

function ResultsFallback() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Ищем поставщиков">
      <div className="h-[132px] animate-pulse rounded-[18px] bg-line-soft" />
      <div className="h-[480px] animate-pulse rounded-[18px] bg-line-soft" />
    </div>
  );
}
