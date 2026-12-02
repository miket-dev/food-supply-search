import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ActiveConditions } from "@/components/ActiveConditions";
import { MarketReferences } from "@/components/MarketReference";
import { ProductResults } from "@/components/ProductResults";
import { SearchForm } from "@/components/SearchForm";
import { CATEGORY_SLUG } from "@/lib/categories";
import { loadCategory, loadCategoryTree, type CategoryNode } from "@/lib/categories-db";
import { loadMarketReferences } from "@/lib/market-prices";
import { parseSearchParams, searchHref, type SearchQuery } from "@/lib/search-params";

export const metadata: Metadata = { title: "Категория · Поиск поставщиков" };

/** Rosstat references shown for a group: the group and its first subgroups. */
const MARKET_CATEGORIES = 6;

/** A category page (todo-FS-22, P2): header, subgroups, Rosstat reference, the category's products. */
export default function CategoryPage({ params, searchParams }: PageProps<"/categories/[slug]">) {
  return (
    <main className="flex flex-col gap-7 px-4 pt-6 pb-28 md:px-10 md:pt-8">
      <Suspense fallback={<div className="h-[600px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <Category params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Category({ params, searchParams }: Pick<PageProps<"/categories/[slug]">, "params" | "searchParams">) {
  const [{ slug }, raw] = await Promise.all([params, searchParams]);
  if (!CATEGORY_SLUG.test(slug)) notFound();
  const [category, tree] = await Promise.all([loadCategory(slug), loadCategoryTree()]);
  if (!category) notFound();

  const query: SearchQuery = { ...parseSearchParams(raw), category: slug, selected: null, point: null, view: "list" };
  const place = { path: `/categories/${slug}`, fixedCategory: true };
  const resultsKey = searchHref(query, {}, place);
  const parent = category.parent;

  return (
    <>
      <section className="flex max-w-[1080px] flex-col gap-3.5">
        <div className="flex flex-wrap items-baseline gap-2 text-[13px] text-muted">
          <Link href="/categories" className="text-muted">
            Товары
          </Link>
          {parent && (
            <>
              /
              <Link href={`/categories/${parent.slug}`} className="text-muted">
                {parent.name}
              </Link>
            </>
          )}
          <Link href={searchHref(query, { page: 1, sort: "suppliers" })} className="ml-auto text-muted">
            Поставщики этой категории →
          </Link>
        </div>
        <h1 className="text-[32px] leading-[1.05] font-semibold tracking-[-.03em] md:text-[44px]">{category.name}</h1>
        <Subgroups category={category} />
        <SearchForm key={resultsKey} query={query} categories={tree} action={place.path} showCategory={false} />
        <ActiveConditions query={query} tree={tree} place={place} />
      </section>
      <Suspense key={resultsKey} fallback={<div className="h-[600px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <ProductResults query={query} place={place} heading="Товары категории" />
        <Market category={category} regions={query.regions} />
      </Suspense>
    </>
  );
}

function Subgroups({ category }: { category: CategoryNode }) {
  if (!category.children.length) return null;
  return (
    <nav aria-label="Подгруппы" className="flex flex-wrap gap-2">
      {category.children.map((c) => (
        <Link key={c.slug} href={`/categories/${c.slug}`} className="inline-flex h-8 items-center rounded-full border border-line-2 bg-white px-3 text-[13px] no-underline hover:border-ink">
          {c.name}
        </Link>
      ))}
    </nav>
  );
}

async function Market({ category, regions }: { category: CategoryNode; regions: readonly string[] }) {
  await connection();
  const ids = [category.id, ...category.children.map((c) => c.id)];
  const market = await loadMarketReferences(ids, regions[0] ?? null, MARKET_CATEGORIES);
  return <MarketReferences market={market} />;
}
