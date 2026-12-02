// Supplier identity in URLs (todo-FS-6, "Ключ поставщика"). A supplier is either a company from
// the SME registry or a marketplace supplier that is not in it:
//   c<id>   companies.id (also when its offers come from marketplaces)
//   i<ИНН>  an ИНН from marketplace data with no row in companies
//   o<id>   a productcenter supplier without ИНН: offers sharing that offer's supplier_url
//   m<id>   a marketplace supplier without ИНН and company (marketplace_suppliers rows sharing
//           that row's source and external_id, one per region)

export type SupplierKey =
  | { kind: "company"; id: number }
  | { kind: "inn"; inn: string }
  | { kind: "offer"; id: number }
  | { kind: "marketplace"; id: number };

const MAX_ID = 2_147_483_647; // Postgres integer

/** A positive Postgres integer id from a URL segment, or null. */
export function parseId(text: string): number | null {
  if (!/^[1-9]\d{0,9}$/.test(text)) return null;
  const n = Number(text);
  return n <= MAX_ID ? n : null;
}

export function parseSupplierKey(key: string): SupplierKey | null {
  const prefix = key.charAt(0);
  const rest = key.slice(1);
  if (prefix === "i") return /^(\d{10}|\d{12})$/.test(rest) ? { kind: "inn", inn: rest } : null;
  const id = parseId(rest);
  if (id === null) return null;
  if (prefix === "c") return { kind: "company", id };
  if (prefix === "o") return { kind: "offer", id };
  if (prefix === "m") return { kind: "marketplace", id };
  return null;
}

export function formatSupplierKey(key: SupplierKey): string {
  switch (key.kind) {
    case "company":
      return `c${key.id}`;
    case "inn":
      return `i${key.inn}`;
    case "offer":
      return `o${key.id}`;
    case "marketplace":
      return `m${key.id}`;
  }
}

/** Compare holds at most this many suppliers (todo-FS-6, D6). */
export const MAX_COMPARE = 4;

/** Valid, distinct keys from a comma-separated list, at most MAX_COMPARE. */
export function parseKeyList(value: string | null | undefined): string[] {
  if (!value) return [];
  const keys: string[] = [];
  for (const part of value.split(",")) {
    const key = part.trim();
    if (parseSupplierKey(key) && !keys.includes(key)) keys.push(key);
    if (keys.length === MAX_COMPARE) break;
  }
  return keys;
}
