-- CreateEnum
CREATE TYPE "supplier_type" AS ENUM ('wholesale', 'producer', 'other');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "supplier_type" "supplier_type" NOT NULL DEFAULT 'other';

-- AlterTable
ALTER TABLE "company_okveds" ADD COLUMN     "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "company_products" ADD COLUMN     "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "import_runs" ADD COLUMN     "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "companies_supplier_type_idx" ON "companies"("supplier_type");

-- Backfill: until now only wholesalers (46.3x) were imported, so the main list is wholesale.
-- The next rmsp import recomputes supplier_type for every company it sees.
UPDATE "companies" SET "supplier_type" = 'wholesale' WHERE "okved_match" = 'main';

-- Backfill created_at with the real creation times instead of the migration time.
UPDATE "import_runs" SET "created_at" = "started_at";
UPDATE "company_okveds" o SET "created_at" = c."created_at" FROM "companies" c WHERE c."id" = o."company_id";
UPDATE "company_products" p SET "created_at" = c."created_at" FROM "companies" c WHERE c."id" = p."company_id";
