BEGIN;

LOCK TABLE "arrume" IN ACCESS EXCLUSIVE MODE;
ALTER TABLE "arrume" ADD COLUMN "numero" INTEGER;

WITH numerados AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "canal_dispatch_order_id" ORDER BY "created_at", "id"
  ) AS numero
  FROM "arrume"
  WHERE "canal_dispatch_order_id" IS NOT NULL
)
UPDATE "arrume" AS a SET "numero" = n.numero
FROM numerados AS n WHERE a."id" = n."id";

ALTER TABLE "arrume" ADD CONSTRAINT "arrume_dc_numero_check"
  CHECK ("canal_dispatch_order_id" IS NULL OR "numero" > 0 AND "numero" IS NOT NULL);
CREATE UNIQUE INDEX "arrume_dc_numero_key"
  ON "arrume" ("canal_dispatch_order_id", "numero")
  WHERE "canal_dispatch_order_id" IS NOT NULL;
DROP INDEX IF EXISTS "arrume_abierto_dc_key";
CREATE UNIQUE INDEX "arrume_abierto_dc_operario_key"
  ON "arrume" ("canal_dispatch_order_id", "created_by")
  WHERE "terminado_at" IS NULL AND "canal_dispatch_order_id" IS NOT NULL;

COMMIT;
