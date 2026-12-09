BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE "canal_pieza_edicion"
  ADD COLUMN IF NOT EXISTS "pieza_anterior" TEXT,
  ADD COLUMN IF NOT EXISTS "pieza_nueva" TEXT,
  ADD COLUMN IF NOT EXISTS "tipo_anterior" TEXT,
  ADD COLUMN IF NOT EXISTS "tipo_nuevo" TEXT,
  ADD COLUMN IF NOT EXISTS "observaciones_anterior" TEXT,
  ADD COLUMN IF NOT EXISTS "observaciones_nueva" TEXT;

COMMIT;