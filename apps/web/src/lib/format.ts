// Display formatting: prices, dates, Russian plurals. Pure functions, safe on server and client.

const NBSP = " ";

/** Russian plural form: plural(5, ["день", "дня", "дней"]) → "дней". */
export function plural(n: number, forms: readonly [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}

export function formatNumber(value: number): string {
  const fraction = Number.isInteger(value) ? 0 : 2;
  return new Intl.NumberFormat("ru-RU", { minimumFractionDigits: fraction, maximumFractionDigits: fraction })
    .format(value)
    .replace(/\s/g, NBSP);
}

export function currencySign(currency: string | null | undefined): string {
  if (!currency || currency === "RUB") return "₽";
  return currency;
}

/** "от 1 490 ₽/кг"; the unit is left out when the source did not state it. */
export function formatPrice(price: number, opts: { currency?: string | null; unit?: string | null; from?: boolean } = {}): string {
  const unit = opts.unit ? `/${opts.unit}` : "";
  return `${opts.from === false ? "" : "от "}${formatNumber(price)}${NBSP}${currencySign(opts.currency)}${unit}`;
}

export function formatRubles(value: number): string {
  return `${formatNumber(value)}${NBSP}₽`;
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Moscow" }).format(date);
}

/** "02.12.2026, 14:05" (Moscow time), for notes. */
export function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow",
  }).format(date);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "сегодня", "3 дня назад", "2 мес. назад", "4 года назад". */
export function formatAgo(date: Date, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - date.getTime()) / DAY_MS);
  if (days <= 0) return "сегодня";
  if (days === 1) return "вчера";
  if (days < 7) return `${days} ${plural(days, ["день", "дня", "дней"])} назад`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? "неделю назад" : `${weeks} ${plural(weeks, ["неделю", "недели", "недель"])} назад`;
  }
  if (days < 365) return `${Math.floor(days / 30)} мес. назад`;
  const years = Math.floor(days / 365);
  return `${years} ${plural(years, ["год", "года", "лет"])} назад`;
}

const MSP_CATEGORY: Record<number, string> = { 1: "микропредприятие", 2: "малое предприятие", 3: "среднее предприятие" };

export function mspCategoryLabel(category: number | null | undefined): string | null {
  return (category && MSP_CATEGORY[category]) || null;
}

const SUPPLIER_TYPE: Record<string, string> = { wholesale: "Оптовик", producer: "Производитель", other: "Другой ОКВЭД" };

export function supplierTypeLabel(type: string | null | undefined): string | null {
  return (type && SUPPLIER_TYPE[type]) || null;
}

const ENTITY_TYPE: Record<string, string> = { UL: "Юрлицо", IP: "ИП", KFH: "Глава КФХ" };

export function entityTypeLabel(type: string | null | undefined): string | null {
  return (type && ENTITY_TYPE[type]) || null;
}

/** Marketplace hosts as people know them. */
const SOURCE_LABEL: Record<string, string> = {
  productcenter: "productcenter.ru",
  napolke: "napolke.ru",
  meatinfo: "meatinfo.ru",
  rmsp: "Реестр МСП ФНС",
  revexp: "Бухотчётность ФНС",
};

export function sourceLabel(source: string): string {
  return SOURCE_LABEL[source] ?? source;
}
