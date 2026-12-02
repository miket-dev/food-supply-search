"use client";

import { useSyncExternalStore } from "react";
import { getServerSnapshot, getSnapshot, subscribe, type CompareItem } from "@/lib/compare-store";

/** The compare list from localStorage; empty during server rendering. */
export function useCompareItems(): CompareItem[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
