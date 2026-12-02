import "server-only";
import { Prisma } from "@fss/db";
import { db } from "./db";

// Rosstat market reference prices (todo-FS-11, FS-20): for the categories of a supplier's offers,
// the average consumer price (upper bound) and producer price (lower bound) in the supplier's
// region, or in Russia when the region has no figure. Wholesale prices are usually in between.

export type MarketFigure = {
  productName: string;
  unit: string | null;
  price: number;
  pricePerKg: number | null;
  territoryName: string;
  period: Date;
};

export type MarketReference = {
  categoryName: string;
  consumer: MarketFigure[];
  producer: MarketFigure[];
};

type Row = {
  category_id: number;
  category_name: string;
  kind: string;
  product_code: string;
  product_name: string;
  unit: string | null;
  price: number;
  price_per_kg: number | null;
  territory_name: string;
  territory_level: string;
  region_code: string | null;
  period: Date;
};

const PER_SIDE = 4;

/** References for up to `limit` categories (in the given order), regional figures preferred. */
export async function loadMarketReferences(
  categoryIds: readonly number[],
  regionCode: string | null,
  limit = 4,
): Promise<MarketReference[]> {
  const ids = [...new Set(categoryIds)].slice(0, limit);
  if (!ids.length) return [];
  const rows = await db().$queryRaw<Row[]>(Prisma.sql`
    SELECT m.category_id, COALESCE(g.name || ' · ' || c.name, c.name) AS category_name, m.kind::text,
           m.product_code, m.product_name, m.unit, m.price::float8 AS price,
           m.price_per_kg::float8 AS price_per_kg, m.territory_name, m.territory_level::text,
           m.region_code, m.period
    FROM market_prices m
    JOIN categories c ON c.id = m.category_id
    LEFT JOIN categories g ON g.id = c.parent_id
    WHERE m.category_id = ANY(${ids}::int[])
      AND (m.territory_level = 'country' OR m.region_code = ${regionCode})
    ORDER BY m.product_code`);

  return ids.flatMap((id) => {
    const own = rows.filter((r) => r.category_id === id);
    if (!own.length) return [];
    // One figure per product: the supplier's region when published, otherwise Russia.
    const best = new Map<string, Row>();
    for (const r of own) {
      const key = `${r.kind}|${r.product_code}`;
      const current = best.get(key);
      if (!current || (current.territory_level === "country" && r.territory_level === "region")) best.set(key, r);
    }
    const figures = [...best.values()];
    const pick = (side: (k: string) => boolean) =>
      figures
        .filter((r) => side(r.kind))
        .sort((a, b) => Number(b.price_per_kg !== null) - Number(a.price_per_kg !== null))
        .slice(0, PER_SIDE)
        .map((r) => ({
          productName: r.product_name,
          unit: r.unit,
          price: r.price,
          pricePerKg: r.price_per_kg,
          territoryName: r.territory_name,
          period: new Date(r.period),
        }));
    return [{ categoryName: own[0].category_name, consumer: pick((k) => k === "consumer"), producer: pick((k) => k !== "consumer") }];
  });
}
