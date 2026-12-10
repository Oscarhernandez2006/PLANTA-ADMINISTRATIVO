import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import type { CrearOrdenInventarioDto, EditarOrdenInventarioDto } from './dto/logistica.dto';

export const MODULO_LOGISTICA_LISTAR = '/logistica/listar';
export const MODULO_LOGISTICA_REGISTRAR = '/logistica/registrar';
export const MODULO_LOGISTICA_EDITAR = '/logistica/editar';
// 08B Inventario → Punteo por lote: la misma OI pero por orden de producción (desposte).
export const MODULO_PUNTEO_LISTAR = '/inventario/punteo-lote/listar';
export const MODULO_PUNTEO_REGISTRAR = '/inventario/punteo-lote/registrar';
export const MODULO_PUNTEO_EDITAR = '/inventario/punteo-lote/editar';

/** Variante de la OI: por bodega (Logística) o por lote/OP (Inventario). */
export type TipoOI = 'bodega' | 'op';

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
const d = (x: Date) => x.toISOString().slice(0, 10);

/*
 * 07B Logística: órdenes de inventario (OI) = punteo de una bodega desde la terminal. Misma
 * tabla y mismas reglas que el API de la estación (PLANTA `inventory-order`): la OI congela la
 * existencia de la bodega al crearse (canastillas madre de desposte y acondicionamiento cuyos
 * empaques están en la bodega); la terminal puntea canastillas; lo que salió después queda como
 * "salió" y no cuenta como faltante. Estado: activo = abierta y visible en la terminal,
 * inactivo = no se muestra, facturado = punteo cerrado desde la terminal.
 */

/** Canastilla de desposte cerrada que sigue en inventario. */
const canastillaEnInventario = {
  cerradaAt: { not: null },
  codigo: { not: null },
  despacho: { is: null },
  traslado: { is: null },
} satisfies Prisma.RotuladoCanastillaWhereInput;
/** Canastilla de acondicionamiento cerrada que sigue en inventario. */
const acondCanastillaEnInventario = { cerradaAt: { not: null }, despacho: { is: null } } satisfies Prisma.AcondicionamientoCanastillaWhereInput;
/** Las canastillas no tienen bodega: están donde están sus empaques. */
const enBodega = (bodegaId: string) => ({ etiquetas: { some: { bodegaId, deletedAt: null } } });

const itemSelect = {
  id: true,
  punteadaAt: true,
  punteadaById: true,
  canastilla: {
    select: {
      id: true, codigo: true, numero: true, netoKg: true, unds: true, productId: true,
      tienda: { select: { codigo: true, nombre: true } },
      productionOrder: { select: { opNumber: true } },
      despacho: { select: { canalDispatchOrder: { select: { dcNumber: true } } } },
      traslado: { select: { transferOrder: { select: { otNumber: true } } } },
    },
  },
  acondCanastilla: {
    select: {
      id: true, codigo: true, numero: true, netoKg: true, unds: true, productId: true,
      conditioningOrder: { select: { ocNumber: true } },
      tienda: { select: { codigo: true, nombre: true } },
      despacho: { select: { canalDispatchOrder: { select: { dcNumber: true } } } },
    },
  },
} as const;
type ItemRow = Prisma.InventoryOrderItemGetPayload<{ select: typeof itemSelect }>;

@Injectable()
export class LogisticaService {
  constructor(private readonly prisma: PrismaService) {}

  /** Lista de órdenes de inventario (OI No., fecha de proceso, bodega u OP, estado), por rango de fecha y tipo. */
  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string, modulo = MODULO_LOGISTICA_LISTAR, tipo: TipoOI = 'bodega') {
    await asegurarModulo(this.prisma, ctx, modulo);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    const porOp = tipo === 'op';
    const [filas, clientes] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select oi.id, oi.oi_number, coalesce(oi.process_date, (oi.created_at at time zone 'America/Bogota')::date) fecha, oi.status::text status, oi.closed_at, oi.deleted_at,
               b.code bodega_code, b.nombre bodega, op.op_number, op.process_date op_fecha, c.concepto cliente, u.full_name creada_por,
               (select count(*) from inventory_order_item i where i.inventory_order_id = oi.id)::int canastillas,
               (select count(*) from inventory_order_item i where i.inventory_order_id = oi.id and i.punteada_at is not null)::int punteadas
        from inventory_order oi
        left join bodega b on b.id = oi.bodega_id
        left join production_order op on op.id = oi.production_order_id
        left join cliente c on c.id = coalesce(b.cliente_id, op.cliente_id)
        join app_user u on u.id = oi.created_by
        where oi.plant_id = ${ctx.plantId}::uuid and oi.deleted_at is null
          and ((${porOp}::boolean and oi.production_order_id is not null) or (not ${porOp}::boolean and oi.production_order_id is null))
          and coalesce(oi.process_date, (oi.created_at at time zone 'America/Bogota')::date) between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
        order by oi.oi_number desc`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct c.concepto cliente from inventory_order oi
        left join bodega b on b.id = oi.bodega_id left join production_order op on op.id = oi.production_order_id
        join cliente c on c.id = coalesce(b.cliente_id, op.cliente_id)
        where oi.plant_id = ${ctx.plantId}::uuid and oi.deleted_at is null
          and ((${porOp}::boolean and oi.production_order_id is not null) or (not ${porOp}::boolean and oi.production_order_id is null))
        order by 1`,
    ]);
    return {
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: clientes.map((c) => c.cliente),
      filas: filas.map((f) => ({
        id: String(f.id),
        oi: num(f.oi_number),
        fecha: d(f.fecha as Date),
        bodegaCode: f.bodega_code == null ? null : num(f.bodega_code),
        bodega: f.bodega ? String(f.bodega) : null,
        op: f.op_number == null ? null : num(f.op_number),
        opFecha: f.op_fecha ? d(f.op_fecha as Date) : null,
        cliente: f.cliente ? String(f.cliente) : null,
        estado: String(f.status) as 'activo' | 'inactivo' | 'facturado',
        cerradaAt: f.closed_at ? (f.closed_at as Date).toISOString() : null,
        creadaPor: String(f.creada_por),
        canastillas: num(f.canastillas),
        punteadas: num(f.punteadas),
      })),
    };
  }

  /** Inventario logística de una OI: por producto (existencia, verificado, diferencia) y sus canastillas. */
  async detalle(ctx: AuthContext, id: string, modulo = MODULO_LOGISTICA_LISTAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    const oi = await this.prisma.inventoryOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, oiNumber: true, status: true, processDate: true, createdAt: true, closedAt: true, closedById: true,
        bodega: { select: { id: true, code: true, nombre: true, cliente: { select: { id: true, nit: true, concepto: true } } } },
        productionOrder: { select: { id: true, opNumber: true, processDate: true, cliente: { select: { id: true, nit: true, concepto: true } } } },
        createdBy: { select: { fullName: true } },
        items: { select: itemSelect },
      },
    });
    if (!oi) throw new NotFoundException('La orden de inventario no existe.');
    const ids = [oi.closedById, ...oi.items.map((i) => i.punteadaById)].filter((x): x is string => !!x);
    const productIds = [...new Set(oi.items.map((i) => (i.canastilla ?? i.acondCanastilla)?.productId).filter((x): x is string => !!x))];
    const [usuarios, prods] = await Promise.all([
      ids.length ? this.prisma.appUser.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } }) : [],
      productIds.length ? this.prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, codigo: true, nombre: true } }) : [],
    ]);
    const nombre = (uid: string | null) => (uid ? (usuarios.find((u) => u.id === uid)?.fullName ?? '—') : null);
    const mapaProductos = new Map(prods.map((p) => [p.id, p]));

    const canastillas = oi.items.map((i) => ({ ...this.itemDto(i, mapaProductos), punteadaPor: nombre(i.punteadaById) }));
    const porProducto = new Map<string, { codigo: string; producto: string; canastillas: number; punteadas: number; salieron: number; existenciaKg: number; verificadoKg: number }>();
    for (const c of canastillas) {
      const p = porProducto.get(c.productoCodigo) ?? { codigo: c.productoCodigo, producto: c.productoNombre, canastillas: 0, punteadas: 0, salieron: 0, existenciaKg: 0, verificadoKg: 0 };
      if (c.estado === 'salio') p.salieron += 1;
      else {
        p.canastillas += 1;
        p.existenciaKg += c.netoKg;
        if (c.estado === 'punteada') {
          p.punteadas += 1;
          p.verificadoKg += c.netoKg;
        }
      }
      porProducto.set(c.productoCodigo, p);
    }
    const productos = [...porProducto.values()]
      .map((p) => ({ ...p, diferenciaKg: p.existenciaKg - p.verificadoKg }))
      .sort((a, b) => a.producto.localeCompare(b.producto, 'es'));
    const tot = productos.reduce((s, p) => ({ canastillas: s.canastillas + p.canastillas, punteadas: s.punteadas + p.punteadas, salieron: s.salieron + p.salieron, existenciaKg: s.existenciaKg + p.existenciaKg, verificadoKg: s.verificadoKg + p.verificadoKg }), { canastillas: 0, punteadas: 0, salieron: 0, existenciaKg: 0, verificadoKg: 0 });
    const cliente = oi.bodega?.cliente ?? oi.productionOrder?.cliente ?? null;
    return {
      id: oi.id,
      oi: oi.oiNumber,
      estado: oi.status,
      fecha: d(oi.processDate ?? oi.createdAt),
      creadaAt: oi.createdAt.toISOString(),
      creadaPor: oi.createdBy.fullName,
      cerradaAt: oi.closedAt?.toISOString() ?? null,
      cerradaPor: nombre(oi.closedById),
      bodega: oi.bodega ? { id: oi.bodega.id, code: oi.bodega.code, nombre: oi.bodega.nombre } : null,
      op: oi.productionOrder ? { id: oi.productionOrder.id, numero: oi.productionOrder.opNumber, fecha: d(oi.productionOrder.processDate) } : null,
      cliente: cliente ? { id: cliente.id, nit: cliente.nit, concepto: cliente.concepto } : null,
      productos,
      totales: { ...tot, diferenciaKg: tot.existenciaKg - tot.verificadoKg },
      canastillas,
    };
  }

  /** Clientes activos con sus bodegas y lo que tienen en inventario (para Registrar y Editar). */
  async candidatos(ctx: AuthContext, modulo = MODULO_LOGISTICA_REGISTRAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    const [bodegas, existencia, abiertas, siguiente] = await Promise.all([
      this.prisma.bodega.findMany({
        where: { active: true, cliente: { active: true } },
        orderBy: [{ cliente: { concepto: 'asc' } }, { code: 'asc' }],
        select: { id: true, code: true, nombre: true, cliente: { select: { id: true, nit: true, concepto: true } } },
      }),
      this.prisma.$queryRaw<{ bodega_id: string; canastillas: number; kg: number }[]>`
        select bodega_id, sum(n)::int canastillas, sum(kg)::float kg from (
          select x.bodega_id, count(*) n, coalesce(sum(x.neto_kg), 0) kg from (
            select distinct c.id, c.neto_kg, e.bodega_id
            from rotulado_canastilla c
            join rotulado_etiqueta e on e.canastilla_id = c.id and e.deleted_at is null and e.bodega_id is not null
            where c.plant_id = ${ctx.plantId}::uuid and c.cerrada_at is not null and c.codigo is not null
              and not exists (select 1 from dispatch_product_item d where d.canastilla_id = c.id)
              and not exists (select 1 from transfer_order_item t where t.canastilla_id = c.id)
          ) x group by x.bodega_id
          union all
          select x.bodega_id, count(*), coalesce(sum(x.neto_kg), 0) from (
            select distinct c.id, c.neto_kg, e.bodega_id
            from acondicionamiento_canastilla c
            join acondicionamiento_etiqueta e on e.canastilla_id = c.id and e.deleted_at is null and e.bodega_id is not null
            where c.plant_id = ${ctx.plantId}::uuid and c.cerrada_at is not null
              and not exists (select 1 from dispatch_product_item d where d.acond_canastilla_id = c.id)
          ) x group by x.bodega_id
        ) y group by bodega_id`,
      this.prisma.inventoryOrder.findMany({ where: { plantId: ctx.plantId, deletedAt: null, bodegaId: { not: null }, status: { not: 'facturado' } }, select: { bodegaId: true, oiNumber: true } }),
      this.prisma.inventoryOrder.aggregate({ _max: { oiNumber: true }, where: { plantId: ctx.plantId } }),
    ]);
    const ex = new Map(existencia.map((e) => [e.bodega_id, e]));
    const ab = new Map(abiertas.map((a) => [a.bodegaId as string, a.oiNumber]));
    return {
      fecha: plantToday(),
      siguiente: (siguiente._max.oiNumber ?? 0) + 1,
      bodegas: bodegas.map((b) => ({
        id: b.id,
        code: b.code,
        nombre: b.nombre,
        clienteId: b.cliente.id,
        cliente: b.cliente.concepto,
        nit: b.cliente.nit,
        canastillas: ex.get(b.id)?.canastillas ?? 0,
        kg: ex.get(b.id)?.kg ?? 0,
        oiAbierta: ab.get(b.id) ?? null,
      })),
    };
  }

  /**
   * Órdenes de producción (desposte) cerradas que aún tienen canastillas en inventario, para
   * escoger el lote a puntear (Inventario → Punteo por lote).
   */
  async candidatosOP(ctx: AuthContext, modulo = MODULO_PUNTEO_REGISTRAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    const [conteo, siguiente] = await Promise.all([
      this.prisma.rotuladoCanastilla.groupBy({
        by: ['productionOrderId'],
        where: { plantId: ctx.plantId, ...canastillaEnInventario },
        _count: { _all: true },
        _sum: { netoKg: true },
      }),
      this.prisma.inventoryOrder.aggregate({ _max: { oiNumber: true }, where: { plantId: ctx.plantId } }),
    ]);
    const ops = conteo.length
      ? await this.prisma.productionOrder.findMany({
          where: { plantId: ctx.plantId, deletedAt: null, cerradaAt: { not: null }, id: { in: conteo.map((c) => c.productionOrderId) } },
          orderBy: { opNumber: 'desc' },
          select: {
            id: true, opNumber: true, processDate: true,
            cliente: { select: { id: true, nit: true, concepto: true } },
            dispatchOrder: { select: { odNumber: true } },
            ordenesInventario: { where: { deletedAt: null, status: { not: 'facturado' } }, select: { oiNumber: true } },
          },
        })
      : [];
    const porOp = new Map(conteo.map((c) => [c.productionOrderId, c]));
    return {
      fecha: plantToday(),
      siguiente: (siguiente._max.oiNumber ?? 0) + 1,
      ops: ops.map((op) => ({
        id: op.id,
        numero: op.opNumber,
        fecha: d(op.processDate),
        od: op.dispatchOrder?.odNumber ?? null,
        clienteId: op.cliente.id,
        cliente: op.cliente.concepto,
        nit: op.cliente.nit,
        canastillas: porOp.get(op.id)?._count._all ?? 0,
        kg: Number(porOp.get(op.id)?._sum.netoKg ?? 0),
        oiAbierta: op.ordenesInventario[0]?.oiNumber ?? null,
      })),
    };
  }

  /** Abre la OI de una bodega (o de un lote/OP) con la foto de sus canastillas en inventario (misma regla que la estación). */
  async crear(ctx: AuthContext, dto: CrearOrdenInventarioDto) {
    if (dto.productionOrderId) return this.crearPorOP(ctx, dto.productionOrderId, dto.status ?? 'activo');
    if (!dto.bodegaId) throw new BadRequestException('Indica la bodega o la orden de producción que se va a puntear.');
    await asegurarModulo(this.prisma, ctx, MODULO_LOGISTICA_REGISTRAR);
    const bodega = await this.bodegaActiva(dto.bodegaId);
    const processDate = plantDateOnly(plantToday());
    const status = dto.status ?? 'activo';
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:oi`}))`;
      await this.exigirSinAbierta(tx, bodega, null);
      const items = await this.fotoBodega(tx, ctx, bodega.id);
      if (!items.length) throw new BadRequestException(`La bodega ${bodega.code} - ${bodega.nombre} no tiene canastillas en inventario.`);
      const agg = await tx.inventoryOrder.aggregate({ _max: { oiNumber: true }, where: { plantId: ctx.plantId } });
      return tx.inventoryOrder.create({
        data: { plantId: ctx.plantId, oiNumber: (agg._max.oiNumber ?? 0) + 1, bodegaId: bodega.id, processDate, status, createdById: ctx.userId, items: { create: items } },
        select: { id: true, oiNumber: true },
      });
    });
    return { id: r.id, oi: r.oiNumber, bodega: `${bodega.code} - ${bodega.nombre}`, op: null, cliente: bodega.cliente.concepto, estado: status, canastillas: await this.prisma.inventoryOrderItem.count({ where: { inventoryOrderId: r.id } }) };
  }

  /** Punteo por lote: la OI congela las canastillas de la OP que siguen en inventario (en cualquier bodega). */
  private async crearPorOP(ctx: AuthContext, productionOrderId: string, status: 'activo' | 'inactivo') {
    await asegurarModulo(this.prisma, ctx, MODULO_PUNTEO_REGISTRAR);
    const op = await this.opCerrada(ctx, productionOrderId);
    const processDate = plantDateOnly(plantToday());
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:oi`}))`;
      await this.exigirSinAbiertaOP(tx, op, null);
      const items = await this.fotoOP(tx, op.id);
      if (!items.length) throw new BadRequestException(`La OP${op.opNumber} no tiene canastillas en inventario.`);
      const agg = await tx.inventoryOrder.aggregate({ _max: { oiNumber: true }, where: { plantId: ctx.plantId } });
      return tx.inventoryOrder.create({
        data: { plantId: ctx.plantId, oiNumber: (agg._max.oiNumber ?? 0) + 1, productionOrderId: op.id, processDate, status, createdById: ctx.userId, items: { create: items } },
        select: { id: true, oiNumber: true },
      });
    });
    return { id: r.id, oi: r.oiNumber, bodega: null, op: op.opNumber, cliente: op.cliente.concepto, estado: status, canastillas: await this.prisma.inventoryOrderItem.count({ where: { inventoryOrderId: r.id } }) };
  }

  /** La OI con lo que hace falta para editarla: punteos hechos y las bodegas (u OP) disponibles. */
  async paraEditar(ctx: AuthContext, id: string, tipo: TipoOI = 'bodega') {
    const modulo = tipo === 'op' ? MODULO_PUNTEO_EDITAR : MODULO_LOGISTICA_EDITAR;
    const det = await this.detalle(ctx, id, modulo);
    if (det.op) {
      const cand = await this.candidatosOP(ctx, modulo);
      return { ...det, puedeCambiarBodega: false, puedeCambiarOP: det.totales.punteadas === 0, bodegas: [], ops: cand.ops };
    }
    const cand = await this.candidatos(ctx, modulo);
    return { ...det, puedeCambiarBodega: det.totales.punteadas === 0 && !!det.bodega, puedeCambiarOP: false, bodegas: cand.bodegas, ops: [] };
  }

  /**
   * Guarda Editar información: estado siempre (activo = sale en la terminal, inactivo = no sale;
   * una OI cerrada se puede volver a abrir); la bodega (o la OP, en punteo por lote) solo si aún
   * no hay ninguna canastilla punteada, y al cambiarla se vuelve a tomar la foto. La fecha de
   * proceso es la del día en que se creó y no se modifica.
   */
  async editar(ctx: AuthContext, id: string, dto: EditarOrdenInventarioDto, tipo: TipoOI = 'bodega') {
    await asegurarModulo(this.prisma, ctx, tipo === 'op' ? MODULO_PUNTEO_EDITAR : MODULO_LOGISTICA_EDITAR);
    const oi = await this.prisma.inventoryOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: { id: true, oiNumber: true, status: true, bodegaId: true, productionOrderId: true, bodega: { select: { id: true, code: true, nombre: true, cliente: { select: { concepto: true } } } }, _count: { select: { items: { where: { punteadaAt: { not: null } } } } } },
    });
    if (!oi) throw new NotFoundException('La orden de inventario no existe.');
    const punteadas = oi._count.items;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:oi`}))`;
      const data: Prisma.InventoryOrderUncheckedUpdateInput = {};
      let bodegaId = oi.bodegaId;
      let productionOrderId = oi.productionOrderId;
      if (dto.bodegaId && dto.bodegaId !== oi.bodegaId) {
        if (!oi.bodegaId) throw new BadRequestException('Esta OI es de una orden de producción: no se le cambia la bodega.');
        if (punteadas) throw new BadRequestException(`No se puede cambiar la bodega: la OI${oi.oiNumber} ya tiene ${punteadas} canastilla(s) punteada(s).`);
        const bodega = await this.bodegaActiva(dto.bodegaId);
        await this.exigirSinAbierta(tx, bodega, oi.id);
        const items = await this.fotoBodega(tx, ctx, bodega.id);
        if (!items.length) throw new BadRequestException(`La bodega ${bodega.code} - ${bodega.nombre} no tiene canastillas en inventario.`);
        await tx.inventoryOrderItem.deleteMany({ where: { inventoryOrderId: oi.id, punteadaAt: null } });
        await tx.inventoryOrderItem.createMany({ data: items.map((i) => ({ inventoryOrderId: oi.id, ...i })) });
        data.bodegaId = bodega.id;
        bodegaId = bodega.id;
      }
      if (dto.productionOrderId && dto.productionOrderId !== oi.productionOrderId) {
        if (!oi.productionOrderId) throw new BadRequestException('Esta OI es de una bodega: no se le cambia la orden de producción.');
        if (punteadas) throw new BadRequestException(`No se puede cambiar el lote: la OI${oi.oiNumber} ya tiene ${punteadas} canastilla(s) punteada(s).`);
        const op = await this.opCerrada(ctx, dto.productionOrderId);
        await this.exigirSinAbiertaOP(tx, op, oi.id);
        const items = await this.fotoOP(tx, op.id);
        if (!items.length) throw new BadRequestException(`La OP${op.opNumber} no tiene canastillas en inventario.`);
        await tx.inventoryOrderItem.deleteMany({ where: { inventoryOrderId: oi.id, punteadaAt: null } });
        await tx.inventoryOrderItem.createMany({ data: items.map((i) => ({ inventoryOrderId: oi.id, ...i })) });
        data.productionOrderId = op.id;
        productionOrderId = op.id;
      }
      if (dto.status && dto.status !== oi.status) {
        if (dto.status === 'activo') {
          const otra = await tx.inventoryOrder.findFirst({
            where: { ...(bodegaId ? { bodegaId } : { productionOrderId }), id: { not: oi.id }, deletedAt: null, status: { not: 'facturado' } },
            select: { oiNumber: true },
          });
          if (otra) throw new ConflictException(`${bodegaId ? 'La bodega' : 'El lote'} ya tiene la OI${otra.oiNumber} abierta.`);
        }
        data.status = dto.status;
        // Volver a activarla deshace el cierre hecho desde la terminal.
        if (oi.status === 'facturado') {
          data.closedAt = null;
          data.closedById = null;
        }
      }
      if (Object.keys(data).length) await tx.inventoryOrder.update({ where: { id: oi.id }, data });
    });
    return this.paraEditar(ctx, id, tipo);
  }

  private async opCerrada(ctx: AuthContext, id: string) {
    const op = await this.prisma.productionOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: { id: true, opNumber: true, cerradaAt: true, cliente: { select: { concepto: true } } },
    });
    if (!op) throw new BadRequestException('La orden de producción no existe.');
    if (!op.cerradaAt) throw new BadRequestException(`La OP${op.opNumber} no está cerrada: solo se puntean lotes cerrados.`);
    return op;
  }

  private async exigirSinAbiertaOP(tx: Prisma.TransactionClient, op: { id: string; opNumber: number }, exceptoId: string | null) {
    const abierta = await tx.inventoryOrder.findFirst({
      where: { productionOrderId: op.id, deletedAt: null, status: { not: 'facturado' }, ...(exceptoId ? { id: { not: exceptoId } } : {}) },
      select: { oiNumber: true },
    });
    if (abierta) throw new ConflictException(`La OP${op.opNumber} ya tiene la orden de inventario OI${abierta.oiNumber} abierta.`);
  }

  /** Canastillas de desposte de la OP que siguen en inventario, estén en la bodega que estén. */
  private async fotoOP(tx: Prisma.TransactionClient, productionOrderId: string) {
    const canastillas = await tx.rotuladoCanastilla.findMany({ where: { productionOrderId, ...canastillaEnInventario }, select: { id: true } });
    return canastillas.map((c) => ({ canastillaId: c.id }));
  }

  private async bodegaActiva(id: string) {
    const bodega = await this.prisma.bodega.findFirst({ where: { id, active: true }, select: { id: true, code: true, nombre: true, cliente: { select: { active: true, concepto: true } } } });
    if (!bodega) throw new BadRequestException('La bodega no existe o está inactiva.');
    if (!bodega.cliente.active) throw new BadRequestException('El cliente de la bodega está inactivo.');
    return bodega;
  }

  private async exigirSinAbierta(tx: Prisma.TransactionClient, bodega: { id: string; code: number; nombre: string }, exceptoId: string | null) {
    const abierta = await tx.inventoryOrder.findFirst({
      where: { bodegaId: bodega.id, deletedAt: null, status: { not: 'facturado' }, ...(exceptoId ? { id: { not: exceptoId } } : {}) },
      select: { oiNumber: true },
    });
    if (abierta) throw new ConflictException(`La bodega ${bodega.code} - ${bodega.nombre} ya tiene la orden de inventario OI${abierta.oiNumber} abierta.`);
  }

  /** Canastillas madre (desposte y acondicionamiento) que hoy están en la bodega. */
  private async fotoBodega(tx: Prisma.TransactionClient, ctx: AuthContext, bodegaId: string) {
    const [desposte, acond] = await Promise.all([
      tx.rotuladoCanastilla.findMany({ where: { plantId: ctx.plantId, ...canastillaEnInventario, ...enBodega(bodegaId) }, select: { id: true } }),
      tx.acondicionamientoCanastilla.findMany({ where: { plantId: ctx.plantId, ...acondCanastillaEnInventario, ...enBodega(bodegaId) }, select: { id: true } }),
    ]);
    return [...desposte.map((c) => ({ canastillaId: c.id })), ...acond.map((c) => ({ acondCanastillaId: c.id }))];
  }

  private itemDto(i: ItemRow, productos: Map<string, { codigo: string; nombre: string }>) {
    const c = i.canastilla ?? i.acondCanastilla;
    if (!c) throw new Error('Ítem de inventario sin canastilla.');
    const salida = c.despacho ? `DC${c.despacho.canalDispatchOrder.dcNumber}` : i.canastilla?.traslado ? `OT${i.canastilla.traslado.transferOrder.otNumber}` : null;
    const producto = productos.get(c.productId);
    return {
      id: i.id,
      tipo: i.canastilla ? ('desposte' as const) : ('acondicionamiento' as const),
      orden: i.canastilla ? `OP${i.canastilla.productionOrder.opNumber}` : `OC${i.acondCanastilla!.conditioningOrder.ocNumber}`,
      codigo: c.codigo ?? '',
      numero: c.numero,
      productoCodigo: producto?.codigo ?? '',
      productoNombre: producto?.nombre ?? '',
      tienda: `${c.tienda.codigo} - ${c.tienda.nombre}`,
      unds: c.unds ?? 0,
      netoKg: Number(c.netoKg ?? 0),
      punteadaAt: i.punteadaAt?.toISOString() ?? null,
      estado: i.punteadaAt ? ('punteada' as const) : salida ? ('salio' as const) : ('pendiente' as const),
      salida,
    };
  }
}
