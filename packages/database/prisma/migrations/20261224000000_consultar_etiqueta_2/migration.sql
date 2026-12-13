-- Consultar etiqueta 2.0.
-- 1) Reimpresiones de acondicionamiento (pieza o canastilla), igual que rotulado_reimpresion.
CREATE TABLE "acondicionamiento_reimpresion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "plant_id" UUID NOT NULL,
  "conditioning_order_id" UUID NOT NULL,
  "tipo" TEXT NOT NULL,
  "codigo" TEXT NOT NULL,
  "etiqueta_id" UUID,
  "canastilla_id" UUID,
  "estacion" TEXT,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "acondicionamiento_reimpresion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "acondicionamiento_reimpresion_conditioning_order_id_idx" ON "acondicionamiento_reimpresion"("conditioning_order_id");
CREATE INDEX "acondicionamiento_reimpresion_etiqueta_id_idx" ON "acondicionamiento_reimpresion"("etiqueta_id");
CREATE INDEX "acondicionamiento_reimpresion_canastilla_id_idx" ON "acondicionamiento_reimpresion"("canastilla_id");

-- 2) Eliminaciones de etiquetas del inventario: quién la pidió, qué supervisor autorizó con su PIN,
--    motivo e impacto; y si se restauró. 	ipo + etiqueta_id apuntan a rotulado_etiqueta o
--    acondicionamiento_etiqueta (sin FK: dos tablas).
CREATE TABLE "etiqueta_eliminacion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "plant_id" UUID NOT NULL,
  "tipo" TEXT NOT NULL,
  "etiqueta_id" UUID NOT NULL,
  "canastilla_id" UUID,
  "codigo" TEXT,
  "motivo" TEXT NOT NULL,
  "impacto" TEXT,
  "solicito_id" UUID NOT NULL,
  "autorizo_id" UUID,
  "restaurada_at" TIMESTAMPTZ(6),
  "restaurada_by" UUID,
  "restaurada_motivo" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "etiqueta_eliminacion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "etiqueta_eliminacion_etiqueta_id_idx" ON "etiqueta_eliminacion"("etiqueta_id");
CREATE INDEX "etiqueta_eliminacion_canastilla_id_idx" ON "etiqueta_eliminacion"("canastilla_id");