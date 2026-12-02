import { describe, expect, it } from "vitest";
import { NOTE_MAX, notePreview, parseNoteInput } from "./note-input";

describe("parseNoteInput", () => {
  it("trims the text, keeps an empty name as none and normalizes the key", () => {
    expect(parseNoteInput({ supplierKey: "c42", body: "  не отвечают \n", author: "  " })).toEqual({
      ok: true,
      note: { supplierKey: "c42", body: "не отвечают", author: null },
    });
  });

  it("rejects empty or too long text, a long name and an unknown key", () => {
    expect(parseNoteInput({ supplierKey: "c42", body: "   ", author: "" })).toEqual({ ok: false, error: "Напишите текст заметки" });
    expect(parseNoteInput({ supplierKey: "c42", body: "я".repeat(NOTE_MAX + 1), author: "" }).ok).toBe(false);
    expect(parseNoteInput({ supplierKey: "c42", body: "ок", author: "я".repeat(101) }).ok).toBe(false);
    expect(parseNoteInput({ supplierKey: "x1", body: "ок", author: "" })).toEqual({ ok: false, error: "Неизвестный поставщик" });
    expect(parseNoteInput({ supplierKey: null, body: null, author: null }).ok).toBe(false);
  });
});

describe("notePreview", () => {
  it("collapses whitespace and cuts long text at a word", () => {
    expect(notePreview("цена\n\nот 50 кг")).toBe("цена от 50 кг");
    expect(notePreview("один два три четыре", 12)).toBe("один два…");
  });
});
