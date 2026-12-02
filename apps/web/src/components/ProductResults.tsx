import Link from "next/link";
import { connection } from "next/server";
import { formatAgo, formatNumber, plural, sourceLabel } from "@/lib/format";
import { PRODUCT_PAGE_SIZE, priceRange, regionsPreview, type ProductHit, type ProductSort, type ProductSummary } from "@/lib/product-results";
import { productSummary, searchProducts } from "@/lib/products";
import { contextParams, searchHref, type SearchQuery } from "@/lib/search-params";
import { Badge, Card, NoData } from "./ui";

type Place = { path: string; fixedCategory?: boolean };

/** Products matching the search (todo-FS-22): summary, sort switch, one row per product, pages. */
export async function ProductResults({ query, place, heading = "Товары" }: { query: SearchQuery; place: Place; heading?: string }) {
  await connection(); // freshness and "N days ago" depend on the current time
  // Both queries at once; a page past the end (an old link) is fetched again as the last page.
  const [summary, firstTry] = await Promise.all([productSummary(query), searchProducts(query, query.page)]);

  if (!summary.products) {
    return (
      <Card className="max-w-[1080px] p-8">
        <h2 className="text-lg font-semibold">Ничего не нашлось</h2>
        <p className="mt-2 text-muted">
          Ищем по предложениям на площадках. Попробуйте другое слово, категорию или уберите часть фильтров — например,
          «только с ценой» или «тип поставщика».
        </p>
      </Card>
    );
  }

  const pageCount = Math.max(1, Math.ceil(summary.products / PRODUCT_PAGE_SIZE));
  const page = Math.min(query.page, pageCount);
  const rows = page === query.page ? firstTry : await searchProducts(query, page);
  const context = contextParams(query);

  return (
    <>
      <ProductSummaryTiles summary={summary} />
      <section className="min-w-0">
        <div className="mb-3.5 flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-semibold tracking-tight">{heading}</h2>
          <span className="text-[13px] text-muted">один товар площадки — одна строка; у товаров napolke бывает много поставщиков</span>
          <SortToggle query={query} place={place} />
        </div>
        <Card className="overflow-hidden">
          <div className="tnum hidden grid-cols-[minmax(0,1fr)_200px_110px_190px] gap-4 border-b border-line px-5 py-3.5 text-[11px] tracking-[.06em] text-muted uppercase md:grid">
            <span>Товар</span>
            <span>Цена</span>
            <span>Поставщиков</span>
            <span>Регионы</span>
          </div>
          {rows.map((row) => (
            <ProductRow key={row.id} row={row} context={context} />
          ))}
        </Card>
        <Pagination query={query} place={place} page={page} pageCount={pageCount} />
      </section>
    </>
  );
}

export function ProductSummaryTiles({ summary }: { summary: ProductSummary }) {
  const u = summary.unitPrices;
  return (
    <section className="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-line bg-line lg:grid-cols-4">
      <div className="bg-white px-[22px] py-5">
        <div className="text-xs text-muted">Товаров</div>
        <div className="tnum mt-1.5 text-[34px] tracking-tight">{formatNumber(summary.products)}</div>
        <div className="mt-1 text-xs text-muted">с ценой — {formatNumber(summary.pricedProducts)}</div>
      </div>
      <div className="bg-white px-[22px] py-5">
        <div className="text-xs text-muted">Поставщиков</div>
        <div className="tnum mt-1.5 text-[34px] tracking-tight">{formatNumber(summary.suppliers)}</div>
        <div className="mt-1 text-xs text-muted">продают эти товары</div>
      </div>
      <div className="bg-white px-[22px] py-5">
        {u ? (
          <>
            <div className="text-xs text-muted">Медиана, ₽/{u.unit}</div>
            <div className="tnum mt-1.5 text-[34px] tracking-tight">{formatNumber(Math.round(u.median))}</div>
            <div className="mt-1 text-xs text-muted">
              {formatNumber(u.min)} – {formatNumber(u.max)} ₽ по {formatNumber(u.products)} {plural(u.products, ["товару", "товарам", "товарам"])}
            </div>
          </>
        ) : (
          <>
            <div className="text-xs text-muted">Медиана цены</div>
            <div className="tnum mt-1.5 text-[34px] tracking-tight text-faint">—</div>
            <div className="mt-1 text-xs text-muted">цены без единицы не сравниваются</div>
          </>
        )}
      </div>
      <div className="flex flex-col gap-2 bg-white px-[22px] py-5">
        <div className="flex items-center gap-2 text-xs text-muted">
          <span className="h-[7px] w-[7px] rounded-full bg-lime-dot" />
          Источники
        </div>
        {summary.sources.map((s) => (
          <div key={s.source} className="flex items-center gap-2.5 text-xs">
            <span>{sourceLabel(s.source)}</span>
            <span className="tnum ml-auto text-muted">{formatNumber(s.products)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

const SORTS: { sort: ProductSort; label: string }[] = [
  { sort: "suppliers", label: "Больше поставщиков" },
  { sort: "price", label: "Дешевле" },
  { sort: "name", label: "По названию" },
];

function SortToggle({ query, place }: { query: SearchQuery; place: Place }) {
  return (
    <nav aria-label="Сортировка" className="ml-auto flex rounded-xl bg-chip p-1">
      {SORTS.map(({ sort, label }) => {
        const on = query.sort === sort;
        return (
          <Link
            key={sort}
            href={searchHref(query, { sort, page: 1 }, place)}
            scroll={false}
            aria-current={on ? "page" : undefined}
            title={sort === "price" ? "По минимальной цене; цены за разные единицы напрямую несравнимы" : undefined}
            className={`rounded-[9px] px-3.5 py-2 text-[13px] no-underline ${on ? "bg-white font-semibold shadow-[0_1px_2px_rgba(0,0,0,.08)]" : "font-medium text-ink-3"}`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function ProductRow({ row, context }: { row: ProductHit; context: URLSearchParams }) {
  const href = `/products/${row.id}${context.size ? `?${context}` : ""}`;
  const price = priceRange(row.minPrice, row.maxPrice, row.unit, row.currency);
  const regions = regionsPreview(row.regions);
  const updated = row.lastEditedAt ? `изм. ${formatAgo(row.lastEditedAt)}` : `проверено ${formatAgo(row.lastSeenAt)}`;
  return (
    <div className={`relative grid grid-cols-1 gap-2 border-b border-line-soft px-5 py-4 last:border-b-0 hover:bg-hover md:grid-cols-[minmax(0,1fr)_200px_110px_190px] md:items-center md:gap-4 ${row.hasFreshOffer ? "" : "opacity-60"}`}>
      <Link href={href} className="absolute inset-0" aria-label={`Открыть товар: ${row.title}`} />
      <div className="min-w-0">
        <div className="text-[15px] font-semibold">{row.title}</div>
        <div className="mt-1 text-xs text-muted">{[row.categoryName, sourceLabel(row.source)].filter(Boolean).join(" · ")}</div>
        <div className="mt-1.5">{row.hasFreshOffer ? <span className="text-[11px] text-faint">{updated}</span> : <Badge tone="warn">{updated}</Badge>}</div>
      </div>
      <div className={`tnum ${price ? "text-sm" : "text-[13px] text-faint"}`}>
        {price ?? "цена не указана"}
        {price && !row.unit && <div className="text-[11px] text-faint">единица не указана</div>}
      </div>
      <span className="tnum text-ink-3">
        {row.suppliers}
        <span className="text-faint md:hidden"> {plural(row.suppliers, ["поставщик", "поставщика", "поставщиков"])}</span>
      </span>
      <span className="text-[13px] text-ink-3">
        {regions.names.length ? (
          <>
            {regions.names.join(", ")}
            {regions.more > 0 && <span className="text-faint"> и ещё {regions.more}</span>}
          </>
        ) : (
          <NoData>регион не указан</NoData>
        )}
      </span>
    </div>
  );
}

function Pagination({ query, place, page, pageCount }: { query: SearchQuery; place: Place; page: number; pageCount: number }) {
  if (pageCount <= 1) return null;
  const link = "rounded-xl border border-line-2 bg-white px-4 py-2 font-semibold no-underline";
  return (
    <nav aria-label="Страницы" className="mt-4 flex items-center gap-3 text-[13px]">
      {page > 1 ? <Link className={link} href={searchHref(query, { page: page - 1 }, place)}>← Назад</Link> : null}
      <span className="tnum text-muted">
        {page} / {pageCount}
      </span>
      {page < pageCount ? <Link className={link} href={searchHref(query, { page: page + 1 }, place)}>Дальше →</Link> : null}
      <NoData>по {PRODUCT_PAGE_SIZE} на странице</NoData>
    </nav>
  );
}
