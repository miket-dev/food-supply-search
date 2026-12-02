// Shared-password access to the whole app (todo-FS-6, D2). The session cookie holds an expiry and
// an HMAC over it, keyed by APP_SESSION_SECRET and the password itself, so changing either one
// signs everybody out. No user accounts: FS-16 is reconsidered in the light of this decision.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "fss_session";
export const SESSION_DAYS = 30;
export const MIN_SECRET_LENGTH = 32;

export type AuthConfig = { password: string; secret: string };

/** The access settings from the environment, or why they are unusable. */
export function authConfig(env: Record<string, string | undefined> = process.env): AuthConfig | { error: string } {
  const password = env.APP_ACCESS_PASSWORD ?? "";
  const secret = env.APP_SESSION_SECRET ?? "";
  if (!password) return { error: "APP_ACCESS_PASSWORD is not set" };
  if (secret.length < MIN_SECRET_LENGTH) return { error: `APP_SESSION_SECRET must be at least ${MIN_SECRET_LENGTH} characters` };
  return { password, secret };
}

function sign(expires: string, config: AuthConfig): string {
  return createHmac("sha256", `${config.secret}\u0000${config.password}`).update(expires).digest("base64url");
}

export function createSessionToken(config: AuthConfig, now: Date = new Date()): { token: string; expires: Date } {
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const stamp = String(expires.getTime());
  return { token: `${stamp}.${sign(stamp, config)}`, expires };
}

function safeEqual(a: string, b: string): boolean {
  // Hash both sides so lengths match and the comparison time does not depend on the content.
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function verifySessionToken(token: string | undefined, config: AuthConfig, now: Date = new Date()): boolean {
  if (!token) return false;
  const [stamp, signature, extra] = token.split(".");
  if (!stamp || !signature || extra !== undefined || !/^\d{1,15}$/.test(stamp)) return false;
  if (Number(stamp) <= now.getTime()) return false;
  return safeEqual(signature, sign(stamp, config));
}

export function checkPassword(candidate: string, config: AuthConfig): boolean {
  return safeEqual(candidate, config.password);
}

/** Where to go after login: only a path on this site (no "//host", no scheme). */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.startsWith("/login")) return "/";
  return next;
}
