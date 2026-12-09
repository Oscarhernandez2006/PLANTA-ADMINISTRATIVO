-- PLU del cliente por producto (Configuracion -> Productos por cliente en SIGPRO Web).
-- Etiquetas ZPL e informes del cliente muestran este PLU; si es NULL se imprime el codigo global
-- del producto (asi Agropecuaria Santacruz sigue igual: su PLU es el codigo). El nombre que ve el
-- cliente sigue en ref_plu_sku. Solo cambios aditivos.
ALTER TABLE "cliente_producto" ADD COLUMN IF NOT EXISTS "plu" TEXT;

-- Los productos que no estaban asignados a ningun cliente pasan a Agropecuaria Santacruz.
INSERT INTO "cliente_producto" ("cliente_id", "product_id", "tipo")
SELECT c.id, p.id,
  CASE p.categoria
    WHEN 'PRODUCTO EN PROCESO' THEN 'EN PROCESO'
    WHEN 'RES SUBPRODUCTOS' THEN 'SUBPRODUCTO'
    WHEN 'RES PRODUCTOS TERMINADOS' THEN 'TERMINADO'
    ELSE 'MATERIA PRIMA'
  END
FROM "product" p
CROSS JOIN (SELECT id FROM "cliente" WHERE concepto = 'AGROPECUARIA SANTACRUZ' AND active ORDER BY created_at LIMIT 1) c
WHERE NOT EXISTS (SELECT 1 FROM "cliente_producto" cp WHERE cp.product_id = p.id)
ON CONFLICT DO NOTHING;