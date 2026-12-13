-- Bitácora de la guía de movilización (Peso en Camión): creada, editada, cerrada… con el detalle,
-- el motivo, quién y cuándo (Editar guía 2.0).
CREATE TABLE "peso_camion_bitacora" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "peso_camion_id" UUID NOT NULL,
  "accion" TEXT NOT NULL,
  "detalle" TEXT NOT NULL,
  "motivo" TEXT,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "peso_camion_bitacora_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "peso_camion_bitacora_peso_camion_id_fkey" FOREIGN KEY ("peso_camion_id") REFERENCES "peso_camion"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "peso_camion_bitacora_peso_camion_id_created_at_idx" ON "peso_camion_bitacora"("peso_camion_id", "created_at");