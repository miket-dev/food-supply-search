import Link from "next/link";
import { Suspense } from "react";
import { SearchForm } from "@/components/SearchForm";
import { SearchResults } from "@/components/SearchResults";
import { ActiveConditions } from "@/components/ActiveConditions";
import { loadCategoryTree } from "@/lib/categories-db";
import { parseSearchParams, searchHref } from "@/lib/search-params";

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
        <div className="flex flex-wrap items-baseline gap-3 text-[13px] text-muted">
          Закупки · Поиск поставщиков
          <Link href={searchHref(query, { page: 1, selected: null, point: null, view: "list" }, { path: "/products" })} className="ml-auto text-muted">
            Искать по товарам →
          </Link>
        </div>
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

function ResultsFallback() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Ищем поставщиков">
      <div className="h-[132px] animate-pulse rounded-[18px] bg-line-soft" />
      <div className="h-[480px] animate-pulse rounded-[18px] bg-line-soft" />
    </div>
  );
}
