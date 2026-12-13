-- Planeación del sacrificio del día (Registrar OB 2.0): posición en la que se piensa sacrificar
-- la orden y corral del que sale, para que el Box lo vea en pantalla.
ALTER TABLE "orden_beneficio" ADD COLUMN "orden_dia" INTEGER;
ALTER TABLE "orden_beneficio" ADD COLUMN "corral_salida" TEXT;

-- Bitácora de la orden de beneficio: quién la abrió, editó, planeó o eliminó, con el detalle.
CREATE TABLE "orden_beneficio_bitacora" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "orden_beneficio_id" UUID NOT NULL,
  "accion" TEXT NOT NULL,
  "detalle" TEXT NOT NULL,
  "motivo" TEXT,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "orden_beneficio_bitacora_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "orden_beneficio_bitacora_orden_beneficio_id_fkey" FOREIGN KEY ("orden_beneficio_id") REFERENCES "orden_beneficio"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "orden_beneficio_bitacora_orden_beneficio_id_created_at_idx" ON "orden_beneficio_bitacora"("orden_beneficio_id", "created_at");