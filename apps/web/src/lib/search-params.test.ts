import { describe, expect, it } from "vitest";
import { contextParams, MAX_QUERY_LENGTH, parseSearchParams, searchHref } from "./search-params";

describe("parseSearchParams", () => {
  it("defaults: everything, only suppliers with a price", () => {
    expect(parseSearchParams({})).toEqual({
      q: "",
      category: null,
      regions: [],
      supplierType: null,
      entity: null,
      pricedOnly: true,
      activeOnly: false,
      maxMinOrder: null,
      freeDelivery: false,
      page: 1,
      selected: null,
      view: "list",
      point: null,
      sort: "suppliers",
    });
  });

  it("turns 'only with price' off with priced=0; the last value wins (hidden field + checkbox)", () => {
    expect(parseSearchParams({ priced: "0" }).pricedOnly).toBe(false);
    expect(parseSearchParams({ priced: ["0", "1"] }).pricedOnly).toBe(true);
    expect(parseSearchParams({ priced: ["0"] }).pricedOnly).toBe(false);
  });

  it("drops unknown and malformed values", () => {
    const q = parseSearchParams({
      q: `  ${"а".repeat(300)}  `,
      cat: "Nope!",
      region: "77,99,50,77,'; drop",
      type: "retail",
      entity: "x",
      minorder: "-5",
      page: "abc",
      sel: "c1;drop",
      view: "globe",
      pt: "0",
    });
    expect(q.q).toHaveLength(MAX_QUERY_LENGTH);
    expect(q.category).toBeNull();
    expect(q.regions).toEqual(["77", "50"]);
    expect(q.supplierType).toBeNull();
    expect(q.entity).toBeNull();
    expect(q.maxMinOrder).toBeNull();
    expect(q.page).toBe(1);
    expect(q.selected).toBeNull();
    expect(q.view).toBe("list");
    expect(q.point).toBeNull();
  });

  it("round-trips through searchHref", () => {
    const query = parseSearchParams({ q: "сыр", cat: "dairy", region: "77,50", type: "producer", entity: "ul", priced: "0", active: "1", minorder: "5000", freedelivery: "1", page: "2", sel: "c1", view: "map", pt: "12" });
    const href = searchHref(query);
    const back = parseSearchParams(Object.fromEntries(new URLSearchParams(href.slice(2))));
    expect(back).toEqual(query);
    expect(searchHref(parseSearchParams({}))).toBe("/");
  });

  it("builds product and category page URLs (todo-FS-22)", () => {
    const query = parseSearchParams({ q: "сыр", cat: "dairy", sort: "price" });
    expect(searchHref(query, {}, { path: "/products" })).toBe("/products?q=%D1%81%D1%8B%D1%80&cat=dairy&sort=price");
    expect(searchHref(query, { q: "" }, { path: "/categories/dairy", fixedCategory: true })).toBe("/categories/dairy?sort=price");
    expect(parseSearchParams({ sort: "bogus" }).sort).toBe("suppliers");
    expect(parseSearchParams({ sort: "name" }).sort).toBe("name");
  });

  it("carries only the product and region context", () => {
    expect(contextParams(parseSearchParams({ q: "сыр", region: "77", page: "3" })).toString()).toBe("q=%D1%81%D1%8B%D1%80&region=77");
  });
});
