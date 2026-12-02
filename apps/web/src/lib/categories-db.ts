import "server-only";
import { cache } from "react";
import type { CategoryGroup } from "./categories";
import { db } from "./db";

type Row = { id: number; slug: string; name: string; parent_id: number | null };

// One query per render (React cache), no process-wide memo: a time-based memo reads the clock,
// which cacheComponents forbids during prerendering, and the table is small.
const rows = cache(async (): Promise<Row[]> =>
  db().$queryRaw<Row[]>`
    SELECT id, slug, name, parent_id FROM categories ORDER BY parent_id NULLS FIRST, sort, id`,
);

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

/** slug → id of every category. */
export const loadCategoryIds = cache(async (): Promise<Map<string, number>> => new Map((await rows()).map((r) => [r.slug, r.id])));

export type CategoryNode = {
  id: number;
  slug: string;
  name: string;
  parent: { slug: string; name: string } | null;
  children: { id: number; slug: string; name: string }[];
};

/** A category with its group (for a subgroup) or its subgroups (for a group); null when unknown. */
export const loadCategory = cache(async (slug: string): Promise<CategoryNode | null> => {
  const all = await rows();
  const c = all.find((r) => r.slug === slug);
  if (!c) return null;
  const parent = c.parent_id !== null ? all.find((r) => r.id === c.parent_id) : undefined;
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    parent: parent ? { slug: parent.slug, name: parent.name } : null,
    children: all.filter((r) => r.parent_id === c.id).map((r) => ({ id: r.id, slug: r.slug, name: r.name })),
  };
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
