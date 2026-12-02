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

/** Badge text per reason; also the rules list shown above the results (todo-FS-24). */
export const REASON_LABELS: Record<keyof typeof POINTS, string> = {
  contacts: "есть контакты",
  conditions: "условия поставки",
  fresh: "свежее предложение",
  registry: "в реестре МСП",
  active: "активна по отчётности",
  inactive: "нулевые доходы",
};

/** The rules in plain words, in the order of POINTS. */
export const RANKING_RULES: { id: keyof typeof POINTS; points: number; label: string; when: string }[] = [
  { id: "contacts", points: POINTS.contacts, label: REASON_LABELS.contacts, when: "телефон, почта или сайт на площадке" },
  { id: "conditions", points: POINTS.conditions, label: REASON_LABELS.conditions, when: "мин. заказ, доставка или оплата" },
  { id: "fresh", points: POINTS.fresh, label: REASON_LABELS.fresh, when: "предложение недавно проверено на площадке" },
  { id: "registry", points: POINTS.registry, label: REASON_LABELS.registry, when: "компания найдена в реестре МСП ФНС" },
  { id: "active", points: POINTS.active, label: REASON_LABELS.active, when: "юрлицо с доходами больше нуля за прошлый год" },
  { id: "inactive", points: POINTS.inactive, label: REASON_LABELS.inactive, when: "юрлицо с нулевыми доходами за прошлый год" },
];

/** The best possible score: every positive reason. */
export const MAX_SCORE = Object.values(POINTS).reduce((sum, p) => sum + Math.max(p, 0), 0);

export function rankingReasons(s: RankingInput): RankingReason[] {
  const reasons: RankingReason[] = [];
  const add = (id: keyof typeof POINTS) => reasons.push({ id, label: REASON_LABELS[id], points: POINTS[id] });
  if (s.hasContacts) add("contacts");
  if (s.hasConditions) add("conditions");
  if (s.hasFreshOffer) add("fresh");
  if (s.inRegistry) add("registry");
  if (s.isActive === true) add("active");
  if (s.isActive === false) add("inactive");
  return reasons;
}

/** "+2 есть контакты · +1 в реестре МСП · −2 нулевые доходы", or why there are no points. */
export function scoreBreakdown(reasons: readonly RankingReason[]): string {
  if (!reasons.length) return "нет признаков, дающих баллы";
  return reasons.map((r) => `${r.points > 0 ? "+" : "−"}${Math.abs(r.points)} ${r.label}`).join(" · ");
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
