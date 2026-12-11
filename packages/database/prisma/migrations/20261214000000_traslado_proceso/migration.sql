-- Traslado Porcionado / Traslado Inyectado: la orden de traslado (OT) guarda el tipo de
-- acondicionamiento de su OC para saber en qué módulo de la estación se registra. Aditivo.
ALTER TABLE "transfer_order" ADD COLUMN IF NOT EXISTS "proceso" "ConditioningProceso" NOT NULL DEFAULT 'porcionado';
-- Las OT existentes toman el tipo de su OC (si tiene varias, prima porcionado).
UPDATE "transfer_order" t SET "proceso" = 'inyectado'
WHERE EXISTS (SELECT 1 FROM "conditioning_order" o WHERE o."transfer_order_id" = t."id" AND o."deleted_at" IS NULL AND o."proceso" = 'inyectado')
  AND NOT EXISTS (SELECT 1 FROM "conditioning_order" o WHERE o."transfer_order_id" = t."id" AND o."deleted_at" IS NULL AND o."proceso" = 'porcionado');
CREATE INDEX IF NOT EXISTS "transfer_order_plant_id_proceso_status_idx" ON "transfer_order"("plant_id", "proceso", "status");