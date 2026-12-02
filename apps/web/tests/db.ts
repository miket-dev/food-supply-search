// Database tests run against fss_test (TEST_DATABASE_URL), like apps/scraper's tests: migrations
// are applied first, tables are emptied before each test. When the database is not reachable the
// tests are skipped, but before handing work over they must run (skills/coding.md).
import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";

export const testDbUrl = process.env.TEST_DATABASE_URL ?? "";

async function reachable(): Promise<boolean> {
  if (!testDbUrl) return false;
  const client = new pg.Client({ connectionString: testDbUrl, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

export const dbAvailable = await reachable();

let migrated = false;

/** Applies migrations once and points the app's db() at the test database. */
export function prepareTestDb(): void {
  process.env.DATABASE_URL = testDbUrl;
  if (migrated) return;
  execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["prisma", "migrate", "deploy"], {
    cwd: path.resolve(__dirname, "../../db"),
    env: { ...process.env, DATABASE_URL: testDbUrl },
    stdio: "pipe",
    shell: process.platform === "win32",
  });
  migrated = true;
}

export async function sql(text: string, params: unknown[] = []): Promise<pg.QueryResult> {
  const client = new pg.Client({ connectionString: testDbUrl });
  await client.connect();
  try {
    return await client.query(text, params);
  } finally {
    await client.end();
  }
}

export async function truncateAll(): Promise<void> {
  await sql(
    `TRUNCATE supplier_notes, supplier_contacts, offers, marketplace_suppliers, company_activity_signals, company_products,
       company_okveds, companies, places, crawl_pages, categories, market_prices, import_runs RESTART IDENTITY CASCADE`,
  );
}

/**
 * Rebuilds the search views (todo-FS-25) from the test data: the lists read offer_search, which
 * does not follow changes to offers until refreshed, as after an import.
 */
export async function refreshSearch(): Promise<void> {
  await sql("REFRESH MATERIALIZED VIEW offer_search");
  await sql("REFRESH MATERIALIZED VIEW offer_search_text");
}
