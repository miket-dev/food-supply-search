import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CompareButton } from "@/components/CompareButton";
import { Badge, Card, ExternalLink, NoData, RegistryChip, SectionTitle } from "@/components/ui";
import { categoryLabel } from "@/lib/categories";
import { loadCategoryTree } from "@/lib/categories-db";
import {
  entityTypeLabel,
  formatAgo,
  formatDate,
  formatNumber,
  formatPrice,
  formatRubles,
  mspCategoryLabel,
  sourceLabel,
  supplierTypeLabel,
} from "@/lib/format";
import { updatedAt } from "@/lib/freshness";
import { regionName } from "@/lib/regions";
import { mailtoHref, safeHttpUrl, telHref } from "@/lib/safe-url";
import { parseSearchParams, searchHref, type SearchQuery } from "@/lib/search-params";
import { loadSupplier, type MarketplaceConditions, type SupplierCard, type SupplierContact, type SupplierOffer } from "@/lib/supplier";

export const metadata: Metadata = { title: "Поставщик · Поиск поставщиков" };

export default function SupplierPage({ params, searchParams }: PageProps<"/suppliers/[key]">) {
  return (
    <main className="flex flex-col gap-7 px-4 pt-6 pb-28 md:px-10 md:pt-8">
      <Suspense fallback={<div className="h-[600px] animate-pulse rounded-[18px] bg-line-soft" />}>
        <Supplier params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Supplier({ params, searchParams }: Pick<PageProps<"/suppliers/[key]">, "params" | "searchParams">) {
  const [{ key }, raw] = await Promise.all([params, searchParams]);
  const query = parseSearchParams(raw);
  await connection();
  const [card, tree] = await Promise.all([loadSupplier(key, { q: query.q, category: query.category }), loadCategoryTree()]);
  if (!card) notFound();

  const searchLabel = [query.q, categoryLabel(tree, query.category), query.regions.map((c) => regionName(c)).join(", ")].filter(Boolean).join(" · ");
  const matching = card.offers.filter((o) => o.matches);
  const relevant = matching.length ? matching : card.offers;
  const priced = relevant.filter((o) => o.priceFrom !== null).sort((a, b) => (a.priceFrom ?? 0) - (b.priceFrom ?? 0))[0];
  const phone = card.contacts.find((c) => c.kind === "phone");
  const tel = phone ? telHref(phone.value) : null;
  const first = relevant[0];
  const place = first?.city ?? card.company?.city ?? regionName(first?.regionCode ?? card.company?.regionCode);

  return (
    <>
      <div className="text-[13px] text-muted">
        <Link href={searchHref({ ...query, page: 1, selected: card.key })} className="text-muted">
          ← {searchLabel || "К поиску"}
        </Link>
      </div>

      <section className="flex flex-wrap items-end justify-between gap-8 border-b border-line pb-7">
        <div className="min-w-0 flex-[1_1_420px]">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <RegistryChip inRegistry={card.inRegistry} />
            {[supplierTypeLabel(card.company?.supplierType), entityTypeLabel(card.company?.entityType), place].filter(Boolean).join(" · ")}
          </div>
          <h1 className="mt-3.5 text-[32px] leading-[1.05] font-semibold tracking-[-.03em] md:text-[44px]">{card.name}</h1>
          <div className="tnum mt-2.5 text-xs text-muted">
            {[
              card.legalName && card.legalName !== card.name ? card.legalName : null,
              card.inn ? `ИНН ${card.inn}` : "ИНН не указан на площадке",
              card.ogrn ? `ОГРН ${card.ogrn}` : null,
              mspCategoryLabel(card.company?.mspCategory),
              card.company?.okvedMain ? `ОКВЭД ${card.company.okvedMain}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <div className="mt-[22px] flex flex-wrap gap-2">
            {tel && (
              <a href={tel} className="inline-flex h-12 items-center rounded-xl bg-ink px-[22px] font-semibold text-white no-underline">
                Позвонить
              </a>
            )}
            <CompareButton supplierKey={card.key} name={card.name} />
          </div>
        </div>
        <div className="flex-[0_1_360px]">
          <div className="text-xs text-muted">{query.q ? `Цена: ${query.q}` : "Цена"}</div>
          {priced?.priceFrom != null ? (
            <>
              <div className="tnum mt-2 text-[44px] leading-none tracking-[-.04em] md:text-[56px]">
                <span className="text-[22px] tracking-normal text-muted">от </span>
                {formatNumber(priced.priceFrom)}
                <span className="text-xl tracking-normal text-muted"> ₽{priced.priceUnit ? `/${priced.priceUnit}` : ""}</span>
              </div>
              <div className="mt-2.5 text-xs leading-normal text-muted">
                {sourceLabel(priced.source)} · {formatAgo(updatedAt(priced))}
                {!priced.priceUnit && <> · единица не указана, с другими ценами не сравнивается</>}
              </div>
            </>
          ) : (
            <div className="mt-2 text-[15px] text-muted">Цены на площадках нет — уточнить при звонке</div>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-8">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-8">
          <Offers card={card} query={query} />
          <Market card={card} />
          <Conditions card={card} query={query} />
          <Company card={card} />
        </div>
        {/* Contacts float beside the offers on wide screens, like the preview on the search page. */}
        <aside className="flex max-w-full flex-[1_1_320px] flex-col gap-5 md:max-w-[380px] lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto">
          <Contacts contacts={card.contacts} company={card.company} />
        </aside>
      </div>
    </>
  );
}

function offerUpdated(o: SupplierOffer): string {
  return o.editedAt ? `изменено ${formatAgo(o.editedAt)}` : `проверено ${formatAgo(o.lastSeenAt)}`;
}

function Offers({ card, query }: { card: SupplierCard; query: SearchQuery }) {
  const hasContext = Boolean(query.q || query.category);
  const matching = card.offers.filter((o) => o.matches);
  const others = card.offers.filter((o) => !o.matches);
  const stale = card.offers.filter((o) => o.stale).length;
  if (!card.offers.length) {
    return (
      <section>
        <SectionTitle title="Предложения на площадках" />
        <Card className="p-5">
          <NoData>Предложений на площадках нет — только данные реестра.</NoData>
        </Card>
      </section>
    );
  }
  return (
    <section>
      <SectionTitle
        title="Предложения на площадках"
        note={`${card.offers.length}${hasContext ? ` · по запросу ${matching.length}` : ""}${stale ? ` · старые приглушены (${stale})` : ""} · нажмите на строку — подробности`}
      />
      <Card className="overflow-x-auto">
        <div className="min-w-[600px]">
          <div className="tnum grid grid-cols-[minmax(0,1fr)_130px_110px_150px] gap-4 border-b border-line px-5 py-3 text-[11px] tracking-[.06em] text-muted uppercase">
            <span>Предложение</span>
            <span>Цена</span>
            <span>Мин. партия</span>
            <span>Обновлено</span>
          </div>
          {(hasContext ? matching : card.offers).map((o) => (
            <OfferRow key={o.id} offer={o} conditions={card.conditions} />
          ))}
          {hasContext && others.length > 0 && (
            <>
              <div className="border-b border-line-soft bg-page px-5 py-2 text-xs text-muted">Другие предложения поставщика</div>
              {others.map((o) => (
                <OfferRow key={o.id} offer={o} conditions={card.conditions} />
              ))}
            </>
          )}
        </div>
      </Card>
    </section>
  );
}

/** Rosstat reference prices for the categories of the offers (todo-FS-11, FS-20): consumer
 * prices are the upper bound, producer prices the lower one; wholesale is usually in between. */
function Market({ card }: { card: SupplierCard }) {
  if (!card.market.length) return null;
  const month = (d: Date) => d.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
  const figure = (f: SupplierCard["market"][number]["consumer"][number]) =>
    f.pricePerKg !== null ? `${formatNumber(f.pricePerKg)} ₽/кг` : `${formatNumber(f.price)} ₽${f.unit ? ` за ${f.unit}` : ""}`;
  return (
    <section>
      <SectionTitle title="Ориентир рынка" note="Росстат: средние цены производителей и в магазинах; оптовая цена обычно между ними" />
      <Card className="flex flex-col divide-y divide-line-soft">
        {card.market.map((m) => (
          <div key={m.categoryName} className="grid gap-3 px-5 py-4 md:grid-cols-[200px_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="text-[13px] font-medium">{m.categoryName}</div>
            {[
              { title: "Производители", items: m.producer },
              { title: "Магазины", items: m.consumer },
            ].map((side) => (
              <div key={side.title} className="text-[13px]">
                <div className="mb-1 text-[11px] tracking-[.06em] text-muted uppercase">{side.title}</div>
                {side.items.length ? (
                  <ul className="flex flex-col gap-1">
                    {side.items.map((f) => (
                      <li key={`${f.productName}-${f.territoryName}`}>
                        <span className="text-ink-2">{f.productName}</span> — <span className="tnum">{figure(f)}</span>
                        <span className="text-[11px] text-faint"> · {f.territoryName}, {month(f.period)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <NoData>нет данных</NoData>
                )}
              </div>
            ))}
          </div>
        ))}
      </Card>
    </section>
  );
}

/** One offer as an accordion row: the summary is the table row, the body has the card details. */
function OfferRow({ offer: o, conditions }: { offer: SupplierOffer; conditions: MarketplaceConditions[] }) {
  const own = o.marketplaceSupplierId ? conditions.find((c) => c.id === o.marketplaceSupplierId) : undefined;
  return (
    <details className={`group border-b border-line-soft last:border-b-0 ${o.stale ? "opacity-60 open:opacity-100" : ""}`}>
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_130px_110px_150px] items-center gap-4 px-5 py-[15px] hover:bg-hover [&::-webkit-details-marker]:hidden">
        <div className="min-w-0">
          <div className="flex items-start gap-2">
            <span aria-hidden="true" className="mt-0.5 text-xs text-faint transition-transform group-open:rotate-90">▶</span>
            <span className="font-medium">{o.title}</span>
          </div>
          <div className="tnum mt-0.5 pl-5 text-[11px] text-faint">
            {[sourceLabel(o.source), o.ourCategory ?? o.category, o.city ?? o.regionLabel].filter(Boolean).join(" · ")}
          </div>
        </div>
        <span className={`tnum ${o.priceFrom !== null ? "text-sm" : "text-[13px] text-faint"}`}>
          {o.priceFrom !== null ? formatPrice(o.priceFrom, { currency: o.currency, unit: o.priceUnit }) : "договорная"}
        </span>
        <span className={`tnum ${o.minBatch ? "text-[13px]" : "text-xs text-faint"}`}>{o.minBatch ?? "нет данных"}</span>
        <span>{o.stale ? <Badge tone="warn">{offerUpdated(o)}</Badge> : <span className="text-[13px] text-ink-3">{offerUpdated(o)}</span>}</span>
      </summary>
      <OfferDetails offer={o} conditions={own} />
    </details>
  );
}

function OfferDetails({ offer: o, conditions: c }: { offer: SupplierOffer; conditions?: MarketplaceConditions }) {
  const facts: [string, string | null][] = [
    ["Категория", o.ourCategory],
    ["Категория на площадке", o.categoryPath ?? o.category],
    ["Цена как на карточке", o.priceText],
    ["Мин. партия", o.minBatch],
    ["Регион", [o.regionLabel, o.city].filter(Boolean).join(", ") || null],
    ["Поставщик на площадке", [o.supplierName, o.supplierLegalName].filter(Boolean).join(" · ") || null],
    ["ИНН на площадке", o.supplierInn],
    ["Изменено на площадке", o.editedAt ? formatDate(o.editedAt) : null],
    ["Получено", formatDate(o.fetchedAt)],
  ];
  return (
    <div className="flex flex-col gap-4 border-t border-line-soft bg-page px-5 py-4 pl-10 text-[13px] leading-normal">
      {o.description ? (
        <p className="max-w-[720px] whitespace-pre-line text-ink-2">{o.description}</p>
      ) : (
        <NoData>Описания на карточке нет</NoData>
      )}
      {(o.minOrder || o.delivery) && (
        <div className="max-w-[720px]">
          <div className="text-xs text-muted">Про заказ и доставку в описании товара</div>
          {o.minOrder && <p>{o.minOrder}</p>}
          {o.delivery && <p>{o.delivery}</p>}
        </div>
      )}
      {c && (
        <div className="text-xs">
          <span className="text-muted">Условия поставщика{c.region ? ` (${c.region})` : ""}: </span>
          {[
            c.minOrderCost !== null && `мин. заказ ${formatRubles(c.minOrderCost)}`,
            c.deliveryCost !== null && (c.deliveryCost === 0 ? "доставка бесплатно" : `доставка ${formatRubles(c.deliveryCost)}`),
            c.nearestDeliveryDate && `ближайшая доставка ${formatDate(c.nearestDeliveryDate)}`,
            c.paymentTypes && `оплата: ${c.paymentTypes}`,
          ]
            .filter(Boolean)
            .join(" · ") || "не указаны"}
        </div>
      )}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd>{value ?? <NoData />}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-4 text-[13px]">
        <ExternalLink href={o.sourceUrl} className="font-semibold">
          Открыть на {sourceLabel(o.source)}
        </ExternalLink>
        {o.supplierUrl && <ExternalLink href={o.supplierUrl}>Страница поставщика на площадке</ExternalLink>}
      </div>
    </div>
  );
}

function Term({ label, value, source }: { label: string; value: string | null; source: string }) {
  return (
    <div className="flex flex-col gap-1.5 bg-white px-5 py-[18px]">
      <div className="text-xs text-muted">{label}</div>
      {value ? <div className="text-[17px] font-semibold tracking-tight">{value}</div> : <div className="text-[15px] text-faint">Уточнить при звонке</div>}
      <div className="tnum text-[11px] text-faint">{value ? source : "нет данных"}</div>
    </div>
  );
}

function regionConditions(card: SupplierCard, regions: readonly string[]): MarketplaceConditions[] {
  if (!regions.length) return card.conditions;
  const inRegion = card.conditions.filter((c) => c.regionCode && regions.includes(c.regionCode));
  return inRegion.length ? inRegion : card.conditions;
}

function Conditions({ card, query }: { card: SupplierCard; query: SearchQuery }) {
  const conditions = regionConditions(card, query.regions);

  return (
    <section>
      <SectionTitle
        title="Условия поставщика"
        note={conditions.length ? "условия поставки, которые поставщик указал на площадке" : "площадки их не публикуют — уточнить при звонке или в КП"}
      />
      {conditions.length > 0 ? (
        <div className="flex flex-col gap-3">
          {conditions.map((c) => {
            const source = `${sourceLabel(c.source)} · ${formatDate(c.fetchedAt)}`;
            return (
              <div key={c.id}>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span className="font-medium text-ink">{c.region ?? "Регион не указан"}</span>
                  <ExternalLink href={c.sourceUrl}>{sourceLabel(c.source)}</ExternalLink>
                  {c.rating !== null && <span>рейтинг {formatNumber(c.rating)}</span>}
                </div>
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-line bg-line md:grid-cols-3">
                  <Term label="Мин. заказ" value={c.minOrderCost !== null ? formatRubles(c.minOrderCost) : null} source={source} />
                  <Term label="Доставка" value={c.deliveryCost === null ? null : c.deliveryCost === 0 ? "бесплатно" : formatRubles(c.deliveryCost)} source={source} />
                  <Term label="Ближайшая доставка" value={c.nearestDeliveryDate ? formatDate(c.nearestDeliveryDate) : null} source={source} />
                  <Term label="Дни доставки" value={c.deliveryDays} source={source} />
                  <Term label="Оплата" value={c.paymentTypes} source={source} />
                  <Term label="Отсрочка" value={c.defermentDays !== null ? `${c.defermentDays} дн.` : null} source={source} />
                  <Term label="Разгрузка" value={c.unloading} source={source} />
                  <Term label="НДС" value={c.vat === null ? null : c.vat ? "с НДС" : "без НДС"} source={source} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-line bg-line">
          <Term label="Доставка" value={null} source="" />
          <Term label="Мин. заказ" value={null} source="" />
          <Term label="Оплата" value={null} source="" />
          <Term label="Регион работы" value={null} source="" />
        </div>
      )}
    </section>
  );
}

function Company({ card }: { card: SupplierCard }) {
  const c = card.company;
  if (!c) {
    return (
      <Card className="p-5">
        <h2 className="mb-3 text-[17px] font-semibold">Компания</h2>
        <p className="text-[13px] leading-normal text-muted">
          {card.inn
            ? "ИНН с площадки не найден в нашей выборке реестра МСП: компания может быть крупной (вне МСП) или с другим основным ОКВЭД."
            : "Площадка не показывает ИНН — сверить с реестром нельзя. Попросите реквизиты при звонке."}
        </p>
        {(card.legalName || card.inn) && (
          <div className="tnum mt-3 text-xs">
            {[card.legalName, card.inn && `ИНН ${card.inn}`, card.ogrn && `ОГРН ${card.ogrn}`].filter(Boolean).join(" · ")}
            <div className="mt-1 text-[11px] text-faint">реквизиты с площадки</div>
          </div>
        )}
      </Card>
    );
  }
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-[17px] font-semibold">Компания</h2>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
        <Fact label="Категория МСП" value={mspCategoryLabel(c.mspCategory)} />
        <Fact label="В реестре МСП с" value={c.mspIncludedAt ? formatDate(c.mspIncludedAt) : null} />
        <Fact label="Сотрудников" value={c.employees !== null ? formatNumber(c.employees) : null} />
        <Fact label="Город из реестра" value={[c.region, c.city ?? c.locality].filter(Boolean).join(", ") || null} />
        <div className="col-span-2">
          <Fact label="Основной ОКВЭД" value={c.okvedMain ? `${c.okvedMain} ${c.okvedMainName ?? ""}` : null} />
        </div>
      </div>
      <div className="mt-4 border-t border-line-soft pt-3">
        <div className="mb-2 text-xs text-muted">Признаки активности</div>
        {card.signals.length ? (
          <ul className="flex flex-col gap-2">
            {card.signals.map((s, i) => (
              <li key={i} className="text-[13px] leading-snug">
                {s.signal}
                <div className="tnum text-[11px] text-faint">
                  {s.sourceUrl ? <ExternalLink href={s.sourceUrl}>{sourceLabel(s.source)}</ExternalLink> : sourceLabel(s.source)}
                  {s.observedAt && ` · на ${formatDate(s.observedAt)}`}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <NoData />
        )}
      </div>
      <div className="tnum mt-3 text-[11px] text-faint">Реестр МСП ФНС на {formatDate(c.registryDate)}</div>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      {value ? <span className="tnum">{value}</span> : <NoData />}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  phone: "Телефон",
  email: "E-mail",
  website: "Сайт",
  address: "Адрес",
  messenger: "Мессенджер",
  person: "Контактное лицо",
  other: "Другое",
};

function ContactValue({ contact: c }: { contact: SupplierContact }) {
  if (c.kind === "phone" || (c.kind === "messenger" && telHref(c.value) && !safeHttpUrl(c.value))) {
    const href = telHref(c.value);
    return href ? <a href={href} className="tnum no-underline">{c.value}</a> : <span className="tnum">{c.value}</span>;
  }
  if (c.kind === "email") {
    const href = mailtoHref(c.value);
    return href ? <a href={href} className="no-underline">{c.value}</a> : <span>{c.value}</span>;
  }
  if (c.kind === "website" || c.kind === "messenger") return <ExternalLink href={c.value}>{c.value}</ExternalLink>;
  return <span>{c.value}</span>;
}

function Contacts({ contacts, company }: { contacts: SupplierContact[]; company: SupplierCard["company"] }) {
  const bySource = new Map<string, SupplierContact[]>();
  for (const c of contacts) bySource.set(c.sourceUrl, [...(bySource.get(c.sourceUrl) ?? []), c]);

  return (
    <section className="flex flex-col gap-3.5 rounded-[18px] border border-lime-line bg-lime-bg p-[22px]">
      <div className="text-xs text-lime-ink">Контакты</div>
      {!contacts.length && <div className="text-[13px] text-lime-ink">На площадках контактов нет.</div>}
      {[...bySource].map(([url, list]) => (
        <div key={url} className="flex flex-col gap-2.5 border-b border-lime-line pb-3.5 last:border-b-0 last:pb-0">
          {list.map((c, i) => (
            <div key={i} className="text-sm leading-snug text-ink-2">
              <div className="text-[11px] text-lime-ink">
                {c.label ?? KIND_LABEL[c.kind] ?? c.kind}
                {c.isPerson && " · персональные данные"}
              </div>
              <ContactValue contact={c} />
            </div>
          ))}
          <div className="tnum text-[11px] text-lime-ink">
            <ExternalLink href={url}>{sourceLabel(list[0].source)}</ExternalLink> · {formatDate(list[0].fetchedAt)}
          </div>
        </div>
      ))}
      {company && (
        <div className="border-t border-lime-line pt-3 text-[13px] text-ink-2">
          {[company.region, company.city ?? company.locality].filter(Boolean).join(", ") || "Город не указан"}
          <div className="text-[11px] text-lime-ink">город из реестра МСП (полного адреса в реестре нет)</div>
        </div>
      )}
    </section>
  );
}
