import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { formatAgo, formatNumber, sourceLabel, supplierTypeLabel } from "@/lib/format";
import { regionName } from "@/lib/regions";
import { searchSuppliers } from "@/lib/search";
import { contextParams, searchHref, type SearchQuery } from "@/lib/search-params";
import { groupByPoint } from "@/lib/map-points";
import { noteStats } from "@/lib/notes";
import { buildSearchPage, priceCell, type RankedHit, type SearchSummary } from "@/lib/search-results";
import { CompareButton } from "./CompareButton";
import { OpenIcon } from "./icons";
import { activePoint, MapResults } from "./MapResults";
import { SupplierPreview } from "./SupplierPreview";
import { MAX_SCORE, RANKING_RULES } from "@/lib/ranking";
import { Badge, Card, NoData, RegistryChip, ScoreBadge } from "./ui";

export async function SearchResults({ query }: { query: SearchQuery }) {
  await connection(); // freshness and "N days ago" depend on the current time
  const hits = await searchSuppliers(query);
  const result = buildSearchPage(hits, query.page);

  if (!result.summary.total) {
    return (
      <Card className="max-w-[1080px] p-8">
        <h2 className="text-lg font-semibold">Ничего не нашлось</h2>
        <p className="mt-2 text-muted">
          Ищем только по предложениям на площадках. Попробуйте другое слово, категорию или уберите часть фильтров —
          например, «тип» и «юрлица / ИП» оставляют только поставщиков из реестра МСП.
        </p>
      </Card>
    );
  }

  const context = contextParams(query);
  // The map shows every hit, not one page (todo-FS-21); its default pick is the active point's first supplier.
  const map = query.view === "map" ? groupByPoint(hits) : null;
  const active = map ? activePoint(map, query) : null;
  const selected = map
    ? (query.selected ?? active?.suppliers[0]?.hit.key ?? null)
    : (result.rows.find((r) => r.key === query.selected)?.key ?? query.selected ?? result.rows[0]?.key);
  // Note badges on the list's rows (todo-FS-23); the map has no rows to put them on.
  const notes = map ? new Map<string, number>() : await noteCounts(result.rows.map((r) => r.key));

  return (
    <>
      <SummaryTiles summary={result.summary} />
      <div className="flex flex-wrap items-start gap-6">
        <section className="min-w-0 flex-[999_1_560px]">
          <div className="mb-3.5 flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight">Поставщики</h1>
            {map ? <span className="text-[13px] text-muted">на карте — все найденные, по городам</span> : <RankingRules />}
            <ViewToggle query={query} />
          </div>
          {map ? (
            <MapResults map={map} query={query} active={active} selected={selected} context={context} />
          ) : (
            <>
          <Card className="overflow-hidden">
            <div className="tnum hidden grid-cols-[minmax(0,1fr)_220px_96px_120px_84px] gap-4 border-b border-line px-5 py-3.5 text-[11px] tracking-[.06em] text-muted uppercase md:grid">
              <span>Поставщик</span>
              <span>Цена</span>
              <span>Предложений</span>
              <span>Обновлено</span>
              <span className="text-right">Действия</span>
            </div>
            {result.rows.map((row) => (
              <ResultRow key={row.key} row={row} query={query} selected={row.key === selected} context={context} notes={notes.get(row.key) ?? 0} />
            ))}
          </Card>
          <Pagination query={query} page={result.page} pageCount={result.pageCount} />
            </>
          )}
        </section>
        {selected && (
          <aside className="sticky top-6 hidden max-w-[400px] flex-[1_1_340px] lg:block">
            <Suspense key={selected} fallback={<Card className="h-[420px] animate-pulse" />}>
              <SupplierPreview supplierKey={selected} query={query} hit={hits.find((h) => h.key === selected)} />
            </Suspense>
          </aside>
        )}
      </div>
    </>
  );
}

async function noteCounts(keys: string[]): Promise<Map<string, number>> {
  const stats = await noteStats(keys);
  return new Map([...stats].map(([key, s]) => [key, s.count]));
}

/** How the list is ordered (todo-FS-24): the points behind each "N из 6" badge. */
function RankingRules() {
  return (
    <details className="relative text-[13px] text-muted">
      <summary className="cursor-pointer select-none hover:text-ink">по баллам ранжирования — как считаются</summary>
      <div className="absolute left-0 z-30 mt-2 w-[min(420px,85vw)] rounded-xl border border-line bg-white p-4 text-ink-2 shadow-[0_8px_24px_rgba(0,0,0,.12)]">
        <table className="w-full text-[13px]">
          <tbody>
            {RANKING_RULES.map((r) => (
              <tr key={r.id} className="border-b border-line-soft last:border-b-0">
                <td className={`tnum py-1.5 pr-3 align-top font-semibold ${r.points < 0 ? "text-warn-ink" : ""}`}>
                  {r.points > 0 ? `+${r.points}` : `−${Math.abs(r.points)}`}
                </td>
                <td className="py-1.5">
                  {r.label}
                  <div className="text-[11px] text-muted">{r.when}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs leading-normal text-muted">
          Максимум {MAX_SCORE}. Цена в баллах не участвует, поэтому поставщики без цены не опускаются вниз. При равных баллах
          выше тот, у кого больше предложений по запросу.
        </p>
      </div>
    </details>
  );
}

/** "Список | Карта" switch; filters and the picked supplier survive the switch. */
function ViewToggle({ query }: { query: SearchQuery }) {
  const tab = (view: SearchQuery["view"], label: string) => {
    const on = query.view === view;
    return (
      <Link
        href={searchHref(query, { view, page: 1, point: null })}
        scroll={false}
        aria-current={on ? "page" : undefined}
        className={`rounded-[9px] px-4 py-2 text-[13px] no-underline ${on ? "bg-white font-semibold shadow-[0_1px_2px_rgba(0,0,0,.08)]" : "font-medium text-ink-3"}`}
      >
        {label}
      </Link>
    );
  };
  return (
    <nav aria-label="Вид результатов" className="ml-auto flex rounded-xl bg-chip p-1">
      {tab("list", "Список")}
      {tab("map", "Карта")}
    </nav>
  );
}

function SummaryTiles({ summary }: { summary: SearchSummary }) {
  const share = summary.total ? Math.round((summary.withPrice / summary.total) * 100) : 0;
  return (
    <section className="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-line bg-line lg:grid-cols-4">
      <div className="bg-white px-[22px] py-5">
        <div className="text-xs text-muted">Найдено поставщиков</div>
        <div className="tnum mt-1.5 text-[34px] tracking-tight">{formatNumber(summary.total)}</div>
        <div className="mt-1 text-xs text-muted">с предложениями на площадках</div>
      </div>
      <div className="bg-white px-[22px] py-5">
        <div className="text-xs text-muted">С ценой</div>
        <div className="tnum mt-1.5 text-[34px] tracking-tight">
          {formatNumber(summary.withPrice)}
          <span className="text-base text-muted"> / {formatNumber(summary.total)}</span>
        </div>
        <div className="mt-3.5 h-1 rounded-sm bg-line">
          <div className="h-1 rounded-sm bg-ink" style={{ width: `${share}%` }} />
        </div>
      </div>
      <div className="bg-white px-[22px] py-5">
        {summary.median ? (
          <>
            <div className="text-xs text-muted">Медиана, ₽/{summary.median.unit}</div>
            <div className="tnum mt-1.5 text-[34px] tracking-tight">{formatNumber(Math.round(summary.median.value))}</div>
            <div className="mt-1 text-xs text-muted">
              по {summary.median.suppliers} поставщикам с ценой за {summary.median.unit}
            </div>
          </>
        ) : (
          <>
            <div className="text-xs text-muted">Медиана цены</div>
            <div className="tnum mt-1.5 text-[34px] tracking-tight text-faint">—</div>
            <div className="mt-1 text-xs text-muted">единица цены не указана — цены не сравниваются</div>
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
            <span className="tnum ml-auto text-muted">{formatNumber(s.suppliers)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ResultRow({ row, query, selected, context, notes }: { row: RankedHit; query: SearchQuery; selected: boolean; context: URLSearchParams; notes: number }) {
  const price = priceCell(row);
  // The marketplace edit date when it gives one; otherwise only when we last saw the offer.
  const updated = row.lastEditedAt ? `изм. ${formatAgo(row.lastEditedAt)}` : `проверено ${formatAgo(row.lastSeenAt)}`;
  const place = row.city ?? regionName(row.regionCode);
  const meta = [supplierTypeLabel(row.supplierType), place].filter(Boolean).join(" · ");
  const cardHref = `/suppliers/${row.key}${context.size ? `?${context}` : ""}`;

  return (
    <div className={`relative grid grid-cols-1 gap-2 border-b border-line-soft px-5 py-4 last:border-b-0 hover:bg-hover md:grid-cols-[minmax(0,1fr)_220px_96px_120px_84px] md:items-center md:gap-4 ${selected ? "bg-hover" : ""} ${row.hasFreshOffer ? "" : "opacity-60"}`}>
      {/* Stretched links: on wide screens a click selects the row for the preview, on phones it opens the card. */}
      <Link href={searchHref(query, { selected: row.key })} scroll={false} className="absolute inset-0 hidden lg:block" aria-label={`Показать: ${row.name}`} />
      <Link href={cardHref} className="absolute inset-0 lg:hidden" aria-label={`Открыть: ${row.name}`} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-[15px] font-semibold">{row.name}</span>
          <ScoreBadge score={row.score} reasons={row.reasons} />
          <RegistryChip inRegistry={row.inRegistry} />
        </div>
        {meta && <div className="mt-1 text-xs text-muted">{meta}</div>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {row.reasons.map((r) => (
            <Badge key={r.id} tone={r.points < 0 ? "warn" : "plain"}>
              {r.label}
            </Badge>
          ))}
          {notes > 0 && <Badge>Заметки: {notes}</Badge>}
        </div>
      </div>
      <div>
        <div className={`tnum ${price.has ? "text-sm" : "text-[13px] text-faint"}`}>{price.text}</div>
        {price.product && (
          <div className="mt-0.5 line-clamp-2 text-xs text-ink-3" title={price.product}>
            {price.product}
          </div>
        )}
        <div className="mt-0.5 text-[11px] text-faint">{price.note}</div>
      </div>
      <span className="tnum text-ink-3">
        {row.matchingOffers}
        <span className="text-faint md:hidden"> предл.</span>
      </span>
      <span>
        {row.hasFreshOffer ? (
          <span className="text-[13px] text-ink-3">{updated}</span>
        ) : (
          <Badge tone="warn">{updated}</Badge>
        )}
      </span>
      {/* Above the stretched links, so the icons take their own clicks. */}
      <div className="relative z-10 flex items-center gap-2 md:justify-end">
        <Link
          href={cardHref}
          aria-label={`Открыть карточку: ${row.name}`}
          title="Открыть карточку поставщика"
          className="grid size-9 place-items-center rounded-lg border border-line-2 bg-white text-ink-3 hover:border-ink hover:text-ink"
        >
          <OpenIcon />
        </Link>
        <CompareButton supplierKey={row.key} name={row.name} compact />
      </div>
    </div>
  );
}

function Pagination({ query, page, pageCount }: { query: SearchQuery; page: number; pageCount: number }) {
  if (pageCount <= 1) return null;
  const link = "rounded-xl border border-line-2 bg-white px-4 py-2 font-semibold no-underline";
  return (
    <nav aria-label="Страницы" className="mt-4 flex items-center gap-3 text-[13px]">
      {page > 1 ? <Link className={link} href={searchHref(query, { page: page - 1, selected: null })}>← Назад</Link> : null}
      <span className="tnum text-muted">
        {page} / {pageCount}
      </span>
      {page < pageCount ? <Link className={link} href={searchHref(query, { page: page + 1, selected: null })}>Дальше →</Link> : null}
      <NoData>по 50 на странице</NoData>
    </nav>
  );
}
