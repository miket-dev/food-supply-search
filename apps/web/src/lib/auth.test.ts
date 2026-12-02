import { describe, expect, it } from "vitest";
import { authConfig, checkPassword, createSessionToken, safeNextPath, verifySessionToken } from "./auth";

const config = { password: "секрет-команды", secret: "x".repeat(32) };
const NOW = new Date("2026-12-02T10:00:00Z");

describe("session tokens", () => {
  it("accepts its own token until it expires", () => {
    const { token, expires } = createSessionToken(config, NOW);
    expect(verifySessionToken(token, config, NOW)).toBe(true);
    expect(verifySessionToken(token, config, new Date(expires.getTime() + 1))).toBe(false);
  });

  it("rejects tampered tokens and tokens signed for another password or secret", () => {
    const { token } = createSessionToken(config, NOW);
    const [stamp, sig] = token.split(".");
    expect(verifySessionToken(`${Number(stamp) + 1}.${sig}`, config, NOW)).toBe(false);
    expect(verifySessionToken(`${token}.x`, config, NOW)).toBe(false);
    expect(verifySessionToken(undefined, config, NOW)).toBe(false);
    expect(verifySessionToken(token, { ...config, password: "другой" }, NOW)).toBe(false);
    expect(verifySessionToken(token, { ...config, secret: "y".repeat(32) }, NOW)).toBe(false);
  });

  it("checks the password exactly", () => {
    expect(checkPassword("секрет-команды", config)).toBe(true);
    expect(checkPassword("секрет-команды ", config)).toBe(false);
  });
});

describe("authConfig", () => {
  it("requires a password and a long enough secret", () => {
    expect(authConfig({})).toHaveProperty("error");
    expect(authConfig({ APP_ACCESS_PASSWORD: "p", APP_SESSION_SECRET: "short" })).toHaveProperty("error");
    expect(authConfig({ APP_ACCESS_PASSWORD: "p", APP_SESSION_SECRET: "s".repeat(32) })).toEqual({ password: "p", secret: "s".repeat(32) });
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/suppliers/c1?q=сыр", "/suppliers/c1?q=сыр"],
    ["/?cat=dairy", "/?cat=dairy"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["https://evil.example", "/"],
    ["/login", "/"],
    [null, "/"],
  ])("%j → %j", (next, expected) => {
    expect(safeNextPath(next)).toBe(expected);
  });
});
