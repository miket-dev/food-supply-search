import { describe, expect, it } from "vitest";
import { mailtoHref, safeHttpUrl, telHref } from "./safe-url";

describe("safeHttpUrl", () => {
  it("accepts http(s) URLs and bare domains", () => {
    expect(safeHttpUrl("https://productcenter.ru/p/1")).toBe("https://productcenter.ru/p/1");
    expect(safeHttpUrl("www.zavod-kaskad.ru")).toBe("https://www.zavod-kaskad.ru/");
    expect(safeHttpUrl("ice-bit.ru/catalog?x=1")).toBe("https://ice-bit.ru/catalog?x=1");
    expect(safeHttpUrl("сыр-завод.рф")).toMatch(/^https:\/\/xn--[a-z0-9-]+\.xn--p1ai\/$/);
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:x",
    "//evil.example",
    "/relative/path",
    "not a url",
    "https://user:pass@example.ru",
    "ftp://example.ru",
    "",
    null,
  ])("rejects %j", (value) => {
    expect(safeHttpUrl(value)).toBeNull();
  });
});

describe("tel and mailto links", () => {
  it("builds tel: from phones as shown", () => {
    expect(telHref("+7 (968) 597-4455")).toBe("tel:+79685974455");
    expect(telHref("8-4656-2-60-41")).toBe("tel:8465626041");
    expect(telHref("доб. 12")).toBeNull();
  });

  it("builds mailto: only for plausible addresses", () => {
    expect(mailtoHref("trade_2024@mail.ru")).toBe("mailto:trade_2024@mail.ru");
    expect(mailtoHref("a@b")).toBeNull();
    expect(mailtoHref('x@y.ru"><script>')).toBeNull();
  });
});
