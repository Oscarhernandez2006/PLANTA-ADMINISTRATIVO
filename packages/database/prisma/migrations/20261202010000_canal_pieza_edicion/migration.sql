-- CreateTable
CREATE TABLE "canal_pieza_edicion" (
    "id" UUID NOT NULL,
    "canal_pieza_id" UUID NOT NULL,
    "peso_anterior_kg" DECIMAL(12,2) NOT NULL,
    "peso_nuevo_kg" DECIMAL(12,2) NOT NULL,
    "destino_anterior" TEXT,
    "destino_nuevo" TEXT,
    "edited_by" UUID NOT NULL,
    "edited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "canal_pieza_edicion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "canal_pieza_edicion_canal_pieza_id_idx" ON "canal_pieza_edicion"("canal_pieza_id");

-- AddForeignKey
ALTER TABLE "canal_pieza_edicion" ADD CONSTRAINT "canal_pieza_edicion_canal_pieza_id_fkey" FOREIGN KEY ("canal_pieza_id") REFERENCES "canal_pieza"("id") ON DELETE CASCADE ON UPDATE CASCADE;