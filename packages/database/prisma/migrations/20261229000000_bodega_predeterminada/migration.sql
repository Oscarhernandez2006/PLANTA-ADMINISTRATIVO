-- Bodega predeterminada del cliente: la que sale escogida en Canal caliente y en el etiquetado
-- (desposte y acondicionamiento). A lo sumo una por cliente.
ALTER TABLE "bodega" ADD COLUMN IF NOT EXISTS "predeterminada" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS "bodega_predeterminada_cliente_key" ON "bodega" ("cliente_id") WHERE "predeterminada";
