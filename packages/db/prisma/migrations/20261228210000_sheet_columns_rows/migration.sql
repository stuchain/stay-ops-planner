-- AlterTable
ALTER TABLE "ledger_entries" ADD COLUMN "after_key" TEXT;

-- CreateTable
CREATE TABLE "sheet_columns" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sheet_columns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sheet_cells" (
    "id" TEXT NOT NULL,
    "column_id" TEXT NOT NULL,
    "row_key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sheet_cells_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sheet_columns_year_idx" ON "sheet_columns"("year");

-- CreateIndex
CREATE UNIQUE INDEX "sheet_cells_column_id_row_key_key" ON "sheet_cells"("column_id", "row_key");

-- AddForeignKey
ALTER TABLE "sheet_cells" ADD CONSTRAINT "sheet_cells_column_id_fkey" FOREIGN KEY ("column_id") REFERENCES "sheet_columns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
