import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActiveConditions } from "@/components/ActiveConditions";
import { ProductResults } from "@/components/ProductResults";
import { SearchForm } from "@/components/SearchForm";
import { loadCategoryTree } from "@/lib/categories-db";
import { parseSearchParams, searchHref } from "@/lib/search-params";

export const metadata: Metadata = { title: "Товары · Поиск поставщиков" };

const PLACE = { path: "/products" };

/** Product search (todo-FS-22): the supplier search's form and filters, results by product. */
export default function ProductsPage({ searchParams }: PageProps<"/products">) {
  return (
    <main className="flex flex-col gap-7 px-4 pt-6 pb-28 md:px-10 md:pt-8">
      <Suspense fallback={<div className="h-[140px] max-w-[1080px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <Products searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Products({ searchParams }: { searchParams: PageProps<"/products">["searchParams"] }) {
  const [query, tree] = await Promise.all([searchParams.then(parseSearchParams), loadCategoryTree()]);
  const resultsKey = searchHref(query, {}, PLACE);
  return (
    <>
      <section className="flex max-w-[1080px] flex-col gap-3.5">
        <div className="flex flex-wrap items-baseline gap-3 text-[13px] text-muted">
          <Link href="/categories" className="text-muted">
            Товары
          </Link>
          · Поиск товаров
          <Link href={searchHref(query, { page: 1, sort: "suppliers" })} className="ml-auto text-muted">
            Искать по поставщикам →
          </Link>
        </div>
        <SearchForm key={resultsKey} query={query} categories={tree} action={PLACE.path} />
        <ActiveConditions query={query} tree={tree} place={PLACE} />
      </section>
      <Suspense key={resultsKey} fallback={<div className="h-[600px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <ProductResults query={query} place={PLACE} />
      </Suspense>
    </>
  );
}
