-- Fecha y hora en que se tomó el peso de báscula de entrada y el de salida del camión.
ALTER TABLE "peso_camion" ADD COLUMN IF NOT EXISTS "entrada_at" TIMESTAMPTZ(6);
ALTER TABLE "peso_camion" ADD COLUMN IF NOT EXISTS "salida_at" TIMESTAMPTZ(6);

-- Guías anteriores: la entrada se pesa al registrar la guía, así que su hora es la de creación.
-- La hora de salida no se guardaba: queda vacía.
UPDATE "peso_camion" SET "entrada_at" = "created_at" WHERE "entrada" > 0 AND "entrada_at" IS NULL;
