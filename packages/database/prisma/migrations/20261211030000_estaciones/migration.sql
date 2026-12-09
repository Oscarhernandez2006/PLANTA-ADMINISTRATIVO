-- Registro de estaciones de etiquetado: número único por planta (1-9) por equipo.
CREATE TABLE IF NOT EXISTS "estacion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "plant_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "equipo" TEXT NOT NULL,
    "mac" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "estacion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "estacion_plant_id_numero_key" ON "estacion"("plant_id", "numero");
CREATE UNIQUE INDEX IF NOT EXISTS "estacion_plant_id_equipo_key" ON "estacion"("plant_id", "equipo");

-- Estaciones de Desposte bovino ya en uso: el número es el de su nombre.
INSERT INTO "estacion" ("plant_id", "numero", "equipo")
SELECT p."id", n, 'BOV-DESPOSTE' || n
FROM "plant" p, generate_series(1, 6) AS n
WHERE p."code" = 'PL-001'
ON CONFLICT DO NOTHING;
