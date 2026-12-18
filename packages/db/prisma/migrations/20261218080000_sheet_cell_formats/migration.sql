-- Formatting of the money sheet's cells (colours, bold, borders, notes), set from its toolbar.
CREATE TABLE "sheet_cell_formats" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "row_key" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "format" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sheet_cell_formats_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sheet_cell_formats_year_row_key_field_key" ON "sheet_cell_formats"("year", "row_key", "field");
