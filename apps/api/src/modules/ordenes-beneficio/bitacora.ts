import type { Prisma } from '@prisma/client';

/** Deja constancia en la bitácora de la orden de beneficio (Registrar OB 2.0): quién, qué y por qué. */
export const anotar = (tx: Prisma.TransactionClient, ordenBeneficioId: string, userId: string, accion: string, detalle: string, motivo?: string | null) =>
  tx.ordenBeneficioBitacora.create({ data: { ordenBeneficioId, accion, detalle, motivo: motivo?.trim() || null, userId } });
