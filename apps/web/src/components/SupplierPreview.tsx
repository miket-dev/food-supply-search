import { connection } from "next/server";
import { formatAgo, formatDateTime, sourceLabel, supplierTypeLabel } from "@/lib/format";
import { authorLabel, notePreview } from "@/lib/note-input";
import { noteStats } from "@/lib/notes";
import { regionName } from "@/lib/regions";
import { mailtoHref, telHref } from "@/lib/safe-url";
import type { SearchQuery } from "@/lib/search-params";
import { priceCell, priceInputFromOffers, type SupplierHit } from "@/lib/search-results";
import { loadSupplier } from "@/lib/supplier";
import { MAX_SCORE, rankingReasons, rankingScore, scoreBreakdown } from "@/lib/ranking";
import { Card, ExternalLink, NoData, RegistryChip } from "./ui";

/** Side panel of the search page: the picked supplier's price, contacts and sources. */
export async function SupplierPreview({ supplierKey, query, hit }: { supplierKey: string; query: SearchQuery; hit?: SupplierHit }) {
  await connection();
  const [card, stats] = await Promise.all([loadSupplier(supplierKey, { q: query.q, category: query.category }), noteStats([supplierKey])]);
  if (!card) return null;
  const notes = stats.get(supplierKey);

  const matching = card.offers.filter((o) => o.matches);
  const offers = matching.length ? matching : card.offers;
  // The same price cell as the supplier's row in the results table; from the card only when the row is not in this search.
  const price = priceCell(hit ?? priceInputFromOffers(offers));
  const updated = hit ? (hit.lastEditedAt ? `изм. ${formatAgo(hit.lastEditedAt)}` : `проверено ${formatAgo(hit.lastSeenAt)}`) : null;
  const phone = card.contacts.find((c) => c.kind === "phone");
  const email = card.contacts.find((c) => c.kind === "email");
  const site = card.contacts.find((c) => c.kind === "website");
  const first = offers[0];
  const place = first?.city ?? card.company?.city ?? regionName(first?.regionCode ?? card.company?.regionCode);
  const sources = [
    ...(card.inRegistry ? ["Реестр МСП ФНС"] : []),
    ...(card.company?.isActive != null ? ["Бухотчётность ФНС"] : []),
    ...new Set([...card.offers, ...card.contacts].map((x) => sourceLabel(x.source))),
  ];
  const tel = phone ? telHref(phone.value) : null;
  // The same points as the supplier's row; only when it is in this search (todo-FS-24).
  const reasons = hit ? rankingReasons(hit) : null;

  return (
    <Card className="flex flex-col gap-[18px] p-6">
      <div>
        <div className="text-xs text-muted">{[supplierTypeLabel(card.company?.supplierType), place].filter(Boolean).join(" · ")}</div>
        <div className="mt-1 text-[22px] leading-tight font-semibold tracking-tight">{card.name}</div>
        <div className="mt-2">
          <RegistryChip inRegistry={card.inRegistry} />
        </div>
      </div>

      <div className={`rounded-xl px-4 py-3.5 ${price.has ? "border border-line bg-page" : "border border-dashed border-warn-line bg-warn-soft"}`}>
        <div className="text-[11px] text-muted">Цена</div>
        {price.has ? (
          <>
            <div className="tnum mt-1 text-[22px]">{price.text}</div>
            {price.product && <div className="mt-1 text-[13px] text-ink-3">{price.product}</div>}
            <div className="mt-1 text-xs text-muted">{[price.note, updated].filter(Boolean).join(" · ")}</div>
          </>
        ) : (
          <div className="mt-1 text-[13px] text-muted">На площадках цены нет — уточнить при звонке</div>
        )}
      </div>

      {hit && reasons && (
        <div className="flex flex-col gap-1">
          <div className="text-[11px] text-muted">Баллы ранжирования</div>
          <div className="tnum text-sm">
            {rankingScore(hit)} из {MAX_SCORE}
          </div>
          <div className="text-xs leading-normal text-muted">{scoreBreakdown(reasons)}</div>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <div className="text-[11px] text-muted">Контакты</div>
        {!phone && !email && !site && <NoData>контактов на площадках нет</NoData>}
        {phone && (tel ? <a href={tel} className="tnum text-sm no-underline">{phone.value}</a> : <span className="tnum text-sm">{phone.value}</span>)}
        {email && (mailtoHref(email.value) ? <a href={mailtoHref(email.value) as string} className="no-underline">{email.value}</a> : <span>{email.value}</span>)}
        {site && <ExternalLink href={site.value} className="text-ink-3" />}
      </div>

      {notes && (
        <div className="flex flex-col gap-1">
          <div className="text-[11px] text-muted">Заметки: {notes.count}</div>
          <div className="text-[13px] leading-snug break-words text-ink-2">{notePreview(notes.last.body)}</div>
          <div className="tnum text-[11px] text-muted">
            {authorLabel(notes.last.author)} · {formatDateTime(notes.last.createdAt)}
          </div>
        </div>
      )}

      <div className="tnum text-[11px] leading-relaxed text-muted">{sources.join(" · ")}</div>

      {/* Open and compare live as icons on the result row (user decision 2026-12-02). */}
      {tel && (
        <a href={tel} className="inline-flex h-12 items-center justify-center rounded-xl bg-ink font-semibold text-white no-underline">
          Позвонить
        </a>
      )}
    </Card>
  );
}
