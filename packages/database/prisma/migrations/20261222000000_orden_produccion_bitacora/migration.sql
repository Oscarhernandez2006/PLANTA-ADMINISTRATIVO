-- Bitácora propia de las órdenes de producción (OP de desposte y OC de acondicionamiento):
-- registrada, editada, cerrada, preparación… con detalle, motivo, quién y cuándo (Registrar 2.0).
-- `servicio` + `orden_id` apuntan a production_order o conditioning_order (sin FK: dos tablas).
CREATE TABLE "orden_produccion_bitacora" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "servicio" TEXT NOT NULL,
  "orden_id" UUID NOT NULL,
  "accion" TEXT NOT NULL,
  "detalle" TEXT NOT NULL,
  "motivo" TEXT,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "orden_produccion_bitacora_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "orden_produccion_bitacora_servicio_orden_id_created_at_idx" ON "orden_produccion_bitacora"("servicio", "orden_id", "created_at");