import { describe, expect, it } from "vitest";
import { MAX_SCORE, rankingReasons, rankingScore, rankSuppliers, scoreBreakdown, type RankingInput } from "./ranking";
import { buildSearchPage, MIN_FOR_MEDIAN, priceCell, priceInputFromOffers, unitMedian, type SupplierHit } from "./search-results";

const base: RankingInput = {
  hasContacts: false,
  hasConditions: false,
  hasFreshOffer: false,
  inRegistry: false,
  isActive: null,
  matchingOffers: 1,
  name: "А",
};

describe("ranking", () => {
  it("adds transparent points", () => {
    expect(rankingScore(base)).toBe(0);
    expect(rankingScore({ ...base, hasContacts: true, hasConditions: true, hasFreshOffer: true, inRegistry: true, isActive: true })).toBe(6);
    expect(rankingScore({ ...base, inRegistry: true, isActive: false })).toBe(-1);
    expect(rankingReasons({ ...base, isActive: false }).map((r) => r.id)).toEqual(["inactive"]);
  });

  it("orders by score, then matching offers, then name", () => {
    const ranked = rankSuppliers([
      { ...base, name: "В", matchingOffers: 5 },
      { ...base, name: "Б", hasContacts: true },
      { ...base, name: "А", matchingOffers: 5 },
    ]);
    expect(ranked.map((r) => r.name)).toEqual(["Б", "А", "В"]);
  });
});

function hit(over: Partial<SupplierHit>): SupplierHit {
  return {
    key: "c1",
    name: "А",
    inRegistry: true,
    inn: null,
    entityType: "UL",
    supplierType: "wholesale",
    isActive: true,
    city: null,
    regionCode: null,
    matchingOffers: 1,
    pricedOffers: 0,
    bestPrice: null,
    maxPrice: null,
    unitPrices: [],
    sources: ["productcenter"],
    lastSeenAt: new Date(),
    lastEditedAt: null,
    hasFreshOffer: true,
    hasContacts: false,
    hasConditions: false,
    minOrderCost: null,
    freeDelivery: null,
    points: [],
    ...over,
  };
}

describe("search page", () => {
  it("does not push suppliers without a price down", () => {
    const priced = hit({ key: "c1", name: "Б", pricedOffers: 1, bestPrice: { price: 100, unit: null, currency: "RUB", source: "productcenter", title: "Сыр" }, maxPrice: 100 });
    const unpriced = hit({ key: "c2", name: "А" });
    expect(buildSearchPage([priced, unpriced], 1).rows.map((r) => r.key)).toEqual(["c2", "c1"]);
  });

  it("counts, pages and lists sources", () => {
    const hits = Array.from({ length: 120 }, (_, i) => hit({ key: `c${i + 1}`, name: `Поставщик ${i}`, sources: i % 2 ? ["napolke"] : ["productcenter", "napolke"] }));
    const page = buildSearchPage(hits, 3);
    expect(page).toMatchObject({ page: 3, pageCount: 3 });
    expect(page.rows).toHaveLength(20);
    expect(page.summary.sources).toEqual([
      { source: "napolke", suppliers: 120 },
      { source: "productcenter", suppliers: 60 },
    ]);
    expect(buildSearchPage(hits, 99).page).toBe(3);
  });

  it("computes the median only within one stated unit", () => {
    const perKg = [100, 200, 300].map((price) => hit({ unitPrices: [{ unit: "кг", price }] }));
    expect(unitMedian(perKg)).toEqual({ unit: "кг", value: 200, suppliers: 3 });
    expect(unitMedian(perKg.slice(0, MIN_FOR_MEDIAN - 1))).toBeNull();
    expect(unitMedian([...perKg.slice(0, 2), hit({ unitPrices: [{ unit: "шт", price: 5 }] })])).toBeNull();
  });
});

describe("priceCell", () => {
  const best = { price: 105, unit: null, currency: "RUB", source: "productcenter", title: "Сыр моцарелла 45%" };

  it("names the product when there is one price", () => {
    expect(priceCell({ bestPrice: best, maxPrice: 105, pricedOffers: 1 })).toMatchObject({ text: "от 105 ₽", product: "Сыр моцарелла 45%", has: true });
    expect(priceCell({ bestPrice: best, maxPrice: 105, pricedOffers: 1 }).note).toContain("ед. не указана");
  });

  it("shows the range and the cheapest product when there are several", () => {
    const cell = priceCell({ bestPrice: best, maxPrice: 2400, pricedOffers: 5 });
    expect(cell.text).toBe("105 – 2 400 ₽");
    expect(cell.product).toBe("дешевле всего: Сыр моцарелла 45%");
    expect(cell.note).toMatch(/^5 товаров с ценой/);
  });

  it("says when there is no price", () => {
    expect(priceCell({ bestPrice: null, maxPrice: null, pricedOffers: 0 })).toMatchObject({ text: "цена не указана", has: false });
  });

  it("builds the same cell from a card's offers", () => {
    const offers = [
      { priceFrom: 300, priceUnit: null, currency: "RUB", source: "productcenter", title: "Б" },
      { priceFrom: null, priceUnit: null, currency: null, source: "productcenter", title: "В" },
      { priceFrom: 105, priceUnit: null, currency: "RUB", source: "productcenter", title: "А" },
    ];
    expect(priceCell(priceInputFromOffers(offers))).toMatchObject({ text: "105 – 300 ₽", product: "дешевле всего: А" });
  });
});

describe("score display", () => {
  it("has a maximum of six and explains each point", () => {
    expect(MAX_SCORE).toBe(6);
    expect(rankingScore({ ...base, hasContacts: true, hasConditions: true, hasFreshOffer: true, inRegistry: true, isActive: true })).toBe(MAX_SCORE);
    expect(scoreBreakdown(rankingReasons({ ...base, hasContacts: true, inRegistry: true, isActive: false }))).toBe(
      "+2 есть контакты · +1 в реестре МСП · −2 нулевые доходы",
    );
    expect(scoreBreakdown([])).toBe("нет признаков, дающих баллы");
  });
});
