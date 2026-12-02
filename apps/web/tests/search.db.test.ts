import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCompareRows } from "@/lib/compare";
import { parseSearchParams } from "@/lib/search-params";
import { buildSearchPage } from "@/lib/search-results";
import { dbAvailable, prepareTestDb, refreshSearch, sql, truncateAll } from "./db";

// Imported lazily: db() must see DATABASE_URL pointed at the test database first.
// The lists read the offer_search view: rebuilt from the current test data before each use.
const lib = async () => {
  await refreshSearch();
  return { ...(await import("@/lib/search")), ...(await import("@/lib/supplier")) };
};
// Cached lists call cacheLife(), which only works inside Next.js; outside it nothing is cached.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const NOW = new Date();
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

/** A small marketplace world: registry companies, offers with and without ИНН, a napolke supplier. */
async function seed() {
  await sql(`INSERT INTO import_runs (id, source, source_url, archive_name, data_date, schema_version, status)
             VALUES (1, 'test', 'https://example.test', 'test', '2026-11-10', '1', 'success')`);
  await sql(`INSERT INTO companies (id, inn, entity_type, name_full, name_short, region_code, region, city, okved_main,
               okved_match, supplier_type, is_active, msp_category, employees, first_seen_at, last_seen_at, last_import_run_id)
             VALUES
             (1, '5036000001', 'UL', 'ООО "МОЛОЧНЫЙ ДВОР"', 'ООО "МД"', '50', 'Московская обл.', 'г. Подольск', '46.33', 'main', 'wholesale', true, 2, 12, '2026-01-10', '2026-11-10', 1),
             (2, '770100000002', 'IP', 'ИП Иванов Иван Иванович', NULL, '77', 'г. Москва', NULL, '10.71', 'main', 'producer', NULL, 1, NULL, '2026-01-10', '2026-11-10', 1)`);
  await sql(`INSERT INTO marketplace_suppliers (id, source, external_id, region_geo_id, region, display_name, min_order_cost,
               delivery_cost, payment_types, source_url, fetched_at, import_run_id)
             VALUES (1, 'napolke', 'S1', '213', 'Москва', 'Сырная лавка', 5000, 0, 'безнал', 'https://napolke.test/s1', $1, 1)`, [NOW]);
  const offer = `INSERT INTO offers (id, source, source_url, title, category, category_path, price_from, price_unit,
                   supplier_name, supplier_inn, supplier_url, company_id, marketplace_supplier_id, region, city, edited_at,
                   description, fetched_at, raw_path, import_run_id, first_seen_at, last_seen_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 'raw', 1, $18, $19)`;
  const rows: unknown[][] = [
    [1, "productcenter", "https://pc.test/1", "Сыр моцарелла 45%", "Молочные продукты", "Продукты / Молочные продукты / Сыр", 590, null, "Молочный двор", "5036000001", "https://pc.test/s/md", 1, null, "Московская область", "Подольск", null, "Есть ХАССП.", NOW, NOW],
    [2, "productcenter", "https://pc.test/2", "Сыр сулугуни", "Молочные продукты", null, null, null, "Молочный двор", "5036000001", "https://pc.test/s/md", 1, null, "Московская область", "Подольск", null, null, NOW, NOW],
    [3, "productcenter", "https://pc.test/3", "Моцарелла для пиццы", "Молочные продукты", null, 600, null, "Сыродел", "7701234567", "https://pc.test/s/syr", null, null, "Московская область", "Москва", null, null, NOW, NOW],
    [4, "productcenter", "https://pc.test/4", "Молоко 3,2%", "Молочные продукты", null, null, null, "Ферма", null, "https://pc.test/s/farm", null, null, "Новосибирская область", "Новосибирск", null, null, NOW, NOW],
    [5, "productcenter", "https://pc.test/5", "Кефир", "Молочные продукты", null, null, null, "Ферма", null, "https://pc.test/s/farm", null, null, "Новосибирская область", "Новосибирск", "2015-03-01", null, NOW, NOW],
    [6, "napolke", "https://napolke.test/p6", "Сыр моцарелла мини", "Молочные продукты, яйца", null, 120, "шт", null, null, null, null, 1, null, null, null, null, NOW, NOW],
    [7, "productcenter", "https://pc.test/7", "Торт медовый", "Кондитерские изделия", null, 300, null, "Иванов", "770100000002", "https://pc.test/s/iv", 2, null, "Московская область", "Москва", null, null, NOW, daysAgo(60)],
  ];
  for (const r of rows) await sql(offer, r);
  // Our categories (todo-FS-20): a group with a subgroup, and another group.
  await sql(`INSERT INTO categories (id, slug, name, parent_id, sort) VALUES
             (10, 'dairy', 'Молочные продукты', NULL, 1), (11, 'dairy-milk', 'Молоко и сливки', 10, 1),
             (20, 'confectionery', 'Кондитерские изделия', NULL, 2)`);
  await sql(`UPDATE offers SET category_id = CASE WHEN category LIKE 'Молочные%' THEN 11 ELSE 20 END`);
  await sql(`INSERT INTO supplier_contacts (supplier_key, supplier_inn, company_id, kind, label, value, source, source_url, fetched_at, import_run_id)
             VALUES ('5036000001', '5036000001', 1, 'phone', 'Телефон', '+7 (495) 000-00-01', 'productcenter', 'https://pc.test/s/md', $1, 1),
                    ('7701234567', '7701234567', NULL, 'email', 'Электронная почта', 'opt@example.test', 'productcenter', 'https://pc.test/s/syr', $1, 1),
                    ('https://pc.test/s/farm', NULL, NULL, 'phone', 'Телефон', '8-383-000-00-00', 'productcenter', 'https://pc.test/s/farm', $1, 1)`, [NOW]);
  await sql(`INSERT INTO company_activity_signals (company_id, signal, source, observed_at)
             VALUES (1, 'Подаёт бухотчётность: доходы за 2025 год больше нуля', 'revexp', '2025-12-31')`);
}

async function search(params: Record<string, string>) {
  const { searchSuppliers } = await lib();
  return searchSuppliers(parseSearchParams(params), NOW);
}

const keys = (hits: { key: string }[]) => hits.map((h) => h.key).sort();

describe.skipIf(!dbAvailable)("search and supplier card on fss_test", () => {
  beforeAll(() => prepareTestDb());
  beforeEach(async () => {
    await truncateAll();
    await seed();
  });

  it("finds suppliers by category; only priced ones by default", async () => {
    expect(keys(await search({ cat: "dairy" }))).toEqual(["c1", "i7701234567", "m1"]);
    expect(keys(await search({ cat: "dairy", priced: "0" }))).toEqual(["c1", "i7701234567", "m1", "o4"]);
  });

  it("filters by a subgroup or another group; ignores unknown category slugs", async () => {
    expect(keys(await search({ cat: "dairy-milk" }))).toEqual(["c1", "i7701234567", "m1"]);
    expect(keys(await search({ cat: "confectionery" }))).toEqual(["c2"]);
    expect(keys(await search({ cat: "no-such-category", priced: "0" }))).toEqual(keys(await search({ priced: "0" })));
  });

  it("shows Rosstat reference prices for the offers' categories, regional first", async () => {
    await sql(`INSERT INTO market_prices (kind, product_code, product_name, unit, price, price_per_kg, territory_name,
                 territory_level, region_code, period, source_url, file_name, import_run_id, category_id) VALUES
               ('consumer', '1111', 'Молоко питьевое', 'л', 90, NULL, 'Российская Федерация', 'country', NULL, '2026-10-01', 'x', 'x', 1, 11),
               ('consumer', '1111', 'Молоко питьевое', 'л', 95, NULL, 'Московская область', 'region', '50', '2026-10-01', 'x', 'x', 1, 11),
               ('producer_industrial', '10.51.11', 'Молоко, кроме сырого', 'т', 60000, 60, 'Российская Федерация', 'country', NULL, '2026-09-01', 'x', 'x', 1, 11)`);
    const { loadSupplier } = await lib();
    const card = await loadSupplier("c1", { q: "", category: null }, NOW);
    expect(card?.market).toHaveLength(1);
    const [m] = card!.market;
    expect(m.categoryName).toBe("Молочные продукты · Молоко и сливки");
    expect(m.consumer.map((f) => [f.territoryName, f.price])).toEqual([["Московская область", 95]]);
    expect(m.producer.map((f) => f.pricePerKg)).toEqual([60]);
    expect(card!.offers[0].ourCategory).toBe("Молочные продукты · Молоко и сливки");
  });

  it("lists everything without a product or category", async () => {
    expect(keys(await search({ priced: "0" }))).toEqual(["c1", "c2", "i7701234567", "m1", "o4"]);
  });

  it("matches text with word forms and parts of words", async () => {
    expect(keys(await search({ q: "моцарелла" }))).toEqual(["c1", "i7701234567", "m1"]);
    expect(keys(await search({ q: "сыры", priced: "0" }))).toEqual(["c1", "m1"]);
  });

  it("filters by region, telling Moscow from the Moscow region by city", async () => {
    expect(keys(await search({ region: "77" }))).toEqual(["c2", "i7701234567", "m1"]);
    expect(keys(await search({ region: "50" }))).toEqual(["c1"]);
    expect(keys(await search({ region: "54", priced: "0" }))).toEqual(["o4"]);
  });

  it("applies registry and marketplace-condition filters", async () => {
    expect(keys(await search({ type: "wholesale" }))).toEqual(["c1"]);
    expect(keys(await search({ entity: "ip" }))).toEqual(["c2"]);
    expect(keys(await search({ active: "1" }))).toEqual(["c1"]);
    expect(keys(await search({ freedelivery: "1" }))).toEqual(["m1"]);
    expect(keys(await search({ minorder: "1000" }))).toEqual([]);
    expect(keys(await search({ minorder: "5000" }))).toEqual(["m1"]);
  });

  it("aggregates supplier facts for ranking and display", async () => {
    const hits = await search({ cat: "dairy", priced: "0" });
    const byKey = Object.fromEntries(hits.map((h) => [h.key, h]));
    expect(byKey.c1).toMatchObject({ inRegistry: true, hasContacts: true, isActive: true, matchingOffers: 2, pricedOffers: 1, maxPrice: 590 });
    expect(byKey.c1.bestPrice).toMatchObject({ price: 590, title: "Сыр моцарелла 45%", source: "productcenter" });
    expect(byKey.i7701234567).toMatchObject({ inRegistry: false, hasContacts: true, isActive: null });
    expect(byKey.o4).toMatchObject({ hasContacts: true, matchingOffers: 2, name: "Ферма" });
    expect(byKey.m1).toMatchObject({ hasConditions: true, freeDelivery: true, minOrderCost: 5000, name: "Сырная лавка" });
    expect(byKey.m1.unitPrices).toEqual([{ unit: "шт", price: 120 }]);

    const page = buildSearchPage(hits, 1);
    expect(page.rows[0].key).toBe("c1"); // contacts + fresh + registry + active
    expect(page.summary).toMatchObject({ total: 4, withPrice: 3 });
  });

  it("loads a registry company card with offers, contacts, signals", async () => {
    const { loadSupplier } = await lib();
    const card = await loadSupplier("c1", { q: "моцарелла", category: null }, NOW);
    expect(card?.name).toBe('ООО "МД"');
    expect(card?.offers.map((o) => [o.id, o.matches])).toEqual([[1, true], [2, false]]);
    expect(card?.contacts.map((c) => c.value)).toEqual(["+7 (495) 000-00-01"]);
    expect(card?.signals).toHaveLength(1);
  });

  it("loads cards of suppliers outside the registry", async () => {
    const { loadSupplier } = await lib();
    const byInn = await loadSupplier("i7701234567", undefined, NOW);
    expect(byInn).toMatchObject({ inRegistry: false, inn: "7701234567", name: "Сыродел" });
    expect(byInn?.contacts.map((c) => c.kind)).toEqual(["email"]);

    const byPage = await loadSupplier("o4", undefined, NOW);
    expect(byPage?.offers.map((o) => [o.id, o.stale])).toEqual([[4, false], [5, true]]);
    expect(byPage?.contacts.map((c) => c.value)).toEqual(["8-383-000-00-00"]);

    const napolke = await loadSupplier("m1", undefined, NOW);
    expect(napolke?.name).toBe("Сырная лавка");
    expect(napolke?.conditions[0]).toMatchObject({ minOrderCost: 5000, deliveryCost: 0, regionCode: "77" });
    expect(napolke?.offers[0].marketplaceSupplierId).toBe(1);
  });

  it("returns map points: company city, offer city, napolke price regions", async () => {
    await sql(`INSERT INTO places (id, fias_id, name, region, region_code, is_region_centre, lat, lng)
               VALUES (1, 'f-msk', 'Москва', 'Москва', '77', true, 55.75, 37.62),
                      (2, 'f-pod', 'Подольск', 'Московская', '50', false, 55.43, 37.54),
                      (3, 'f-nsk', 'Новосибирск', 'Новосибирская', '54', true, 55.03, 82.92),
                      (4, 'f-spb', 'Санкт-Петербург', 'Санкт-Петербург', '78', true, 59.94, 30.31)`);
    await sql(`UPDATE companies SET place_id = 2, geo_precision = 'city' WHERE id = 1`);
    await sql(`UPDATE offers SET place_id = 1, geo_precision = 'city' WHERE id = 3`);
    await sql(`UPDATE offers SET place_id = 3, geo_precision = 'region' WHERE id IN (4, 5)`);
    // A napolke supplier with price lists in Moscow and Saint Petersburg.
    await sql(`UPDATE marketplace_suppliers SET place_id = 1, geo_precision = 'city' WHERE id = 1`);
    await sql(`INSERT INTO marketplace_suppliers (id, source, external_id, region_geo_id, region, display_name, source_url, fetched_at,
                 import_run_id, place_id, geo_precision)
               VALUES (2, 'napolke', 'S1', '2', 'Санкт-Петербург', 'Сырная лавка', 'https://napolke.test/s1?r=2', $1, 1, 4, 'city')`, [NOW]);
    await sql(`INSERT INTO offers (id, source, source_url, title, category, price_from, price_unit, marketplace_supplier_id,
                 fetched_at, raw_path, import_run_id, first_seen_at, last_seen_at)
               VALUES (8, 'napolke', 'https://napolke.test/p8', 'Сыр моцарелла', 'Молочные продукты, яйца', 130, 'шт', 2, $1, 'raw', 1, $1, $1)`, [NOW]);
    await sql(`UPDATE offers SET category_id = 11 WHERE id = 8`);
    // Offer 1 of the registry company sits elsewhere, but the company's own city wins.
    await sql(`UPDATE offers SET place_id = 3, geo_precision = 'city' WHERE id = 1`);

    const places = (hits: { key: string; points: { name: string; precision: string; priceRegion: boolean }[] }[], key: string) =>
      hits.find((h) => h.key === key)?.points.map((p) => [p.name, p.precision, p.priceRegion]).sort();

    const all = await search({ cat: "dairy", priced: "0" });
    expect(places(all, "c1")).toEqual([["Подольск", "city", false]]);
    expect(places(all, "i7701234567")).toEqual([["Москва", "city", false]]);
    expect(places(all, "o4")).toEqual([["Новосибирск", "region", false]]);
    expect(places(all, "m1")).toEqual([
      ["Москва", "city", true],
      ["Санкт-Петербург", "city", true],
    ]);
    // The region filter keeps only that region's price list.
    expect(places(await search({ cat: "dairy", region: "78" }), "m1")).toEqual([["Санкт-Петербург", "city", true]]);
  });

  it("leaves suppliers without coordinates without points", async () => {
    const hits = await search({ priced: "0" });
    expect(hits.every((h) => h.points.length === 0)).toBe(true);
  });

  it("returns null for keys that name nothing", async () => {
    const { loadSupplier } = await lib();
    expect(await loadSupplier("c999")).toBeNull();
    expect(await loadSupplier("o999")).toBeNull();
    expect(await loadSupplier("x1")).toBeNull();
    // An offer id of a supplier with an ИНН is not an o-key.
    expect(await loadSupplier("o3")).toBeNull();
  });

  it("compares prices only for the same unit", async () => {
    const { loadSupplier } = await lib();
    const cards = (await Promise.all(["c1", "m1"].map((k) => loadSupplier(k, { q: "моцарелла", category: null }, NOW)))).filter((c) => c !== null);
    const price = buildCompareRows(cards).find((r) => r.id === "price");
    expect(price?.label).toBe("Цена");
    expect(price?.cells.some((c) => c.best)).toBe(false);
    expect(price?.cells[0].note).toContain("единица не указана");
  });
});
