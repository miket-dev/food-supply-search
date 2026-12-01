-- CreateEnum
CREATE TYPE "entity_type" AS ENUM ('UL', 'IP', 'KFH');

-- CreateEnum
CREATE TYPE "okved_match" AS ENUM ('main', 'extra', 'none');

-- CreateEnum
CREATE TYPE "okved_kind" AS ENUM ('declared', 'reported');

-- CreateEnum
CREATE TYPE "import_status" AS ENUM ('running', 'success', 'failed');

-- CreateTable
CREATE TABLE "import_runs" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "archive_name" TEXT NOT NULL,
    "data_date" DATE NOT NULL,
    "schema_version" TEXT NOT NULL,
    "options" JSONB NOT NULL DEFAULT '{}',
    "status" "import_status" NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,
    "docs_read" INTEGER NOT NULL DEFAULT 0,
    "matched" INTEGER NOT NULL DEFAULT 0,
    "inserted" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "left_registry" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "import_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" SERIAL NOT NULL,
    "inn" VARCHAR(12) NOT NULL,
    "entity_type" "entity_type" NOT NULL,
    "ogrn" VARCHAR(15),
    "name_full" TEXT NOT NULL,
    "name_short" TEXT,
    "region_code" VARCHAR(2),
    "region" TEXT,
    "district" TEXT,
    "city" TEXT,
    "locality" TEXT,
    "msp_category" SMALLINT,
    "msp_included_at" DATE,
    "is_new_msp" BOOLEAN NOT NULL DEFAULT false,
    "employees" INTEGER,
    "okved_main" VARCHAR(8),
    "okved_main_name" TEXT,
    "okved_match" "okved_match" NOT NULL,
    "in_msp_registry" BOOLEAN NOT NULL DEFAULT true,
    "first_seen_at" DATE NOT NULL,
    "last_seen_at" DATE NOT NULL,
    "last_import_run_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_okveds" (
    "company_id" INTEGER NOT NULL,
    "kind" "okved_kind" NOT NULL,
    "code" VARCHAR(8) NOT NULL,
    "name" TEXT,
    "is_main" BOOLEAN NOT NULL,
    "version" VARCHAR(4),

    CONSTRAINT "company_okveds_pkey" PRIMARY KEY ("company_id","kind","code")
);

-- CreateTable
CREATE TABLE "company_products" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" TEXT NOT NULL,
    "innovative" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "company_products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_inn_key" ON "companies"("inn");

-- CreateIndex
CREATE INDEX "companies_region_code_idx" ON "companies"("region_code");

-- CreateIndex
CREATE INDEX "companies_okved_main_idx" ON "companies"("okved_main");

-- CreateIndex
CREATE INDEX "companies_okved_match_entity_type_idx" ON "companies"("okved_match", "entity_type");

-- CreateIndex
CREATE INDEX "company_okveds_code_idx" ON "company_okveds"("code");

-- CreateIndex
CREATE INDEX "company_products_company_id_idx" ON "company_products"("company_id");

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_last_import_run_id_fkey" FOREIGN KEY ("last_import_run_id") REFERENCES "import_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_okveds" ADD CONSTRAINT "company_okveds_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_products" ADD CONSTRAINT "company_products_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
