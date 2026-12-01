-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "is_active" BOOLEAN;

-- CreateIndex
CREATE INDEX "companies_is_active_idx" ON "companies"("is_active");
