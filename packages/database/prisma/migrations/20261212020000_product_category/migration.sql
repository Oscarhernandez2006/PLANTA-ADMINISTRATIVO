-- 12. Categorías de producto (FrigoAPP): código + nombre por planta. Product.categoria sigue
-- guardando el nombre. Solo cambios aditivos; se siembran las categorías actuales de FrigoAPP.
CREATE TABLE IF NOT EXISTS "product_category" (
  "id"         UUID NOT NULL DEFAULT gen_random_uuid(),
  "plant_id"   UUID NOT NULL,
  "codigo"     TEXT NOT NULL,
  "nombre"     TEXT NOT NULL,
  "active"     BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_category_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "product_category_plant_id_codigo_key" ON "product_category"("plant_id", "codigo");
CREATE UNIQUE INDEX IF NOT EXISTS "product_category_plant_id_nombre_key" ON "product_category"("plant_id", "nombre");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_category_plant_id_fkey') THEN
    ALTER TABLE "product_category"
      ADD CONSTRAINT "product_category_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- Categorías de FrigoAPP (código, categoría) para cada planta.
INSERT INTO "product_category" ("plant_id", "codigo", "nombre")
SELECT p."id", c."codigo", c."nombre"
FROM "plant" p
CROSS JOIN (VALUES
  ('0',  'PRODUCTO EN PROCESO'),
  ('10', 'RES EN PIE O EN CANAL'),
  ('11', 'RES CARNES FINAS'),
  ('12', 'RES CARNE DE PRIMERA - TRASERA'),
  ('13', 'RES CARNES DE SEGUNDA - DELANTERA'),
  ('14', 'RES CARNES DE TERCERA - LIMPIEZA'),
  ('15', 'RES CORTES CON HUESO'),
  ('16', 'RES VISCERAS COMPLETAS'),
  ('17', 'RES SUBPRODUCTOS'),
  ('18', 'RES PRODUCTOS TERMINADOS')
) AS c("codigo", "nombre")
ON CONFLICT DO NOTHING;