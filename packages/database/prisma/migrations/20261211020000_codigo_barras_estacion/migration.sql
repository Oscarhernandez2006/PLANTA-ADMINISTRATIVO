-- Contador de códigos de barras por estación: código = estación (1-9) + 7 dígitos.
CREATE TABLE IF NOT EXISTS "codigo_barras_secuencia_estacion" (
    "plant_id" UUID NOT NULL,
    "estacion" INTEGER NOT NULL,
    "ultimo" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "codigo_barras_secuencia_estacion_pkey" PRIMARY KEY ("plant_id", "estacion")
);
