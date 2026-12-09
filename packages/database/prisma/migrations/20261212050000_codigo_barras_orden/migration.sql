-- Codigos de barras por orden (formato nuevo de etiquetas de desposte y acondicionamiento):
--   pieza      = OP{orden}{estacion}{pesada 4 digitos}   ej. OP110001 = OP1, estacion 1, pesada 1
--   canastilla = OP{orden}{estacion}C{consecutivo 4 digitos}
-- La pesada es un consecutivo por orden y estacion, sin importar el producto. Esta tabla guarda
-- el ultimo numero entregado por orden (OP u OC), estacion y clase (P pieza / C canastilla).
-- Los codigos anteriores de 8 digitos siguen siendo validos. Solo cambios aditivos.
CREATE TABLE IF NOT EXISTS "codigo_barras_secuencia_orden" (
  "orden_id" UUID NOT NULL,
  "estacion" INTEGER NOT NULL,
  "clase" TEXT NOT NULL,
  "ultimo" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "codigo_barras_secuencia_orden_pkey" PRIMARY KEY ("orden_id", "estacion", "clase")
);