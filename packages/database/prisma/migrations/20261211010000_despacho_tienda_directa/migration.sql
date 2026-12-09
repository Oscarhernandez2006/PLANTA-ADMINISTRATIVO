ALTER TABLE "canal_dispatch_order" ADD COLUMN "tienda_id" UUID;

CREATE INDEX "canal_dispatch_order_tienda_id_idx" ON "canal_dispatch_order"("tienda_id");

ALTER TABLE "canal_dispatch_order"
ADD CONSTRAINT "canal_dispatch_order_tienda_id_fkey"
FOREIGN KEY ("tienda_id") REFERENCES "cliente_tienda"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
