"use client";

import { useState } from "react";
import { addToCompare, removeFromCompare } from "@/lib/compare-store";
import { MAX_COMPARE } from "@/lib/supplier-key";
import { useCompareItems } from "./useCompare";

export function CompareButton({
  supplierKey,
  name,
  className = "",
  compact = false,
}: {
  supplierKey: string;
  name: string;
  className?: string;
  /** Icon-only button for result rows. */
  compact?: boolean;
}) {
  const items = useCompareItems();
  const [full, setFull] = useState(false);
  const added = items.some((i) => i.key === supplierKey);

  function toggle() {
    if (added) {
      removeFromCompare(supplierKey);
      setFull(false);
    } else {
      setFull(!addToCompare({ key: supplierKey, name }));
    }
  }

  if (compact) {
    const label = added ? `Убрать из сравнения: ${name}` : full ? `Уже ${MAX_COMPARE} поставщика в сравнении` : `Добавить в сравнение: ${name}`;
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={added}
        aria-label={label}
        title={label}
        className={`grid size-9 place-items-center rounded-lg border ${added ? "border-ink bg-ink text-white" : full ? "border-warn-ink/40 bg-white text-warn-ink" : "border-line-2 bg-white text-ink-3 hover:border-ink hover:text-ink"} ${className}`}
      >
        {added ? <CheckIcon /> : <CompareIcon />}
      </button>
    );
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={toggle}
        aria-pressed={added}
        className={`h-12 rounded-xl border px-[18px] font-semibold ${added ? "border-ink bg-ink text-white" : "border-line-2 bg-white"} ${className}`}
      >
        {added ? "В сравнении ✓" : "В сравнение"}
      </button>
      {full && !added && (
        <span role="status" className="text-xs text-warn-ink">
          Уже {MAX_COMPARE} поставщика — уберите кого-нибудь из сравнения
        </span>
      )}
    </span>
  );
}

function CompareIcon() {
  // Two columns with a plus: "add to the comparison table".
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="3" y="4" width="7" height="16" rx="1.5" />
      <path d="M14 4h5.5A1.5 1.5 0 0 1 21 5.5V9M14 20h5.5a1.5 1.5 0 0 0 1.5-1.5V15M17.5 9.5v5M15 12h5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}
