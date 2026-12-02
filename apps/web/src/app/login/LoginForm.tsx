"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, { error: null });
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <label className="flex flex-col gap-2 text-xs text-muted">
        Пароль
        <input
          name="password"
          type="password"
          required
          autoFocus
          autoComplete="current-password"
          className="h-14 rounded-2xl border border-line-2 bg-white px-4 text-base text-ink"
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="h-14 rounded-2xl bg-ink text-[15px] font-semibold text-white disabled:opacity-60">
        {pending ? "Проверяем…" : "Войти"}
      </button>
    </form>
  );
}
