// When an offer counts as stale (shown muted, no "fresh offer" ranking point). todo-FS-6, D5.

/** An offer missing from the marketplace catalog for longer than this is stale. */
export const NOT_SEEN_DAYS = 30;
/** An offer the marketplace says was last edited longer ago than this is stale. */
export const EDITED_MONTHS = 12;

const DAY_MS = 24 * 60 * 60 * 1000;

export type FreshnessInput = { lastSeenAt: Date; editedAt: Date | null };

export function isStale(offer: FreshnessInput, now: Date = new Date()): boolean {
  if (now.getTime() - offer.lastSeenAt.getTime() > NOT_SEEN_DAYS * DAY_MS) return true;
  if (offer.editedAt) {
    const limit = new Date(now);
    limit.setMonth(limit.getMonth() - EDITED_MONTHS);
    if (offer.editedAt < limit) return true;
  }
  return false;
}

/** The date to show as "updated": the marketplace edit date when known, otherwise when we saw it. */
export function updatedAt(offer: FreshnessInput): Date {
  return offer.editedAt ?? offer.lastSeenAt;
}

/** Cutoffs for the "fresh offer" flag in SQL: seen since `seen`, and not edited before `edited`. */
export function staleCutoffs(now: Date): { seen: Date; edited: Date } {
  const edited = new Date(now);
  edited.setMonth(edited.getMonth() - EDITED_MONTHS);
  return { seen: new Date(now.getTime() - NOT_SEEN_DAYS * DAY_MS), edited };
}

/**
 * The day of `now` (UTC, "2026-12-02"). Cached lists (todo-FS-25) take it instead of the time, so
 * a day shares one cache entry; freshness is then exact to the day.
 */
export function freshnessDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}
