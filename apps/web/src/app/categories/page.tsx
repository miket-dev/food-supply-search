import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { loadCategoryTree, loadCategoryIds } from "@/lib/categories-db";
import { formatNumber, plural } from "@/lib/format";
import { categoryStats, type CategoryStats } from "@/lib/products";

export const metadata: Metadata = { title: "Товары по категориям · Поиск поставщиков" };

/** Category directory (todo-FS-22, P2): groups and subgroups of FS-20 with product counts. */
export default function CategoriesPage() {
  return (
    <main className="flex flex-col gap-7 px-4 pt-6 pb-28 md:px-10 md:pt-8">
      <section className="flex max-w-[1080px] flex-col gap-3.5">
        <div className="flex flex-wrap items-baseline gap-3 text-[13px] text-muted">
          Закупки · Товары
          <Link href="/products" className="ml-auto text-muted">
            Поиск товаров →
          </Link>
        </div>
        <h1 className="text-[32px] leading-[1.05] font-semibold tracking-[-.03em]">Товары по категориям</h1>
        <p className="max-w-[720px] text-[13px] text-muted">
          Единый справочник категорий для всех площадок. Числа — товары на площадках и поставщики, которые их продают, по всей
          России.
        </p>
      </section>
      <Suspense fallback={<div className="h-[600px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <Directory />
      </Suspense>
    </main>
  );
}

function Counts({ stats }: { stats: CategoryStats | undefined }) {
  if (!stats) return <span className="text-xs text-faint">нет товаров</span>;
  return (
    <span className="tnum text-xs text-muted">
      {formatNumber(stats.products)} {plural(stats.products, ["товар", "товара", "товаров"])} · {formatNumber(stats.suppliers)}{" "}
      {plural(stats.suppliers, ["поставщик", "поставщика", "поставщиков"])}
    </span>
  );
}

async function Directory() {
  await connection();
  const [tree, ids, stats] = await Promise.all([loadCategoryTree(), loadCategoryIds(), categoryStats()]);
  const id = (slug: string) => ids.get(slug);
  // Groups with products first, then the rest, in directory order.
  const groups = [...tree].sort((a, b) => Number(!stats.has(id(a.slug) ?? -1)) - Number(!stats.has(id(b.slug) ?? -1)));
  return (
    <div className="grid max-w-[1280px] grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => {
        const own = stats.get(id(g.slug) ?? -1);
        return (
          <Card key={g.slug} className={`flex flex-col gap-3 p-5 ${own ? "" : "opacity-60"}`}>
            <div>
              <Link href={`/categories/${g.slug}`} className="text-[17px] font-semibold no-underline hover:underline">
                {g.name}
              </Link>
              <div className="mt-0.5">
                <Counts stats={own} />
              </div>
            </div>
            {g.children.length > 0 && (
              <ul className="flex flex-col gap-1.5 border-t border-line-soft pt-3">
                {g.children.map((c) => {
                  const sub = stats.get(id(c.slug) ?? -1);
                  return (
                    <li key={c.slug} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
                      {sub ? (
                        <Link href={`/categories/${c.slug}`} className="no-underline hover:underline">
                          {c.name}
                        </Link>
                      ) : (
                        <span className="text-faint">{c.name}</span>
                      )}
                      {sub && <Counts stats={sub} />}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}
