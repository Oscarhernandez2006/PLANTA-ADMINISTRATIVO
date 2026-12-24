-- Liquidaciones: tarifas y base de compra propias de un proveedor (lo que quede en null usa el estándar de liquidacion_ganado_config).
CREATE TABLE "liquidacion_ganado_proveedor" (
    "id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "clave" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "base_defecto" TEXT,
    "sacrificio_animal" DECIMAL(14,2),
    "retoma_animal" DECIMAL(14,2),
    "piel_kg" DECIMAL(14,2),
    "grasa_kg_animal" DECIMAL(10,2),
    "grasa_precio_kg" DECIMAL(14,2),
    "visceras_animal" DECIMAL(14,2),
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "liquidacion_ganado_proveedor_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "liquidacion_ganado_proveedor_plant_id_clave_key" ON "liquidacion_ganado_proveedor"("plant_id", "clave");