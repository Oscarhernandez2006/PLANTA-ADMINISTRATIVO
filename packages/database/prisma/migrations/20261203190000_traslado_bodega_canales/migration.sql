BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE "bodega_transfer" ADD COLUMN "tipo" TEXT NOT NULL DEFAULT 'posta';
ALTER TABLE "bodega_transfer_item"
  ADD COLUMN "canal_pieza_id" UUID,
  ADD COLUMN "canal_receipt_item_id" UUID;
ALTER TABLE "canal_receipt_item" ADD COLUMN "bodega_id" UUID;

CREATE INDEX "bodega_transfer_plant_id_tipo_idx" ON "bodega_transfer"("plant_id", "tipo");
CREATE INDEX "bodega_transfer_item_canal_pieza_id_idx" ON "bodega_transfer_item"("canal_pieza_id");
CREATE INDEX "bodega_transfer_item_canal_receipt_item_id_idx" ON "bodega_transfer_item"("canal_receipt_item_id");
CREATE INDEX "canal_receipt_item_bodega_id_idx" ON "canal_receipt_item"("bodega_id");

ALTER TABLE "bodega_transfer_item" ADD CONSTRAINT "bodega_transfer_item_canal_pieza_id_fkey"
  FOREIGN KEY ("canal_pieza_id") REFERENCES "canal_pieza"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bodega_transfer_item" ADD CONSTRAINT "bodega_transfer_item_canal_receipt_item_id_fkey"
  FOREIGN KEY ("canal_receipt_item_id") REFERENCES "canal_receipt_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "canal_receipt_item" ADD CONSTRAINT "canal_receipt_item_bodega_id_fkey"
  FOREIGN KEY ("bodega_id") REFERENCES "bodega"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
