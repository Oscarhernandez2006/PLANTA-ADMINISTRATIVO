-- Orden de Inventario (O.I.): punteo de las canastillas de una O.P. que siguen en inventario.
CREATE TABLE IF NOT EXISTS "inventory_order" (
    "id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "oi_number" INTEGER NOT NULL,
    "production_order_id" UUID NOT NULL,
    "status" "DispatchOrderStatus" NOT NULL DEFAULT 'activo',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "closed_at" TIMESTAMPTZ(6),
    "closed_by" UUID,
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by" UUID,
    "motivo_anulacion" TEXT,

    CONSTRAINT "inventory_order_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_order_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inventory_order_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inventory_order_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_order_plant_id_oi_number_key" ON "inventory_order"("plant_id", "oi_number");
CREATE INDEX IF NOT EXISTS "inventory_order_plant_id_status_idx" ON "inventory_order"("plant_id", "status");
CREATE INDEX IF NOT EXISTS "inventory_order_production_order_id_idx" ON "inventory_order"("production_order_id");

CREATE TABLE IF NOT EXISTS "inventory_order_item" (
    "id" UUID NOT NULL,
    "inventory_order_id" UUID NOT NULL,
    "canastilla_id" UUID NOT NULL,
    "punteada_at" TIMESTAMPTZ(6),
    "punteada_by" UUID,

    CONSTRAINT "inventory_order_item_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_order_item_inventory_order_id_fkey" FOREIGN KEY ("inventory_order_id") REFERENCES "inventory_order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "inventory_order_item_canastilla_id_fkey" FOREIGN KEY ("canastilla_id") REFERENCES "rotulado_canastilla"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_order_item_inventory_order_id_canastilla_id_key" ON "inventory_order_item"("inventory_order_id", "canastilla_id");
CREATE INDEX IF NOT EXISTS "inventory_order_item_canastilla_id_idx" ON "inventory_order_item"("canastilla_id");