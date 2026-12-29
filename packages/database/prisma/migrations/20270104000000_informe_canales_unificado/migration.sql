-- Despacho: "Informe canal caliente" e "Informe canal fría" pasan a ser un solo módulo
-- "Informe canales" (/despacho/informe-canales). Quien tenía cualquiera de los dos conserva el acceso.
UPDATE "app_user"
SET "modulos" = array_append(
      array_remove(array_remove("modulos", '/despacho/informe-canal-caliente'), '/despacho/informe-canal-fria'),
      '/despacho/informe-canales')
WHERE "modulos" && ARRAY['/despacho/informe-canal-caliente', '/despacho/informe-canal-fria']::TEXT[]
  AND NOT ('/despacho/informe-canales' = ANY("modulos"));

UPDATE "app_user"
SET "modulos" = array_remove(array_remove("modulos", '/despacho/informe-canal-caliente'), '/despacho/informe-canal-fria')
WHERE "modulos" && ARRAY['/despacho/informe-canal-caliente', '/despacho/informe-canal-fria']::TEXT[];