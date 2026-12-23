-- Liquidaciones de ganado (Inventario): liquida la compra de las órdenes de beneficio propias.
CREATE TYPE "LiquidacionGanadoEstado" AS ENUM ('pendiente', 'liquidado', 'siesa');

CREATE TABLE "liquidacion_ganado" (
    "id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "proveedor" TEXT NOT NULL,
    "estado" "LiquidacionGanadoEstado" NOT NULL DEFAULT 'pendiente',
    "sacrificio_animal" DECIMAL(14,2) NOT NULL,
    "retoma_animal" DECIMAL(14,2) NOT NULL,
    "piel_kg" DECIMAL(14,2) NOT NULL,
    "grasa_kg_animal" DECIMAL(10,2) NOT NULL,
    "grasa_precio_kg" DECIMAL(14,2) NOT NULL,
    "visceras_animal" DECIMAL(14,2) NOT NULL,
    "acepta_frio_estimado" BOOLEAN NOT NULL DEFAULT false,
    "observaciones" TEXT,
    "resumen" JSONB,
    "liquidada_at" TIMESTAMPTZ(6),
    "liquidada_by" UUID,
    "siesa_documento" TEXT,
    "siesa_error" TEXT,
    "siesa_intento_at" TIMESTAMPTZ(6),
    "siesa_at" TIMESTAMPTZ(6),
    "siesa_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by" UUID,
    "motivo_eliminacion" TEXT,
    CONSTRAINT "liquidacion_ganado_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "liquidacion_ganado_plant_id_numero_key" ON "liquidacion_ganado"("plant_id", "numero");
CREATE INDEX "liquidacion_ganado_plant_id_estado_idx" ON "liquidacion_ganado"("plant_id", "estado");

CREATE TABLE "liquidacion_ganado_lote" (
    "id" UUID NOT NULL,
    "liquidacion_id" UUID NOT NULL,
    "orden_beneficio_id" UUID NOT NULL,
    "base" TEXT NOT NULL DEFAULT 'finca',
    "peso_finca_kg" DECIMAL(12,2),
    "precio_kg" DECIMAL(14,2),
    "flete" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "comision" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "otros" DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "liquidacion_ganado_lote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "liquidacion_ganado_lote_orden_beneficio_id_key" ON "liquidacion_ganado_lote"("orden_beneficio_id");
CREATE INDEX "liquidacion_ganado_lote_liquidacion_id_idx" ON "liquidacion_ganado_lote"("liquidacion_id");
ALTER TABLE "liquidacion_ganado_lote" ADD CONSTRAINT "liquidacion_ganado_lote_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidacion_ganado"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "liquidacion_ganado_lote" ADD CONSTRAINT "liquidacion_ganado_lote_orden_beneficio_id_fkey" FOREIGN KEY ("orden_beneficio_id") REFERENCES "orden_beneficio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "liquidacion_ganado_bitacora" (
    "id" UUID NOT NULL,
    "liquidacion_id" UUID NOT NULL,
    "accion" TEXT NOT NULL,
    "detalle" TEXT NOT NULL,
    "motivo" TEXT,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "liquidacion_ganado_bitacora_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "liquidacion_ganado_bitacora_liquidacion_id_created_at_idx" ON "liquidacion_ganado_bitacora"("liquidacion_id", "created_at");
ALTER TABLE "liquidacion_ganado_bitacora" ADD CONSTRAINT "liquidacion_ganado_bitacora_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidacion_ganado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "liquidacion_ganado_config" (
    "plant_id" UUID NOT NULL,
    "clientes_propios" TEXT[] DEFAULT ARRAY['AGROPECUARIA SANTACRUZ', 'CARNES SANTACRUZ']::TEXT[],
    "base_defecto" TEXT NOT NULL DEFAULT 'finca',
    "sacrificio_animal" DECIMAL(14,2) NOT NULL DEFAULT 70679,
    "retoma_animal" DECIMAL(14,2) NOT NULL DEFAULT 30000,
    "piel_kg" DECIMAL(14,2) NOT NULL DEFAULT 500,
    "grasa_kg_animal" DECIMAL(10,2) NOT NULL DEFAULT 7,
    "grasa_precio_kg" DECIMAL(14,2) NOT NULL DEFAULT 500,
    "visceras_animal" DECIMAL(14,2) NOT NULL DEFAULT 180000,
    "merma_frio_pct" DECIMAL(5,2) NOT NULL DEFAULT 2,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "liquidacion_ganado_config_pkey" PRIMARY KEY ("plant_id")
);