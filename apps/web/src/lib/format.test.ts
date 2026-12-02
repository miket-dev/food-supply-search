import { describe, expect, it } from "vitest";
import { formatAgo, formatPrice, plural } from "./format";
import { isStale } from "./freshness";

const NOW = new Date("2026-12-02T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

describe("format", () => {
  it("picks Russian plural forms", () => {
    const forms = ["день", "дня", "дней"] as const;
    expect([1, 2, 5, 11, 21, 22, 25, 111].map((n) => plural(n, forms))).toEqual(["день", "дня", "дней", "дней", "день", "дня", "дней", "дней"]);
  });

  it("formats prices with an optional unit", () => {
    expect(formatPrice(1490)).toBe("от 1 490 ₽");
    expect(formatPrice(7.5, { unit: "кг" })).toBe("от 7,50 ₽/кг");
    expect(formatPrice(100, { from: false })).toBe("100 ₽");
  });

  it("says how long ago", () => {
    expect(formatAgo(NOW, NOW)).toBe("сегодня");
    expect(formatAgo(daysAgo(3), NOW)).toBe("3 дня назад");
    expect(formatAgo(daysAgo(7), NOW)).toBe("неделю назад");
    expect(formatAgo(daysAgo(65), NOW)).toBe("2 мес. назад");
    expect(formatAgo(daysAgo(800), NOW)).toBe("2 года назад");
  });
});

describe("freshness", () => {
  it("is stale when gone from the catalog or edited over a year ago", () => {
    expect(isStale({ lastSeenAt: daysAgo(1), editedAt: null }, NOW)).toBe(false);
    expect(isStale({ lastSeenAt: daysAgo(31), editedAt: null }, NOW)).toBe(true);
    expect(isStale({ lastSeenAt: daysAgo(1), editedAt: daysAgo(400) }, NOW)).toBe(true);
    expect(isStale({ lastSeenAt: daysAgo(1), editedAt: daysAgo(300) }, NOW)).toBe(false);
  });
});
