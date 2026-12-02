-- CreateEnum
CREATE TYPE "crawl_kind" AS ENUM ('catalog', 'card');

-- CreateEnum
CREATE TYPE "crawl_status" AS ENUM ('pending', 'done', 'failed', 'skipped');

-- CreateEnum
CREATE TYPE "contact_kind" AS ENUM ('phone', 'email', 'website', 'address', 'messenger', 'person', 'other');

-- CreateTable
CREATE TABLE "crawl_pages" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "kind" "crawl_kind" NOT NULL,
    "status" "crawl_status" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "http_status" INTEGER,
    "raw_path" TEXT,
    "fetched_at" TIMESTAMPTZ,
    "last_seen_at" TIMESTAMPTZ,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crawl_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offers" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "external_id" TEXT,
    "title" TEXT NOT NULL,
    "category" TEXT,
    "category_path" TEXT,
    "price_from" DECIMAL(14,2),
    "price_text" TEXT,
    "currency" VARCHAR(3),
    "price_unit" TEXT,
    "min_batch" TEXT,
    "min_order" TEXT,
    "delivery" TEXT,
    "description" TEXT,
    "region" TEXT,
    "city" TEXT,
    "supplier_name" TEXT,
    "supplier_legal_name" TEXT,
    "supplier_inn" VARCHAR(12),
    "supplier_ogrn" VARCHAR(15),
    "supplier_url" TEXT,
    "company_id" INTEGER,
    "edited_at" DATE,
    "fetched_at" TIMESTAMPTZ NOT NULL,
    "raw_path" TEXT NOT NULL,
    "import_run_id" INTEGER NOT NULL,
    "first_seen_at" TIMESTAMPTZ NOT NULL,
    "last_seen_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_contacts" (
    "id" SERIAL NOT NULL,
    "supplier_key" TEXT NOT NULL,
    "supplier_inn" VARCHAR(12),
    "company_id" INTEGER,
    "kind" "contact_kind" NOT NULL,
    "label" TEXT,
    "value" TEXT NOT NULL,
    "is_person" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "fetched_at" TIMESTAMPTZ NOT NULL,
    "import_run_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crawl_pages_url_key" ON "crawl_pages"("url");

-- CreateIndex
CREATE INDEX "crawl_pages_source_kind_status_idx" ON "crawl_pages"("source", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "offers_source_url_key" ON "offers"("source_url");

-- CreateIndex
CREATE INDEX "offers_source_idx" ON "offers"("source");

-- CreateIndex
CREATE INDEX "offers_supplier_inn_idx" ON "offers"("supplier_inn");

-- CreateIndex
CREATE INDEX "offers_company_id_idx" ON "offers"("company_id");

-- CreateIndex
CREATE INDEX "offers_category_idx" ON "offers"("category");

-- CreateIndex
CREATE INDEX "supplier_contacts_supplier_inn_idx" ON "supplier_contacts"("supplier_inn");

-- CreateIndex
CREATE INDEX "supplier_contacts_company_id_idx" ON "supplier_contacts"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_contacts_source_supplier_key_kind_value_key" ON "supplier_contacts"("source", "supplier_key", "kind", "value");

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_import_run_id_fkey" FOREIGN KEY ("import_run_id") REFERENCES "import_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_contacts" ADD CONSTRAINT "supplier_contacts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_contacts" ADD CONSTRAINT "supplier_contacts_import_run_id_fkey" FOREIGN KEY ("import_run_id") REFERENCES "import_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
