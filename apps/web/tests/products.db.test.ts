import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseSearchParams } from "@/lib/search-params";
import { dbAvailable, prepareTestDb, refreshSearch, sql, truncateAll } from "./db";

// The product slice (todo-FS-22) and the supplier card's offer table (P7) on fss_test.
// The lists read the offer_search view: rebuilt from the current test data before each use.
const lib = async () => {
  await refreshSearch();
  return { ...(await import("@/lib/products")), ...(await import("@/lib/supplier")) };
};
// Cached lists call cacheLife(), which only works inside Next.js; outside it nothing is cached.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const NOW = new Date();

/**
 * A napolke product (page P) sold by two suppliers: S1 in Moscow and St Petersburg (different
 * prices), S2 in Moscow only; S1 also sells a second product. Two productcenter cards of one
 * supplier: a mozzarella and a kefir.
 */
async function seed() {
  await sql(`INSERT INTO import_runs (id, source, source_url, archive_name, data_date, schema_version, status)
             VALUES (1, 'test', 'https://example.test', 'test', '2026-11-10', '1', 'success')`);
  await sql(`INSERT INTO categories (id, slug, name, parent_id, sort) VALUES
             (10, 'cheese', 'Сыры', NULL, 1), (11, 'cheese-soft', 'Мягкие сыры', 10, 1),
             (20, 'dairy', 'Молочные продукты', NULL, 2)`);
  await sql(`INSERT INTO marketplace_suppliers (id, source, external_id, region_geo_id, region, display_name, min_order_cost,
               delivery_cost, nearest_delivery_date, source_url, fetched_at, import_run_id) VALUES
             (1, 'napolke', 'S1', 'msk', 'Москва', 'Сырная лавка', 5000, 0, '2026-12-05', 'https://napolke.test/s1', $1, 1),
             (2, 'napolke', 'S1', 'spb', 'Санкт-Петербург', 'Сырная лавка', 8000, 500, '2026-12-07', 'https://napolke.test/s1', $1, 1),
             (3, 'napolke', 'S2', 'msk', 'Москва', 'Молочный склад', 3000, 300, NULL, 'https://napolke.test/s2', $1, 1)`, [NOW]);
  const offer = `INSERT INTO offers (id, source, source_url, variant, external_id, title, category_path, category_id, price_from,
                   price_unit, supplier_name, supplier_inn, supplier_url, marketplace_supplier_id, region, city,
                   fetched_at, raw_path, import_run_id, first_seen_at, last_seen_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 'raw', 1, $17, $17)`;
  const rows: unknown[][] = [
    [101, "napolke", "https://napolke.test/p/mozz", "S1@spb", "P", "Сыр моцарелла 45% 125 г", "Продукты / Сыры", 11, 130, "шт", null, null, null, 2, null, null, NOW],
    [102, "napolke", "https://napolke.test/p/mozz", "S1@msk", "P", "Сыр моцарелла 45% 125 г", "Продукты / Сыры", 11, 120, "шт", null, null, null, 1, null, null, NOW],
    [103, "napolke", "https://napolke.test/p/mozz", "S2@msk", "P", "Сыр моцарелла 45% 125 г", "Продукты / Сыры", 11, 110, "шт", null, null, null, 3, null, null, NOW],
    [104, "napolke", "https://napolke.test/p/burrata", "S1@msk", "B", "Сыр буррата 200 г", "Продукты / Сыры", 11, 350, "шт", null, null, null, 1, null, null, NOW],
    [201, "productcenter", "https://pc.test/1", "", null, "Моцарелла для пиццы", "Продукты / Сыр", 11, 600, "кг", "Сыродел", "7701234567", "https://pc.test/s/syr", null, "Московская область", "Москва", NOW],
    [202, "productcenter", "https://pc.test/2", "", null, "Кефир 2,5%", "Продукты / Молочные", 20, null, null, "Сыродел", "7701234567", "https://pc.test/s/syr", null, "Московская область", "Москва", NOW],
  ];
  for (const r of rows) await sql(offer, r);
}

describe.skipIf(!dbAvailable)("product slice on fss_test", () => {
  beforeAll(() => prepareTestDb());
  beforeEach(async () => {
    await truncateAll();
    await seed();
  });

  it("lists one row per marketplace page with its suppliers and price range", async () => {
    const { searchProducts, productSummary } = await lib();
    const query = parseSearchParams({ cat: "cheese" });
    const rows = await searchProducts(query, 1, NOW);
    expect(rows.map((r) => [r.id, r.suppliers, r.minPrice, r.maxPrice])).toEqual([
      [101, 2, 110, 130],
      [104, 1, 350, 350],
      [201, 1, 600, 600],
    ]);
    expect(rows[0].regions.sort()).toEqual(["Москва", "Санкт-Петербург"]);
    const summary = await productSummary(query);
    expect(summary).toMatchObject({ products: 3, suppliers: 3, pricedProducts: 3 });
    expect(summary.unitPrices).toMatchObject({ unit: "шт", products: 2, min: 110, max: 350 });
  });

  it("sorts by price and by name; applies region and condition filters per offer", async () => {
    const { searchProducts } = await lib();
    const ids = async (params: Record<string, string>) => (await searchProducts(parseSearchParams(params), 1, NOW)).map((r) => r.id);
    expect(await ids({ cat: "cheese", sort: "price" })).toEqual([101, 104, 201]);
    expect(await ids({ cat: "cheese", sort: "name" })).toEqual([201, 104, 101]);
    expect(await ids({ region: "78" })).toEqual([101]);
    expect(await ids({ freedelivery: "1" })).toEqual([101, 104]);
    expect(await ids({ priced: "0", q: "кефир" })).toEqual([202]);
  });

  it("folds a product's offers into one row per supplier, cheapest first", async () => {
    const { loadProduct } = await lib();
    const card = await loadProduct(101, [], NOW);
    expect(card?.title).toBe("Сыр моцарелла 45% 125 г");
    expect(card?.category).toMatchObject({ slug: "cheese-soft", groupSlug: "cheese" });
    expect(card!.suppliers.map((s) => [s.name, s.minPrice, s.maxPrice, s.regions.length])).toEqual([
      ["Молочный склад", 110, 110, 1],
      ["Сырная лавка", 120, 130, 2],
    ]);
    const s1 = card!.suppliers[1];
    expect(s1).toMatchObject({ minOrderCost: 5000, deliveryCost: 0, conditionsVary: true });
  });

  it("takes conditions of the chosen region and puts suppliers outside it last", async () => {
    const { loadProduct } = await lib();
    const card = await loadProduct(101, ["78"], NOW);
    expect(card!.suppliers.map((s) => [s.name, s.inRegion, s.minPrice, s.minOrderCost])).toEqual([
      ["Сырная лавка", true, 130, 8000],
      ["Молочный склад", false, 110, 3000],
    ]);
  });

  it("resolves any offer of a page to the canonical id; unknown ids give null", async () => {
    const { resolveProduct, loadProduct } = await lib();
    expect(await resolveProduct(103)).toEqual({ sourceUrl: "https://napolke.test/p/mozz", canonicalId: 101 });
    expect(await resolveProduct(999)).toBeNull();
    expect(await loadProduct(999, [], NOW)).toBeNull();
  });

  it("finds similar products in the category, not the product itself, other suppliers first", async () => {
    const { loadProduct } = await lib();
    const card = await loadProduct(101, [], NOW);
    expect(card!.similar.map((p) => [p.id, p.sameSupplier])).toEqual([
      [201, false],
      [104, true],
    ]);
  });

  it("counts products and suppliers per category, groups including subgroups", async () => {
    const { categoryStats } = await lib();
    const stats = await categoryStats();
    expect(stats.get(11)).toEqual({ products: 3, suppliers: 3, pricedProducts: 3 });
    expect(stats.get(10)).toEqual({ products: 3, suppliers: 3, pricedProducts: 3 });
    expect(stats.get(20)).toEqual({ products: 1, suppliers: 1, pricedProducts: 0 });
  });

  it("supplier card: one row per product with its regions, pages and a category filter (P7)", async () => {
    const { loadSupplierOffers, loadOfferCategories, loadSupplier } = await lib();
    const context = { q: "", category: null };
    const page = await loadSupplierOffers("m1", context, 1, null, NOW);
    expect(page?.total).toBe(2);
    const mozz = page!.offers.find((o) => o.productId === 101)!;
    expect(mozz).toMatchObject({ priceFrom: 120, otherSuppliers: 1, regions: ["Москва", "Санкт-Петербург"] });
    expect((await loadSupplierOffers("m1", context, 2, null, NOW))?.offers).toEqual([]);
    expect((await loadSupplierOffers("i7701234567", context, 1, 20, NOW))?.offers.map((o) => o.title)).toEqual(["Кефир 2,5%"]);
    expect(await loadOfferCategories("i7701234567")).toEqual([
      { id: 20, name: "Молочные продукты", products: 1 },
      { id: 11, name: "Сыры · Мягкие сыры", products: 1 },
    ]);
    const card = await loadSupplier("m1", { q: "моцарелла", category: null }, NOW);
    expect(card).toMatchObject({ offerCount: 2, matchingCount: 1 });
  });
});
