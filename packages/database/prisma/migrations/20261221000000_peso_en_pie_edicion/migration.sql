-- Corrección del peso en pie de un animal desde Editar canal caliente 2.0: peso antes y después,
-- motivo, quién y cuándo (igual que piel_edicion y canal_pieza_edicion).
CREATE TABLE "peso_en_pie_edicion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "peso_en_pie_id" UUID NOT NULL,
  "peso_anterior_kg" DECIMAL(12,2),
  "peso_nuevo_kg" DECIMAL(12,2) NOT NULL,
  "motivo" TEXT,
  "edited_by" UUID NOT NULL,
  "edited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "peso_en_pie_edicion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "peso_en_pie_edicion_peso_en_pie_id_fkey" FOREIGN KEY ("peso_en_pie_id") REFERENCES "peso_en_pie"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "peso_en_pie_edicion_peso_en_pie_id_idx" ON "peso_en_pie_edicion"("peso_en_pie_id");