-- Dueño de la canal tras un traslado a la bodega de otro cliente (null = el de la orden de beneficio). Solo agrega una columna.
ALTER TABLE "canal_pieza" ADD COLUMN IF NOT EXISTS "cliente" TEXT;
