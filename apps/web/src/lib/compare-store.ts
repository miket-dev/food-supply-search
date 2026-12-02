// Compare list kept in the browser (todo-FS-6, D6): localStorage, shared by every component on the
// page through useSyncExternalStore and across tabs through the "storage" event.
// Used by client components only; holds no server-only code (lessons 8–9).
import { MAX_COMPARE, parseSupplierKey } from "./supplier-key";

export type CompareItem = { key: string; name: string };

const STORAGE_KEY = "fss.compare.v1";
const listeners = new Set<() => void>();
let cache: { raw: string | null; items: CompareItem[] } = { raw: null, items: [] };
const EMPTY: CompareItem[] = [];

function read(): CompareItem[] {
  if (typeof window === "undefined") return EMPTY;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw === cache.raw) return cache.items;
  let items: CompareItem[] = [];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      items = parsed
        .filter((x): x is CompareItem => typeof x?.key === "string" && typeof x?.name === "string" && parseSupplierKey(x.key) !== null)
        .slice(0, MAX_COMPARE);
    }
  } catch {
    items = [];
  }
  cache = { raw, items };
  return items;
}

function write(items: CompareItem[]): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  listeners.forEach((l) => l());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export const getSnapshot = read;
export const getServerSnapshot = (): CompareItem[] => EMPTY;

/** Adds a supplier; false when the list is already full. */
export function addToCompare(item: CompareItem): boolean {
  const items = read();
  if (items.some((i) => i.key === item.key)) return true;
  if (items.length >= MAX_COMPARE) return false;
  write([...items, item]);
  return true;
}

export function removeFromCompare(key: string): void {
  write(read().filter((i) => i.key !== key));
}

/** Makes the stored list match the keys of an opened compare link (names kept where known). */
export function replaceCompare(items: CompareItem[]): void {
  write(items.slice(0, MAX_COMPARE));
}
