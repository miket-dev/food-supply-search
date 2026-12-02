"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authConfig, checkPassword, createSessionToken, safeNextPath, SESSION_COOKIE } from "@/lib/auth";

export type LoginState = { error: string | null };

const FAILED_LOGIN_DELAY_MS = 1000;

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const config = authConfig();
  if ("error" in config) return { error: "Доступ не настроен: задайте пароль в .env (см. .env.example)." };

  const password = formData.get("password");
  if (typeof password !== "string" || !checkPassword(password, config)) {
    // Slows down guessing; the shared password is the only thing protecting the data.
    await new Promise((resolve) => setTimeout(resolve, FAILED_LOGIN_DELAY_MS));
    return { error: "Неверный пароль" };
  }

  const { token, expires } = createSessionToken(config);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
  const next = formData.get("next");
  redirect(safeNextPath(typeof next === "string" ? next : null));
}
