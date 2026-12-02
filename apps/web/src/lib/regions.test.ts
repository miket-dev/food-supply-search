import { describe, expect, it } from "vitest";
import { REGIONS, regionCodeFromName, regionName } from "./regions";

describe("regionCodeFromName", () => {
  it.each([
    // SME registry spellings
    ["Московская обл.", "50"],
    ["МОСКОВСКАЯ ОБЛАСТЬ", "50"],
    ["г. Москва", "77"],
    ["МОСКВА Г", "77"],
    ["респ. Крым", "91"],
    ["Респ Башкортостан", "02"],
    ["САХА /ЯКУТИЯ/ РЕСПУБЛИКА", "14"],
    ["Кемеровская область - Кузбасс обл.", "42"],
    ["Ханты-Мансийский Автономный округ - Югра а.окр.", "86"],
    ["Еврейская а.обл.", "79"],
    ["Ямало-Ненецкий а.окр.", "89"],
    ["Ненецкий АО", "83"],
    ["Чувашская Республика - Чувашия", "21"],
    ["г. Санкт-Петербург", "78"],
    ["респ. Северная Осетия - Алания", "15"],
    // productcenter spellings
    ["Московская область", "50"],
    ["Крым респ.", "91"],
    ["Карачаево-Черкесия респ.", "09"],
    ["Саха (Якутия)", "14"],
    ["Северная Осетия-Алания", "15"],
    ["Чувашская респ.", "21"],
    // napolke
    ["Москва", "77"],
    ["Республика Татарстан", "16"],
  ])("%s → %s", (name, code) => {
    expect(regionCodeFromName(name)).toBe(code);
  });

  it("tells Altai Republic from Altai Krai", () => {
    expect(regionCodeFromName("респ. Алтай")).toBe("04");
    expect(regionCodeFromName("Алтайский край")).toBe("22");
  });

  it("uses the city for federal cities filed under the surrounding region", () => {
    expect(regionCodeFromName("Московская область", "Москва")).toBe("77");
    expect(regionCodeFromName("Ленинградская область", "Санкт-Петербург")).toBe("78");
    expect(regionCodeFromName("Московская область", "Подольск")).toBe("50");
  });

  it("returns null for unknown or empty names", () => {
    expect(regionCodeFromName("г. Байконур")).toBeNull();
    expect(regionCodeFromName(null)).toBeNull();
    expect(regionCodeFromName("")).toBeNull();
  });

  it("maps every canonical name to its own code", () => {
    for (const r of REGIONS) expect(regionCodeFromName(r.name)).toBe(r.code);
  });

  it("names regions by code", () => {
    expect(regionName("50")).toBe("Московская область");
    expect(regionName("00")).toBeNull();
  });
});
