import "server-only";
import { createPrismaClient, type Prisma, type PrismaClient } from "@fss/db";

// One client (and one pg pool) per server process. Created on first use, not at import time
// (lesson 6): pages that never query the database must not fail when it is unreachable.
const globalForDb = globalThis as typeof globalThis & { fssPrisma?: PrismaClient };

/**
 * Runs heavy list queries with more sort memory than the server default (4 MB on the hosting
 * database, where grouping all offers spilled to disk; todo-FS-25). SET LOCAL ends with the
 * transaction, so pooled connections keep the default.
 */
export async function withSortMemory<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db().$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL work_mem = '32MB'`;
    return run(tx);
  });
}

export function db(): PrismaClient {
  if (!globalForDb.fssPrisma) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set (see .env.example at the repo root)");
    globalForDb.fssPrisma = createPrismaClient(url);
  }
  return globalForDb.fssPrisma;
}
