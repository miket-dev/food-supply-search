-- CreateEnum
CREATE TYPE "market_price_kind" AS ENUM ('consumer', 'producer_agri', 'producer_industrial');

-- CreateEnum
CREATE TYPE "territory_level" AS ENUM ('country', 'district', 'region');

-- CreateTable
CREATE TABLE "market_prices" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'rosstat',
    "kind" "market_price_kind" NOT NULL,
    "product_code" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "unit" TEXT,
    "price" DECIMAL(14,2) NOT NULL,
    "price_per_kg" DECIMAL(14,2),
    "territory_code" TEXT,
    "territory_name" TEXT NOT NULL,
    "territory_level" "territory_level" NOT NULL,
    "region_code" VARCHAR(2),
    "period" DATE NOT NULL,
    "source_url" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "import_run_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "market_prices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "market_prices_product_code_idx" ON "market_prices"("product_code");

-- CreateIndex
CREATE INDEX "market_prices_region_code_idx" ON "market_prices"("region_code");

-- CreateIndex
CREATE UNIQUE INDEX "market_prices_kind_product_code_territory_name_period_key" ON "market_prices"("kind", "product_code", "territory_name", "period");

-- AddForeignKey
ALTER TABLE "market_prices" ADD CONSTRAINT "market_prices_import_run_id_fkey" FOREIGN KEY ("import_run_id") REFERENCES "import_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
