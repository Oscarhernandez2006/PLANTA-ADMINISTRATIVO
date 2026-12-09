-- Cada estación llena su propia canastilla abierta (solo agrega columnas; null = canastillas anteriores).
ALTER TABLE "rotulado_canastilla" ADD COLUMN IF NOT EXISTS "estacion" TEXT;
ALTER TABLE "acondicionamiento_canastilla" ADD COLUMN IF NOT EXISTS "estacion" TEXT;
