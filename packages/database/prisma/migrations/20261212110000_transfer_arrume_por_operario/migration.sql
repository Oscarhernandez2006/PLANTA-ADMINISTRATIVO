BEGIN;

LOCK TABLE "arrume" IN ACCESS EXCLUSIVE MODE;

WITH numerados AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "transfer_order_id" ORDER BY "created_at", "id"
  ) AS numero
  FROM "arrume"
  WHERE "transfer_order_id" IS NOT NULL
)
UPDATE "arrume" AS a SET "numero" = n.numero
FROM numerados AS n WHERE a."id" = n."id";

ALTER TABLE "arrume" ADD CONSTRAINT "arrume_ot_numero_check"
  CHECK ("transfer_order_id" IS NULL OR "numero" > 0 AND "numero" IS NOT NULL);
CREATE UNIQUE INDEX "arrume_ot_numero_key"
  ON "arrume" ("transfer_order_id", "numero")
  WHERE "transfer_order_id" IS NOT NULL;
DROP INDEX IF EXISTS "arrume_abierto_ot_key";
CREATE UNIQUE INDEX "arrume_abierto_ot_operario_key"
  ON "arrume" ("transfer_order_id", "created_by")
  WHERE "terminado_at" IS NULL AND "transfer_order_id" IS NOT NULL;

COMMIT;
