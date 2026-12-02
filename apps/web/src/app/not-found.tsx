import Link from "next/link";

export default function NotFound() {
  return (
    <main className="px-4 pt-10 md:px-10">
      <h1 className="text-2xl font-semibold">Не найдено</h1>
      <p className="mt-2 text-muted">Такого поставщика нет — возможно, ссылка устарела.</p>
      <Link href="/" className="mt-5 inline-flex rounded-xl bg-ink px-5 py-3 font-semibold text-white no-underline">
        К поиску
      </Link>
    </main>
  );
}
