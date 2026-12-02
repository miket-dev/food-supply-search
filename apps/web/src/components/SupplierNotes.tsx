import { formatDateTime } from "@/lib/format";
import { authorLabel } from "@/lib/note-input";
import type { SupplierNote } from "@/lib/notes";
import { DeleteNoteButton, NoteForm } from "./NoteForm";

/** Manager notes on the supplier card (todo-FS-23): newest first, add and delete, no editing. */
export function SupplierNotes({ supplierKey, notes }: { supplierKey: string; notes: SupplierNote[] }) {
  return (
    <section className="flex flex-col gap-3.5 rounded-[18px] border border-line bg-white p-[22px]">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold">Заметки</h2>
        <span className="text-[11px] text-muted">видны всем, кто входит по паролю</span>
      </div>
      <NoteForm supplierKey={supplierKey} />
      {notes.length ? (
        <ul className="flex flex-col">
          {notes.map((n) => (
            <li key={n.id} className="border-t border-line-soft py-3 first:border-t-0 first:pt-1">
              <p className="text-sm leading-snug break-words whitespace-pre-line text-ink-2">{n.body}</p>
              <div className="tnum mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
                <span>{authorLabel(n.author)}</span>
                <span>·</span>
                <span>{formatDateTime(n.createdAt)}</span>
                <span className="ml-auto">
                  <DeleteNoteButton id={n.id} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted">Заметок пока нет. Запишите, что узнали после звонка.</p>
      )}
    </section>
  );
}
