-- Historial de ediciones del histórico de beneficio (Informe consolidado histórico → editar lote):
-- una fila por campo cambiado, con el valor anterior y el nuevo, quién y cuándo.
CREATE TABLE "historico_beneficio_edicion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "historico_beneficio_id" UUID NOT NULL,
  "campo" TEXT NOT NULL,
  "valor_anterior" TEXT,
  "valor_nuevo" TEXT,
  "motivo" TEXT,
  "edited_by" UUID NOT NULL,
  "edited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "historico_beneficio_edicion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "historico_beneficio_edicion_historico_beneficio_id_fkey" FOREIGN KEY ("historico_beneficio_id") REFERENCES "historico_beneficio"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "historico_beneficio_edicion_historico_beneficio_id_edited_at_idx" ON "historico_beneficio_edicion"("historico_beneficio_id", "edited_at");