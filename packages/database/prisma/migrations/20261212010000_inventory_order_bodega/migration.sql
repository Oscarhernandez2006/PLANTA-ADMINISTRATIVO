-- Orden de inventario (punteo) por bodega: la OI puede ser de una bodega (cliente → bodega) además
-- de la OP original. Las canastillas de acondicionamiento también se puntean. Solo cambios aditivos.
ALTER TABLE "inventory_order"
  ADD COLUMN IF NOT EXISTS "bodega_id" UUID,
  ADD COLUMN IF NOT EXISTS "process_date" DATE,
  ALTER COLUMN "production_order_id" DROP NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_order_bodega_id_fkey') THEN
    ALTER TABLE "inventory_order"
      ADD CONSTRAINT "inventory_order_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "inventory_order_bodega_id_idx" ON "inventory_order"("bodega_id");

ALTER TABLE "inventory_order_item"
  ADD COLUMN IF NOT EXISTS "acond_canastilla_id" UUID,
  ALTER COLUMN "canastilla_id" DROP NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_order_item_acond_canastilla_id_fkey') THEN
    ALTER TABLE "inventory_order_item"
      ADD CONSTRAINT "inventory_order_item_acond_canastilla_id_fkey" FOREIGN KEY ("acond_canastilla_id") REFERENCES "acondicionamiento_canastilla"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_order_item_inventory_order_id_acond_canastilla_id_key" ON "inventory_order_item"("inventory_order_id", "acond_canastilla_id");
CREATE INDEX IF NOT EXISTS "inventory_order_item_acond_canastilla_id_idx" ON "inventory_order_item"("acond_canastilla_id");