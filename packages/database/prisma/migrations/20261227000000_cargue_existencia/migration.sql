-- Cargue de existencias de canales: ingreso al inventario desde el Excel de otro software, con
-- consecutivo CE propio por planta. Solo crea la tabla; no modifica datos existentes.
CREATE TABLE IF NOT EXISTS "cargue_existencia" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "plant_id" UUID NOT NULL,
  "ce_number" INTEGER NOT NULL,
  "receipt_order_id" UUID NOT NULL,
  "documento_id" UUID NOT NULL,
  "cliente_id" UUID NOT NULL,
  "bodega_id" UUID NOT NULL,
  "cava" INTEGER NOT NULL,
  "numero_reporte" TEXT,
  "fecha_reporte" DATE,
  "canales" INTEGER NOT NULL,
  "peso_kg" DECIMAL(12,2) NOT NULL,
  "observaciones" TEXT,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cargue_existencia_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cargue_existencia_receipt_order_id_fkey" FOREIGN KEY ("receipt_order_id") REFERENCES "canal_receipt_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cargue_existencia_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "canal_receipt_documento"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "cargue_existencia_plant_id_ce_number_key" ON "cargue_existencia"("plant_id", "ce_number");
CREATE UNIQUE INDEX IF NOT EXISTS "cargue_existencia_receipt_order_id_key" ON "cargue_existencia"("receipt_order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "cargue_existencia_documento_id_key" ON "cargue_existencia"("documento_id");
CREATE INDEX IF NOT EXISTS "cargue_existencia_plant_id_created_at_idx" ON "cargue_existencia"("plant_id", "created_at");