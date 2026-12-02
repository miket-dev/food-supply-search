// Prisma Client for TypeScript apps (apps/web). Generate it first: npm run db:generate.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/client/client.ts";

export { Prisma, PrismaClient } from "../generated/client/client.ts";
export type * from "../generated/client/client.ts";

/** A client over a pg pool (the adapter keeps one pool per client). */
export function createPrismaClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
