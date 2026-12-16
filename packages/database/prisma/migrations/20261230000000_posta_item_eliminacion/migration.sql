-- Producto recibido en posta eliminado del inventario: el registro se conserva con quién, cuándo y por qué.
ALTER TABLE "posta_receipt_item" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ(6);
ALTER TABLE "posta_receipt_item" ADD COLUMN IF NOT EXISTS "deleted_by" UUID;
ALTER TABLE "posta_receipt_item" ADD COLUMN IF NOT EXISTS "motivo_eliminacion" TEXT;
