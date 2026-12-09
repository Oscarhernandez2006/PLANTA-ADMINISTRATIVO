-- Re-acondicionamiento: una etiqueta o canastilla de acondicionamiento tambien se puede
-- pistolear a una orden de traslado (OT) para volver a procesarla. Solo cambios aditivos.
ALTER TABLE "transfer_order_item" ADD COLUMN IF NOT EXISTS "acond_etiqueta_id" UUID;
ALTER TABLE "transfer_order_item" ADD COLUMN IF NOT EXISTS "acond_canastilla_id" UUID;
CREATE UNIQUE INDEX IF NOT EXISTS "transfer_order_item_acond_etiqueta_id_key" ON "transfer_order_item"("acond_etiqueta_id");
CREATE UNIQUE INDEX IF NOT EXISTS "transfer_order_item_acond_canastilla_id_key" ON "transfer_order_item"("acond_canastilla_id");
DO $$ BEGIN
  ALTER TABLE "transfer_order_item" ADD CONSTRAINT "transfer_order_item_acond_etiqueta_id_fkey"
    FOREIGN KEY ("acond_etiqueta_id") REFERENCES "acondicionamiento_etiqueta"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "transfer_order_item" ADD CONSTRAINT "transfer_order_item_acond_canastilla_id_fkey"
    FOREIGN KEY ("acond_canastilla_id") REFERENCES "acondicionamiento_canastilla"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;