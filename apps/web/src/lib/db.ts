import "server-only";
import { createPrismaClient, type PrismaClient } from "@fss/db";

// One client (and one pg pool) per server process. Created on first use, not at import time
// (lesson 6): pages that never query the database must not fail when it is unreachable.
const globalForDb = globalThis as typeof globalThis & { fssPrisma?: PrismaClient };

export function db(): PrismaClient {
  if (!globalForDb.fssPrisma) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set (see .env.example at the repo root)");
    globalForDb.fssPrisma = createPrismaClient(url);
  }
  return globalForDb.fssPrisma;
}
