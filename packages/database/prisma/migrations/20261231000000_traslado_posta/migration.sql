-- Orden de traslado (OT): también lleva productos recibidos en posta (cargados de FrigoAPP) a proceso.
ALTER TABLE "transfer_order_item" ADD COLUMN IF NOT EXISTS "posta_item_id" UUID;
CREATE UNIQUE INDEX IF NOT EXISTS "transfer_order_item_posta_item_id_key" ON "transfer_order_item" ("posta_item_id");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transfer_order_item_posta_item_id_fkey') THEN
    ALTER TABLE "transfer_order_item" ADD CONSTRAINT "transfer_order_item_posta_item_id_fkey"
      FOREIGN KEY ("posta_item_id") REFERENCES "posta_receipt_item" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
