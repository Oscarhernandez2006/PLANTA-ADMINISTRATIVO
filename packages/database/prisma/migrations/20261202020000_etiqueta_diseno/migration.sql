-- Diseño con que se imprimió cada etiqueta: las existentes quedan en el diseño anterior (1).
ALTER TABLE "rotulado_etiqueta" ADD COLUMN "diseno" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "rotulado_canastilla" ADD COLUMN "diseno" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "acondicionamiento_etiqueta" ADD COLUMN "diseno" INTEGER NOT NULL DEFAULT 1;
