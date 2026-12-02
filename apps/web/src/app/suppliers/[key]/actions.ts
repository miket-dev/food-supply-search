"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { authConfig, SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { parseNoteInput } from "@/lib/note-input";
import { insertNote, removeNote } from "@/lib/notes";
import { parseId } from "@/lib/supplier-key";

// Notes are the only writes from the web app (todo-FS-23). proxy.ts already guards the page these
// actions are posted to; each action checks the session again rather than relying on it alone.

export type NoteFormState = { error: string | null; saved: number };

async function signedIn(): Promise<boolean> {
  const config = authConfig();
  if ("error" in config) return false;
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value, config);
}

const SIGNED_OUT = "Сессия истекла — войдите заново";

export async function addNote(prev: NoteFormState, formData: FormData): Promise<NoteFormState> {
  if (!(await signedIn())) return { ...prev, error: SIGNED_OUT };
  const input = parseNoteInput({
    supplierKey: formData.get("supplierKey"),
    body: formData.get("body"),
    author: formData.get("author"),
  });
  if (!input.ok) return { ...prev, error: input.error };
  await insertNote(input.note);
  refresh();
  return { error: null, saved: prev.saved + 1 };
}

export async function deleteNote(formData: FormData): Promise<{ error: string | null }> {
  if (!(await signedIn())) return { error: SIGNED_OUT };
  const raw = formData.get("id");
  const id = typeof raw === "string" ? parseId(raw) : null;
  if (id === null) return { error: "Неизвестная заметка" };
  await removeNote(id);
  refresh();
  return { error: null };
}
