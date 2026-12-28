import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { verificarPinSupervisor } from '../../common/auth/supervisor-pin';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { anotarOP } from '../../common/op-bitacora';
import type { CrearGuiaTransporteDto } from './dto/despacho.dto';
import { codigoGuia, codigoRemision, MODULO_DESPACHO_LISTAR, nombreTienda } from './ordenes-despacho.service';

export const MODULO_GUIAS_TRANSPORTE = '/despacho/guias-transporte';

/*
 * 08A Despacho → Guías de transporte: la guía de movilización (INVIMA-consecutivo-año, p. ej.
 * 466BD-12-26) del camión que lleva una orden de despacho alistada. Misma tabla y mismas reglas
 * que la estación (PLANTA `guia-transporte`): el consecutivo vuelve a 1 cada año; una guía sale
 * con una sola orden de despacho; en un despacho posta al cliente con tiendas cada tienda es una
 * remisión (DC#-GUÍA-T##) y va en la guía de su camión. La estación puede crear la guía al cerrar
 * la orden; si no lo hizo, aquí se agrega la guía eligiendo la orden (remisión) que lleva.
 */

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const d = (x: Date) => x.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
const fechaISO = (x: Date | null | undefined) => (x ? d(x) : null);

/** Código INVIMA de la planta: "Res. 00000 COD INVIMA: 466BD" → 466BD. */
const codigoInvima = (registro: string | null | undefined) => registro?.match(/INVIMA\s*:?\s*([A-Za-z0-9]+)/i)?.[1]?.toUpperCase() ?? 'GM';
const armarCodigo = (invima: string, numero: number, anio: number) => `${invima}-${numero}-${String(anio % 100).padStart(2, '0')}`;

const PRODUCTO_PIEZA: Record<string, string> = { canal: 'CANAL BOVINO', cizq: 'MEDIA CANAL BOVINO IZQ.', cder: 'MEDIA CANAL BOVINO DER.' };

const despachoSelect = {
  id: true, dcNumber: true, tipo: true, status: true, cerradaAt: true, updatedAt: true,
  cliente: { select: { concepto: true } },
  tienda: { select: { codigo: true, nombre: true } },
  puntoEnvio: { select: { razonSocial: true } },
} as const;

const guiaSelect = {
  id: true, numero: true, anio: true, codigo: true, fecha: true, tipoVehiculo: true, placa: true, conductor: true, cedula: true, observacion: true, createdAt: true,
  createdBy: { select: { fullName: true } },
  despachos: { where: { deletedAt: null }, orderBy: { dcNumber: 'asc' }, select: despachoSelect },
  remisiones: { where: { canalDispatchOrder: { deletedAt: null } }, orderBy: { remisionNumero: 'asc' }, select: { id: true, tiendaCodigo: true, tiendaNombre: true, remisionNumero: true, canalDispatchOrder: { select: despachoSelect } } },
} as const;
type GuiaRow = Prisma.GuiaTransporteGetPayload<{ select: typeof guiaSelect }>;

type Linea = { producto: string; lote: string; especie: string | null; unds: number; kg: number; fechaSacrificio: string | null };

@Injectable()
export class GuiasTransporteService {
  constructor(private readonly prisma: PrismaService) {}

  private dto(g: GuiaRow) {
    // Órdenes de la guía: las de remisión única y las que tienen tiendas en este camión.
    const ordenes = new Map<string, { id: string; dc: number; tipo: string; estado: string; cliente: string; destino: string | null; remisiones: { pickingId: string | null; codigo: string; tienda: string | null }[] }>();
    for (const o of g.despachos) {
      ordenes.set(o.id, { id: o.id, dc: o.dcNumber, tipo: o.tipo, estado: o.status, cliente: o.cliente.concepto, destino: o.puntoEnvio?.razonSocial ?? (o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null), remisiones: [{ pickingId: null, codigo: codigoRemision(o.dcNumber, g, null), tienda: o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null }] });
    }
    for (const r of g.remisiones) {
      const o = r.canalDispatchOrder!;
      const fila = ordenes.get(o.id) ?? { id: o.id, dc: o.dcNumber, tipo: o.tipo, estado: o.status, cliente: o.cliente.concepto, destino: null, remisiones: [] };
      fila.remisiones.push({ pickingId: r.id, codigo: codigoRemision(o.dcNumber, g, r.remisionNumero), tienda: nombreTienda(r) });
      ordenes.set(o.id, fila);
    }
    const lista = [...ordenes.values()].sort((a, b) => a.dc - b.dc);
    const orden = lista[0] ?? null;
    return {
      id: g.id,
      numero: g.numero,
      anio: g.anio,
      codigo: codigoGuia(g),
      fecha: d(g.fecha),
      tipoVehiculo: g.tipoVehiculo,
      placa: g.placa,
      conductor: g.conductor,
      cedula: g.cedula,
      observacion: g.observacion,
      creadaAt: g.createdAt.toISOString(),
      creadaPor: g.createdBy.fullName,
      /** Destino de la guía: el punto de envío/tienda de la orden o el cliente; con varias tiendas, la lista. */
      destino: orden ? (orden.remisiones.length > 1 ? `${orden.cliente} · ${orden.remisiones.map((r) => r.tienda).filter(Boolean).join(', ')}` : (orden.destino ?? orden.remisiones[0]?.tienda ? `${orden.cliente} · ${orden.destino ?? orden.remisiones[0]?.tienda}` : orden.cliente)) : null,
      ordenes: lista,
    };
  }

  /** Guías por fecha (de la guía), con búsqueda por código, placa, conductor o DC. */
  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, buscarParam?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GUIAS_TRANSPORTE);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const buscar = buscarParam?.trim().toUpperCase() || null;
    const numero = buscar?.match(/^(?:GM|DC)?(\d+)$/)?.[1];
    const rows = await this.prisma.guiaTransporte.findMany({
      where: {
        plantId: ctx.plantId,
        deletedAt: null,
        fecha: { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) },
        ...(buscar
          ? {
              OR: [
                ...(numero ? [{ numero: Number(numero) }, { despachos: { some: { dcNumber: Number(numero), deletedAt: null } } }, { remisiones: { some: { canalDispatchOrder: { dcNumber: Number(numero) } } } }] : []),
                { codigo: { contains: buscar, mode: 'insensitive' as const } },
                { placa: { contains: buscar.replace(/\s+/g, ''), mode: 'insensitive' as const } },
                { conductor: { contains: buscar, mode: 'insensitive' as const } },
                { despachos: { some: { deletedAt: null, cliente: { concepto: { contains: buscar, mode: 'insensitive' as const } } } } },
                { remisiones: { some: { canalDispatchOrder: { cliente: { concepto: { contains: buscar, mode: 'insensitive' as const } } } } } },
              ],
            }
          : {}),
      },
      orderBy: [{ anio: 'desc' }, { numero: 'desc' }],
      take: 500,
      select: guiaSelect,
    });
    return { desde, hasta, buscar, filas: rows.map((g) => this.dto(g)) };
  }

  async una(ctx: AuthContext, id: string) {
    const g = await this.prisma.guiaTransporte.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: guiaSelect });
    if (!g) throw new NotFoundException('Guía de transporte no encontrada.');
    return this.dto(g);
  }

  /** Para Agregar guía: el próximo código del año y las órdenes alistadas con remisiones sin guía. */
  async candidatos(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_GUIAS_TRANSPORTE);
    const hoy = plantToday();
    const anio = Number(hoy.slice(0, 4));
    const [agg, plant, ordenes] = await Promise.all([
      this.prisma.guiaTransporte.aggregate({ _max: { numero: true }, where: { plantId: ctx.plantId, anio } }),
      this.prisma.plant.findUnique({ where: { id: ctx.plantId }, select: { invimaRegistry: true } }),
      this.prisma.canalDispatchOrder.findMany({
        where: {
          plantId: ctx.plantId,
          deletedAt: null,
          status: DispatchOrderStatus.facturado,
          OR: [
            { pickings: { some: { remisionNumero: { not: null }, OR: [{ guiaTransporteId: null }, { guiaTransporte: { deletedAt: { not: null } } }] } } },
            { pickings: { none: { remisionNumero: { not: null } } }, OR: [{ guiaTransporteId: null }, { guiaTransporte: { deletedAt: { not: null } } }] },
          ],
        },
        orderBy: { dcNumber: 'desc' },
        take: 200,
        select: {
          id: true, dcNumber: true, tipo: true, cerradaAt: true, updatedAt: true,
          cliente: { select: { concepto: true, nit: true } },
          tienda: { select: { codigo: true, nombre: true } },
          puntoEnvio: { select: { razonSocial: true } },
          _count: { select: { items: true, productos: true, canalesRecibidas: true } },
          pickings: {
            where: { remisionNumero: { not: null } },
            orderBy: { remisionNumero: 'asc' },
            select: { id: true, tiendaCodigo: true, tiendaNombre: true, ocNumero: true, remisionNumero: true, guiaTransporte: { select: { deletedAt: true, numero: true, codigo: true } }, _count: { select: { despachoItems: true } } },
          },
        },
      }),
    ]);
    const numero = (agg._max.numero ?? 0) + 1;
    const vehiculos = await this.prisma.guiaTransporte.groupBy({ by: ['tipoVehiculo'], where: { plantId: ctx.plantId, deletedAt: null }, _count: true, orderBy: { _count: { tipoVehiculo: 'desc' } }, take: 12 });
    return {
      fecha: hoy,
      siguiente: { numero, codigo: armarCodigo(codigoInvima(plant?.invimaRegistry), numero, anio) },
      tiposVehiculo: vehiculos.map((v) => v.tipoVehiculo),
      ordenes: ordenes.map((o) => ({
        id: o.id,
        dc: o.dcNumber,
        tipo: o.tipo,
        cerradaAt: (o.cerradaAt ?? o.updatedAt).toISOString(),
        cliente: o.cliente.concepto,
        clienteNit: o.cliente.nit,
        destino: o.puntoEnvio?.razonSocial ?? (o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null),
        empaques: o._count.items + o._count.productos + o._count.canalesRecibidas,
        /** Remisiones por tienda de la orden; las que ya tienen guía viva vienen marcadas. */
        remisiones: o.pickings.map((p) => ({
          pickingId: p.id,
          codigo: codigoRemision(o.dcNumber, p.guiaTransporte && !p.guiaTransporte.deletedAt ? p.guiaTransporte : null, p.remisionNumero),
          tienda: nombreTienda(p),
          ocNumero: p.ocNumero,
          empaques: p._count.despachoItems,
          conGuia: !!p.guiaTransporte && !p.guiaTransporte.deletedAt,
        })),
      })),
    };
  }

  /**
   * Crea la guía (siguiente consecutivo del año) y la asocia a la orden de despacho alistada: a
   * la orden misma, o a las remisiones (tiendas) elegidas cuando el despacho es por tienda.
   */
  async crear(ctx: AuthContext, dto: CrearGuiaTransporteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_GUIAS_TRANSPORTE);
    const dc = await this.prisma.canalDispatchOrder.findFirst({
      where: { id: dto.canalDispatchOrderId, plantId: ctx.plantId, deletedAt: null },
      select: { id: true, dcNumber: true, status: true, guiaTransporte: { select: { deletedAt: true, numero: true, codigo: true } }, pickings: { where: { remisionNumero: { not: null } }, select: { id: true, guiaTransporte: { select: { deletedAt: true, numero: true, codigo: true } } } } },
    });
    if (!dc) throw new NotFoundException('Orden de despacho no encontrada.');
    if (dc.status !== DispatchOrderStatus.facturado) throw new BadRequestException(`La DC${dc.dcNumber} todavía no está alistada: la guía se agrega cuando la estación cierra la orden.`);
    let pickingIds: string[] = [];
    if (dc.pickings.length) {
      const libres = dc.pickings.filter((p) => !p.guiaTransporte || p.guiaTransporte.deletedAt);
      pickingIds = dto.pickingIds?.length ? dto.pickingIds : libres.map((p) => p.id);
      if (!pickingIds.length) throw new BadRequestException(`Todas las remisiones de la DC${dc.dcNumber} ya tienen guía.`);
      for (const pid of pickingIds) {
        const p = dc.pickings.find((x) => x.id === pid);
        if (!p) throw new BadRequestException('Una de las remisiones no es de esta orden.');
        if (p.guiaTransporte && !p.guiaTransporte.deletedAt) throw new BadRequestException(`La remisión ya va en la guía ${codigoGuia(p.guiaTransporte)}: elimínala primero.`);
      }
    } else if (dc.guiaTransporte && !dc.guiaTransporte.deletedAt) {
      throw new BadRequestException(`La DC${dc.dcNumber} ya tiene la guía ${codigoGuia(dc.guiaTransporte)}: elimínala primero si hay que cambiarla.`);
    }
    const id = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:guia-transporte`}))`;
      const fecha = plantDateOnly(plantToday());
      const anio = fecha.getUTCFullYear();
      const [agg, plant] = await Promise.all([
        tx.guiaTransporte.aggregate({ _max: { numero: true }, where: { plantId: ctx.plantId, anio } }),
        tx.plant.findUnique({ where: { id: ctx.plantId }, select: { invimaRegistry: true } }),
      ]);
      const numero = (agg._max.numero ?? 0) + 1;
      const g = await tx.guiaTransporte.create({
        data: {
          plantId: ctx.plantId, numero, anio, codigo: armarCodigo(codigoInvima(plant?.invimaRegistry), numero, anio), fecha,
          tipoVehiculo: dto.tipoVehiculo.trim().toUpperCase(), placa: dto.placa.replace(/\s+/g, '').toUpperCase(), conductor: dto.conductor.trim().toUpperCase(),
          cedula: dto.cedula?.trim() || null, observacion: dto.observacion?.trim() || null, createdById: ctx.userId,
        },
        select: { id: true },
      });
      if (pickingIds.length) await tx.picking.updateMany({ where: { id: { in: pickingIds }, canalDispatchOrderId: dc.id }, data: { guiaTransporteId: g.id } });
      else await tx.canalDispatchOrder.update({ where: { id: dc.id }, data: { guiaTransporteId: g.id } });
      return g.id;
    });
    return this.una(ctx, id);
  }

  /** Elimina la guía (queda marcada) y suelta sus remisiones para poder asociarles otra. Pide PIN de supervisor. */
  async eliminar(ctx: AuthContext, id: string, pin: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GUIAS_TRANSPORTE);
    await asegurarAccion(this.prisma, ctx, MODULO_GUIAS_TRANSPORTE, 'eliminar');
    const g = await this.una(ctx, id);
    await verificarPinSupervisor(this.prisma, ctx.plantId, pin);
    await this.prisma.$transaction(async (tx) => {
      await tx.canalDispatchOrder.updateMany({ where: { guiaTransporteId: id }, data: { guiaTransporteId: null } });
      await tx.picking.updateMany({ where: { guiaTransporteId: id }, data: { guiaTransporteId: null } });
      await tx.guiaTransporte.update({ where: { id }, data: { deletedAt: new Date() } });
      // La orden queda sin guía: su bitácora guarda cuál tenía para poder consultarla después.
      for (const o of g.ordenes) await anotarOP(tx, 'despacho', o.id, ctx.userId, 'guia_eliminada', `Se eliminó la guía de transporte ${g.codigo} (placa ${g.placa}, conductor ${g.conductor}) que tenía la DC${o.dc}.`);
    });
    return { ok: true, codigo: g.codigo, ordenes: g.ordenes.map((o) => `DC${o.dc}`) };
  }

  /** Datos para imprimir la guía de movilización: una hoja por remisión que va en el camión. */
  async documento(ctx: AuthContext, id: string) {
    const g = await this.una(ctx, id);
    const plant = await this.prisma.plant.findUnique({ where: { id: ctx.plantId }, select: { legalName: true, invimaRegistry: true } });
    const remisiones: Awaited<ReturnType<GuiasTransporteService['remision']>>[] = [];
    for (const o of g.ordenes) for (const r of o.remisiones) remisiones.push(await this.remision(o.id, r.pickingId, g));
    return { guia: g, planta: { razonSocial: plant?.legalName ?? '', invima: plant?.invimaRegistry ?? null }, remisiones };
  }

  async documentoRemisionCanales(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_LISTAR);
    const dc = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null, tipo: { in: ['caliente', 'frio'] }, status: DispatchOrderStatus.facturado },
      select: { guiaTransporte: { select: { numero: true, codigo: true, deletedAt: true } } },
    });
    if (!dc) throw new NotFoundException('La orden de despacho de canales alistada no existe.');
    const guia = dc.guiaTransporte && !dc.guiaTransporte.deletedAt ? dc.guiaTransporte : null;
    return this.remision(id, null, guia);
  }

  /** Una remisión de la orden (o de una tienda) con destino, productos consolidados por lote y fechas de sacrificio. */
  private async remision(dcId: string, pickingId: string | null, g: { numero: number; codigo: string | null } | null) {
    const dc = await this.prisma.canalDispatchOrder.findFirst({
      where: { id: dcId },
      select: {
        id: true, dcNumber: true, tipo: true, processDate: true, cerradaAt: true, updatedAt: true, clienteId: true,
        tienda: { select: { codigo: true, nombre: true, direccion: true, ciudad: true } },
        cliente: { select: { concepto: true, nit: true, direccion: true, telefono: true, celular: true, ciudad: true } },
        puntoEnvio: { select: { razonSocial: true, nit: true, telefono: true, direccion: true, municipio: true, departamento: true } },
        createdBy: { select: { fullName: true } },
      },
    });
    if (!dc) throw new NotFoundException('Orden de despacho no encontrada.');
    const tienda = pickingId ? await this.prisma.picking.findFirst({ where: { id: pickingId, canalDispatchOrderId: dc.id }, select: { id: true, ocNumero: true, tiendaCodigo: true, tiendaNombre: true, remisionNumero: true } }) : null;
    const datosTienda = dc.tienda ?? (tienda?.tiendaCodigo ? await this.prisma.clienteTienda.findFirst({ where: { clienteId: dc.clienteId, codigo: tienda.tiendaCodigo }, select: { direccion: true, ciudad: true } }) : null);
    const lineas = dc.tipo === 'posta' ? await this.lineasPosta(dc.id, tienda?.id) : await this.lineasCanales(dc.id);
    const grupos = new Map<string, Linea>();
    for (const l of lineas) {
      const k = JSON.stringify([l.producto, l.lote, l.especie]);
      const x = grupos.get(k);
      if (x) {
        x.unds += l.unds;
        x.kg += l.kg;
        if (l.fechaSacrificio && (!x.fechaSacrificio || l.fechaSacrificio < x.fechaSacrificio)) x.fechaSacrificio = l.fechaSacrificio;
      } else grupos.set(k, { ...l });
    }
    const items = [...grupos.values()].sort((a, b) => a.producto.localeCompare(b.producto) || a.lote.localeCompare(b.lote, undefined, { numeric: true })).map((x) => ({ ...x, kg: r2(x.kg) }));
    const c = dc.cliente;
    const p = dc.tienda ? null : dc.puntoEnvio;
    return {
      id: dc.id,
      pickingId: tienda?.id ?? null,
      codigo: codigoRemision(dc.dcNumber, g, tienda?.remisionNumero ?? null),
      dc: dc.dcNumber,
      tipo: dc.tipo,
      fecha: d(dc.processDate),
      cerradaAt: (dc.cerradaAt ?? dc.updatedAt).toISOString(),
      cliente: { razonSocial: c.concepto, nit: c.nit },
      destino: p
        ? { puntoEnvio: true, razonSocial: p.razonSocial, nit: p.nit, telefono: p.telefono, direccion: p.direccion, municipio: p.municipio, departamento: p.departamento, tienda: null }
        : {
            puntoEnvio: false,
            razonSocial: c.concepto,
            nit: c.nit,
            telefono: c.telefono ?? c.celular,
            direccion: datosTienda?.direccion || c.direccion,
            municipio: datosTienda?.ciudad || c.ciudad,
            departamento: null,
            tienda: dc.tienda ? { codigo: dc.tienda.codigo, nombre: dc.tienda.nombre, ocNumero: null } : tienda && (tienda.tiendaCodigo || tienda.tiendaNombre || tienda.ocNumero) ? { codigo: tienda.tiendaCodigo, nombre: tienda.tiendaNombre, ocNumero: tienda.ocNumero } : null,
          },
      despachador: dc.createdBy.fullName,
      fechasSacrificio: [...new Set(items.map((i) => i.fechaSacrificio).filter((f): f is string => !!f))].sort(),
      items,
    };
  }

  /** Despacho caliente/frío: canales propias (lote = OB) y canales recibidas (lote = RC). */
  private async lineasCanales(dcId: string): Promise<Linea[]> {
    const [propias, recibidas] = await Promise.all([
      this.prisma.canalDispatchOrderItem.findMany({
        where: { canalDispatchOrderId: dcId },
        select: { pesoCalienteKg: true, despachoKg: true, canalPieza: { select: { pieza: true, evento: { select: { canalAnimalTipo: true, ordenBeneficio: { select: { reference: true, date: true } } } } } } },
      }),
      this.prisma.canalReceiptItem.findMany({ where: { canalDispatchOrderId: dcId }, select: { pesoKg: true, despachoKg: true, lote: true, receiptOrder: { select: { receiptNumber: true, processDate: true } } } }),
    ]);
    return [
      ...propias.map((i) => ({ producto: PRODUCTO_PIEZA[i.canalPieza.pieza] ?? 'CANAL BOVINO', lote: `OB${i.canalPieza.evento.ordenBeneficio.reference}`, especie: i.canalPieza.evento.canalAnimalTipo?.toUpperCase() ?? null, unds: 1, kg: Number(i.despachoKg ?? i.pesoCalienteKg), fechaSacrificio: fechaISO(i.canalPieza.evento.ordenBeneficio.date) })),
      ...recibidas.map((i) => ({ producto: 'CANAL BOVINO', lote: i.lote?.trim() || `RC${i.receiptOrder.receiptNumber}`, especie: null, unds: 1, kg: Number(i.despachoKg ?? i.pesoKg), fechaSacrificio: fechaISO(i.receiptOrder.processDate) })),
    ];
  }

  /** Despacho posta: productos rotulados (lote = OP / OC / lote del recibo en posta). */
  private async lineasPosta(dcId: string, pickingId?: string): Promise<Linea[]> {
    const items = await this.prisma.dispatchProductItem.findMany({
      where: { canalDispatchOrderId: dcId, ...(pickingId ? { pickingId } : {}) },
      select: {
        unds: true, netoKg: true,
        product: { select: { nombre: true } },
        etiqueta: { select: { fechaSacrificio: true, productionOrder: { select: { opNumber: true } } } },
        canastilla: { select: { productionOrder: { select: { opNumber: true } }, etiquetas: { select: { fechaSacrificio: true }, orderBy: { fechaSacrificio: 'asc' }, take: 1 } } },
        acondEtiqueta: { select: { fechaSacrificio: true, conditioningOrder: { select: { ocNumber: true } } } },
        acondCanastilla: { select: { conditioningOrder: { select: { ocNumber: true } }, etiquetas: { select: { fechaSacrificio: true }, orderBy: { fechaSacrificio: 'asc' }, take: 1 } } },
        postaItem: { select: { lote: true, fechaSacrificio: true, receiptOrder: { select: { receiptNumber: true } } } },
      },
    });
    return items.map((i) => {
      const op = i.etiqueta?.productionOrder.opNumber ?? i.canastilla?.productionOrder.opNumber;
      const oc = i.acondEtiqueta?.conditioningOrder.ocNumber ?? i.acondCanastilla?.conditioningOrder.ocNumber;
      const lote = op ? `OP${op}` : oc ? `OC${oc}` : i.postaItem ? i.postaItem.lote?.trim() || `RP${i.postaItem.receiptOrder.receiptNumber}` : '—';
      return {
        producto: i.product.nombre.toUpperCase(),
        lote,
        especie: null,
        unds: i.unds,
        kg: Number(i.netoKg),
        fechaSacrificio: fechaISO(i.etiqueta?.fechaSacrificio ?? i.canastilla?.etiquetas[0]?.fechaSacrificio ?? i.acondEtiqueta?.fechaSacrificio ?? i.acondCanastilla?.etiquetas[0]?.fechaSacrificio ?? i.postaItem?.fechaSacrificio),
      };
    });
  }
}
