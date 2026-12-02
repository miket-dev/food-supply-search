"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="px-4 pt-10 md:px-10">
      <h1 className="text-2xl font-semibold">Не удалось загрузить данные</h1>
      <p className="mt-2 max-w-[560px] text-muted">
        Возможно, база данных не запущена (npm run db:up) или временно недоступна. Попробуйте ещё раз.
      </p>
      <button type="button" onClick={reset} className="mt-5 rounded-xl bg-ink px-5 py-3 font-semibold text-white">
        Повторить
      </button>
    </main>
  );
}
