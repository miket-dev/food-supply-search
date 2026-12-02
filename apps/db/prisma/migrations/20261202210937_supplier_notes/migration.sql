-- CreateTable
CREATE TABLE "supplier_notes" (
    "id" SERIAL NOT NULL,
    "supplier_key" TEXT NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "author" VARCHAR(100),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_notes_supplier_key_created_at_idx" ON "supplier_notes"("supplier_key", "created_at");
