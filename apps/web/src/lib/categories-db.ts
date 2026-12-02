import "server-only";
import { cache } from "react";
import type { CategoryGroup } from "./categories";
import { db } from "./db";

type Row = { id: number; slug: string; name: string; parent_id: number | null };

// The directory changes rarely (edited by hand): keep it for a minute per server process.
const TTL_MS = 60_000;
let memo: { at: number; rows: Row[] } | null = null;

async function rows(): Promise<Row[]> {
  if (memo && Date.now() - memo.at < TTL_MS) return memo.rows;
  const fresh = await db().$queryRaw<Row[]>`
    SELECT id, slug, name, parent_id FROM categories ORDER BY parent_id NULLS FIRST, sort, id`;
  memo = { at: Date.now(), rows: fresh };
  return fresh;
}

/** Groups with their subgroups, in directory order. */
export const loadCategoryTree = cache(async (): Promise<CategoryGroup[]> => {
  const all = await rows();
  const groups = all.filter((r) => r.parent_id === null);
  return groups.map((g) => ({
    slug: g.slug,
    name: g.name,
    children: all.filter((r) => r.parent_id === g.id).map((c) => ({ slug: c.slug, name: c.name })),
  }));
});

/** Ids an offer's category_id may have for a chosen slug: the category and, for a group, its
 * subgroups. null when no category is chosen or the slug is unknown (the filter is then off). */
export const categoryIds = cache(async (slug: string | null): Promise<number[] | null> => {
  if (!slug) return null;
  const all = await rows();
  const chosen = all.find((r) => r.slug === slug);
  if (!chosen) return null;
  return [chosen.id, ...all.filter((r) => r.parent_id === chosen.id).map((r) => r.id)];
});
