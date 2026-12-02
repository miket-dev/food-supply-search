// Small presentational pieces shared by server and client components (no "use client", no
// server-only imports: lessons 8–9). Scraped values are rendered as text by React (escaped);
// links from scraped data go through safe-url.
import type { ReactNode } from "react";
import { MAX_SCORE, scoreBreakdown, type RankingReason } from "@/lib/ranking";
import { displayHost, safeHttpUrl } from "@/lib/safe-url";

export function RegistryChip({ inRegistry }: { inRegistry: boolean }) {
  return inRegistry ? (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-lime-bg px-2.5 text-xs font-medium whitespace-nowrap text-lime-ink">
      <span className="h-1.5 w-1.5 rounded-full bg-lime-dot" />в реестре МСП
    </span>
  ) : (
    <span
      className="inline-flex h-6 items-center gap-1.5 rounded-full border border-line-2 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-muted"
      title="ИНН не указан на площадке или компании нет в нашей выборке реестра МСП"
    >
      нет в реестре МСП
    </span>
  );
}

export function Badge({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "warn" }) {
  const cls = tone === "warn" ? "bg-warn-bg text-warn-ink" : "bg-chip text-ink-3";
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] whitespace-nowrap ${cls}`}>{children}</span>;
}

/**
 * Ranking score "4 из 6" with its breakdown on hover (todo-FS-24). Raised above a row's stretched
 * link so the hover reaches it.
 */
export function ScoreBadge({ score, reasons }: { score: number; reasons: readonly RankingReason[] }) {
  const breakdown = scoreBreakdown(reasons);
  const tone = score < 0 ? "bg-warn-bg text-warn-ink" : "border border-line-2 bg-white text-ink-3";
  return (
    <span
      title={breakdown}
      aria-label={`Баллы: ${score} из ${MAX_SCORE}. ${breakdown}`}
      className={`tnum relative z-10 inline-flex h-6 cursor-help items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap ${tone}`}
    >
      {score} из {MAX_SCORE}
    </span>
  );
}

export function NoData({ children = "нет данных" }: { children?: ReactNode }) {
  return <span className="text-[13px] text-faint">{children}</span>;
}

export function Card({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <div className={`rounded-[18px] border border-line bg-white ${className}`}>{children}</div>;
}

export function SectionTitle({ title, note }: { title: string; note?: ReactNode }) {
  return (
    <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-3">
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {note && <span className="text-xs text-muted">{note}</span>}
    </div>
  );
}

/**
 * A link to a scraped URL (marketplace page, supplier website). Opens in a new tab; when the value
 * is not a safe http(s) URL it is shown as plain text.
 */
export function ExternalLink({ href, children, className = "" }: { href: string | null | undefined; children?: ReactNode; className?: string }) {
  const url = safeHttpUrl(href);
  if (!url) return <span className={className}>{children ?? href}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow" className={`no-underline hover:underline ${className}`}>
      {children ?? displayHost(url)}
      <span aria-hidden="true"> ↗</span>
    </a>
  );
}
