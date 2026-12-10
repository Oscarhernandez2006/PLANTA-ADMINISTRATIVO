-- Turno diario del animal asignado por el Box en el orden en que se tumban.
-- Los eventos existentes conservan el número que ya mostraban (acumulado de
-- las órdenes previas del mismo día, por referencia, + secuencia del animal).
BEGIN;

ALTER TABLE "orden_beneficio_evento" ADD COLUMN IF NOT EXISTS "turno_dia" INTEGER;

WITH base AS (
  SELECT "id",
         COALESCE(SUM("animal_count") OVER (
           PARTITION BY "plant_id", "date" ORDER BY "reference"
           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
         ), 0) AS base
  FROM "orden_beneficio"
  WHERE "deleted_at" IS NULL
)
UPDATE "orden_beneficio_evento" AS e SET "turno_dia" = b.base + e."sequence"
FROM base AS b
WHERE b."id" = e."orden_beneficio_id" AND e."turno_dia" IS NULL;

COMMIT;