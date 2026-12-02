import "server-only";
import { db } from "./db";
import type { NoteInput } from "./note-input";

// Manager notes about a supplier (todo-FS-23): the only table the web app writes to.

export type SupplierNote = { id: number; supplierKey: string; body: string; author: string | null; createdAt: Date };
export type NoteStat = { count: number; last: SupplierNote };

const NOTE_SELECT = { id: true, supplierKey: true, body: true, author: true, createdAt: true } as const;

/** A supplier's notes, newest first. */
export async function loadNotes(supplierKey: string): Promise<SupplierNote[]> {
  return db().supplierNote.findMany({
    where: { supplierKey },
    select: NOTE_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

/** How many notes each supplier has and its newest one; suppliers without notes are absent. */
export async function noteStats(supplierKeys: string[]): Promise<Map<string, NoteStat>> {
  const stats = new Map<string, NoteStat>();
  if (!supplierKeys.length) return stats;
  const keys = [...new Set(supplierKeys)];
  const [counts, latest] = await Promise.all([
    db().supplierNote.groupBy({ by: ["supplierKey"], where: { supplierKey: { in: keys } }, _count: { _all: true } }),
    db().supplierNote.findMany({
      where: { supplierKey: { in: keys } },
      select: NOTE_SELECT,
      orderBy: [{ supplierKey: "asc" }, { createdAt: "desc" }, { id: "desc" }],
      distinct: ["supplierKey"],
    }),
  ]);
  const byKey = new Map(latest.map((n) => [n.supplierKey, n]));
  for (const c of counts) {
    const last = byKey.get(c.supplierKey);
    if (last) stats.set(c.supplierKey, { count: c._count._all, last });
  }
  return stats;
}

export async function insertNote(note: NoteInput): Promise<SupplierNote> {
  return db().supplierNote.create({ data: note, select: NOTE_SELECT });
}

/** Deletes a note; false when it was already gone. */
export async function removeNote(id: number): Promise<boolean> {
  const { count } = await db().supplierNote.deleteMany({ where: { id } });
  return count > 0;
}
