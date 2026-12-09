-- Recibo de Canales: carga de despachos externos (Excel) con vista previa en PDF.
-- Solo cambios aditivos.

CREATE TABLE IF NOT EXISTS "canal_receipt_documento" (
    "id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "receipt_order_id" UUID NOT NULL,
    "numero_despacho" TEXT,
    "nombre_archivo" TEXT NOT NULL,
    "canales" INTEGER NOT NULL,
    "peso_kg" DECIMAL(12,2) NOT NULL,
    "pdf" BYTEA NOT NULL,
    "excel" BYTEA,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "canal_receipt_documento_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "canal_receipt_documento_receipt_order_id_idx" ON "canal_receipt_documento"("receipt_order_id");

DO $$ BEGIN
  ALTER TABLE "canal_receipt_documento" ADD CONSTRAINT "canal_receipt_documento_receipt_order_id_fkey"
    FOREIGN KEY ("receipt_order_id") REFERENCES "canal_receipt_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "canal_receipt_item" ADD COLUMN IF NOT EXISTS "documento_id" UUID;
ALTER TABLE "canal_receipt_item" ADD COLUMN IF NOT EXISTS "barcode_externo" TEXT;
ALTER TABLE "canal_receipt_item" ADD COLUMN IF NOT EXISTS "producto_externo" TEXT;
ALTER TABLE "canal_receipt_item" ADD COLUMN IF NOT EXISTS "fecha_beneficio" DATE;

CREATE INDEX IF NOT EXISTS "canal_receipt_item_plant_id_barcode_externo_idx" ON "canal_receipt_item"("plant_id", "barcode_externo");
CREATE INDEX IF NOT EXISTS "canal_receipt_item_documento_id_idx" ON "canal_receipt_item"("documento_id");

DO $$ BEGIN
  ALTER TABLE "canal_receipt_item" ADD CONSTRAINT "canal_receipt_item_documento_id_fkey"
    FOREIGN KEY ("documento_id") REFERENCES "canal_receipt_documento"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
