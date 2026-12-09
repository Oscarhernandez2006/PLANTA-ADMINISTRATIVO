-- Diagnóstico de estaciones: IP, quién asignó el número, info del equipo y último reporte.
ALTER TABLE "estacion" ADD COLUMN IF NOT EXISTS "ip" TEXT;
ALTER TABLE "estacion" ADD COLUMN IF NOT EXISTS "asignado_por" TEXT;
ALTER TABLE "estacion" ADD COLUMN IF NOT EXISTS "info" JSONB;
ALTER TABLE "estacion" ADD COLUMN IF NOT EXISTS "ultimo_reporte" TIMESTAMPTZ(6);
