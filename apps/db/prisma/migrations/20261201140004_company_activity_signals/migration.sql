-- CreateTable
CREATE TABLE "company_activity_signals" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "signal" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_url" TEXT,
    "observed_at" DATE,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_activity_signals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_activity_signals_company_id_idx" ON "company_activity_signals"("company_id");

-- CreateIndex
CREATE INDEX "company_activity_signals_source_idx" ON "company_activity_signals"("source");

-- AddForeignKey
ALTER TABLE "company_activity_signals" ADD CONSTRAINT "company_activity_signals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
