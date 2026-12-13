-- Editar guía 2.0: fechas de la guía ICA (expedición y vencimiento, digitadas) y documentos
-- adjuntos (la guía escaneada en PDF desde el celular o el computador).
ALTER TABLE "peso_camion" ADD COLUMN "guia_expedicion" DATE;
ALTER TABLE "peso_camion" ADD COLUMN "guia_vence" DATE;

CREATE TABLE "peso_camion_adjunto" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "peso_camion_id" UUID NOT NULL,
  "nombre" TEXT NOT NULL,
  "mime" TEXT NOT NULL,
  "bytes" INTEGER NOT NULL,
  "paginas" INTEGER,
  "ruta" TEXT NOT NULL,
  "descripcion" TEXT,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMPTZ(6),
  CONSTRAINT "peso_camion_adjunto_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "peso_camion_adjunto_peso_camion_id_fkey" FOREIGN KEY ("peso_camion_id") REFERENCES "peso_camion"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "peso_camion_adjunto_peso_camion_id_idx" ON "peso_camion_adjunto"("peso_camion_id");