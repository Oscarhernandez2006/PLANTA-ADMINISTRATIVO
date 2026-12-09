-- RETOMA en etiquetado (desposte y acondicionamiento): la etiqueta se marca y su inventario va a la
-- bodega de retoma de Agropecuaria Santacruz (codigo 17) aunque la orden sea de otro cliente. Solo aditivo.
ALTER TABLE "rotulado_etiqueta" ADD COLUMN IF NOT EXISTS "retoma" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "acondicionamiento_etiqueta" ADD COLUMN IF NOT EXISTS "retoma" BOOLEAN NOT NULL DEFAULT false;