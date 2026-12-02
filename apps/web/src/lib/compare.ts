// Comparison table built from supplier cards. Pure: unit-tested.
// Prices are compared only when they are for the same stated unit (todo-FS-6).
import { updatedAt } from "./freshness";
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
} from "./format";
import { authorLabel, notePreview } from "./note-input";
import type { NoteStat } from "./notes";
import { regionName } from "./regions";
import type { MarketplaceConditions, SupplierCard, SupplierOffer } from "./supplier";

export type CompareCell = {
  value: string;
  /** Where the value comes from or why it is missing. */
  note: string;
  /** Best among comparable values in the row. */
  best: boolean;
  /** No data: shown muted ("уточнить при звонке"). */
  empty: boolean;
};

export type CompareRow = { id: string; label: string; cells: CompareCell[] };

const NO_DATA: CompareCell = { value: "нет данных", note: "уточнить при звонке", best: false, empty: true };

function cell(value: string, note = ""): CompareCell {
  return { value, note, best: false, empty: false };
}

/** Offers that matter for the comparison: those matching the search, or all when none match. */
export function relevantOffers(card: SupplierCard): SupplierOffer[] {
  const matching = card.offers.filter((o) => o.matches);
  return matching.length ? matching : card.offers;
}

/** Conditions for the regions the user searched in, or all regions when none match. */
export function relevantConditions(card: SupplierCard, regions: readonly string[]): MarketplaceConditions[] {
  if (!regions.length) return card.conditions;
  const inRegion = card.conditions.filter((c) => c.regionCode && regions.includes(c.regionCode));
  return inRegion.length ? inRegion : card.conditions;
}

/** Lowest price per stated unit among the card's relevant offers. */
export function lowestByUnit(card: SupplierCard): Map<string, SupplierOffer> {
  const byUnit = new Map<string, SupplierOffer>();
  for (const o of relevantOffers(card)) {
    if (o.priceFrom === null || !o.priceUnit) continue;
    const current = byUnit.get(o.priceUnit);
    if (!current || o.priceFrom < (current.priceFrom ?? Infinity)) byUnit.set(o.priceUnit, o);
  }
  return byUnit;
}

function lowestPriced(offers: readonly SupplierOffer[]): SupplierOffer | null {
  let best: SupplierOffer | null = null;
  for (const o of offers) if (o.priceFrom !== null && (!best || o.priceFrom < (best.priceFrom ?? Infinity))) best = o;
  return best;
}

/**
 * The unit every priced supplier states a price in (the most common such unit), or null when the
 * priced suppliers have no unit in common. Needs at least two priced suppliers.
 */
export function commonUnit(cards: readonly SupplierCard[]): string | null {
  const unitSets = cards.map((c) => new Set(lowestByUnit(c).keys())).filter((s) => s.size > 0);
  if (unitSets.length < 2) return null;
  const pricedCount = cards.filter((c) => lowestPriced(relevantOffers(c))).length;
  if (unitSets.length < pricedCount) return null; // someone's price has no unit: not comparable
  const [firstSet, ...rest] = unitSets;
  const shared = [...firstSet].filter((u) => rest.every((s) => s.has(u)));
  return shared[0] ?? null;
}

function priceRow(cards: readonly SupplierCard[]): CompareRow {
  const unit = commonUnit(cards);
  const cells = cards.map((card): CompareCell => {
    if (unit) {
      const o = lowestByUnit(card).get(unit);
      if (o?.priceFrom != null) {
        return cell(formatPrice(o.priceFrom, { currency: o.currency, unit }), `${sourceLabel(o.source)} · ${formatAgo(updatedAt(o))}`);
      }
    }
    const o = lowestPriced(relevantOffers(card));
    if (!o || o.priceFrom === null) return { ...NO_DATA, note: card.offers.length ? "цена не указана" : "нет предложений" };
    return cell(
      formatPrice(o.priceFrom, { currency: o.currency, unit: o.priceUnit }),
      o.priceUnit ? "другая единица — не сравнивается" : "единица не указана — не сравнивается",
    );
  });
  if (unit) markBest(cells, cards.map((c) => lowestByUnit(c).get(unit)?.priceFrom ?? null), "min");
  return { id: "price", label: unit ? `Цена за ${unit}` : "Цена", cells };
}

/** Marks the best numeric value; only when at least two values are comparable. */
function markBest(cells: CompareCell[], values: readonly (number | null)[], direction: "min" | "max"): void {
  const present = values.filter((v): v is number => v !== null);
  if (present.length < 2) return;
  const target = direction === "min" ? Math.min(...present) : Math.max(...present);
  if (present.every((v) => v === target)) return; // all equal: nothing is better
  // Equal as shown is equal too: two dates a few seconds apart both read "сегодня".
  const bestShown = new Set(values.flatMap((v, i) => (v === target ? [cells[i].value] : [])));
  if (values.some((v, i) => v !== null && v !== target && bestShown.has(cells[i].value))) return;
  values.forEach((v, i) => {
    if (v === target) cells[i] = { ...cells[i], best: true };
  });
}

function numericConditionRow(
  id: string,
  label: string,
  cards: readonly SupplierCard[],
  regions: readonly string[],
  pick: (c: MarketplaceConditions) => number | null,
  format: (v: number) => string,
  direction: "min" | "max",
): CompareRow {
  const values = cards.map((card) => {
    const list = relevantConditions(card, regions).map(pick).filter((v): v is number => v !== null);
    if (!list.length) return null;
    return direction === "min" ? Math.min(...list) : Math.max(...list);
  });
  const cells = cards.map((card, i) => {
    const v = values[i];
    if (v === null) return NO_DATA;
    const source = relevantConditions(card, regions)[0];
    return cell(format(v), source ? `${sourceLabel(source.source)} · ${formatDate(source.fetchedAt)}` : "");
  });
  markBest(cells, values, direction);
  return { id, label, cells };
}

function textConditionRow(
  id: string,
  label: string,
  cards: readonly SupplierCard[],
  regions: readonly string[],
  pick: (c: MarketplaceConditions) => string | null,
): CompareRow {
  const cells = cards.map((card) => {
    const conditions = relevantConditions(card, regions);
    const found = conditions.find((c) => pick(c));
    return found ? cell(pick(found) as string, `${sourceLabel(found.source)} · ${formatDate(found.fetchedAt)}`) : NO_DATA;
  });
  return { id, label, cells };
}

function firstText(offers: readonly SupplierOffer[], pick: (o: SupplierOffer) => string | null): { text: string; offer: SupplierOffer } | null {
  for (const o of offers) {
    const text = pick(o);
    if (text) return { text, offer: o };
  }
  return null;
}

export function buildCompareRows(
  cards: readonly SupplierCard[],
  regions: readonly string[] = [],
  notes: ReadonlyMap<string, NoteStat> = new Map(),
): CompareRow[] {
  const rows: CompareRow[] = [];

  rows.push({
    id: "registry",
    label: "Реестр МСП",
    cells: cards.map((c) => (c.inRegistry ? cell("в реестре", "ФНС") : cell("нет в реестре", "только данные площадки"))),
  });
  rows.push({
    id: "kind",
    label: "Тип",
    cells: cards.map((c) => {
      if (!c.company) return NO_DATA;
      return cell([supplierTypeLabel(c.company.supplierType), entityTypeLabel(c.company.entityType)].filter(Boolean).join(" · "), "реестр МСП");
    }),
  });
  rows.push({
    id: "region",
    label: "Регион",
    cells: cards.map((c) => {
      const offer = relevantOffers(c)[0];
      const code = offer?.regionCode ?? c.company?.regionCode ?? null;
      const name = regionName(code) ?? offer?.regionLabel ?? c.company?.region ?? null;
      if (!name) return NO_DATA;
      const city = offer?.city ?? c.company?.city ?? null;
      return cell(city && city !== name ? `${name}, ${city}` : name, offer ? sourceLabel(offer.source) : "реестр МСП");
    }),
  });

  rows.push(priceRow(cards));

  rows.push({
    id: "offers",
    label: "Предложений",
    cells: cards.map((c) => {
      const matching = c.matchingCount;
      return cell(matching ? `${matching} из ${c.offerCount}` : String(c.offerCount), matching ? "по запросу из всех" : "всего");
    }),
  });

  rows.push({
    id: "minBatch",
    label: "Мин. партия",
    cells: cards.map((c) => {
      const found = firstText(relevantOffers(c), (o) => o.minBatch);
      return found ? cell(found.text, sourceLabel(found.offer.source)) : NO_DATA;
    }),
  });

  rows.push(numericConditionRow("minOrderCost", "Мин. заказ", cards, regions, (c) => c.minOrderCost, formatRubles, "min"));
  rows.push(
    numericConditionRow("deliveryCost", "Доставка", cards, regions, (c) => c.deliveryCost, (v) => (v === 0 ? "бесплатно" : formatRubles(v)), "min"),
  );
  rows.push(
    numericConditionRow("nearestDelivery", "Ближайшая доставка", cards, regions, (c) => c.nearestDeliveryDate?.getTime() ?? null, (v) => formatDate(new Date(v)), "min"),
  );
  rows.push(textConditionRow("deliveryDays", "Дни доставки", cards, regions, (c) => c.deliveryDays));
  rows.push(textConditionRow("payment", "Оплата", cards, regions, (c) => c.paymentTypes));
  rows.push(
    numericConditionRow("deferment", "Отсрочка", cards, regions, (c) => c.defermentDays, (v) => `${formatNumber(v)} дн.`, "max"),
  );
  rows.push(textConditionRow("vat", "НДС", cards, regions, (c) => (c.vat === null ? null : c.vat ? "с НДС" : "без НДС")));
  rows.push(
    textConditionRow("rating", "Рейтинг на площадке", cards, regions, (c) => (c.rating === null ? null : formatNumber(c.rating))),
  );

  rows.push({
    id: "terms",
    label: "Условия из описания",
    cells: cards.map((c) => {
      const found = firstText(relevantOffers(c), (o) => o.minOrder ?? o.delivery);
      return found ? cell(found.text, sourceLabel(found.offer.source)) : NO_DATA;
    }),
  });

  const updated = cards.map((c) => {
    const dates = c.offers.map((o) => updatedAt(o).getTime());
    return dates.length ? Math.max(...dates) : null;
  });
  const updatedCells = cards.map((c, i) => {
    const v = updated[i];
    if (v === null) return NO_DATA;
    const fresh = c.offers.some((o) => !o.stale);
    return fresh ? cell(formatAgo(new Date(v)), "предложения на площадках") : { ...cell(formatAgo(new Date(v)), "давно не обновлялось"), empty: true };
  });
  markBest(updatedCells, updated, "max");
  rows.push({ id: "updated", label: "Обновлено", cells: updatedCells });

  rows.push({
    id: "msp",
    label: "Категория МСП",
    cells: cards.map((c) => {
      const label = mspCategoryLabel(c.company?.mspCategory);
      return label ? cell(label, "реестр МСП") : NO_DATA;
    }),
  });
  rows.push({
    id: "employees",
    label: "Сотрудников",
    cells: cards.map((c) => (c.company?.employees != null ? cell(formatNumber(c.company.employees), "реестр МСП") : NO_DATA)),
  });
  rows.push({
    id: "active",
    label: "Бухотчётность",
    cells: cards.map((c) => {
      const active = c.company?.isActive;
      if (active === true) return cell("доходы больше нуля", "ФНС");
      if (active === false) return { ...cell("доходы равны нулю", "ФНС"), empty: true };
      return { ...NO_DATA, note: c.company?.entityType === "UL" ? "нет отчётности" : "у ИП и вне реестра нет" };
    }),
  });
  rows.push({
    id: "contacts",
    label: "Контакты",
    cells: cards.map((c) => {
      const phones = c.contacts.filter((x) => x.kind === "phone" || x.kind === "messenger").length;
      const emails = c.contacts.filter((x) => x.kind === "email").length;
      if (!phones && !emails) return { ...NO_DATA, note: "контактов нет" };
      const parts = [phones && `${phones} тел.`, emails && `${emails} e-mail`].filter(Boolean);
      return cell(parts.join(", "), [...new Set(c.contacts.map((x) => sourceLabel(x.source)))].join(", "));
    }),
  });
  rows.push({
    id: "note",
    label: "Последняя заметка",
    cells: cards.map((c) => {
      const stat = notes.get(c.key);
      if (!stat) return { ...NO_DATA, value: "нет заметок", note: "" };
      const total = stat.count > 1 ? ` · всего ${stat.count}` : "";
      return cell(notePreview(stat.last.body), `${authorLabel(stat.last.author)} · ${formatDate(stat.last.createdAt)}${total}`);
    }),
  });

  return rows;
}

/** Rows whose values differ between suppliers ("только различия"). */
export function differingRows(rows: readonly CompareRow[]): CompareRow[] {
  return rows.filter((r) => new Set(r.cells.map((c) => c.value)).size > 1);
}
