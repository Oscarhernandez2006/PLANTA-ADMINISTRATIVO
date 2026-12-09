-- Número de la guía de movilización: código INVIMA + consecutivo del año + año (2 dígitos), p. ej. 466BD-2-26.
-- El consecutivo vuelve a 1 cada año. Solo cambios aditivos (no borra datos).
ALTER TABLE "guia_transporte"
  ADD COLUMN IF NOT EXISTS "anio" INTEGER NOT NULL
  DEFAULT EXTRACT(YEAR FROM (now() AT TIME ZONE 'America/Bogota'))::int;
ALTER TABLE "guia_transporte" ADD COLUMN IF NOT EXISTS "codigo" TEXT;

UPDATE "guia_transporte" g SET "anio" = EXTRACT(YEAR FROM g."fecha")::int;

UPDATE "guia_transporte" g
SET "codigo" = COALESCE(NULLIF(substring(p."invima_registry" from 'INVIMA\s*:?\s*([A-Za-z0-9]+)'), ''), 'GM')
  || '-' || g."numero" || '-' || lpad((g."anio" % 100)::text, 2, '0')
FROM "plant" p
WHERE p."id" = g."plant_id" AND g."codigo" IS NULL;

-- El consecutivo es único por planta y año (antes, por planta).
DROP INDEX IF EXISTS "guia_transporte_plant_id_numero_key";
CREATE UNIQUE INDEX IF NOT EXISTS "guia_transporte_plant_id_anio_numero_key" ON "guia_transporte"("plant_id", "anio", "numero");
CREATE UNIQUE INDEX IF NOT EXISTS "guia_transporte_plant_id_codigo_key" ON "guia_transporte"("plant_id", "codigo");
