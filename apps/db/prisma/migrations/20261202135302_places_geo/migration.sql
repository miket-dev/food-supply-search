-- CreateEnum
CREATE TYPE "geo_precision" AS ENUM ('city', 'region');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "geo_precision" "geo_precision",
ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "lng" DOUBLE PRECISION,
ADD COLUMN     "place_id" INTEGER;

-- AlterTable
ALTER TABLE "marketplace_suppliers" ADD COLUMN     "geo_precision" "geo_precision",
ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "lng" DOUBLE PRECISION,
ADD COLUMN     "place_id" INTEGER;

-- AlterTable
ALTER TABLE "offers" ADD COLUMN     "geo_precision" "geo_precision",
ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "lng" DOUBLE PRECISION,
ADD COLUMN     "place_id" INTEGER;

-- CreateTable
CREATE TABLE "places" (
    "id" SERIAL NOT NULL,
    "fias_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "region_code" VARCHAR(2),
    "is_region_centre" BOOLEAN NOT NULL DEFAULT false,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "population" INTEGER,
    "source" TEXT NOT NULL DEFAULT 'hflabs/city',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "places_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "places_fias_id_key" ON "places"("fias_id");

-- CreateIndex
CREATE INDEX "places_region_code_idx" ON "places"("region_code");

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_place_id_fkey" FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_place_id_fkey" FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_suppliers" ADD CONSTRAINT "marketplace_suppliers_place_id_fkey" FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE SET NULL ON UPDATE CASCADE;
