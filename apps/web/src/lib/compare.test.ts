import { describe, expect, it } from "vitest";
import { buildCompareRows, commonUnit, differingRows } from "./compare";
import type { MarketplaceConditions, SupplierCard, SupplierOffer } from "./supplier";

const NOW = new Date();

function offer(over: Partial<SupplierOffer>): SupplierOffer {
  return {
    id: 1,
    source: "napolke",
    sourceUrl: "https://napolke.test/1",
    title: "Товар",
    category: null,
    categoryPath: null,
    ourCategory: null,
    ourCategoryId: null,
    description: null,
    priceFrom: null,
    priceText: null,
    priceUnit: null,
    currency: "RUB",
    minBatch: null,
    minOrder: null,
    delivery: null,
    regionCode: null,
    regionLabel: null,
    city: null,
    editedAt: null,
    fetchedAt: NOW,
    lastSeenAt: NOW,
    stale: false,
    matches: true,
    supplierName: null,
    supplierLegalName: null,
    supplierInn: null,
    supplierOgrn: null,
    supplierUrl: null,
    marketplaceSupplierId: null,
    productId: 1,
    regions: [],
    otherSuppliers: 0,
    ...over,
  };
}

function conditions(over: Partial<MarketplaceConditions>): MarketplaceConditions {
  return {
    id: 1,
    source: "napolke",
    region: "Москва",
    regionCode: "77",
    displayName: "Поставщик",
    minOrderCost: null,
    deliveryCost: null,
    nearestDeliveryDate: null,
    deliveryDays: null,
    unloading: null,
    paymentTypes: null,
    defermentDays: null,
    vat: null,
    rating: null,
    productsCount: null,
    sourceUrl: "https://napolke.test/s",
    fetchedAt: NOW,
    ...over,
  };
}

function card(key: string, over: Partial<SupplierCard>): SupplierCard {
  const merged = { key, name: key, inRegistry: false, company: null, inn: null, ogrn: null, legalName: null, offers: [], contacts: [], signals: [], conditions: [], market: [], ...over };
  return { ...merged, offerCount: over.offerCount ?? merged.offers.length, matchingCount: over.matchingCount ?? merged.offers.filter((o) => o.matches).length };
}

const row = (cards: SupplierCard[], id: string, regions: string[] = []) => buildCompareRows(cards, regions).find((r) => r.id === id)!;

describe("compare prices", () => {
  it("highlights the best price only when all priced suppliers share a unit", () => {
    const a = card("c1", { offers: [offer({ priceFrom: 590, priceUnit: "кг" })] });
    const b = card("c2", { offers: [offer({ priceFrom: 560, priceUnit: "кг" }), offer({ priceFrom: 10, priceUnit: "шт" })] });
    expect(commonUnit([a, b])).toBe("кг");
    const price = row([a, b], "price");
    expect(price.label).toBe("Цена за кг");
    expect(price.cells.map((c) => c.best)).toEqual([false, true]);
  });

  it("does not compare prices without a unit or with different units", () => {
    const noUnit = card("c1", { offers: [offer({ priceFrom: 100 })] });
    const perKg = card("c2", { offers: [offer({ priceFrom: 50, priceUnit: "кг" })] });
    const perPack = card("c3", { offers: [offer({ priceFrom: 40, priceUnit: "упак." })] });
    expect(commonUnit([noUnit, perKg])).toBeNull();
    expect(commonUnit([perKg, perPack])).toBeNull();
    const price = row([noUnit, perKg, perPack], "price");
    expect(price.cells.some((c) => c.best)).toBe(false);
    expect(price.cells[0].note).toContain("единица не указана");
    expect(price.cells[1].note).toContain("другая единица");
  });

  it("shows no data for suppliers without a price", () => {
    const price = row([card("c1", { offers: [offer({})] }), card("c2", {})], "price");
    expect(price.cells.map((c) => [c.empty, c.note])).toEqual([
      [true, "цена не указана"],
      [true, "нет предложений"],
    ]);
  });
});

describe("compare conditions", () => {
  it("prefers the searched region and marks the best numeric value", () => {
    const a = card("m1", { conditions: [conditions({ minOrderCost: 5000, regionCode: "77" }), conditions({ id: 2, minOrderCost: 1000, regionCode: "78" })] });
    const b = card("m2", { conditions: [conditions({ minOrderCost: 3000, deliveryCost: 0 })] });
    expect(row([a, b], "minOrderCost", ["77"]).cells.map((c) => [c.value, c.best])).toEqual([
      ["5 000 ₽", false],
      ["3 000 ₽", true],
    ]);
    expect(row([a, b], "minOrderCost").cells[0].value).toBe("1 000 ₽");
    expect(row([a, b], "deliveryCost").cells.map((c) => c.value)).toEqual(["нет данных", "бесплатно"]);
  });

  it("does not mark equal values as better", () => {
    const a = card("m1", { conditions: [conditions({ defermentDays: 14 })] });
    const b = card("m2", { conditions: [conditions({ defermentDays: 14 })] });
    expect(row([a, b], "deferment").cells.some((c) => c.best)).toBe(false);
  });

  it("does not mark values that look the same on screen", () => {
    const a = card("c1", { offers: [offer({ lastSeenAt: new Date(NOW.getTime() - 5000) })] });
    const b = card("c2", { offers: [offer({ lastSeenAt: NOW })] });
    const updated = row([a, b], "updated");
    expect(updated.cells.map((c) => c.value)).toEqual(["сегодня", "сегодня"]);
    expect(updated.cells.some((c) => c.best)).toBe(false);
  });

  it("keeps only rows that differ", () => {
    const a = card("c1", { offers: [offer({ minBatch: "10 кг" })] });
    const b = card("c2", { offers: [offer({ minBatch: "10 кг", priceFrom: 100 })] });
    const ids = differingRows(buildCompareRows([a, b])).map((r) => r.id);
    expect(ids).toContain("price");
    expect(ids).not.toContain("minBatch");
  });
});

describe("compare notes", () => {
  it("shows the newest note with its author, or that there are none", () => {
    const last = { id: 2, supplierKey: "c1", body: "Прислали КП", author: null, createdAt: new Date("2026-12-01T10:00:00Z") };
    const cells = buildCompareRows([card("c1", {}), card("c2", {})], [], new Map([["c1", { count: 3, last }]])).find((r) => r.id === "note")!.cells;
    expect(cells[0]).toMatchObject({ value: "Прислали КП", note: "без подписи · 01.12.2026 · всего 3", empty: false });
    expect(cells[1]).toMatchObject({ value: "нет заметок", empty: true });
  });
});
