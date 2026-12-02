import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authConfig, createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { dbAvailable, prepareTestDb, sql, truncateAll } from "./db";

// Manager notes (todo-FS-23) on fss_test: the library and the Server Actions with and without a session.

const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "fss_session" && cookie.value ? { value: cookie.value } : undefined) }),
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const ENV = { APP_ACCESS_PASSWORD: "тест", APP_SESSION_SECRET: "s".repeat(32) };

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

describe.skipIf(!dbAvailable)("supplier notes", () => {
  beforeAll(() => {
    prepareTestDb();
    Object.assign(process.env, ENV);
  });
  beforeEach(async () => {
    await truncateAll();
    const config = authConfig(ENV);
    if ("error" in config) throw new Error(config.error);
    cookie.value = createSessionToken(config).token;
  });

  it("adds notes, lists them newest first and counts them per supplier", async () => {
    const { addNote } = await import("@/app/suppliers/[key]/actions");
    const { loadNotes, noteStats } = await import("@/lib/notes");
    const first = await addNote({ error: null, saved: 0 }, form({ supplierKey: "c1", body: "не отвечают", author: "" }));
    expect(first).toEqual({ error: null, saved: 1 });
    await addNote(first, form({ supplierKey: "c1", body: "прислали КП", author: "Аня" }));
    await addNote(first, form({ supplierKey: "m7", body: "доставка по вторникам", author: "" }));

    const notes = await loadNotes("c1");
    expect(notes.map((n) => [n.body, n.author])).toEqual([
      ["прислали КП", "Аня"],
      ["не отвечают", null],
    ]);
    const stats = await noteStats(["c1", "m7", "c2"]);
    expect(stats.get("c1")).toMatchObject({ count: 2, last: { body: "прислали КП" } });
    expect(stats.get("m7")?.count).toBe(1);
    expect(stats.has("c2")).toBe(false);
  });

  it("deletes a note", async () => {
    const { addNote, deleteNote } = await import("@/app/suppliers/[key]/actions");
    const { loadNotes } = await import("@/lib/notes");
    await addNote({ error: null, saved: 0 }, form({ supplierKey: "c1", body: "ошибка", author: "" }));
    const [note] = await loadNotes("c1");
    expect(await deleteNote(form({ id: String(note.id) }))).toEqual({ error: null });
    expect(await loadNotes("c1")).toEqual([]);
    expect(await deleteNote(form({ id: "abc" }))).toEqual({ error: "Неизвестная заметка" });
  });

  it("rejects bad input and writes nothing", async () => {
    const { addNote } = await import("@/app/suppliers/[key]/actions");
    const start = { error: null, saved: 0 };
    expect((await addNote(start, form({ supplierKey: "c1", body: " ", author: "" }))).error).toBe("Напишите текст заметки");
    expect((await addNote(start, form({ supplierKey: "c1", body: "я".repeat(2001), author: "" }))).error).toMatch(/длиннее/);
    expect((await addNote(start, form({ supplierKey: "zzz", body: "ок", author: "" }))).error).toBe("Неизвестный поставщик");
    expect((await sql("SELECT count(*)::int AS n FROM supplier_notes")).rows[0].n).toBe(0);
  });

  it("refuses to write or delete without a valid session", async () => {
    const { addNote, deleteNote } = await import("@/app/suppliers/[key]/actions");
    await sql("INSERT INTO supplier_notes (supplier_key, body) VALUES ('c1', 'есть')");
    cookie.value = "1.forged";
    expect((await addNote({ error: null, saved: 0 }, form({ supplierKey: "c1", body: "ок", author: "" }))).error).toMatch(/Сессия истекла/);
    const id = (await sql("SELECT id FROM supplier_notes")).rows[0].id;
    expect((await deleteNote(form({ id: String(id) }))).error).toMatch(/Сессия истекла/);
    cookie.value = undefined;
    expect((await addNote({ error: null, saved: 0 }, form({ supplierKey: "c1", body: "ок", author: "" }))).error).toMatch(/Сессия истекла/);
    expect((await sql("SELECT count(*)::int AS n FROM supplier_notes")).rows[0].n).toBe(1);
  });
});
