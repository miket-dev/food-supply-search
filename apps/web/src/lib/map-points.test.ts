import { describe, expect, it } from "vitest";
import { groupByPoint } from "./map-points";
import type { SupplierHit, SupplierPoint } from "./search-results";

const moscow: SupplierPoint = { placeId: 1, lat: 55.75, lng: 37.62, name: "Москва", precision: "city", priceRegion: false };
const novosibirsk: SupplierPoint = { placeId: 2, lat: 55.03, lng: 82.92, name: "Новосибирск", precision: "city", priceRegion: false };
const spb: SupplierPoint = { placeId: 3, lat: 59.94, lng: 30.31, name: "Санкт-Петербург", precision: "city", priceRegion: true };

function hit(key: string, over: Partial<SupplierHit> = {}): SupplierHit {
  return {
    key,
    name: key,
    inRegistry: false,
    inn: null,
    entityType: null,
    supplierType: null,
    isActive: null,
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

const price = (value: number) => ({ price: value, unit: null, currency: "RUB", source: "productcenter", title: `товар за ${value}` });

describe("groupByPoint", () => {
  it("puts suppliers of one city into one point, biggest point first", () => {
    const { points, withoutPoint } = groupByPoint([
      hit("o1", { points: [novosibirsk] }),
      hit("o2", { points: [moscow] }),
      hit("o3", { points: [moscow] }),
    ]);
    expect(points.map((p) => [p.name, p.suppliers.length])).toEqual([
      ["Москва", 2],
      ["Новосибирск", 1],
    ]);
    expect(withoutPoint).toBe(0);
  });

  it("keeps the ranking order inside a point", () => {
    const { points } = groupByPoint([
      hit("o1", { name: "Без контактов", points: [moscow] }),
      hit("o2", { name: "С контактами", hasContacts: true, points: [moscow] }),
    ]);
    expect(points[0].suppliers.map((s) => s.hit.name)).toEqual(["С контактами", "Без контактов"]);
    expect(points[0].suppliers[0].hit.reasons.map((r) => r.id)).toContain("contacts");
  });

  it("takes the cheapest price of the point", () => {
    const { points } = groupByPoint([
      hit("o1", { points: [moscow], bestPrice: price(300) }),
      hit("o2", { points: [moscow], bestPrice: price(120) }),
      hit("o3", { points: [moscow] }),
    ]);
    expect(points[0].minPrice?.price).toBe(120);
  });

  it("marks approximate points and price regions", () => {
    const { points } = groupByPoint([
      hit("c1", { points: [{ ...novosibirsk, precision: "region" }] }),
      hit("c2", { points: [novosibirsk] }),
      hit("m1", { points: [spb] }),
    ]);
    const nsk = points.find((p) => p.name === "Новосибирск")!;
    expect(nsk.suppliers.map((s) => [s.hit.key, s.approximate])).toEqual([
      ["c1", true],
      ["c2", false],
    ]);
    expect(points.find((p) => p.name === "Санкт-Петербург")!.suppliers[0].priceRegion).toBe(true);
  });

  it("shows a supplier with price lists in two regions in both, once per place", () => {
    const { points } = groupByPoint([hit("m1", { points: [{ ...moscow, priceRegion: true }, spb, { ...spb, precision: "region" }] })]);
    expect(points.map((p) => [p.name, p.suppliers.length])).toEqual([
      ["Москва", 1],
      ["Санкт-Петербург", 1],
    ]);
    // One of the two Saint Petersburg rows is city-precise, so the entry is not approximate.
    expect(points.find((p) => p.placeId === 3)!.suppliers[0].approximate).toBe(false);
  });

  it("counts suppliers without coordinates", () => {
    expect(groupByPoint([hit("o1"), hit("o2", { points: [moscow] })]).withoutPoint).toBe(1);
  });
});
