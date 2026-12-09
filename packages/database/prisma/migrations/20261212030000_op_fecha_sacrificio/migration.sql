-- Fecha de sacrificio fijada a mano en la orden de producción / acondicionamiento (SIGPRO Web →
-- Registrar/Editar OP). Si es NULL la estación la sigue calculando: desposte = canal más antigua
-- de la OD; acondicionamiento = la de las postas que entran. Solo cambios aditivos.
ALTER TABLE "production_order" ADD COLUMN IF NOT EXISTS "fecha_sacrificio" DATE;
ALTER TABLE "conditioning_order" ADD COLUMN IF NOT EXISTS "fecha_sacrificio" DATE;