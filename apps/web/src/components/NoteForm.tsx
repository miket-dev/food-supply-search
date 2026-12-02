"use client";

import { useActionState, useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { addNote, deleteNote, type NoteFormState } from "@/app/suppliers/[key]/actions";
import { AUTHOR_MAX, NOTE_MAX } from "@/lib/note-input";

// The browser remembers who writes notes (todo-FS-23, N2): there are no user accounts.
const AUTHOR_STORAGE = "fss.noteAuthor";

export function NoteForm({ supplierKey }: { supplierKey: string }) {
  const [state, action, pending] = useActionState<NoteFormState, FormData>(addNote, { error: null, saved: 0 });
  const [, startTransition] = useTransition();
  const body = useRef<HTMLTextAreaElement>(null);
  const author = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (author.current && !author.current.value) author.current.value = localStorage.getItem(AUTHOR_STORAGE) ?? "";
  }, []);
  useEffect(() => {
    if (state.saved && body.current) body.current.value = "";
  }, [state.saved]);

  // Submitted by hand so the form is not reset: on an error the text stays, the name always stays.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("author") ?? "").trim();
    if (name) localStorage.setItem(AUTHOR_STORAGE, name);
    else localStorage.removeItem(AUTHOR_STORAGE);
    startTransition(() => action(data));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5">
      <input type="hidden" name="supplierKey" value={supplierKey} />
      <textarea
        ref={body}
        name="body"
        required
        maxLength={NOTE_MAX}
        rows={3}
        placeholder="Что узнали: цена от 50 кг — 480 ₽, доставка по вторникам…"
        aria-label="Текст заметки"
        className="resize-y rounded-xl border border-line-2 bg-white px-3.5 py-2.5 text-sm text-ink"
      />
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={author}
          name="author"
          maxLength={AUTHOR_MAX}
          placeholder="Кто (необязательно)"
          aria-label="Кто пишет"
          autoComplete="name"
          className="h-10 min-w-0 flex-1 rounded-xl border border-line-2 bg-white px-3.5 text-sm text-ink"
        />
        <button type="submit" disabled={pending} className="h-10 rounded-xl bg-ink px-4 text-[13px] font-semibold text-white disabled:opacity-60">
          {pending ? "Сохраняем…" : "Добавить"}
        </button>
      </div>
      {state.error && (
        <p role="alert" className="text-[13px] text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}

export function DeleteNoteButton({ id }: { id: number }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.confirm("Удалить заметку?")) return;
    const data = new FormData(event.currentTarget);
    startTransition(async () => setError((await deleteNote(data)).error));
  }

  return (
    <form onSubmit={submit} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="text-[11px] text-muted hover:text-danger disabled:opacity-60">
        {pending ? "Удаляем…" : "Удалить"}
      </button>
      {error && (
        <span role="alert" className="ml-2 text-[11px] text-danger">
          {error}
        </span>
      )}
    </form>
  );
}
