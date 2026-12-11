import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import type { CrearOrdenProduccionDto, EditarOrdenProduccionDto } from './dto/produccion.dto';

export const MODULO_LISTAR_OP = '/orden-produccion/listar';
export const MODULO_REGISTRAR_OP = '/orden-produccion/registrar';
export const MODULO_EDITAR_OP = '/orden-produccion/editar';

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
const d = (x: Date) => x.toISOString().slice(0, 10);

export type ServicioOP = 'desposte' | 'acondicionamiento';

/**
 * 04.1 Listar órdenes de producción: como en FrigoAPP, una sola lista con las órdenes de
 * desposte (OP) y las de acondicionamiento (OC), con servicio, cliente, fecha de proceso y
 * estado; al entrar a una se ve su ficha (solo lectura).
 */
@Injectable()
export class OrdenesProduccionService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, servicio?: string, cliente?: string, modulo = MODULO_LISTAR_OP) {
    await asegurarModulo(this.prisma, ctx, modulo);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroServicio = servicio === 'desposte' || servicio === 'acondicionamiento' ? servicio : null;
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    const plantId = ctx.plantId;
    const rango = { desde: plantDateOnly(desde), hasta: plantDateOnly(hasta) };

    const [ops, ocs, clientes] = await Promise.all([
      filtroServicio === 'acondicionamiento'
        ? []
        : this.prisma.$queryRaw<Record<string, unknown>[]>`
          select op.id, op.op_number numero, op.registration_date, op.process_date, op.status::text status, op.cerrada_at,
                 c.concepto cliente, od.od_number traslado,
                 ((select count(*) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select count(*) from canal_receipt_item r where r.dispatch_order_id = od.id))::int piezas,
                 (select count(*) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int etiquetas
          from production_order op
          join dispatch_order od on od.id = op.dispatch_order_id
          join cliente c on c.id = op.cliente_id
          where op.plant_id = ${plantId}::uuid and op.deleted_at is null
            and op.process_date between ${rango.desde} and ${rango.hasta}
            and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})`,
      filtroServicio === 'desposte'
        ? []
        : this.prisma.$queryRaw<Record<string, unknown>[]>`
          select oc.id, oc.oc_number numero, oc.registration_date, oc.process_date, oc.status::text status, null::timestamptz cerrada_at,
                 c.concepto cliente, ot.ot_number traslado, ot.status::text traslado_estado, oc.proceso::text proceso,
                 (select coalesce(sum(i.unds), 0) from transfer_order_item i where i.transfer_order_id = ot.id)::int piezas,
                 (select count(*) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::int etiquetas
          from conditioning_order oc
          join transfer_order ot on ot.id = oc.transfer_order_id
          join cliente c on c.id = oc.cliente_id
          where oc.plant_id = ${plantId}::uuid and oc.deleted_at is null
            and oc.process_date between ${rango.desde} and ${rango.hasta}
            and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct c.concepto cliente from cliente c
        where c.id in (select cliente_id from production_order where plant_id = ${plantId}::uuid and deleted_at is null)
           or c.id in (select cliente_id from conditioning_order where plant_id = ${plantId}::uuid and deleted_at is null)
        order by 1`,
    ]);

    const fila = (f: Record<string, unknown>, servicio: ServicioOP) => ({
      id: String(f.id),
      servicio,
      numero: num(f.numero),
      traslado: num(f.traslado),
      cliente: String(f.cliente),
      proceso: f.proceso ? String(f.proceso) : null,
      fechaRegistro: d(f.registration_date as Date),
      fecha: d(f.process_date as Date),
      estado: String(f.status),
      cerrada: !!f.cerrada_at || String(f.status) !== 'activo',
      piezas: num(f.piezas),
      etiquetas: num(f.etiquetas),
      // Acondicionamiento: la OC solo sale en Operativo cuando su OT está cerrada.
      trasladoAbierto: f.traslado_estado != null && String(f.traslado_estado) === 'activo',
      trasladoEstado: f.traslado_estado != null ? String(f.traslado_estado) : null,
    });
    const filas = [...ops.map((f) => fila(f, 'desposte')), ...ocs.map((f) => fila(f, 'acondicionamiento'))].sort((a, b) => (a.fecha === b.fecha ? b.numero - a.numero : a.fecha < b.fecha ? 1 : -1));
    return { desde, hasta, servicio: filtroServicio, cliente: filtroCliente, clientes: clientes.map((c) => c.cliente), filas };
  }

  /** Ficha de una orden (OP u OC): lo que FrigoAPP muestra al entrar desde la lista. */
  async detalle(ctx: AuthContext, servicio: string, id: string, modulo = MODULO_LISTAR_OP) {
    await asegurarModulo(this.prisma, ctx, modulo);
    if (servicio === 'desposte') {
      const op = await this.prisma.productionOrder.findFirst({
        where: { id, plantId: ctx.plantId, deletedAt: null },
        select: {
          id: true, opNumber: true, registrationDate: true, processDate: true, fechaSacrificio: true, status: true, cerradaAt: true, createdAt: true,
          cliente: { select: { concepto: true, nit: true } },
          dispatchOrder: { select: { odNumber: true, processDate: true, status: true } },
          createdBy: { select: { fullName: true } },
          _count: { select: { etiquetas: { where: { deletedAt: null } }, tiendas: true } },
        },
      });
      if (!op) throw new NotFoundException('La orden de producción no existe.');
      const cerradaPor = op.cerradaAt ? await this.nombreCierre(op.id) : null;
      return {
        id: op.id,
        servicio: 'desposte' as const,
        numero: op.opNumber,
        traslado: op.dispatchOrder.odNumber,
        fechaTraslado: d(op.dispatchOrder.processDate),
        cliente: op.cliente.concepto,
        clienteNit: op.cliente.nit,
        proceso: null,
        fechaRegistro: d(op.registrationDate),
        fecha: d(op.processDate),
        fechaSacrificio: op.fechaSacrificio ? d(op.fechaSacrificio) : null,
        estado: op.status,
        cerrada: !!op.cerradaAt || op.status !== 'activo',
        cerradaAt: op.cerradaAt?.toISOString() ?? null,
        cerradaPor,
        creadoPor: op.createdBy.fullName,
        creadoAt: op.createdAt.toISOString(),
        etiquetas: op._count.etiquetas,
        tiendas: op._count.tiendas,
        // OD abierta = la estación de Canal Fría aún puede pistolear/quitar canales.
        trasladoAbierto: op.dispatchOrder.status === 'activo',
        trasladoEstado: op.dispatchOrder.status,
      };
    }
    if (servicio === 'acondicionamiento') {
      const oc = await this.prisma.conditioningOrder.findFirst({
        where: { id, plantId: ctx.plantId, deletedAt: null },
        select: {
          id: true, ocNumber: true, registrationDate: true, processDate: true, fechaSacrificio: true, status: true, proceso: true, createdAt: true,
          cliente: { select: { concepto: true, nit: true } },
          transferOrder: { select: { otNumber: true, processDate: true, status: true } },
          createdBy: { select: { fullName: true } },
          _count: { select: { etiquetas: { where: { deletedAt: null } } } },
        },
      });
      if (!oc) throw new NotFoundException('La orden de acondicionamiento no existe.');
      return {
        id: oc.id,
        servicio: 'acondicionamiento' as const,
        numero: oc.ocNumber,
        traslado: oc.transferOrder.otNumber,
        fechaTraslado: d(oc.transferOrder.processDate),
        cliente: oc.cliente.concepto,
        clienteNit: oc.cliente.nit,
        proceso: oc.proceso,
        fechaRegistro: d(oc.registrationDate),
        fecha: d(oc.processDate),
        fechaSacrificio: oc.fechaSacrificio ? d(oc.fechaSacrificio) : null,
        estado: oc.status,
        cerrada: oc.status !== 'activo',
        cerradaAt: null,
        cerradaPor: null,
        creadoPor: oc.createdBy.fullName,
        creadoAt: oc.createdAt.toISOString(),
        etiquetas: oc._count.etiquetas,
        tiendas: 0,
        trasladoAbierto: oc.transferOrder.status === 'activo',
        trasladoEstado: oc.transferOrder.status,
      };
    }
    throw new BadRequestException('El servicio debe ser desposte o acondicionamiento.');
  }

  private async nombreCierre(opId: string) {
    const op = await this.prisma.productionOrder.findUnique({ where: { id: opId }, select: { cerradaById: true } });
    if (!op?.cerradaById) return null;
    const u = await this.prisma.appUser.findUnique({ where: { id: op.cerradaById }, select: { fullName: true } });
    return u?.fullName ?? null;
  }

  /** 'YYYY-MM-DD' → Date (columna DATE); '' o null → null. */
  private fechaManual(v: string | null | undefined) {
    return v ? new Date(v) : null;
  }

  /* ───────────── 04.2 Registrar ───────────── */

  /**
   * Con qué se puede abrir una orden de producción. Desposte: las OD de Canal Fría activas, o
   * cerradas sin OP (regla de PLANTA). Acondicionamiento: el cliente, porque la OT se abre aquí
   * mismo junto con la OC; también los próximos números de OP, OC y OT.
   */
  async candidatos(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OP);
    return this.candidatosSinPermiso(ctx);
  }

  private async candidatosSinPermiso(ctx: AuthContext) {
    const plantId = ctx.plantId;
    const [ods, clientes, siguienteOP, siguienteOC, siguienteOT, siguienteOD] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select od.id, od.od_number numero, od.process_date, od.status::text status, c.id cliente_id, c.concepto cliente, c.nit,
               ((select count(*) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select count(*) from canal_receipt_item r where r.dispatch_order_id = od.id))::int piezas,
               ((select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.dispatch_order_id = od.id))::float kg,
               (select min(ob.date) from dispatch_order_item i join canal_pieza cp on cp.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id where i.dispatch_order_id = od.id) fecha_sacrificio,
               (select count(*) from production_order op where op.dispatch_order_id = od.id and op.deleted_at is null)::int ops
        from dispatch_order od
        join cliente c on c.id = od.cliente_id
        where od.plant_id = ${plantId}::uuid and od.deleted_at is null
          and (od.status = 'activo' or (od.status = 'facturado' and not exists (select 1 from production_order op where op.dispatch_order_id = od.id and op.deleted_at is null)))
        order by od.od_number desc limit 100`,
      this.prisma.cliente.findMany({ where: { active: true }, select: { id: true, concepto: true, nit: true }, orderBy: { concepto: 'asc' } }),
      this.prisma.productionOrder.aggregate({ _max: { opNumber: true }, where: { plantId } }),
      this.prisma.conditioningOrder.aggregate({ _max: { ocNumber: true }, where: { plantId } }),
      this.prisma.transferOrder.aggregate({ _max: { otNumber: true }, where: { plantId } }),
      this.prisma.dispatchOrder.aggregate({ _max: { odNumber: true }, where: { plantId } }),
    ]);
    return {
      fecha: plantToday(),
      siguiente: { desposte: (siguienteOP._max.opNumber ?? 0) + 1, acondicionamiento: (siguienteOC._max.ocNumber ?? 0) + 1, traslado: (siguienteOT._max.otNumber ?? 0) + 1, despacho: (siguienteOD._max.odNumber ?? 0) + 1 },
      desposte: ods.map((f) => ({
        id: String(f.id),
        numero: num(f.numero),
        fecha: d(f.process_date as Date),
        estado: String(f.status),
        clienteId: String(f.cliente_id),
        cliente: String(f.cliente),
        nit: f.nit ? String(f.nit) : null,
        piezas: num(f.piezas),
        kg: num(f.kg),
        fechaSacrificio: f.fecha_sacrificio ? d(f.fecha_sacrificio as Date) : null,
        ordenes: num(f.ops),
      })),
      clientes: clientes.map((c) => ({ id: c.id, cliente: c.concepto, nit: c.nit })),
    };
  }

  /**
   * Abre la orden con la misma numeración y bloqueos de PLANTA. Desposte: la OP sobre la OD
   * escogida (queda visible de inmediato en Rotulado). Acondicionamiento: en una sola
   * transacción se abre la **OT** del cliente y la **OC** ligada a ella; la OC solo aparece en
   * Rotulado Acondicionamiento cuando la OT se cierre (en la estación o desde aquí), porque
   * Operativo filtra las OC por OT cerrada (`paraRotulado`).
   */
  async crear(ctx: AuthContext, dto: CrearOrdenProduccionDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OP);
    const registrationDate = new Date(plantToday());
    const processDate = registrationDate;
    const status = dto.status ?? 'activo';

    if (dto.servicio === 'desposte') {
      // "T" de FrigoAPP: sin OD elegida se abre aquí mismo la orden de despacho de Canal Fría del
      // cliente (vacía, activa) y la OP ligada a ella. La OD aparece en Canal Fría del Operativo
      // para trasladar las canales a sala; la OP, en Rotulado.
      if (!dto.trasladoId) {
        if (!dto.clienteId) throw new BadRequestException('Selecciona la orden de despacho de Canal Fría o el cliente para abrir una nueva.');
        const cliente = await this.prisma.cliente.findFirst({ where: { id: dto.clienteId, active: true }, select: { id: true, concepto: true } });
        if (!cliente) throw new BadRequestException('El cliente no existe o está inactivo.');
        const r = await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:od`}))`;
          const aggOd = await tx.dispatchOrder.aggregate({ _max: { odNumber: true }, where: { plantId: ctx.plantId } });
          const od = await tx.dispatchOrder.create({
            data: { plantId: ctx.plantId, odNumber: (aggOd._max.odNumber ?? 0) + 1, registrationDate, processDate, clienteId: cliente.id, status: 'activo', createdById: ctx.userId },
            select: { id: true, odNumber: true },
          });
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:op`}))`;
          const agg = await tx.productionOrder.aggregate({ _max: { opNumber: true }, where: { plantId: ctx.plantId } });
          const op = await tx.productionOrder.create({
            data: { plantId: ctx.plantId, opNumber: (agg._max.opNumber ?? 0) + 1, registrationDate, processDate, fechaSacrificio: this.fechaManual(dto.fechaSacrificio), clienteId: cliente.id, dispatchOrderId: od.id, status, createdById: ctx.userId },
            select: { id: true, opNumber: true },
          });
          return { od, op };
        });
        return { id: r.op.id, servicio: 'desposte' as const, numero: r.op.opNumber, traslado: r.od.odNumber, trasladoNuevo: true, cliente: cliente.concepto, estado: status };
      }
      const od = await this.prisma.dispatchOrder.findFirst({
        where: { id: dto.trasladoId, plantId: ctx.plantId, deletedAt: null },
        select: { id: true, odNumber: true, clienteId: true, status: true, cliente: { select: { concepto: true, active: true } }, _count: { select: { productionOrders: { where: { deletedAt: null } } } } },
      });
      if (!od) throw new BadRequestException('La orden de despacho no existe.');
      if (!od.cliente.active) throw new BadRequestException('El cliente de la orden de despacho está inactivo.');
      // Cerrada en Canal Fría (facturado) también sirve: ya no recibe canales, pero se procesa.
      if (od.status === 'inactivo') throw new BadRequestException('La orden de despacho está inactiva.');
      if (od.status === 'facturado' && od._count.productionOrders > 0) throw new BadRequestException(`La OD${od.odNumber} ya tiene orden de producción.`);
      const op = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:op`}))`;
        const agg = await tx.productionOrder.aggregate({ _max: { opNumber: true }, where: { plantId: ctx.plantId } });
        return tx.productionOrder.create({
          data: { plantId: ctx.plantId, opNumber: (agg._max.opNumber ?? 0) + 1, registrationDate, processDate, fechaSacrificio: this.fechaManual(dto.fechaSacrificio), clienteId: od.clienteId, dispatchOrderId: od.id, status, createdById: ctx.userId },
          select: { id: true, opNumber: true },
        });
      });
      return { id: op.id, servicio: 'desposte' as const, numero: op.opNumber, traslado: od.odNumber, cliente: od.cliente.concepto, estado: status };
    }

    if (!dto.clienteId) throw new BadRequestException('Selecciona el cliente.');
    const cliente = await this.prisma.cliente.findFirst({ where: { id: dto.clienteId, active: true }, select: { id: true, concepto: true } });
    if (!cliente) throw new BadRequestException('El cliente no existe o está inactivo.');
    const proceso = dto.proceso ?? 'porcionado';
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:ot`}))`;
      const aggOt = await tx.transferOrder.aggregate({ _max: { otNumber: true }, where: { plantId: ctx.plantId } });
      // La OT nace activa aunque la OC se registre cerrada: es la que recibe las postas en la estación
      // (Traslado Porcionado o Traslado Inyectado, según el tipo de la OC).
      const ot = await tx.transferOrder.create({
        data: { plantId: ctx.plantId, otNumber: (aggOt._max.otNumber ?? 0) + 1, registrationDate, processDate, clienteId: cliente.id, proceso, status: 'activo', createdById: ctx.userId },
        select: { id: true, otNumber: true },
      });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:oc`}))`;
      const aggOc = await tx.conditioningOrder.aggregate({ _max: { ocNumber: true }, where: { plantId: ctx.plantId } });
      const oc = await tx.conditioningOrder.create({
        data: { plantId: ctx.plantId, ocNumber: (aggOc._max.ocNumber ?? 0) + 1, registrationDate, processDate, fechaSacrificio: this.fechaManual(dto.fechaSacrificio), clienteId: cliente.id, transferOrderId: ot.id, proceso, status, createdById: ctx.userId },
        select: { id: true, ocNumber: true },
      });
      return { ot, oc };
    });
    return { id: r.oc.id, servicio: 'acondicionamiento' as const, numero: r.oc.ocNumber, traslado: r.ot.otNumber, cliente: cliente.concepto, estado: status, proceso };
  }
  /* ───────────── 04.5 Editar información ───────────── */

  /** Movimientos que bloquean cambiar servicio o cliente: etiquetas/canastillas de la orden y, en acondicionamiento, productos trasladados a la OT. */
  private async movimientos(servicio: ServicioOP, id: string) {
    if (servicio === 'desposte') {
      const [etiquetas, canastillas, tiendas] = await Promise.all([
        this.prisma.rotuladoEtiqueta.count({ where: { productionOrderId: id, deletedAt: null } }),
        this.prisma.rotuladoCanastilla.count({ where: { productionOrderId: id } }),
        this.prisma.productionOrderTienda.count({ where: { productionOrderId: id } }),
      ]);
      return { etiquetas, canastillas, itemsOT: 0, tiendas, total: etiquetas + canastillas };
    }
    const oc = await this.prisma.conditioningOrder.findUnique({ where: { id }, select: { transferOrderId: true } });
    const [etiquetas, canastillas, itemsOT] = await Promise.all([
      this.prisma.acondicionamientoEtiqueta.count({ where: { conditioningOrderId: id, deletedAt: null } }),
      this.prisma.acondicionamientoCanastilla.count({ where: { conditioningOrderId: id } }),
      oc ? this.prisma.transferOrderItem.count({ where: { transferOrderId: oc.transferOrderId } }) : 0,
    ]);
    return { etiquetas, canastillas, itemsOT, tiendas: 0, total: etiquetas + canastillas + itemsOT };
  }

  /** Ficha + lo que hace falta para editarla: movimientos, qué se puede cambiar y las opciones (OD de Canal Fría, clientes). */
  async paraEditar(ctx: AuthContext, servicio: string, id: string) {
    const ficha = await this.detalle(ctx, servicio, id, MODULO_EDITAR_OP);
    const [mov, opciones] = await Promise.all([this.movimientos(ficha.servicio, ficha.id), this.opcionesEdicion(ctx)]);
    return {
      ...ficha,
      movimientos: mov,
      puedeCambiarOrigen: mov.total === 0,
      // OT con productos: se puede reabrir para agregar más, nunca anular ni cambiar de cliente.
      otItems: mov.itemsOT,
      ...opciones,
    };
  }

  private async opcionesEdicion(ctx: AuthContext) {
    const c = await this.candidatosSinPermiso(ctx);
    return { desposte: c.desposte, clientes: c.clientes, siguiente: c.siguiente };
  }

  /**
   * Guarda los cambios de Editar información:
   *  - estado: siempre (la fecha de proceso no se cambia: es la del día en que se creó);
   *  - tipo (acondicionamiento): siempre;
   *  - OD (desposte) o cliente (acondicionamiento): solo sin movimientos;
   *  - estado de la OT: cerrarla (la OC sale en Operativo) o reabrirla para agregar productos;
   *  - servicio: solo sin movimientos; la orden se anula y se crea la del otro servicio.
   */
  async editar(ctx: AuthContext, servicio: string, id: string, dto: EditarOrdenProduccionDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_OP);
    if (servicio !== 'desposte' && servicio !== 'acondicionamiento') throw new BadRequestException('El servicio debe ser desposte o acondicionamiento.');
    const mov = await this.movimientos(servicio, id);

    // Cambio de servicio: anula la orden actual y abre la del otro servicio con los mismos datos.
    if (dto.servicio && dto.servicio !== servicio) {
      if (mov.total) throw new BadRequestException('No se puede cambiar el servicio: la orden ya tiene movimientos.');
      return this.cambiarServicio(ctx, servicio, id, dto);
    }

    if (servicio === 'desposte') {
      const op = await this.prisma.productionOrder.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, dispatchOrderId: true, status: true, cerradaAt: true, dispatchOrder: { select: { id: true, odNumber: true, status: true } } } });
      if (!op) throw new NotFoundException('La orden de producción no existe.');
      const data: Record<string, unknown> = {};
      if (dto.trasladoId && dto.trasladoId !== op.dispatchOrderId) {
        if (mov.total || mov.tiendas) throw new BadRequestException('No se puede cambiar la orden de despacho: la OP ya tiene movimientos o tiendas preparadas.');
        const od = await this.odDisponible(ctx, dto.trasladoId);
        data.dispatchOrderId = od.id;
        data.clienteId = od.clienteId;
      }
      if (dto.fechaSacrificio !== undefined) data.fechaSacrificio = this.fechaManual(dto.fechaSacrificio);
      if (dto.status && dto.status !== op.status) {
        data.status = dto.status;
        // Cerrar desde el administrativo deja el mismo rastro que el cierre con PIN en la estación.
        data.cerradaAt = dto.status === 'inactivo' ? new Date() : null;
        data.cerradaById = dto.status === 'inactivo' ? ctx.userId : null;
      }
      // Estado de la OD (traslado de canales a sala): cerrarla o reabrirla para que Canal Fría
      // pistolee/quite canales; la OD actual (no la nueva, si se cambió).
      if (dto.otStatus && dto.otStatus !== op.dispatchOrder.status && !data.dispatchOrderId) {
        if (op.dispatchOrder.status === 'inactivo') throw new BadRequestException(`La OD${op.dispatchOrder.odNumber} está inactiva.`);
        if (dto.otStatus === 'inactivo') throw new BadRequestException('La orden de despacho de Canal Fría solo se abre o se cierra.');
        await this.prisma.dispatchOrder.update({ where: { id: op.dispatchOrder.id }, data: { status: dto.otStatus } });
      }
      if (Object.keys(data).length) await this.prisma.productionOrder.update({ where: { id: op.id }, data });
      return this.paraEditar(ctx, servicio, id);
    }

    const oc = await this.prisma.conditioningOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: { id: true, clienteId: true, status: true, proceso: true, transferOrder: { select: { id: true, otNumber: true, status: true, closedAt: true } } },
    });
    if (!oc) throw new NotFoundException('La orden de acondicionamiento no existe.');
    const ot = oc.transferOrder;
    await this.prisma.$transaction(async (tx) => {
      const dataOC: Record<string, unknown> = {};
      const dataOT: Record<string, unknown> = {};
      // Bloquea la fila de la OT, igual que el pistoleo y los arrumes de Traslado en la estación.
      if ((dto.proceso && dto.proceso !== oc.proceso) || (dto.otStatus && dto.otStatus !== ot.status)) {
        await tx.$queryRaw`SELECT id FROM transfer_order WHERE id = ${ot.id}::uuid FOR UPDATE`;
      }
      if (dto.proceso && dto.proceso !== oc.proceso) {
        // La OT pasa al otro módulo de la estación (Traslado Porcionado ↔ Traslado Inyectado). Una OT
        // ya pesada por arrumes no pasa a Inyectado: allá no se pueden confirmar ni cancelar arrumes.
        const arrumes = await tx.arrume.count({ where: { transferOrderId: ot.id } });
        if (arrumes && dto.proceso === 'inyectado') {
          throw new BadRequestException(`La OT${ot.otNumber} ya tiene arrumes pesados en Traslado Porcionado: no se puede cambiar a inyectado.`);
        }
        dataOC.proceso = dto.proceso;
        dataOT.proceso = dto.proceso;
      }
      if (dto.fechaSacrificio !== undefined) dataOC.fechaSacrificio = this.fechaManual(dto.fechaSacrificio);
      if (dto.status && dto.status !== oc.status) dataOC.status = dto.status;
      if (dto.clienteId && dto.clienteId !== oc.clienteId) {
        if (mov.total) throw new BadRequestException('No se puede cambiar el cliente: la orden ya tiene movimientos.');
        const cliente = await tx.cliente.findFirst({ where: { id: dto.clienteId, active: true }, select: { id: true } });
        if (!cliente) throw new BadRequestException('El cliente no existe o está inactivo.');
        dataOC.clienteId = cliente.id;
        dataOT.clienteId = cliente.id;
      }
      if (dto.otStatus && dto.otStatus !== ot.status) {
        // Activa = se registra en la estación (Traslado Porcionado o Inyectado); cerrada = la OC sale en
        // Rotulado Acondicionamiento; inactiva = no sale en ningún lado hasta volver a activarla.
        if (dto.otStatus !== 'activo') {
          const abierto = await tx.arrume.count({ where: { transferOrderId: ot.id, terminadoAt: null } });
          if (abierto) throw new BadRequestException(`La OT${ot.otNumber} tiene un arrume sin terminar en la estación: termínalo o cancélalo antes de ${dto.otStatus === 'facturado' ? 'cerrarla' : 'inactivarla'}.`);
        }
        dataOT.status = dto.otStatus;
        dataOT.closedAt = dto.otStatus === 'facturado' ? new Date() : null;
        dataOT.closedById = dto.otStatus === 'facturado' ? ctx.userId : null;
      }
      if (Object.keys(dataOC).length) await tx.conditioningOrder.update({ where: { id: oc.id }, data: dataOC });
      if (Object.keys(dataOT).length) await tx.transferOrder.update({ where: { id: ot.id }, data: dataOT });
    });
    return this.paraEditar(ctx, servicio, id);
  }

  private async odDisponible(ctx: AuthContext, odId: string) {
    const od = await this.prisma.dispatchOrder.findFirst({
      where: { id: odId, plantId: ctx.plantId, deletedAt: null },
      select: { id: true, odNumber: true, clienteId: true, status: true, cliente: { select: { active: true } }, _count: { select: { productionOrders: { where: { deletedAt: null } } } } },
    });
    if (!od) throw new BadRequestException('La orden de despacho no existe.');
    if (!od.cliente.active) throw new BadRequestException('El cliente de la orden de despacho está inactivo.');
    if (od.status === 'inactivo') throw new BadRequestException('La orden de despacho está inactiva.');
    if (od.status === 'facturado' && od._count.productionOrders > 0) throw new BadRequestException(`La OD${od.odNumber} ya tiene orden de producción.`);
    return od;
  }

  private async cambiarServicio(ctx: AuthContext, actual: ServicioOP, id: string, dto: EditarOrdenProduccionDto) {
    const registrationDate = new Date(plantToday());
    if (actual === 'desposte') {
      // OP → OC: se anula la OP y se abre la OT + OC del mismo cliente (o del elegido).
      const op = await this.prisma.productionOrder.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, opNumber: true, clienteId: true, processDate: true, fechaSacrificio: true, status: true } });
      if (!op) throw new NotFoundException('La orden de producción no existe.');
      const clienteId = dto.clienteId ?? op.clienteId;
      const cliente = await this.prisma.cliente.findFirst({ where: { id: clienteId, active: true }, select: { id: true } });
      if (!cliente) throw new BadRequestException('El cliente no existe o está inactivo.');
      const status = dto.status ?? (op.status === 'activo' ? 'activo' : 'inactivo');
      const processDate = op.processDate;
      const r = await this.prisma.$transaction(async (tx) => {
        await tx.productionOrder.update({ where: { id: op.id }, data: { deletedAt: new Date() } });
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:ot`}))`;
        const aggOt = await tx.transferOrder.aggregate({ _max: { otNumber: true }, where: { plantId: ctx.plantId } });
        const proceso = dto.proceso ?? 'porcionado';
        const ot = await tx.transferOrder.create({ data: { plantId: ctx.plantId, otNumber: (aggOt._max.otNumber ?? 0) + 1, registrationDate, processDate, clienteId: cliente.id, proceso, status: 'activo', createdById: ctx.userId }, select: { id: true } });
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:oc`}))`;
        const aggOc = await tx.conditioningOrder.aggregate({ _max: { ocNumber: true }, where: { plantId: ctx.plantId } });
        return tx.conditioningOrder.create({ data: { plantId: ctx.plantId, ocNumber: (aggOc._max.ocNumber ?? 0) + 1, registrationDate, processDate, fechaSacrificio: dto.fechaSacrificio !== undefined ? this.fechaManual(dto.fechaSacrificio) : op.fechaSacrificio, clienteId: cliente.id, transferOrderId: ot.id, proceso, status, createdById: ctx.userId }, select: { id: true } });
      });
      return this.paraEditar(ctx, 'acondicionamiento', r.id);
    }
    // OC → OP: hace falta la OD de Canal Fría; se anulan la OC y su OT (sin productos) y se abre la OP.
    if (!dto.trasladoId) throw new BadRequestException('Para pasar a desposte selecciona la orden de despacho de Canal Fría.');
    const oc = await this.prisma.conditioningOrder.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, processDate: true, fechaSacrificio: true, status: true, transferOrderId: true } });
    if (!oc) throw new NotFoundException('La orden de acondicionamiento no existe.');
    const od = await this.odDisponible(ctx, dto.trasladoId);
    const otrasOC = await this.prisma.conditioningOrder.count({ where: { transferOrderId: oc.transferOrderId, deletedAt: null, id: { not: oc.id } } });
    const status = dto.status ?? (oc.status === 'activo' ? 'activo' : 'inactivo');
    const processDate = oc.processDate;
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.conditioningOrder.update({ where: { id: oc.id }, data: { deletedAt: new Date() } });
      // La OT se anula solo si quedó sin uso (sin productos y sin otras OC).
      if (!otrasOC) await tx.transferOrder.update({ where: { id: oc.transferOrderId }, data: { deletedAt: new Date(), deletedById: ctx.userId, status: 'inactivo', motivoAnulacion: 'Cambio de servicio a desposte (administrativo)' } });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:op`}))`;
      const agg = await tx.productionOrder.aggregate({ _max: { opNumber: true }, where: { plantId: ctx.plantId } });
      return tx.productionOrder.create({ data: { plantId: ctx.plantId, opNumber: (agg._max.opNumber ?? 0) + 1, registrationDate, processDate, fechaSacrificio: dto.fechaSacrificio !== undefined ? this.fechaManual(dto.fechaSacrificio) : oc.fechaSacrificio, clienteId: od.clienteId, dispatchOrderId: od.id, status, createdById: ctx.userId }, select: { id: true } });
    });
    return this.paraEditar(ctx, 'desposte', r.id);
  }
}
