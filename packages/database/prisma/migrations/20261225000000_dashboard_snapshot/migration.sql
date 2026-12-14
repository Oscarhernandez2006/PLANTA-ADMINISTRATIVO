-- Dashboard 2.0: foto diaria del resumen ejecutivo y de las alertas de cada planta, para saber
-- desde cuándo está cada alerta, cuántas veces vuelve y comparar con días anteriores.
CREATE TABLE "dashboard_snapshot" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "plant_id" UUID NOT NULL,
  "fecha" DATE NOT NULL,
  "kpis" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "alertas" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "dashboard_snapshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dashboard_snapshot_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "dashboard_snapshot_plant_id_fecha_key" ON "dashboard_snapshot"("plant_id", "fecha");
