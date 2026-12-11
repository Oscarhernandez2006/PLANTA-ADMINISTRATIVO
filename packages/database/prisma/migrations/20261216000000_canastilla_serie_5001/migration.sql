-- Canastillas con su propio contador desde 5001 (sin letra). Los contadores de canastilla del
-- formato anterior con C (OP41C0003) se renombran para que no se continúen: sus códigos llevan la
-- letra impresa y no chocan con los nuevos.
UPDATE "codigo_barras_secuencia_orden" SET "clase" = 'C-LETRA' WHERE "clase" = 'C';