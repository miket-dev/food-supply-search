"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCompareItems } from "./useCompare";

/** Floating "В сравнении N · Сравнить" bar; carries the current search context to the compare page. */
export function CompareBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const items = useCompareItems();
  if (!items.length || pathname === "/compare" || pathname === "/login") return null;

  const params = new URLSearchParams({ ids: items.map((i) => i.key).join(",") });
  for (const name of ["q", "cat", "region"]) {
    const value = searchParams.get(name);
    if (value) params.set(name, value);
  }

  return (
    <div className="fixed bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-4 rounded-2xl border border-line-2 bg-white py-2 pr-2 pl-5 shadow-[0_16px_40px_-16px_rgba(0,0,0,.25)]">
      <span className="text-sm">
        В сравнении <span className="tnum">{items.length}</span>
      </span>
      <Link href={`/compare?${params}`} className="rounded-[11px] bg-ink px-[18px] py-[11px] font-semibold text-white no-underline">
        Сравнить
      </Link>
    </div>
  );
}
