import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import type { CrearOrdenDespachoDto, EditarOrdenDespachoDto } from './dto/despacho.dto';

export const MODULO_DESPACHO_LISTAR = '/despacho/listar';
export const MODULO_DESPACHO_REGISTRAR = '/despacho/registrar';
export const MODULO_DESPACHO_EDITAR = '/despacho/editar';

/*
 * 08A Despacho → 08.1 Listar / 08.2 Registrar / 08.3 Editar información: las órdenes de despacho
 * (DC) con que la estación despacha canales en caliente, canales en frío o posta (productos).
 * Misma tabla y mismas reglas que el API de la estación (PLANTA `canal-dispatch-order`): una sola
 * numeración DC para los tres tipos; estado activo = abierta y visible en la estación, inactivo =
 * no se muestra, facturado = "alistada": la estación la cerró y generó la remisión (y la guía de
 * transporte, si la puso al cerrar). El administrativo nunca pone una orden en alistada ni la
 * vuelve a abrir: eso solo pasa en la estación.
 */

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
const d = (x: Date) => x.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

type GuiaNumero = { numero: number; codigo: string | null };
/** Número de la guía de movilización (INVIMA-consecutivo-año); GM{n} si aún no lo tiene. */
export const codigoGuia = (g: GuiaNumero) => g.codigo ?? `GM${g.numero}`;
/** DC3-466BD-1-26 (remisión única) o DC3-466BD-1-26-T01 (remisión de la tienda N.º 1 de la orden). */
export const codigoRemision = (dcNumber: number, guia: GuiaNumero | null, tienda: number | null) =>
  [`DC${dcNumber}`, guia ? codigoGuia(guia) : null, tienda != null ? `T${String(tienda).padStart(2, '0')}` : null].filter(Boolean).join('-');
export const nombreTienda = (t: { tiendaCodigo: string | null; tiendaNombre: string | null }) => [t.tiendaCodigo, t.tiendaNombre].filter(Boolean).join(' - ') || null;

@Injectable()
export class OrdenesDespachoService {
  constructor(private readonly prisma: PrismaService) {}

  /** Lista de órdenes de despacho (DC No., tipo, cliente, destino, fecha, empaques, kg, guía, estado). */
  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string, tipo?: string, modulo = MODULO_DESPACHO_LISTAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() || null;
    const filtroTipo = tipo && ['caliente', 'frio', 'posta'].includes(tipo) ? tipo : null;
    const [filas, clientes] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select dc.id, dc.dc_number, dc.tipo::text tipo, dc.registration_date, dc.process_date, dc.status::text status, dc.cerrada_at,
               c.concepto cliente, c.nit, t.codigo tienda_codigo, t.nombre tienda_nombre, pe.razon_social punto_envio,
               g.numero guia_numero, g.codigo guia_codigo, u.full_name creada_por,
               (select count(*) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id)::int canales,
               (select count(*) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id)::int productos,
               (select count(*) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id)::int recibidas,
               (select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id)::float canales_kg,
               (select coalesce(sum(p.neto_kg), 0) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id)::float productos_kg,
               (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id)::float recibidas_kg,
               (select count(*) from picking k where k.canal_dispatch_order_id = dc.id and k.remision_numero is not null)::int remisiones,
               (select count(*) from picking k where k.canal_dispatch_order_id = dc.id and k.remision_numero is not null and k.guia_transporte_id is not null)::int remisiones_con_guia,
               (select string_agg(distinct coalesce(gk.codigo, 'GM' || gk.numero), ', ') from picking k join guia_transporte gk on gk.id = k.guia_transporte_id where k.canal_dispatch_order_id = dc.id and gk.deleted_at is null) guias_tiendas
        from canal_dispatch_order dc
        join cliente c on c.id = dc.cliente_id
        left join cliente_tienda t on t.id = dc.tienda_id
        left join punto_envio pe on pe.id = dc.punto_envio_id
        left join guia_transporte g on g.id = dc.guia_transporte_id and g.deleted_at is null
        join app_user u on u.id = dc.created_by
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null
          and dc.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
          and (${filtroTipo}::text is null or dc.tipo::text = ${filtroTipo})
        order by dc.dc_number desc`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct c.concepto cliente from canal_dispatch_order dc join cliente c on c.id = dc.cliente_id
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null order by 1`,
    ]);
    return {
      desde,
      hasta,
      cliente: filtroCliente,
      tipo: filtroTipo,
      clientes: clientes.map((c) => c.cliente),
      filas: filas.map((f) => {
        const remisiones = num(f.remisiones);
        const guiaDC = f.guia_numero != null ? codigoGuia({ numero: num(f.guia_numero), codigo: f.guia_codigo ? String(f.guia_codigo) : null }) : null;
        return {
          id: String(f.id),
          dc: num(f.dc_number),
          tipo: String(f.tipo) as 'caliente' | 'frio' | 'posta',
          fechaRegistro: d(f.registration_date as Date),
          fecha: d(f.process_date as Date),
          cliente: String(f.cliente),
          clienteNit: f.nit ? String(f.nit) : null,
          tienda: f.tienda_codigo ? `${f.tienda_codigo} - ${f.tienda_nombre}` : null,
          destino: f.punto_envio ? String(f.punto_envio) : f.tienda_codigo ? `${f.tienda_codigo} - ${f.tienda_nombre}` : null,
          estado: String(f.status) as DispatchOrderStatus,
          cerradaAt: f.cerrada_at ? (f.cerrada_at as Date).toISOString() : null,
          creadaPor: String(f.creada_por),
          empaques: num(f.canales) + num(f.productos) + num(f.recibidas),
          kg: r2(num(f.canales_kg) + num(f.productos_kg) + num(f.recibidas_kg)),
          /** Guía(s) de la orden: la propia o las de sus remisiones por tienda. */
          guia: guiaDC ?? (f.guias_tiendas ? String(f.guias_tiendas) : null),
          remisiones: remisiones || (String(f.status) === 'facturado' ? 1 : 0),
          /** Remisiones alistadas que todavía no tienen guía de transporte. */
          sinGuia: String(f.status) !== 'facturado' ? 0 : remisiones ? remisiones - num(f.remisiones_con_guia) : guiaDC ? 0 : 1,
        };
      }),
    };
  }

  /** La orden: fechas, tipo, cliente, tienda/destino, estado, qué tiene registrado y sus remisiones. */
  async detalle(ctx: AuthContext, id: string, modulo = MODULO_DESPACHO_LISTAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    const o = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, dcNumber: true, tipo: true, registrationDate: true, processDate: true, status: true, cerradaAt: true, createdAt: true,
        cliente: { select: { id: true, concepto: true, nit: true } },
        tienda: { select: { id: true, codigo: true, nombre: true } },
        puntoEnvio: { select: { razonSocial: true, municipio: true } },
        guiaTransporte: { select: { id: true, numero: true, codigo: true, placa: true, conductor: true, deletedAt: true } },
        createdBy: { select: { fullName: true } },
        _count: { select: { items: true, productos: true, canalesRecibidas: true, pickings: true } },
        pickings: {
          orderBy: [{ remisionNumero: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, ocNumero: true, tiendaCodigo: true, tiendaNombre: true, remisionNumero: true, status: true, guiaTransporte: { select: { id: true, numero: true, codigo: true, placa: true, conductor: true, deletedAt: true } }, _count: { select: { despachoItems: true } } },
        },
      },
    });
    if (!o) throw new NotFoundException('La orden de despacho no existe.');
    const [kgCanales, kgProductos, kgRecibidas] = await Promise.all([
      this.prisma.canalDispatchOrderItem.findMany({ where: { canalDispatchOrderId: o.id }, select: { pesoCalienteKg: true, despachoKg: true } }),
      this.prisma.dispatchProductItem.aggregate({ where: { canalDispatchOrderId: o.id }, _sum: { netoKg: true } }),
      this.prisma.canalReceiptItem.findMany({ where: { canalDispatchOrderId: o.id }, select: { pesoKg: true, despachoKg: true } }),
    ]);
    const kg = r2(
      kgCanales.reduce((s, i) => s + Number(i.despachoKg ?? i.pesoCalienteKg), 0) + Number(kgProductos._sum.netoKg ?? 0) + kgRecibidas.reduce((s, i) => s + Number(i.despachoKg ?? i.pesoKg), 0),
    );
    const guiaViva = (g: { id: string; numero: number; codigo: string | null; placa: string; conductor: string; deletedAt: Date | null } | null) =>
      g && !g.deletedAt ? { id: g.id, codigo: codigoGuia(g), placa: g.placa, conductor: g.conductor } : null;
    const alistada = o.status === DispatchOrderStatus.facturado;
    const porTienda = o.pickings.filter((p) => p.remisionNumero != null);
    const remisiones = alistada
      ? porTienda.length
        ? porTienda.map((p) => ({ pickingId: p.id, codigo: codigoRemision(o.dcNumber, p.guiaTransporte && !p.guiaTransporte.deletedAt ? p.guiaTransporte : null, p.remisionNumero), tienda: nombreTienda(p), ocNumero: p.ocNumero, empaques: p._count.despachoItems, guia: guiaViva(p.guiaTransporte) }))
        : [{ pickingId: null, codigo: codigoRemision(o.dcNumber, guiaViva(o.guiaTransporte) ? o.guiaTransporte : null, null), tienda: o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null, ocNumero: null, empaques: o._count.items + o._count.productos + o._count.canalesRecibidas, guia: guiaViva(o.guiaTransporte) }]
      : [];
    return {
      id: o.id,
      dc: o.dcNumber,
      tipo: o.tipo,
      fechaRegistro: d(o.registrationDate),
      fecha: d(o.processDate),
      estado: o.status,
      alistada,
      cerradaAt: o.cerradaAt?.toISOString() ?? null,
      creadaAt: o.createdAt.toISOString(),
      creadaPor: o.createdBy.fullName,
      cliente: o.cliente,
      tienda: o.tienda,
      destino: o.puntoEnvio ? `${o.puntoEnvio.razonSocial}${o.puntoEnvio.municipio ? ` · ${o.puntoEnvio.municipio}` : ''}` : o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null,
      registrado: { canales: o._count.items, productos: o._count.productos, recibidas: o._count.canalesRecibidas, preordenes: o._count.pickings, empaques: o._count.items + o._count.productos + o._count.canalesRecibidas, kg },
      remisiones,
      /** Pre-órdenes (tiendas) de un despacho posta al cliente, alistadas o en curso. */
      preordenes: o.pickings.map((p) => ({ id: p.id, tienda: nombreTienda(p), ocNumero: p.ocNumero, estado: p.status, empaques: p._count.despachoItems })),
    };
  }

  /** Para Registrar y Editar: clientes activos con sus tiendas, el próximo DC No. y la fecha de hoy. */
  async candidatos(ctx: AuthContext, modulo = MODULO_DESPACHO_REGISTRAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    const [clientes, agg] = await Promise.all([
      this.prisma.cliente.findMany({
        where: { active: true },
        orderBy: { concepto: 'asc' },
        select: { id: true, nit: true, concepto: true, tiendas: { where: { active: true }, orderBy: { codigo: 'asc' }, select: { id: true, codigo: true, nombre: true } } },
      }),
      this.prisma.canalDispatchOrder.aggregate({ _max: { dcNumber: true }, where: { plantId: ctx.plantId } }),
    ]);
    return { fecha: plantToday(), siguiente: (agg._max.dcNumber ?? 0) + 1, clientes };
  }

  /** Abre la orden de despacho con el siguiente DC (misma numeración y mismo candado que la estación). */
  async crear(ctx: AuthContext, dto: CrearOrdenDespachoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_REGISTRAR);
    const cliente = await this.clienteActivo(dto.clienteId);
    const tiendaId = await this.tiendaDe(dto.tipo, dto.clienteId, dto.tiendaId);
    const hoy = plantDateOnly(plantToday());
    const status = dto.status ?? DispatchOrderStatus.activo;
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:dc`}))`;
      const agg = await tx.canalDispatchOrder.aggregate({ _max: { dcNumber: true }, where: { plantId: ctx.plantId } });
      return tx.canalDispatchOrder.create({
        data: { plantId: ctx.plantId, dcNumber: (agg._max.dcNumber ?? 0) + 1, tipo: dto.tipo, registrationDate: hoy, processDate: hoy, clienteId: cliente.id, tiendaId, status, createdById: ctx.userId },
        select: { id: true, dcNumber: true, tienda: { select: { codigo: true, nombre: true } } },
      });
    });
    return { id: r.id, dc: r.dcNumber, tipo: dto.tipo, cliente: cliente.concepto, tienda: r.tienda ? `${r.tienda.codigo} - ${r.tienda.nombre}` : null, estado: status };
  }

  /** La orden con lo necesario para editarla: qué se puede cambiar y los clientes/tiendas. */
  async paraEditar(ctx: AuthContext, id: string) {
    const [det, cand] = await Promise.all([this.detalle(ctx, id, MODULO_DESPACHO_EDITAR), this.candidatos(ctx, MODULO_DESPACHO_EDITAR)]);
    const sinRegistros = det.registrado.empaques === 0 && det.registrado.preordenes === 0;
    // Una orden alistada se puede volver a abrir mientras ninguna de sus remisiones tenga guía de transporte.
    const guias = det.remisiones.filter((r) => r.guia).length;
    return {
      ...det,
      puedeCambiarCliente: !det.alistada && sinRegistros,
      puedeCambiarEstado: !det.alistada,
      puedeReabrir: det.alistada && guias === 0,
      remisionesConGuia: guias,
      clientes: cand.clientes,
    };
  }

  /**
   * Guarda Editar información. Tipo, cliente y tienda solo mientras la orden no tenga nada
   * registrado (ni canales, ni productos, ni pre-órdenes); estado activo/inactivo mientras no esté
   * alistada. Una orden alistada se puede **reabrir** (estado activo) si ninguna remisión tiene
   * guía de transporte: vuelve a la estación para agregar o quitar y se cierra de nuevo. Las fechas
   * no se tocan y alistada solo la pone la estación al cerrar.
   */
  async editar(ctx: AuthContext, id: string, dto: EditarOrdenDespachoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_EDITAR);
    const o = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, dcNumber: true, tipo: true, status: true, clienteId: true, tiendaId: true, guiaTransporte: { select: { deletedAt: true } },
        _count: { select: { items: true, productos: true, canalesRecibidas: true, pickings: true } },
        pickings: { where: { guiaTransporte: { is: { deletedAt: null } } }, select: { id: true } },
      },
    });
    if (!o) throw new NotFoundException('La orden de despacho no existe.');
    if (o.status === DispatchOrderStatus.facturado) {
      const soloEstado = dto.tipo == null && dto.clienteId == null && dto.tiendaId === undefined;
      if (dto.status !== 'activo' || !soloEstado) throw new BadRequestException(`La DC${o.dcNumber} ya está alistada (cerrada desde la estación): solo se puede volver a abrir.`);
      const conGuia = (o.guiaTransporte && !o.guiaTransporte.deletedAt ? 1 : 0) + o.pickings.length;
      if (conGuia) throw new BadRequestException(`La DC${o.dcNumber} ya tiene guía de transporte asociada; elimínala en Guías de transporte antes de reabrir la orden.`);
      await asegurarAccion(this.prisma, ctx, MODULO_DESPACHO_EDITAR, 'reabrir');
      await this.prisma.$transaction([
        this.prisma.canalDispatchOrder.update({ where: { id: o.id }, data: { status: DispatchOrderStatus.activo, cerradaAt: null, puntoEnvioId: null, guiaTransporteId: null } }),
        // Las remisiones se vuelven a numerar cuando la estación la cierre otra vez.
        this.prisma.picking.updateMany({ where: { canalDispatchOrderId: o.id }, data: { remisionNumero: null } }),
      ]);
      return this.paraEditar(ctx, id);
    }
    const registrados = o._count.items + o._count.productos + o._count.canalesRecibidas + o._count.pickings;
    const tipo = dto.tipo ?? o.tipo;
    const clienteId = dto.clienteId ?? o.clienteId;
    const cambiaTienda = dto.tiendaId !== undefined && (dto.tiendaId || null) !== o.tiendaId;
    const cambiaIdentidad = tipo !== o.tipo || clienteId !== o.clienteId || cambiaTienda;
    const data: Prisma.CanalDispatchOrderUncheckedUpdateInput = {};
    if (cambiaIdentidad) {
      if (registrados) throw new BadRequestException(`La DC${o.dcNumber} ya tiene ${registrados} registro(s) en la estación: el tipo, el cliente y la tienda ya no se cambian; solo el estado.`);
      await this.clienteActivo(clienteId);
      data.tipo = tipo;
      data.clienteId = clienteId;
      data.tiendaId = await this.tiendaDe(tipo, clienteId, dto.tiendaId !== undefined ? dto.tiendaId : clienteId === o.clienteId ? o.tiendaId : null);
    }
    if (dto.status && dto.status !== o.status) data.status = dto.status;
    if (Object.keys(data).length) await this.prisma.canalDispatchOrder.update({ where: { id: o.id }, data });
    return this.paraEditar(ctx, id);
  }

  private async clienteActivo(id: string) {
    const c = await this.prisma.cliente.findFirst({ where: { id, active: true }, select: { id: true, concepto: true } });
    if (!c) throw new BadRequestException('El cliente no existe o está inactivo.');
    return c;
  }

  /** La tienda solo aplica al despacho posta y debe ser del cliente. */
  private async tiendaDe(tipo: string, clienteId: string, tiendaId: string | null | undefined) {
    if (!tiendaId) return null;
    if (tipo !== 'posta') throw new BadRequestException('Solo el despacho posta se registra a una tienda.');
    const t = await this.prisma.clienteTienda.findFirst({ where: { id: tiendaId, clienteId, active: true }, select: { id: true } });
    if (!t) throw new BadRequestException('La tienda no pertenece al cliente o está inactiva.');
    return t.id;
  }
}
