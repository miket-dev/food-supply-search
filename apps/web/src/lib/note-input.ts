// Manager notes about a supplier (todo-FS-23): input checks and display helpers shared by the
// Server Actions, the form and the lists. No server-only imports: the form reuses the limits.
import { z } from "zod";
import { formatSupplierKey, parseSupplierKey } from "./supplier-key";

export const NOTE_MAX = 2000;
export const AUTHOR_MAX = 100;
/** Length of a note shown in compare. */
export const NOTE_PREVIEW = 120;

export type NoteInput = { supplierKey: string; body: string; author: string | null };

const noteSchema = z.object({
  supplierKey: z.string().transform((key, ctx) => {
    const parsed = parseSupplierKey(key);
    if (!parsed) {
      ctx.addIssue({ code: "custom", message: "Неизвестный поставщик" });
      return z.NEVER;
    }
    return formatSupplierKey(parsed);
  }),
  body: z
    .string()
    .trim()
    .min(1, "Напишите текст заметки")
    .max(NOTE_MAX, `Заметка длиннее ${NOTE_MAX} символов`),
  author: z
    .string()
    .trim()
    .max(AUTHOR_MAX, `Имя длиннее ${AUTHOR_MAX} символов`)
    .transform((a) => a || null),
});

/** Checks form values; text fields arrive as strings or not at all. */
export function parseNoteInput(values: { supplierKey: unknown; body: unknown; author: unknown }): { ok: true; note: NoteInput } | { ok: false; error: string } {
  const result = noteSchema.safeParse({
    supplierKey: values.supplierKey ?? "",
    body: values.body ?? "",
    author: values.author ?? "",
  });
  if (result.success) return { ok: true, note: result.data };
  return { ok: false, error: result.error.issues[0]?.message ?? "Не удалось сохранить заметку" };
}

/** One line of a note: whitespace collapsed, cut at a word boundary when too long. */
export function notePreview(body: string, limit: number = NOTE_PREVIEW): string {
  const line = body.replace(/\s+/g, " ").trim();
  if (line.length <= limit) return line;
  const cut = line.slice(0, limit);
  const space = cut.lastIndexOf(" ");
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function authorLabel(author: string | null): string {
  return author ?? "без подписи";
}
