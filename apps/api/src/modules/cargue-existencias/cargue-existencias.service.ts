import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { CAVAS } from '../inventario/general-canales.service';
import type { CrearCargueDto } from './cargue-existencias.dto';

export const MODULO_CARGUE_CANALES = '/recibo-materia-prima/cargue-existencias-canales';

/** Cavas de la planta que admiten canales recibidas (se guardan por número: CAVA 5 → 5). */
export const CAVAS_CARGUE = CAVAS.map((c) => c.match(/^CAVA (\d+)$/)?.[1])
  .filter((n): n is string => !!n)
  .map(Number);

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ARCHIVO = 15 * 1024 * 1024;
const normalizar = (b: string) => b.trim().toUpperCase();
const kg = (n: Prisma.Decimal | number | null | undefined) => Math.round(Number(n ?? 0) * 100) / 100;
/** Canales equivalentes: canal completa 1, media canal 0,5 (misma regla del inventario de canales). */
const canalesEq = (tipos: (string | null | undefined)[]) =>
  Math.round(tipos.reduce((s, t) => s + (/MEDIA/i.test(t ?? '') ? 0.5 : 1), 0) * 10) / 10;

function decodificar(base64: string, tipo: 'Excel' | 'PDF') {
  const limpio = base64.replace(/^data:[^,]*,/, '');
  const buffer = Buffer.from(limpio, 'base64');
  if (!buffer.length) throw new BadRequestException(`El archivo ${tipo} está vacío.`);
  if (buffer.length > MAX_ARCHIVO) throw new BadRequestException(`El archivo ${tipo} supera los 15 MB.`);
  if (tipo === 'PDF' && buffer.subarray(0, 4).toString() !== '%PDF') {
    throw new BadRequestException('El soporte debe ser un archivo PDF.');
  }
  return buffer;
}

/**
 * 02. Recibo de materia prima → Cargue de existencias canales. Ingresa al inventario las canales
 * de un reporte de otro software (Excel de FrigoAPP): crea un recibo de canales (RC) cerrado en la
 * bodega elegida, con una pieza por canal pistoleable por su barcode original, y deja el Excel y el
 * PDF como soporte. Cada cargue lleva su consecutivo CE para la trazabilidad.
 */
@Injectable()
export class CargueExistenciasService {
  constructor(private readonly prisma: PrismaService) {}

  /** Clientes activos con sus bodegas activas y el próximo consecutivo. */
  async opciones(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_CARGUE_CANALES);
    const [clientes, agg] = await Promise.all([
      this.prisma.cliente.findMany({
        where: { active: true },
        orderBy: { concepto: 'asc' },
        select: { id: true, concepto: true, nit: true, bodegas: { where: { active: true }, orderBy: { nombre: 'asc' }, select: { id: true, nombre: true } } },
      }),
      this.prisma.cargueExistencia.aggregate({ _max: { ceNumber: true }, where: { plantId: ctx.plantId } }),
    ]);
    return { siguiente: (agg._max.ceNumber ?? 0) + 1, cavas: CAVAS_CARGUE, clientes };
  }

  /** Barcodes que ya están en el inventario de canales (recibidos y sin salir). */
  async enInventario(ctx: AuthContext, barcodes: string[]) {
    await asegurarModulo(this.prisma, ctx, MODULO_CARGUE_CANALES);
    return this.duplicados(this.prisma, ctx.plantId, barcodes);
  }

  private async duplicados(db: PrismaService | Prisma.TransactionClient, plantId: string, barcodes: string[]) {
    const lista = [...new Set(barcodes.map(normalizar).filter(Boolean))];
    if (!lista.length) return [];
    const rows = await db.canalReceiptItem.findMany({
      where: {
        plantId,
        barcodeExterno: { in: lista },
        dispatchOrderId: null,
        canalDispatchOrderId: null,
        receiptOrder: { deletedAt: null },
      },
      select: { barcodeExterno: true, receiptOrder: { select: { receiptNumber: true, cargueExistencia: { select: { ceNumber: true } } } } },
    });
    return rows.map((r) => ({
      barcode: r.barcodeExterno!,
      orden: r.receiptOrder.cargueExistencia ? `CE${r.receiptOrder.cargueExistencia.ceNumber}` : `RC${r.receiptOrder.receiptNumber}`,
    }));
  }

  async crear(ctx: AuthContext, dto: CrearCargueDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CARGUE_CANALES);
    const bodega = await this.prisma.bodega.findFirst({
      where: { id: dto.bodegaId, clienteId: dto.clienteId, active: true, cliente: { active: true } },
      select: { id: true, nombre: true, cliente: { select: { concepto: true } } },
    });
    if (!bodega) throw new BadRequestException('La bodega no pertenece al cliente o está inactiva.');
    if (!CAVAS_CARGUE.includes(dto.cava)) throw new BadRequestException('Selecciona una cava de la planta.');

    const vistos = new Set<string>();
    for (const f of dto.filas) {
      const b = normalizar(f.barcode);
      if (!b) throw new BadRequestException(`La fila ${f.n} no tiene barcode.`);
      if (vistos.has(b)) throw new BadRequestException(`El barcode ${b} está repetido en el archivo.`);
      vistos.add(b);
    }
    const excel = decodificar(dto.excel.base64, 'Excel');
    const pdf = decodificar(dto.pdf.base64, 'PDF');
    const pesoKg = kg(dto.filas.reduce((s, f) => s + f.frioKg, 0));
    const fechaReporte = dto.fechaReporte && ISO.test(dto.fechaReporte) ? dto.fechaReporte : null;
    const hoy = plantDateOnly(plantToday());

    return this.prisma.$transaction(
      async (tx) => {
        const dup = await this.duplicados(tx, ctx.plantId, [...vistos]);
        if (dup.length) {
          throw new ConflictException(
            `Estas canales ya están en el inventario: ${dup.slice(0, 10).map((d) => `${d.barcode} (${d.orden})`).join(', ')}${dup.length > 10 ? ` y ${dup.length - 10} más` : ''}.`,
          );
        }
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:rc`}))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:ce`}))`;
        const [aggRc, aggCe] = await Promise.all([
          tx.canalReceiptOrder.aggregate({ _max: { receiptNumber: true }, where: { plantId: ctx.plantId } }),
          tx.cargueExistencia.aggregate({ _max: { ceNumber: true }, where: { plantId: ctx.plantId } }),
        ]);
        const ahora = new Date();
        const recibo = await tx.canalReceiptOrder.create({
          data: {
            plantId: ctx.plantId,
            receiptNumber: (aggRc._max.receiptNumber ?? 0) + 1,
            registrationDate: hoy,
            processDate: fechaReporte ? plantDateOnly(fechaReporte) : hoy,
            clienteId: dto.clienteId,
            bodegaId: bodega.id,
            status: DispatchOrderStatus.facturado,
            createdById: ctx.userId,
            cerradaAt: ahora,
            cerradaById: ctx.userId,
          },
          select: { id: true, receiptNumber: true },
        });
        const documento = await tx.canalReceiptDocumento.create({
          data: {
            plantId: ctx.plantId,
            receiptOrderId: recibo.id,
            numeroDespacho: dto.numeroReporte?.trim() || null,
            nombreArchivo: dto.excel.nombre,
            canales: dto.filas.length,
            pesoKg: new Prisma.Decimal(pesoKg),
            pdf: new Uint8Array(pdf),
            excel: new Uint8Array(excel),
            createdById: ctx.userId,
          },
          select: { id: true },
        });
        await tx.canalReceiptItem.createMany({
          data: dto.filas.map((f, i) => ({
            receiptOrderId: recibo.id,
            plantId: ctx.plantId,
            codigo: i + 1,
            cava: dto.cava,
            pesoKg: new Prisma.Decimal(f.frioKg),
            guia: dto.numeroReporte?.trim() || null,
            lote: f.lote?.trim() || null,
            identificacion: f.codigo?.trim() || null,
            documentoId: documento.id,
            barcodeExterno: normalizar(f.barcode),
            productoExterno: f.tipo.trim().toUpperCase(),
            fechaBeneficio: f.fecha && ISO.test(f.fecha) ? plantDateOnly(f.fecha) : null,
            createdById: ctx.userId,
            createdAt: ahora,
          })),
        });
        const cargue = await tx.cargueExistencia.create({
          data: {
            plantId: ctx.plantId,
            ceNumber: (aggCe._max.ceNumber ?? 0) + 1,
            receiptOrderId: recibo.id,
            documentoId: documento.id,
            clienteId: dto.clienteId,
            bodegaId: bodega.id,
            cava: dto.cava,
            numeroReporte: dto.numeroReporte?.trim() || null,
            fechaReporte: fechaReporte ? plantDateOnly(fechaReporte) : null,
            canales: dto.filas.length,
            pesoKg: new Prisma.Decimal(pesoKg),
            observaciones: dto.observaciones?.trim() || null,
            createdById: ctx.userId,
          },
          select: { id: true, ceNumber: true },
        });
        return {
          id: cargue.id,
          ceNumber: cargue.ceNumber,
          rcNumber: recibo.receiptNumber,
          cliente: bodega.cliente.concepto,
          bodega: bodega.nombre,
          piezas: dto.filas.length,
          canales: canalesEq(dto.filas.map((f) => f.tipo)),
          pesoKg,
        };
      },
      { timeout: 60_000 },
    );
  }

  /** Historial de cargues (trazabilidad) por rango de fecha de registro. */
  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CARGUE_CANALES);
    const hasta = hastaParam && ISO.test(hastaParam) ? hastaParam : plantToday();
    const desde = desdeParam && ISO.test(desdeParam) ? desdeParam : `${hasta.slice(0, 7)}-01`;
    const rows = await this.prisma.cargueExistencia.findMany({
      where: {
        plantId: ctx.plantId,
        createdAt: { gte: new Date(`${desde}T05:00:00.000Z`), lt: new Date(Date.parse(`${hasta}T05:00:00.000Z`) + 86_400_000) },
      },
      orderBy: { ceNumber: 'desc' },
      select: {
        id: true, ceNumber: true, cava: true, numeroReporte: true, fechaReporte: true, canales: true, pesoKg: true, observaciones: true, createdAt: true, createdById: true,
        documento: { select: { nombreArchivo: true } },
        receiptOrder: {
          select: {
            receiptNumber: true,
            cliente: { select: { concepto: true } },
            bodega: { select: { nombre: true } },
            items: { select: { dispatchOrderId: true, canalDispatchOrderId: true, productoExterno: true } },
          },
        },
      },
    });
    const usuarios = await this.nombres([...new Set(rows.map((r) => r.createdById))]);
    return {
      desde,
      hasta,
      filas: rows.map((r) => {
        const salidas = r.receiptOrder.items.filter((i) => i.dispatchOrderId || i.canalDispatchOrderId).length;
        return {
          id: r.id,
          ceNumber: r.ceNumber,
          rcNumber: r.receiptOrder.receiptNumber,
          cliente: r.receiptOrder.cliente.concepto,
          bodega: r.receiptOrder.bodega?.nombre ?? '—',
          cava: r.cava,
          numeroReporte: r.numeroReporte,
          fechaReporte: r.fechaReporte?.toISOString().slice(0, 10) ?? null,
          piezas: r.canales,
          canales: canalesEq(r.receiptOrder.items.map((i) => i.productoExterno)),
          pesoKg: kg(r.pesoKg),
          enInventario: r.canales - salidas,
          salidas,
          archivo: r.documento.nombreArchivo,
          observaciones: r.observaciones,
          creadoAt: r.createdAt.toISOString(),
          usuario: usuarios.get(r.createdById) ?? '—',
        };
      }),
    };
  }

  /** Detalle del cargue: canal por canal con su estado actual. */
  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CARGUE_CANALES);
    const c = await this.prisma.cargueExistencia.findFirst({
      where: { id, plantId: ctx.plantId },
      select: {
        ceNumber: true, receiptOrder: {
          select: {
            receiptNumber: true,
            items: {
              orderBy: { codigo: 'asc' },
              select: {
                codigo: true, barcodeExterno: true, productoExterno: true, lote: true, identificacion: true, fechaBeneficio: true, pesoKg: true, despachoKg: true, despachadoAt: true,
                bodega: { select: { nombre: true } },
                dispatchOrder: { select: { odNumber: true } },
                canalDispatchOrder: { select: { dcNumber: true } },
              },
            },
          },
        },
      },
    });
    if (!c) throw new NotFoundException('Cargue no encontrado.');
    return c.receiptOrder.items.map((i) => ({
      n: i.codigo,
      barcode: i.barcodeExterno,
      tipo: i.productoExterno,
      lote: i.lote,
      codigoAnimal: i.identificacion,
      fechaSacrificio: i.fechaBeneficio?.toISOString().slice(0, 10) ?? null,
      kg: kg(i.pesoKg),
      estado: i.dispatchOrder
        ? `Despachada a proceso · OD${i.dispatchOrder.odNumber}`
        : i.canalDispatchOrder
          ? `Despachada · DC${i.canalDispatchOrder.dcNumber}`
          : `En inventario${i.bodega ? ` · ${i.bodega.nombre}` : ''}`,
      salida: !!(i.dispatchOrder || i.canalDispatchOrder),
      despachoKg: i.despachoKg == null ? null : kg(i.despachoKg),
    }));
  }

  /** Archivo soporte (Excel o PDF) del cargue. */
  async archivo(ctx: AuthContext, id: string, tipo: 'excel' | 'pdf') {
    await asegurarModulo(this.prisma, ctx, MODULO_CARGUE_CANALES);
    const c = await this.prisma.cargueExistencia.findFirst({
      where: { id, plantId: ctx.plantId },
      select: { ceNumber: true, documento: { select: { nombreArchivo: true, pdf: true, excel: true } } },
    });
    if (!c) throw new NotFoundException('Cargue no encontrado.');
    const data = tipo === 'pdf' ? c.documento.pdf : c.documento.excel;
    if (!data) throw new NotFoundException('El cargue no tiene ese archivo.');
    const nombre = tipo === 'pdf' ? `CE${c.ceNumber}-soporte.pdf` : c.documento.nombreArchivo || `CE${c.ceNumber}.xls`;
    return { buffer: Buffer.from(data), nombre };
  }

  private async nombres(ids: string[]) {
    const users = ids.length ? await this.prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}
