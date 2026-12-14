import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

/* Bitácora propia de las órdenes de producción (OP de desposte / OC de acondicionamiento):
 * la escriben Registrar y Editar; la leen la ficha y los informes de producción junto con la
 * bitácora que se reconstruye de los registros (regla fantasma al mostrarla). */

export type ServicioOrden = 'desposte' | 'acondicionamiento' | 'despacho';

export const anotarOP = (db: PrismaService | Prisma.TransactionClient, servicio: ServicioOrden, ordenId: string, userId: string, accion: string, detalle: string, motivo?: string | null) =>
  db.ordenProduccionBitacora.create({ data: { servicio, ordenId, accion, detalle, motivo: motivo?.trim() || null, userId } });

export const bitacoraOP = (db: PrismaService | Prisma.TransactionClient, servicio: ServicioOrden, ordenId: string) =>
  db.ordenProduccionBitacora.findMany({ where: { servicio, ordenId }, orderBy: { createdAt: 'asc' } });
