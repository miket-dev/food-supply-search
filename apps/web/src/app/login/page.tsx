import type { Metadata } from "next";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/auth";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Вход · Поиск поставщиков" };

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const next = (await searchParams).next;
  return <LoginForm next={safeNextPath(typeof next === "string" ? next : null)} />;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-[400px]">
        <div className="mb-10 flex items-center gap-3">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] bg-ink">
            <span className="h-3 w-3 rounded-full bg-accent" />
          </span>
          <span className="text-[15px] font-semibold">Поиск поставщиков</span>
        </div>
        <h1 className="text-[40px] leading-tight font-semibold tracking-tight">Вход</h1>
        <p className="mt-3 mb-8 text-[15px] text-muted">Введите общий пароль команды закупок.</p>
        <Suspense fallback={<div className="h-[188px]" />}>
          <Form searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
