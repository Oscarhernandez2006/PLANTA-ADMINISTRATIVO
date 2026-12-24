-- Liquidaciones: datos para SIESA que van en la hoja CANAL (factura del proveedor y NITs).
ALTER TABLE "liquidacion_ganado" ADD COLUMN "factura_proveedor" TEXT;
ALTER TABLE "liquidacion_ganado" ADD COLUMN "nit_proveedor" TEXT;
ALTER TABLE "liquidacion_ganado" ADD COLUMN "nit_flete" TEXT;
ALTER TABLE "liquidacion_ganado" ADD COLUMN "nit_comisionista" TEXT;