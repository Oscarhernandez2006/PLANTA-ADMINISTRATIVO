-- Cierre de la orden de acondicionamiento: quién y cuándo (igual que production_order).
ALTER TABLE conditioning_order ADD COLUMN IF NOT EXISTS cerrada_at TIMESTAMPTZ(6);
ALTER TABLE conditioning_order ADD COLUMN IF NOT EXISTS cerrada_by UUID;
