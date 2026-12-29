-- CreateTable
CREATE TABLE "sheet_free_rows" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sheet_free_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sheet_free_cells" (
    "id" TEXT NOT NULL,
    "row_id" TEXT NOT NULL,
    "col_key" TEXT NOT NULL,
    "input" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sheet_free_cells_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sheet_free_rows_year_idx" ON "sheet_free_rows"("year");

-- CreateIndex
CREATE UNIQUE INDEX "sheet_free_cells_row_id_col_key_key" ON "sheet_free_cells"("row_id", "col_key");

-- AddForeignKey
ALTER TABLE "sheet_free_cells" ADD CONSTRAINT "sheet_free_cells_row_id_fkey" FOREIGN KEY ("row_id") REFERENCES "sheet_free_rows"("id") ON DELETE CASCADE ON UPDATE CASCADE;
