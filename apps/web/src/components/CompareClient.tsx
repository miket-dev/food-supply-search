"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { removeFromCompare, replaceCompare, type CompareItem } from "@/lib/compare-store";
import { useCompareItems } from "./useCompare";

/** Keeps the browser's compare list in step with an opened compare link. */
export function SyncCompareList({ items }: { items: CompareItem[] }) {
  const serialized = JSON.stringify(items);
  useEffect(() => {
    replaceCompare(JSON.parse(serialized) as CompareItem[]);
  }, [serialized]);
  return null;
}

/** /compare without ids: open the list kept in the browser, if there is one. */
export function OpenStoredCompare() {
  const items = useCompareItems();
  const router = useRouter();
  useEffect(() => {
    if (items.length) router.replace(`/compare?ids=${items.map((i) => i.key).join(",")}`);
  }, [items, router]);
  return null;
}

export function RemoveFromCompare({ supplierKey, href }: { supplierKey: string; href: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="Убрать из сравнения"
      title="Убрать из сравнения"
      onClick={() => {
        removeFromCompare(supplierKey);
        router.replace(href);
      }}
      className="h-8 w-8 rounded-lg text-lg text-muted hover:bg-hover"
    >
      ×
    </button>
  );
}
