-- Correcciones del peso de la piel (módulo Pieles): peso anterior y nuevo, quién y cuándo.
CREATE TABLE IF NOT EXISTS "piel_edicion" (
    "id" UUID NOT NULL,
    "evento_id" UUID NOT NULL,
    "peso_anterior_kg" DECIMAL(12,2) NOT NULL,
    "peso_nuevo_kg" DECIMAL(12,2) NOT NULL,
    "edited_by" UUID NOT NULL,
    "edited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "piel_edicion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "piel_edicion_evento_id_idx" ON "piel_edicion"("evento_id");

ALTER TABLE "piel_edicion" ADD CONSTRAINT "piel_edicion_evento_id_fkey"
  FOREIGN KEY ("evento_id") REFERENCES "orden_beneficio_evento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
