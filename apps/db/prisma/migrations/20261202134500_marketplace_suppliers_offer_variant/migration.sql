-- DropIndex
DROP INDEX "offers_source_url_key";

-- AlterTable
ALTER TABLE "offers" ADD COLUMN     "marketplace_supplier_id" INTEGER,
ADD COLUMN     "variant" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "marketplace_suppliers" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "region_geo_id" TEXT NOT NULL DEFAULT '',
    "region" TEXT,
    "display_name" TEXT NOT NULL,
    "legal_name" TEXT,
    "inn" VARCHAR(12),
    "ogrn" VARCHAR(15),
    "kpp" VARCHAR(9),
    "company_id" INTEGER,
    "min_order_cost" DECIMAL(14,2),
    "delivery_cost" DECIMAL(14,2),
    "nearest_delivery_date" DATE,
    "delivery_days" TEXT,
    "unloading" TEXT,
    "payment_types" TEXT,
    "deferment_days" INTEGER,
    "vat" BOOLEAN,
    "rating" DECIMAL(3,2),
    "products_count" INTEGER,
    "source_url" TEXT NOT NULL,
    "fetched_at" TIMESTAMPTZ NOT NULL,
    "import_run_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketplace_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "marketplace_suppliers_company_id_idx" ON "marketplace_suppliers"("company_id");

-- CreateIndex
CREATE INDEX "marketplace_suppliers_inn_idx" ON "marketplace_suppliers"("inn");

-- CreateIndex
CREATE UNIQUE INDEX "marketplace_suppliers_source_external_id_region_geo_id_key" ON "marketplace_suppliers"("source", "external_id", "region_geo_id");

-- CreateIndex
CREATE INDEX "offers_marketplace_supplier_id_idx" ON "offers"("marketplace_supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "offers_source_url_variant_key" ON "offers"("source_url", "variant");

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_marketplace_supplier_id_fkey" FOREIGN KEY ("marketplace_supplier_id") REFERENCES "marketplace_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_suppliers" ADD CONSTRAINT "marketplace_suppliers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_suppliers" ADD CONSTRAINT "marketplace_suppliers_import_run_id_fkey" FOREIGN KEY ("import_run_id") REFERENCES "import_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

