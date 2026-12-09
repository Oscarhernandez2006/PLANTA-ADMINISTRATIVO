-- Canastillas de Rotulado Acondicionamiento (al vacío): agrupan paquetes y se despachan completas.
CREATE TABLE IF NOT EXISTS "acondicionamiento_canastilla" (
    "id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "conditioning_order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "tienda_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "tara_kg" DECIMAL(12,2),
    "bruto_kg" DECIMAL(12,2),
    "neto_kg" DECIMAL(12,2),
    "unds" INTEGER,
    "cerrada_at" TIMESTAMPTZ(6),
    "cerrada_by" UUID,
    "diseno" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "acondicionamiento_canastilla_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "acondicionamiento_canastilla_codigo_key"
    ON "acondicionamiento_canastilla"("codigo");
CREATE UNIQUE INDEX IF NOT EXISTS "acond_canastilla_oc_producto_numero_key"
    ON "acondicionamiento_canastilla"("conditioning_order_id", "product_id", "numero");
CREATE INDEX IF NOT EXISTS "acond_canastilla_oc_producto_cerrada_idx"
    ON "acondicionamiento_canastilla"("conditioning_order_id", "product_id", "cerrada_at");

ALTER TABLE "acondicionamiento_canastilla" ADD CONSTRAINT "acondicionamiento_canastilla_conditioning_order_id_fkey"
    FOREIGN KEY ("conditioning_order_id") REFERENCES "conditioning_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "acondicionamiento_canastilla" ADD CONSTRAINT "acondicionamiento_canastilla_tienda_id_fkey"
    FOREIGN KEY ("tienda_id") REFERENCES "cliente_tienda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "acondicionamiento_etiqueta" ADD COLUMN IF NOT EXISTS "canastilla_id" UUID;
CREATE INDEX IF NOT EXISTS "acondicionamiento_etiqueta_canastilla_id_idx" ON "acondicionamiento_etiqueta"("canastilla_id");
ALTER TABLE "acondicionamiento_etiqueta" ADD CONSTRAINT "acondicionamiento_etiqueta_canastilla_id_fkey"
    FOREIGN KEY ("canastilla_id") REFERENCES "acondicionamiento_canastilla"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "dispatch_product_item" ADD COLUMN IF NOT EXISTS "acond_canastilla_id" UUID;
CREATE UNIQUE INDEX IF NOT EXISTS "dispatch_product_item_acond_canastilla_id_key" ON "dispatch_product_item"("acond_canastilla_id");
ALTER TABLE "dispatch_product_item" ADD CONSTRAINT "dispatch_product_item_acond_canastilla_id_fkey"
    FOREIGN KEY ("acond_canastilla_id") REFERENCES "acondicionamiento_canastilla"("id") ON DELETE SET NULL ON UPDATE CASCADE;
