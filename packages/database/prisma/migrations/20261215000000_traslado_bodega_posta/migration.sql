-- Traslado entre bodegas (TBB) de producto recibido en posta (p. ej. los lotes cargados de
-- FrigoAPP): cada registro guarda su bodega actual; nula conserva la bodega de su recibo. Aditivo.
ALTER TABLE "posta_receipt_item" ADD COLUMN IF NOT EXISTS "bodega_id" UUID;
ALTER TABLE "bodega_transfer_item" ADD COLUMN IF NOT EXISTS "posta_receipt_item_id" UUID;
CREATE INDEX IF NOT EXISTS "posta_receipt_item_bodega_id_idx" ON "posta_receipt_item"("bodega_id");
CREATE INDEX IF NOT EXISTS "bodega_transfer_item_posta_receipt_item_id_idx" ON "bodega_transfer_item"("posta_receipt_item_id");
DO $$ BEGIN
  ALTER TABLE "posta_receipt_item" ADD CONSTRAINT "posta_receipt_item_bodega_id_fkey"
    FOREIGN KEY ("bodega_id") REFERENCES "bodega"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "bodega_transfer_item" ADD CONSTRAINT "bodega_transfer_item_posta_receipt_item_id_fkey"
    FOREIGN KEY ("posta_receipt_item_id") REFERENCES "posta_receipt_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;