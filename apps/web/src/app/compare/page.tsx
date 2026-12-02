import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { OpenStoredCompare, RemoveFromCompare, SyncCompareList } from "@/components/CompareClient";
import { Card, RegistryChip } from "@/components/ui";
import { categoryLabel } from "@/lib/categories";
import { loadCategoryTree } from "@/lib/categories-db";
import { buildCompareRows, differingRows } from "@/lib/compare";
import { supplierTypeLabel } from "@/lib/format";
import { regionName } from "@/lib/regions";
import { telHref } from "@/lib/safe-url";
import { contextParams, parseSearchParams, searchHref } from "@/lib/search-params";
import { noteStats } from "@/lib/notes";
import { loadSupplier } from "@/lib/supplier";
import { parseKeyList } from "@/lib/supplier-key";

export const metadata: Metadata = { title: "Сравнение · Поиск поставщиков" };

export default function ComparePage({ searchParams }: PageProps<"/compare">) {
  return (
    <main className="flex flex-col gap-6 px-4 pt-6 pb-16 md:px-10 md:pt-8">
      <Suspense fallback={<div className="h-[600px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <Compare searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Compare({ searchParams }: { searchParams: PageProps<"/compare">["searchParams"] }) {
  const raw = await searchParams;
  const query = parseSearchParams(raw);
  const keys = parseKeyList(typeof raw.ids === "string" ? raw.ids : null);
  const diffOnly = raw.diff === "1";

  if (!keys.length) {
    return (
      <Card className="max-w-[720px] p-8">
        <OpenStoredCompare />
        <h1 className="text-2xl font-semibold">Сравнение</h1>
        <p className="mt-2 text-muted">Добавьте 2–4 поставщиков кнопкой «В сравнение» в поиске или на карточке поставщика.</p>
        <Link href="/" className="mt-5 inline-flex rounded-xl bg-ink px-5 py-3 font-semibold text-white no-underline">
          К поиску
        </Link>
      </Card>
    );
  }

  await connection();
  const context = { q: query.q, category: query.category };
  const [loaded, notes] = await Promise.all([Promise.all(keys.map((k) => loadSupplier(k, context))), noteStats(keys)]);
  const cards = loaded.filter((c) => c !== null);
  const allRows = buildCompareRows(cards, query.regions, notes);
  const rows = diffOnly ? differingRows(allRows) : allRows;

  const base = contextParams(query);
  const href = (ids: string[], diff = diffOnly) => {
    const p = new URLSearchParams(base);
    if (ids.length) p.set("ids", ids.join(","));
    if (diff) p.set("diff", "1");
    return `/compare?${p}`;
  };
  const cardHref = (key: string) => `/suppliers/${key}${base.size ? `?${base}` : ""}`;
  const tree = await loadCategoryTree();
  const contextLabel = [query.q, categoryLabel(tree, query.category), query.regions.map((c) => regionName(c)).join(", ")]
    .filter(Boolean)
    .join(" · ");
  const columns = `200px repeat(${Math.max(cards.length, 1)}, minmax(220px, 1fr))`;

  return (
    <>
      <SyncCompareList items={cards.map((c) => ({ key: c.key, name: c.name }))} />
      <section className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="text-[13px] text-muted">
            {contextLabel && `${contextLabel} · `}
            <Link href={searchHref({ ...query, page: 1, selected: null })} className="text-muted">
              добавить поставщика
            </Link>
          </div>
          <h1 className="mt-2.5 text-[32px] leading-tight font-semibold tracking-[-.03em] md:text-[40px]">Сравнение</h1>
        </div>
        <Link href={href(keys, !diffOnly)} className="flex items-center gap-2.5 text-sm no-underline" role="switch" aria-checked={diffOnly}>
          <span className={`inline-flex h-[18px] w-[18px] items-center justify-center rounded border text-xs ${diffOnly ? "border-ink bg-ink text-white" : "border-line-2 bg-white"}`}>
            {diffOnly ? "✓" : ""}
          </span>
          Только различия
        </Link>
      </section>

      <div className="flex flex-wrap items-center gap-[18px] text-xs text-muted">
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-[18px] rounded border border-lime-line bg-lime-bg" />
          лучшее среди сравнимых
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="tnum text-faint">нет данных</span>уточнить при звонке
        </span>
        <span>Цены сравниваются только при одинаковой единице</span>
        {cards.length < keys.length && <span className="text-warn-ink">Часть поставщиков не найдена — ссылка устарела</span>}
      </div>

      {cards.length < 2 && <div className="text-[13px] text-muted">Для сравнения нужно хотя бы два поставщика.</div>}

      {cards.length > 0 && (
        <Card className="overflow-x-auto">
          <div style={{ display: "grid", gridTemplateColumns: columns }}>
            <div className="self-end border-b border-line p-5 text-xs text-muted">{rows.length} параметров</div>
            {cards.map((c) => (
              <div key={c.key} className="flex flex-col gap-2 border-b border-l border-b-line border-l-line-soft px-[22px] py-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted">
                    {[supplierTypeLabel(c.company?.supplierType), c.offers[0]?.city ?? c.company?.city].filter(Boolean).join(" · ") || "—"}
                  </span>
                  <RemoveFromCompare supplierKey={c.key} href={href(keys.filter((k) => k !== c.key))} />
                </div>
                <Link href={cardHref(c.key)} className="text-[19px] leading-tight font-semibold tracking-tight no-underline">
                  {c.name}
                </Link>
                <div>
                  <RegistryChip inRegistry={c.inRegistry} />
                </div>
              </div>
            ))}
            {rows.map((r) => (
              <div key={r.id} className="contents">
                <div className="border-b border-line-soft px-5 py-3.5 text-[13px] text-muted">{r.label}</div>
                {r.cells.map((cell, i) => (
                  <div
                    key={i}
                    className={`flex items-center justify-between gap-2 border-b border-l border-line-soft px-[22px] py-3.5 ${cell.best ? "bg-lime-bg shadow-[inset_0_0_0_1px_var(--color-lime-line)]" : ""}`}
                  >
                    <span className="flex flex-col gap-0.5">
                      <span className={`tnum ${cell.empty ? "text-[13px] text-faint" : "text-sm"} ${cell.best ? "font-semibold" : ""}`}>{cell.value}</span>
                      {cell.note && <span className="text-[11px] text-faint">{cell.note}</span>}
                    </span>
                    {cell.best && <span className="tnum text-[10px] tracking-[.06em] text-lime-ink uppercase">лучше</span>}
                  </div>
                ))}
              </div>
            ))}
            <div />
            {cards.map((c) => {
              const phone = c.contacts.find((x) => x.kind === "phone");
              const tel = phone ? telHref(phone.value) : null;
              return (
                <div key={c.key} className="flex gap-2 border-l border-line-soft px-[22px] py-[18px]">
                  {tel && (
                    <a href={tel} className="inline-flex h-[46px] flex-1 items-center justify-center rounded-xl bg-ink font-semibold text-white no-underline">
                      Позвонить
                    </a>
                  )}
                  <Link href={cardHref(c.key)} className="inline-flex h-[46px] items-center rounded-xl border border-line-2 px-3.5 font-semibold no-underline">
                    Карточка
                  </Link>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </>
  );
}
