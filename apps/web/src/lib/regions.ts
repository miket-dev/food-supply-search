// Russian federal subjects keyed by the two-digit code the SME registry uses (companies.region_code),
// and a normaliser that maps the many spellings of a region name to that code: the registry writes
// "Московская обл.", "МОСКОВСКАЯ ОБЛАСТЬ", "респ. Крым"; productcenter writes "Московская область",
// "Крым респ."; other marketplaces have their own variants.

export type Region = { code: string; name: string };

export const REGIONS: readonly Region[] = [
  { code: "01", name: "Республика Адыгея" },
  { code: "02", name: "Республика Башкортостан" },
  { code: "03", name: "Республика Бурятия" },
  { code: "04", name: "Республика Алтай" },
  { code: "05", name: "Республика Дагестан" },
  { code: "06", name: "Республика Ингушетия" },
  { code: "07", name: "Кабардино-Балкарская Республика" },
  { code: "08", name: "Республика Калмыкия" },
  { code: "09", name: "Карачаево-Черкесская Республика" },
  { code: "10", name: "Республика Карелия" },
  { code: "11", name: "Республика Коми" },
  { code: "12", name: "Республика Марий Эл" },
  { code: "13", name: "Республика Мордовия" },
  { code: "14", name: "Республика Саха (Якутия)" },
  { code: "15", name: "Республика Северная Осетия — Алания" },
  { code: "16", name: "Республика Татарстан" },
  { code: "17", name: "Республика Тыва" },
  { code: "18", name: "Удмуртская Республика" },
  { code: "19", name: "Республика Хакасия" },
  { code: "20", name: "Чеченская Республика" },
  { code: "21", name: "Чувашская Республика" },
  { code: "22", name: "Алтайский край" },
  { code: "23", name: "Краснодарский край" },
  { code: "24", name: "Красноярский край" },
  { code: "25", name: "Приморский край" },
  { code: "26", name: "Ставропольский край" },
  { code: "27", name: "Хабаровский край" },
  { code: "28", name: "Амурская область" },
  { code: "29", name: "Архангельская область" },
  { code: "30", name: "Астраханская область" },
  { code: "31", name: "Белгородская область" },
  { code: "32", name: "Брянская область" },
  { code: "33", name: "Владимирская область" },
  { code: "34", name: "Волгоградская область" },
  { code: "35", name: "Вологодская область" },
  { code: "36", name: "Воронежская область" },
  { code: "37", name: "Ивановская область" },
  { code: "38", name: "Иркутская область" },
  { code: "39", name: "Калининградская область" },
  { code: "40", name: "Калужская область" },
  { code: "41", name: "Камчатский край" },
  { code: "42", name: "Кемеровская область — Кузбасс" },
  { code: "43", name: "Кировская область" },
  { code: "44", name: "Костромская область" },
  { code: "45", name: "Курганская область" },
  { code: "46", name: "Курская область" },
  { code: "47", name: "Ленинградская область" },
  { code: "48", name: "Липецкая область" },
  { code: "49", name: "Магаданская область" },
  { code: "50", name: "Московская область" },
  { code: "51", name: "Мурманская область" },
  { code: "52", name: "Нижегородская область" },
  { code: "53", name: "Новгородская область" },
  { code: "54", name: "Новосибирская область" },
  { code: "55", name: "Омская область" },
  { code: "56", name: "Оренбургская область" },
  { code: "57", name: "Орловская область" },
  { code: "58", name: "Пензенская область" },
  { code: "59", name: "Пермский край" },
  { code: "60", name: "Псковская область" },
  { code: "61", name: "Ростовская область" },
  { code: "62", name: "Рязанская область" },
  { code: "63", name: "Самарская область" },
  { code: "64", name: "Саратовская область" },
  { code: "65", name: "Сахалинская область" },
  { code: "66", name: "Свердловская область" },
  { code: "67", name: "Смоленская область" },
  { code: "68", name: "Тамбовская область" },
  { code: "69", name: "Тверская область" },
  { code: "70", name: "Томская область" },
  { code: "71", name: "Тульская область" },
  { code: "72", name: "Тюменская область" },
  { code: "73", name: "Ульяновская область" },
  { code: "74", name: "Челябинская область" },
  { code: "75", name: "Забайкальский край" },
  { code: "76", name: "Ярославская область" },
  { code: "77", name: "Москва" },
  { code: "78", name: "Санкт-Петербург" },
  { code: "79", name: "Еврейская автономная область" },
  { code: "83", name: "Ненецкий автономный округ" },
  { code: "86", name: "Ханты-Мансийский автономный округ — Югра" },
  { code: "87", name: "Чукотский автономный округ" },
  { code: "89", name: "Ямало-Ненецкий автономный округ" },
  { code: "90", name: "Запорожская область" },
  { code: "91", name: "Республика Крым" },
  { code: "92", name: "Севастополь" },
  { code: "93", name: "Донецкая Народная Республика" },
  { code: "94", name: "Луганская Народная Республика" },
  { code: "95", name: "Херсонская область" },
];

/** Shortcuts shown above the region list: a city together with the region around it. */
export const REGION_PRESETS: readonly { id: string; label: string; codes: readonly string[] }[] = [
  { id: "msk", label: "Москва и область", codes: ["77", "50"] },
  { id: "spb", label: "Петербург и область", codes: ["78", "47"] },
];

const BY_CODE = new Map(REGIONS.map((r) => [r.code, r]));

export function regionName(code: string | null | undefined): string | null {
  return (code && BY_CODE.get(code)?.name) || null;
}

export function isRegionCode(code: string): boolean {
  return BY_CODE.has(code);
}

// Words that only say what kind of subject it is; dropped before matching.
const KIND_WORDS = new Set([
  "республика", "респ", "область", "обл", "край", "город", "г", "автономный", "автономная",
  "автономн", "округ", "окр", "ао", "а", "народная", "аобл",
]);

// First distinctive word of a normalised name → region code. Built from REGIONS, so every
// canonical name maps to itself; aliases cover spellings whose first word differs.
const FIRST_WORD = new Map<string, string>();
for (const r of REGIONS) {
  const word = normalizeRegionWords(r.name)[0];
  if (word) FIRST_WORD.set(word, r.code);
}
for (const [word, code] of Object.entries({ карачаево: "09", кузбасс: "42", югра: "86", якутия: "14", чувашия: "21", алания: "15" })) {
  FIRST_WORD.set(word, code);
}

export function normalizeRegionWords(name: string): string[] {
  return name
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[()/.,—–-]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !KIND_WORDS.has(w));
}

// Marketplaces (productcenter) put Moscow under "Московская область" and St Petersburg under
// "Ленинградская область"; the city tells them apart.
const FEDERAL_CITIES: Record<string, string> = { москва: "77", санкт: "78", севастополь: "92" };

/** Region code for a region name as any source writes it, or null when unknown. */
export function regionCodeFromName(region: string | null | undefined, city?: string | null): string | null {
  if (city) {
    const cityWord = normalizeRegionWords(city)[0];
    if (cityWord && FEDERAL_CITIES[cityWord]) return FEDERAL_CITIES[cityWord];
  }
  if (!region) return null;
  const words = normalizeRegionWords(region);
  for (const w of words) {
    const code = FIRST_WORD.get(w);
    if (code) return code;
  }
  return null;
}
