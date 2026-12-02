import { describe, expect, it } from "vitest";
import { groupProductSuppliers, priceRange, regionsPreview, similarityWords, type ProductOfferRow } from "./product-results";

const NOW = new Date("2026-12-02T12:00:00Z");

function row(over: Partial<ProductOfferRow>): ProductOfferRow {
  return {
    id: 1,
    supplierKey: "m1",
    supplierName: "Поставщик",
    inRegistry: false,
    inn: null,
    supplierType: null,
    entityType: null,
    isActive: null,
    place: null,
    priceFrom: null,
    priceUnit: "шт",
    currency: "RUB",
    minBatch: null,
    regionLabel: "Москва",
    city: null,
    minOrderCost: null,
    deliveryCost: null,
    nearestDeliveryDate: null,
    deliveryDays: null,
    lastSeenAt: NOW,
    editedAt: null,
    ...over,
  };
}

describe("groupProductSuppliers", () => {
  it("puts suppliers without a price last and marks stale ones", () => {
    const rows = [
      row({ supplierKey: "a", supplierName: "Без цены" }),
      row({ supplierKey: "b", supplierName: "Старый", priceFrom: 50, lastSeenAt: new Date("2026-09-01T00:00:00Z") }),
      row({ supplierKey: "c", supplierName: "Дорогой", priceFrom: 90 }),
    ];
    const out = groupProductSuppliers(rows, [], NOW);
    expect(out.map((s) => [s.name, s.stale])).toEqual([
      ["Старый", true],
      ["Дорогой", false],
      ["Без цены", false],
    ]);
  });

  it("counts a supplier with no offer in the chosen region as outside it, conditions over all regions", () => {
    const out = groupProductSuppliers([row({ regionLabel: "Москва", minOrderCost: 5000, priceFrom: 10 })], ["78"], NOW);
    expect(out[0]).toMatchObject({ inRegion: false, minOrderCost: 5000, conditionsVary: false });
  });
});

describe("product list helpers", () => {
  it("keeps words of three or more letters for similarity, no numbers", () => {
    expect(similarityWords("Сыр Моцарелла 45% 125 г, сыр")).toBe("сыр моцарелла");
    expect(similarityWords("125 г")).toBe("");
  });

  it("previews regions alphabetically with the rest counted", () => {
    expect(regionsPreview(["Самарская область", "Москва", "Алтайский край", "Омская область"])).toEqual({
      names: ["Алтайский край", "Москва", "Омская область"],
      more: 1,
    });
  });

  it("formats a price or a range with its unit", () => {
    expect(priceRange(110, 130, "шт", null)).toBe("110 – 130 ₽/шт");
    expect(priceRange(110, 110, "шт", null)).toBe("110 ₽/шт");
    expect(priceRange(null, null, "шт", null)).toBeNull();
  });
});
