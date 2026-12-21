import { DispatchOrderStatus, type Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { vistaPorCliente } from '../../common/producto-cliente';

/*
 * Existencias de productos empacados en planta (misma regla que la estación, PLANTA
 * `inventarios.existenciasProductos`): etiquetas de desposte y de acondicionamiento que están en
 * una bodega y no han salido (ni ellas ni su canastilla) por despacho o traslado a proceso, y los
 * ítems de recibos en posta cerrados que no se han despachado. El dueño es el cliente de la bodega,
 * y el producto se muestra como lo ve ese cliente (su PLU y nombre; si no, los globales).
 */

export type TipoExistencia = 'desposte' | 'acondicionamiento' | 'posta';

export interface Existencia {
  id: string;
  tipo: TipoExistencia;
  codigo: string | null;
  canastillaId: string | null;
  canastilla: string | null;
  cliente: { id: string; nit: string | null; concepto: string };
  bodega: { id: string; code: number; nombre: string };
  producto: { id: string; codigo: string; nombre: string; categoria: string | null };
  orden: string;
  /** Cliente para el que se hizo la orden (columna "Desposte" de FrigoAPP). */
  ordenCliente: string;
  ref: string | null;
  fechaSacrificio: Date | null;
  fechaProceso: Date | null;
  fechaProduccion: Date | null;
  fechaVencimiento: Date | null;
  /** Cuándo entró al inventario: cierre de la canastilla (o fecha de proceso del recibo en posta). */
  entradaAt: Date | null;
  unidades: number;
  kg: number;
}

/*
 * Inventario = canastillas cerradas. Una etiqueta (paquete) solo cuenta cuando está en una
 * canastilla cerrada que no ha salido por despacho ni por traslado a proceso; las que siguen
 * sueltas o en canastilla abierta son "pendientes" (Embalaje → Etiquetas pendientes) y no se
 * muestran en ningún nivel del inventario.
 */
export const rotuladoLibre = { despacho: { is: null }, traslado: { is: null }, canastilla: { is: { cerradaAt: { not: null }, despacho: { is: null }, traslado: { is: null } } } } satisfies Prisma.RotuladoEtiquetaWhereInput;
export const acondLibre = { despacho: { is: null }, traslado: { is: null }, canastilla: { is: { cerradaAt: { not: null }, despacho: { is: null }, traslado: { is: null } } } } satisfies Prisma.AcondicionamientoEtiquetaWhereInput;
const reciboEnInventario = { deletedAt: null, status: DispatchOrderStatus.facturado, bodegaId: { not: null } };

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const dia = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const masAntigua = (a: string | null, b: string | null) => (a && b ? (a < b ? a : b) : (a ?? b));
/** Días de calendario entre dos fechas AAAA-MM-DD (negativo si `hasta` ya pasó). */
export const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

export async function existenciasProductos(prisma: PrismaService, ctx: AuthContext, filtro: { clienteId?: string; bodegaId?: string } = {}): Promise<Existencia[]> {
  const enBodega = filtro.bodegaId ? { bodegaId: filtro.bodegaId } : filtro.clienteId ? { bodega: { clienteId: filtro.clienteId } } : { bodegaId: { not: null } };
  // Recibo en posta: la bodega del registro (tras un TBB) o, si no tiene, la de su recibo.
  const enBodegaRecibo: Prisma.PostaReceiptItemWhereInput = filtro.bodegaId
    ? { OR: [{ bodegaId: filtro.bodegaId }, { bodegaId: null, receiptOrder: { bodegaId: filtro.bodegaId } }] }
    : filtro.clienteId
      ? { OR: [{ bodega: { clienteId: filtro.clienteId } }, { bodegaId: null, receiptOrder: { bodega: { clienteId: filtro.clienteId } } }] }
      : {};
  const sel = {
    id: true, codigo: true, netoKg: true, ref: true, fechaSacrificio: true, fechaEmpaque: true, fechaVencimiento: true,
    product: { select: { id: true, codigo: true, nombre: true, categoria: true } },
    bodega: { select: { id: true, code: true, nombre: true, cliente: { select: { id: true, nit: true, concepto: true } } } },
    canastilla: { select: { id: true, numero: true, codigo: true, cerradaAt: true } },
  } as const;
  const [etiquetas, acond, posta] = await Promise.all([
    prisma.rotuladoEtiqueta.findMany({ where: { plantId: ctx.plantId, deletedAt: null, ...enBodega, ...rotuladoLibre }, select: { ...sel, productionOrder: { select: { opNumber: true, processDate: true, cliente: { select: { concepto: true } } } } } }),
    prisma.acondicionamientoEtiqueta.findMany({ where: { plantId: ctx.plantId, deletedAt: null, ...enBodega, ...acondLibre }, select: { ...sel, conditioningOrder: { select: { ocNumber: true, processDate: true, cliente: { select: { concepto: true } } } } } }),
    prisma.postaReceiptItem.findMany({
      where: { plantId: ctx.plantId, deletedAt: null, traslado: { is: null }, receiptOrder: reciboEnInventario, ...enBodegaRecibo, despacho: { is: null } },
      select: {
        id: true, codigo: true, netoKg: true, piezas: true, lote: true, fechaSacrificio: true, fechaVencimiento: true,
        product: { select: { id: true, codigo: true, nombre: true, categoria: true } },
        bodega: { select: { id: true, code: true, nombre: true, cliente: { select: { id: true, nit: true, concepto: true } } } },
        receiptOrder: { select: { receiptNumber: true, processDate: true, cliente: { select: { concepto: true } }, bodega: { select: { id: true, code: true, nombre: true, cliente: { select: { id: true, nit: true, concepto: true } } } } } },
      },
    }),
  ]);
  const canastillaDe = (c: { numero: number; codigo: string | null } | null) => (c ? (c.codigo ?? `#${c.numero}`) : null);
  const filas: Existencia[] = [];
  for (const e of etiquetas) {
    if (!e.bodega) continue;
    filas.push({ id: e.id, tipo: 'desposte', codigo: e.codigo, canastillaId: e.canastilla?.id ?? null, canastilla: canastillaDe(e.canastilla), cliente: e.bodega.cliente, bodega: e.bodega, producto: e.product, orden: `OP${e.productionOrder.opNumber}`, ordenCliente: e.productionOrder.cliente.concepto, ref: e.ref, fechaSacrificio: e.fechaSacrificio, fechaProceso: e.productionOrder.processDate, fechaProduccion: e.fechaEmpaque, fechaVencimiento: e.fechaVencimiento, entradaAt: e.canastilla?.cerradaAt ?? null, unidades: 1, kg: Number(e.netoKg) });
  }
  for (const e of acond) {
    if (!e.bodega) continue;
    filas.push({ id: e.id, tipo: 'acondicionamiento', codigo: e.codigo, canastillaId: e.canastilla?.id ?? null, canastilla: canastillaDe(e.canastilla), cliente: e.bodega.cliente, bodega: e.bodega, producto: e.product, orden: `OC${e.conditioningOrder.ocNumber}`, ordenCliente: e.conditioningOrder.cliente.concepto, ref: e.ref, fechaSacrificio: e.fechaSacrificio, fechaProceso: e.conditioningOrder.processDate, fechaProduccion: e.fechaEmpaque, fechaVencimiento: e.fechaVencimiento, entradaAt: e.canastilla?.cerradaAt ?? null, unidades: 1, kg: Number(e.netoKg) });
  }
  for (const p of posta) {
    const bodega = p.bodega ?? p.receiptOrder.bodega;
    if (!bodega) continue;
    // Cada registro del recibo es una "canastilla" (rótulo FrigoAPP o RPn-NN): se traslada entre bodegas por sí solo.
    const rotulo = p.lote || `RP${p.receiptOrder.receiptNumber}-${String(p.codigo).padStart(2, '0')}`;
    filas.push({ id: p.id, tipo: 'posta', codigo: String(p.codigo), canastillaId: p.id, canastilla: rotulo, cliente: bodega.cliente, bodega, producto: p.product, orden: `RP${p.receiptOrder.receiptNumber}`, ordenCliente: p.receiptOrder.cliente.concepto, ref: p.lote, fechaSacrificio: p.fechaSacrificio, fechaProceso: p.receiptOrder.processDate, fechaProduccion: p.receiptOrder.processDate, fechaVencimiento: p.fechaVencimiento, entradaAt: p.receiptOrder.processDate, unidades: p.piezas, kg: Number(p.netoKg) });
  }
  // El dueño ve el producto con su PLU y nombre propios.
  const ver = await vistaPorCliente(prisma, filas.map((f) => ({ clienteId: f.cliente.id, productId: f.producto.id })));
  return filas.map((f) => ({ ...f, producto: { ...f.producto, ...ver(f.cliente.id, f.producto) } }));
}
