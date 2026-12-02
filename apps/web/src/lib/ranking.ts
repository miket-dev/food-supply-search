// Ranking of search results (todo-FS-6, D5): transparent points the user sees as badges.
// Price is deliberately not a factor, so suppliers without a price do not sink to the bottom.

export type RankingInput = {
  hasContacts: boolean;
  hasConditions: boolean;
  hasFreshOffer: boolean;
  inRegistry: boolean;
  /** companies.is_active: true / false / null (no data, e.g. an ИП or not in the registry) */
  isActive: boolean | null;
  matchingOffers: number;
  name: string;
};

export type RankingReason = { id: string; label: string; points: number };

export const POINTS = {
  contacts: 2,
  conditions: 1,
  fresh: 1,
  registry: 1,
  active: 1,
  inactive: -2,
} as const;

export function rankingReasons(s: RankingInput): RankingReason[] {
  const reasons: RankingReason[] = [];
  if (s.hasContacts) reasons.push({ id: "contacts", label: "есть контакты", points: POINTS.contacts });
  if (s.hasConditions) reasons.push({ id: "conditions", label: "условия поставки", points: POINTS.conditions });
  if (s.hasFreshOffer) reasons.push({ id: "fresh", label: "свежее предложение", points: POINTS.fresh });
  if (s.inRegistry) reasons.push({ id: "registry", label: "в реестре МСП", points: POINTS.registry });
  if (s.isActive === true) reasons.push({ id: "active", label: "активна по отчётности", points: POINTS.active });
  if (s.isActive === false) reasons.push({ id: "inactive", label: "нулевые доходы", points: POINTS.inactive });
  return reasons;
}

export function rankingScore(s: RankingInput): number {
  return rankingReasons(s).reduce((sum, r) => sum + r.points, 0);
}

const collator = new Intl.Collator("ru");

/** Higher score first; ties: more matching offers, then name. Returns a new array. */
export function rankSuppliers<T extends RankingInput>(suppliers: readonly T[]): (T & { score: number })[] {
  return suppliers
    .map((s) => ({ ...s, score: rankingScore(s) }))
    .sort((a, b) => b.score - a.score || b.matchingOffers - a.matchingOffers || collator.compare(a.name, b.name));
}
