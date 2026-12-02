// Our two-level category directory (todo-FS-20): groups and subgroups from the `categories`
// table, which is the source of truth (D2). This module holds the shared types and pure helpers;
// loading from the database is in categories-db.ts (server only).

export type CategoryLeaf = { slug: string; name: string };
export type CategoryGroup = CategoryLeaf & { children: CategoryLeaf[] };

/** A category slug as it may appear in the URL (`cat`); existence is checked against the database. */
export const CATEGORY_SLUG = /^[a-z0-9-]{1,40}$/;

/** "Группа" or "Группа · Подгруппа" for a slug, or null when the slug is unknown. */
export function categoryLabel(tree: readonly CategoryGroup[], slug: string | null | undefined): string | null {
  if (!slug) return null;
  for (const group of tree) {
    if (group.slug === slug) return group.name;
    const child = group.children.find((c) => c.slug === slug);
    if (child) return `${group.name} · ${child.name}`;
  }
  return null;
}
