import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CompareButton } from "@/components/CompareButton";
import { OpenIcon } from "@/components/icons";
import { MarketReferences } from "@/components/MarketReference";
import { Badge, Card, ExternalLink, NoData, RegistryChip, SectionTitle } from "@/components/ui";
import { formatAgo, formatDate, formatNumber, formatRubles, plural, sourceLabel, supplierTypeLabel } from "@/lib/format";
import { priceRange, type ProductSupplier } from "@/lib/product-results";
import { loadProduct, resolveProduct, type ProductCard } from "@/lib/products";
import { regionName } from "@/lib/regions";
import { contextParams, parseSearchParams, searchHref, type SearchQuery } from "@/lib/search-params";
import { parseId } from "@/lib/supplier-key";

export const metadata: Metadata = { title: "Товар · Поиск поставщиков" };

/** The product card (todo-FS-22): what the product is and who supplies it, at what price. */
export default function ProductPage({ params, searchParams }: PageProps<"/products/[id]">) {
  return (
    <main className="flex flex-col gap-7 px-4 pt-6 pb-28 md:px-10 md:pt-8">
      <Suspense fallback={<div className="h-[600px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <Product params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Product({ params, searchParams }: Pick<PageProps<"/products/[id]">, "params" | "searchParams">) {
  const [{ id: rawId }, raw] = await Promise.all([params, searchParams]);
  const id = parseId(rawId);
  if (id === null) notFound();
  const query = parseSearchParams(raw);
  const context = contextParams(query);
  const suffix = context.size ? `?${context}` : "";

  await connection();
  const resolved = await resolveProduct(id);
  if (!resolved) notFound();
  // One URL per product (P3): any offer of the page leads to the smallest id.
  if (resolved.canonicalId !== id) redirect(`/products/${resolved.canonicalId}${suffix}`);
  const card = await loadProduct(id, query.regions);
  if (!card) notFound();

  const inRegion = card.suppliers.filter((s) => s.inRegion);
  const shown = inRegion.length ? inRegion : card.suppliers;
  const priced = shown.filter((s) => s.minPrice !== null);
  const lo = priced.length ? Math.min(...priced.map((s) => s.minPrice!)) : null;
  const hi = priced.length ? Math.max(...priced.map((s) => s.maxPrice ?? s.minPrice!)) : null;
  const unit = priced[0]?.unit ?? null;
  const regionLabel = query.regions.map((c) => regionName(c)).join(", ");

  return (
    <>
      <div className="flex flex-wrap items-baseline gap-2 text-[13px] text-muted">
        <Link href={searchHref(query, { page: 1 }, { path: "/products" })} className="text-muted">
          ← Товары
        </Link>
        {card.category?.groupSlug && (
          <>
            /
            <Link href={`/categories/${card.category.groupSlug}`} className="text-muted">
              {card.category.groupName}
            </Link>
          </>
        )}
        {card.category && (
          <>
            /
            <Link href={`/categories/${card.category.slug}`} className="text-muted">
              {card.category.name}
            </Link>
          </>
        )}
      </div>

      <section className="flex flex-wrap items-end justify-between gap-8 border-b border-line pb-7">
        <div className="min-w-0 flex-[1_1_420px]">
          <div className="text-[13px] text-muted">{[sourceLabel(card.source), card.marketplaceCategory].filter(Boolean).join(" · ")}</div>
          <h1 className="mt-3 text-[28px] leading-[1.1] font-semibold tracking-[-.03em] md:text-[38px]">{card.title}</h1>
          <div className="mt-3 text-[13px] text-ink-3">
            {card.suppliers.length} {plural(card.suppliers.length, ["поставщик", "поставщика", "поставщиков"])}
            {query.regions.length > 0 && ` · в выбранном регионе (${regionLabel}) — ${inRegion.length}`}
          </div>
        </div>
        <div className="flex-[0_1_360px]">
          <div className="text-xs text-muted">Цена{query.regions.length && inRegion.length ? ` · ${regionLabel}` : ""}</div>
          {lo !== null ? (
            <>
              <div className="tnum mt-2 text-[36px] leading-none tracking-[-.04em] md:text-[48px]">
                {hi !== null && hi > lo ? `${formatNumber(lo)} – ${formatNumber(hi)}` : formatNumber(lo)}
                <span className="text-xl tracking-normal text-muted"> ₽{unit ? `/${unit}` : ""}</span>
              </div>
              <div className="mt-2.5 text-xs text-muted">
                {priced.length > 1 ? `у ${priced.length} поставщиков с ценой` : "у одного поставщика"}
                {!unit && " · единица не указана"}
              </div>
            </>
          ) : (
            <div className="mt-2 text-[15px] text-muted">Цены на площадке нет — уточнить при звонке</div>
          )}
        </div>
      </section>

      <Suppliers card={card} query={query} context={context} />
      <div className="flex flex-wrap items-start gap-8">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-8">
          <MarketReferences market={card.market} />
          <Similar card={card} suffix={suffix} />
        </div>
        <aside className="flex max-w-full flex-[1_1_320px] flex-col gap-5 md:max-w-[380px]">
          <About card={card} />
        </aside>
      </div>
    </>
  );
}

function conditionsText(s: ProductSupplier): { order: string | null; delivery: string | null } {
  const delivery = [
    s.deliveryCost === null ? null : s.deliveryCost === 0 ? "бесплатно" : formatRubles(s.deliveryCost),
    s.nearestDeliveryDate ? `ближайшая ${formatDate(s.nearestDeliveryDate)}` : null,
    s.deliveryDays,
  ].filter(Boolean);
  return {
    order: s.minOrderCost !== null ? `от ${formatRubles(s.minOrderCost)}` : s.minBatch,
    delivery: delivery.length ? delivery.join(" · ") : null,
  };
}

function Suppliers({ card, query, context }: { card: ProductCard; query: SearchQuery; context: URLSearchParams }) {
  const inRegion = card.suppliers.filter((s) => s.inRegion);
  const others = card.suppliers.filter((s) => !s.inRegion);
  return (
    <section>
      <SectionTitle
        title="Поставщики"
        note={
          query.regions.length
            ? "условия — для выбранного региона; дешевле сначала"
            : "строка на поставщика; условия — лучшие по регионам, если не выбран регион; дешевле сначала"
        }
      />
      <Card className="overflow-x-auto">
        <div className="min-w-[760px]">
          <div className="tnum grid grid-cols-[minmax(0,1fr)_150px_140px_190px_84px] gap-4 border-b border-line px-5 py-3 text-[11px] tracking-[.06em] text-muted uppercase">
            <span>Поставщик</span>
            <span>Цена</span>
            <span>Мин. заказ</span>
            <span>Доставка</span>
            <span className="text-right">Действия</span>
          </div>
          {inRegion.map((s) => (
            <SupplierRow key={s.key} supplier={s} context={context} />
          ))}
          {others.length > 0 && (
            <>
              <div className="border-b border-line-soft bg-page px-5 py-2 text-xs text-muted">Не продают этот товар в выбранном регионе</div>
              {others.map((s) => (
                <SupplierRow key={s.key} supplier={s} context={context} />
              ))}
            </>
          )}
        </div>
      </Card>
    </section>
  );
}

function SupplierRow({ supplier: s, context }: { supplier: ProductSupplier; context: URLSearchParams }) {
  const href = `/suppliers/${s.key}${context.size ? `?${context}` : ""}`;
  const price = priceRange(s.minPrice, s.maxPrice, s.unit, s.currency);
  const terms = conditionsText(s);
  const updated = s.editedAt ? `прайс изм. ${formatAgo(s.editedAt)}` : `проверено ${formatAgo(s.lastSeenAt)}`;
  const regions = s.regions.map((r) => r.label);
  // Several offers in one region: one company (by ИНН) with several marketplace accounts.
  const varies = regions.length > 1 ? "зависит от региона" : "у разных прайсов поставщика";
  return (
    <div className={`grid grid-cols-[minmax(0,1fr)_150px_140px_190px_84px] items-start gap-4 border-b border-line-soft px-5 py-4 last:border-b-0 ${s.stale || !s.inRegion ? "opacity-60" : ""}`}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={href} className="text-[15px] font-semibold no-underline hover:underline">
            {s.name}
          </Link>
          <RegistryChip inRegistry={s.inRegistry} />
        </div>
        <div className="mt-1 text-xs text-muted">{[supplierTypeLabel(s.supplierType), s.place].filter(Boolean).join(" · ") || null}</div>
        {regions.length > 0 && (
          <div className="mt-1 text-xs text-ink-3" title={regions.join(", ")}>
            {regions.length > 1 ? `Регионы (${regions.length}): ` : "Регион: "}
            {regions.join(", ")}
          </div>
        )}
        <div className="mt-1.5">{s.stale ? <Badge tone="warn">{updated}</Badge> : <span className="text-[11px] text-faint">{updated}</span>}</div>
      </div>
      <div className={`tnum ${price ? "text-sm" : "text-[13px] text-faint"}`}>
        {price ?? "договорная"}
        {price && s.maxPrice !== null && s.minPrice !== null && s.maxPrice > s.minPrice && <div className="text-[11px] text-faint">{varies}</div>}
      </div>
      <div className={terms.order ? "tnum text-[13px]" : "text-xs text-faint"}>{terms.order ?? "нет данных"}</div>
      <div className={terms.delivery ? "text-[13px]" : "text-xs text-faint"}>
        {terms.delivery ?? "нет данных"}
        {s.conditionsVary && <div className="text-[11px] text-faint">{varies}</div>}
      </div>
      <div className="flex items-center justify-end gap-2">
        <Link
          href={href}
          aria-label={`Открыть карточку: ${s.name}`}
          title="Открыть карточку поставщика"
          className="grid size-9 place-items-center rounded-lg border border-line-2 bg-white text-ink-3 hover:border-ink hover:text-ink"
        >
          <OpenIcon />
        </Link>
        <CompareButton supplierKey={s.key} name={s.name} compact />
      </div>
    </div>
  );
}

function About({ card }: { card: ProductCard }) {
  return (
    <Card className="flex flex-col gap-4 p-5 text-[13px] leading-normal">
      <h2 className="text-[17px] font-semibold">О товаре</h2>
      {card.description ? <p className="whitespace-pre-line text-ink-2">{card.description}</p> : <NoData>Описания на площадке нет</NoData>}
      <dl className="flex flex-col gap-2">
        <div>
          <dt className="text-xs text-muted">Категория</dt>
          <dd>{card.category ? [card.category.groupName, card.category.name].filter(Boolean).join(" · ") : <NoData />}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Категория на площадке</dt>
          <dd>{card.marketplaceCategory ?? <NoData />}</dd>
        </div>
        {card.priceText && (
          <div>
            <dt className="text-xs text-muted">Цена как на карточке</dt>
            <dd>{card.priceText}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-muted">Получено</dt>
          <dd className="tnum">{formatDate(card.fetchedAt)}</dd>
        </div>
      </dl>
      <ExternalLink href={card.sourceUrl} className="font-semibold">
        Открыть на {sourceLabel(card.source)}
      </ExternalLink>
    </Card>
  );
}

function Similar({ card, suffix }: { card: ProductCard; suffix: string }) {
  if (!card.similar.length) return null;
  return (
    <section>
      <SectionTitle title="Похожие товары" note="та же категория, общие слова в названии; другие поставщики выше" />
      <Card className="flex flex-col divide-y divide-line-soft">
        {card.similar.map((p) => {
          const price = priceRange(p.minPrice, null, p.unit, p.currency);
          return (
            <Link key={p.id} href={`/products/${p.id}${suffix}`} className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-4 px-5 py-3 no-underline hover:bg-hover">
              <span className="min-w-0">
                <span className="block font-medium">{p.title}</span>
                <span className="text-[11px] text-faint">
                  {[
                    sourceLabel(p.source),
                    `${p.suppliers} ${plural(p.suppliers, ["поставщик", "поставщика", "поставщиков"])}`,
                    p.sameSupplier ? "те же поставщики" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className={`tnum ${price ? "text-sm" : "text-[13px] text-faint"}`}>{price ? `от ${price}` : "цена не указана"}</span>
            </Link>
          );
        })}
      </Card>
    </section>
  );
}
