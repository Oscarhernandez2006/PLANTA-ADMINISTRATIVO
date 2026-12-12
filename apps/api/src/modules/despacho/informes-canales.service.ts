import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { CanalDispatchType, CanalPiezaTipo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { InformesService, MODULO_INFORME_DESPOSTE } from '../informes/informes.service';
import { precintoDe } from '../informes/trazabilidad.service';

/* 08A Despacho → 01.7 Informes → Canal caliente / Canal fría: las órdenes de despacho de canales
 * (DC) por rango de fecha y cliente y, por orden, el detalle pieza por pieza con los datos del
 * sacrificio (lote, fecha, código del animal, turno, género), el precinto, el tipo de pieza, el
 * peso en caliente, el peso de despacho (frío) y la merma. De aquí salen el reporte de traslado
 * de canales (PDF/Excel) y el reporte de despacho de canales a cliente (PDF) de FrigoAPP. */

export const MODULO_INFORME_CANAL_CALIENTE = '/despacho/informe-canal-caliente';
export const MODULO_INFORME_CANAL_FRIA = '/despacho/informe-canal-fria';
export const MODULO_INFORME_PRODUCTOS = '/despacho/informe-productos';

const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const d = (x: Date) => x.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Código y nombre de producto de FrigoAPP para cada tipo de pieza de canal. */
const PRODUCTO_PIEZA: Record<CanalPiezaTipo, { codigo: string; nombre: string }> = {
  canal: { codigo: '10001', nombre: 'CANAL COMPLETA DE RES' },
  cizq: { codigo: '10002', nombre: 'MEDIA CANAL CON COLA DE RES' },
  cder: { codigo: '10003', nombre: 'MEDIA CANAL SR DE RES' },
};

@Injectable()
export class InformesCanalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly informes: InformesService,
  ) {}

  private tipoDe(tipoParam: string): { tipo: CanalDispatchType; modulo: string } {
    if (tipoParam === 'caliente') return { tipo: 'caliente', modulo: MODULO_INFORME_CANAL_CALIENTE };
    if (tipoParam === 'frio') return { tipo: 'frio', modulo: MODULO_INFORME_CANAL_FRIA };
    throw new BadRequestException('El tipo debe ser caliente o frio.');
  }

  /**
   * Lista de órdenes de despacho de canales del tipo, por fecha de proceso y cliente. En canal
   * fría se incluyen también las órdenes de traslado de canales a proceso (OD → sala de desposte),
   * que salen de las mismas cavas y van en el mismo reporte de traslado.
   */
  async listar(ctx: AuthContext, tipoParam: string, desdeParam?: string, hastaParam?: string, cliente?: string) {
    const { tipo, modulo } = this.tipoDe(tipoParam);
    await asegurarModulo(this.prisma, ctx, modulo);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() || null;
    const rango = { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) };
    const conOD = tipo === 'frio';
    const [ordenes, clientes, ods, clientesOD] = await Promise.all([
      this.prisma.canalDispatchOrder.findMany({
        where: { plantId: ctx.plantId, tipo, deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
        orderBy: { dcNumber: 'desc' },
        select: {
          id: true, dcNumber: true, processDate: true, status: true, cerradaAt: true, createdAt: true,
          cliente: { select: { concepto: true, nit: true } },
          puntoEnvio: { select: { razonSocial: true } },
          tienda: { select: { codigo: true, nombre: true } },
          guiaTransporte: { select: { numero: true, codigo: true } },
          items: { select: { pesoCalienteKg: true, despachoKg: true } },
        },
      }),
      this.prisma.cliente.findMany({ where: { ordenesDespachoCanales: { some: { plantId: ctx.plantId, tipo, deletedAt: null } } }, select: { concepto: true }, orderBy: { concepto: 'asc' } }),
      conOD
        ? this.prisma.dispatchOrder.findMany({
            where: { plantId: ctx.plantId, deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
            orderBy: { odNumber: 'desc' },
            select: {
              id: true, odNumber: true, processDate: true, status: true, createdAt: true,
              cliente: { select: { concepto: true, nit: true } },
              productionOrders: { where: { deletedAt: null }, select: { opNumber: true }, orderBy: { opNumber: 'asc' } },
              items: { select: { pesoCalienteKg: true, despachoKg: true } },
            },
          })
        : [],
      conOD ? this.prisma.cliente.findMany({ where: { ordenesDespacho: { some: { plantId: ctx.plantId, deletedAt: null } } }, select: { concepto: true } }) : [],
    ]);
    const filas = [
      ...ordenes.map((o) => ({
        id: o.id,
        clase: 'dc' as const,
        dc: o.dcNumber,
        orden: `DC${o.dcNumber}`,
        fecha: d(o.processDate),
        creadaAt: o.createdAt,
        cliente: o.cliente.concepto,
        clienteNit: o.cliente.nit,
        destino: o.puntoEnvio?.razonSocial ?? (o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null),
        estado: o.status,
        cerradaAt: o.cerradaAt?.toISOString() ?? null,
        guia: o.guiaTransporte ? (o.guiaTransporte.codigo ?? `GM${o.guiaTransporte.numero}`) : null,
        piezas: o.items.length,
        calienteKg: r2(o.items.reduce((s, i) => s + Number(i.pesoCalienteKg), 0)),
        frioKg: r2(o.items.reduce((s, i) => s + Number(i.despachoKg ?? 0), 0)),
      })),
      ...ods.map((o) => ({
        id: o.id,
        clase: 'od' as const,
        dc: o.odNumber,
        orden: `OD${o.odNumber}`,
        fecha: d(o.processDate),
        creadaAt: o.createdAt,
        cliente: o.cliente.concepto,
        clienteNit: o.cliente.nit,
        destino: `SALA DE DESPOSTE${o.productionOrders.length ? ` · ${o.productionOrders.map((p) => `OP${p.opNumber}`).join(', ')}` : ''}`,
        estado: o.status,
        cerradaAt: null,
        guia: null,
        piezas: o.items.length,
        calienteKg: r2(o.items.reduce((s, i) => s + Number(i.pesoCalienteKg), 0)),
        frioKg: r2(o.items.reduce((s, i) => s + Number(i.despachoKg ?? 0), 0)),
      })),
    ]
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadaAt.getTime() - a.creadaAt.getTime())
      .map(({ creadaAt: _c, ...f }) => f);
    return {
      tipo,
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: [...new Set([...clientes, ...clientesOD].map((c) => c.concepto))].sort((a, b) => a.localeCompare(b, 'es')),
      filas,
    };
  }

  /** Detalle de una DC de canales (o de una OD de traslado a proceso): cabecera y una fila por pieza, en el orden en que se pistolearon. */
  async detalle(ctx: AuthContext, id: string) {
    const o = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null, tipo: { in: ['caliente', 'frio'] } },
      select: {
        id: true, dcNumber: true, tipo: true, registrationDate: true, processDate: true, status: true, cerradaAt: true, createdAt: true,
        cliente: { select: { concepto: true, nit: true, direccion: true, ciudad: true, telefono: true, celular: true } },
        puntoEnvio: { select: { razonSocial: true, nit: true, direccion: true, municipio: true, departamento: true, telefono: true } },
        tienda: { select: { codigo: true, nombre: true } },
        guiaTransporte: { select: { numero: true, codigo: true, fecha: true, placa: true, tipoVehiculo: true, conductor: true, cedula: true } },
        createdBy: { select: { fullName: true } },
        items: { orderBy: { createdAt: 'asc' }, select: itemCanalSelect },
      },
    });
    if (!o) {
      // No es una DC: puede ser una OD (traslado a proceso) del informe de canal fría.
      const od = await this.prisma.dispatchOrder.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true } });
      if (!od) throw new NotFoundException('La orden de despacho no existe.');
      await asegurarModulo(this.prisma, ctx, MODULO_INFORME_CANAL_FRIA);
      return this.detalleOD(ctx, od.id, null);
    }
    await asegurarModulo(this.prisma, ctx, o.tipo === 'caliente' ? MODULO_INFORME_CANAL_CALIENTE : MODULO_INFORME_CANAL_FRIA);
    const { piezas, lotes, totales } = await this.piezasDe(ctx, o.items);
    const c = o.cliente;
    const p = o.puntoEnvio;
    return {
      id: o.id,
      dc: o.dcNumber,
      tipo: o.tipo as 'caliente' | 'frio',
      fechaRegistro: d(o.registrationDate),
      fecha: d(o.processDate),
      estado: o.status,
      cerrada: o.status === 'facturado',
      cerradaAt: o.cerradaAt?.toISOString() ?? null,
      creadaPor: o.createdBy.fullName,
      creadaAt: o.createdAt.toISOString(),
      cliente: { nombre: c.concepto, nit: c.nit },
      destino: p
        ? { nombre: p.razonSocial, nit: p.nit, direccion: p.direccion, ciudad: [p.municipio, p.departamento].filter(Boolean).join(' - ') || null, telefono: p.telefono, puntoEnvio: true }
        : { nombre: o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : c.concepto, nit: c.nit, direccion: c.direccion, ciudad: c.ciudad, telefono: c.telefono ?? c.celular, puntoEnvio: false },
      guia: o.guiaTransporte
        ? { numero: o.guiaTransporte.numero, codigo: o.guiaTransporte.codigo ?? `GM${o.guiaTransporte.numero}`, fecha: o.guiaTransporte.fecha ? d(o.guiaTransporte.fecha) : null, placa: o.guiaTransporte.placa, tipoVehiculo: o.guiaTransporte.tipoVehiculo, conductor: o.guiaTransporte.conductor, cedula: o.guiaTransporte.cedula }
        : null,
      lotes,
      fechasSacrificio: [...new Set(piezas.map((x) => x.fechaSacrificio))].sort(),
      piezas,
      totales,
    };
  }

  /** Filas pieza por pieza (con datos del sacrificio) y totales, para una DC o una OD. `animales` se comparte entre órdenes para no repetir lotes. */
  private async piezasDe(ctx: AuthContext, items: ItemCanal[], animales = new Map<number, Map<string, { codigo: string; sexo: string | null; tipo: string | null }>>()) {
    // Código del animal y sexo salen del informe de la orden de beneficio (una consulta por lote).
    const lotes = [...new Set(items.map((i) => i.canalPieza.evento.ordenBeneficio.reference))];
    const animalPorEvento = new Map<string, { codigo: string; sexo: string | null; tipo: string | null }>();
    // Los lotes que faltan se consultan de a 6 en paralelo (cada informe de OB es una consulta pesada).
    const faltan = lotes.filter((ref) => !animales.has(ref));
    for (let k = 0; k < faltan.length; k += 6) {
      await Promise.all(
        faltan.slice(k, k + 6).map(async (ref) => {
          const det = await this.informes.detalleOrden(ctx, String(ref)).catch(() => null);
          animales.set(ref, new Map((det?.animales ?? []).map((a) => [a.eventoId, { codigo: a.codigo, sexo: a.sexo, tipo: a.tipo }])));
        }),
      );
    }
    for (const ref of lotes) animales.get(ref)?.forEach((v, k) => animalPorEvento.set(k, v));
    const piezas = items.map((i, k) => {
      const ev = i.canalPieza.evento;
      const ob = ev.ordenBeneficio;
      const turno = i.canalPieza.turno ?? ev.sequence;
      const animal = animalPorEvento.get(ev.id);
      const caliente = Number(i.pesoCalienteKg);
      const frio = i.despachoKg == null ? null : Number(i.despachoKg);
      const merma = frio == null ? null : r2(caliente - frio);
      const prod = PRODUCTO_PIEZA[i.canalPieza.pieza];
      const tipoAnimal = ev.canalAnimalTipo?.toUpperCase() ?? animal?.tipo ?? null;
      return {
        no: k + 1,
        id: i.id,
        lote: ob.reference,
        fechaSacrificio: d(ob.date),
        codigoAnimal: animal?.codigo ?? null,
        turno,
        sexo: animal?.sexo ?? null,
        tipoAnimal,
        genero: [animal?.sexo, tipoAnimal].filter(Boolean).join('/') || null,
        precinto: ev.canalTipo ? precintoDe(ob.reference, turno, ev.canalTipo, i.canalPieza.pieza) : null,
        pieza: i.canalPieza.pieza,
        productoCodigo: prod.codigo,
        producto: prod.nombre,
        calienteKg: caliente,
        frioKg: frio,
        mermaKg: merma,
        mermaPct: merma == null || !caliente ? null : r2((merma / caliente) * 100),
        cava: i.cavaOrigen,
        operario: i.createdBy.fullName,
        at: i.createdAt.toISOString(),
      };
    });
    const calienteKg = r2(piezas.reduce((s, p) => s + p.calienteKg, 0));
    const conFrio = piezas.filter((p) => p.frioKg != null);
    const frioKg = r2(conFrio.reduce((s, p) => s + (p.frioKg ?? 0), 0));
    const calienteConFrio = conFrio.reduce((s, p) => s + p.calienteKg, 0);
    const mermaKg = r2(calienteConFrio - frioKg);
    return {
      piezas,
      lotes: lotes.sort((a, b) => a - b),
      totales: {
        piezas: piezas.length,
        animales: new Set(items.map((i) => i.canalPieza.evento.id)).size,
        calienteKg,
        frioKg: conFrio.length ? frioKg : null,
        promedioKg: piezas.length ? r2(calienteKg / piezas.length) : null,
        mermaKg: conFrio.length ? mermaKg : null,
        mermaPct: conFrio.length && calienteConFrio ? r2((mermaKg / calienteConFrio) * 100) : null,
        sinPesoFrio: piezas.length - conFrio.length,
      },
    };
  }

  /**
   * La orden de traslado de canales a sala (OD) de una OP con la misma forma que una DC de canal
   * fría: así el administrativo la muestra y la exporta con el "Reporte de traslado de canales".
   */
  async detalleTrasladoOD(ctx: AuthContext, opId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    const op = await this.prisma.productionOrder.findFirst({ where: { id: opId, plantId: ctx.plantId, deletedAt: null }, select: { opNumber: true, dispatchOrderId: true } });
    if (!op) throw new NotFoundException('La orden de producción no existe.');
    return this.detalleOD(ctx, op.dispatchOrderId, op.opNumber);
  }

  /**
   * Consolidado "Reporte control mermas y frío" (como el de FrigoAPP) de todas las órdenes del
   * filtro: las DC del tipo (y en frío también las OD de traslado de canales a proceso), pieza por
   * pieza, con datos del sacrificio, precinto, pesos caliente/frío, merma y días en frío.
   */
  async consolidado(ctx: AuthContext, tipoParam: string, desdeParam?: string, hastaParam?: string, cliente?: string) {
    const { tipo, modulo } = this.tipoDe(tipoParam);
    await asegurarModulo(this.prisma, ctx, modulo);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() || null;
    const rango = { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) };
    const [dcs, ods] = await Promise.all([
      this.prisma.canalDispatchOrder.findMany({
        where: { plantId: ctx.plantId, tipo, deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
        orderBy: [{ processDate: 'desc' }, { dcNumber: 'desc' }],
        select: {
          id: true, dcNumber: true, processDate: true, createdAt: true,
          cliente: { select: { concepto: true, nit: true, direccion: true, ciudad: true } },
          puntoEnvio: { select: { razonSocial: true, direccion: true, municipio: true, departamento: true } },
          tienda: { select: { codigo: true, nombre: true } },
          items: { orderBy: { createdAt: 'asc' }, select: itemCanalSelect },
          canalesRecibidas: { orderBy: [{ despachadoAt: 'asc' }, { codigo: 'asc' }], select: canalRecibidaSelect },
        },
      }),
      tipo === 'frio'
        ? this.prisma.dispatchOrder.findMany({
            where: { plantId: ctx.plantId, deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
            orderBy: [{ processDate: 'desc' }, { odNumber: 'desc' }],
            select: {
              id: true, odNumber: true, processDate: true, createdAt: true,
              cliente: { select: { concepto: true, nit: true } },
              productionOrders: { where: { deletedAt: null }, select: { opNumber: true }, orderBy: { opNumber: 'asc' } },
              items: { orderBy: { createdAt: 'asc' }, select: itemCanalSelect },
              canalesRecibidas: { orderBy: [{ despachadoAt: 'asc' }, { codigo: 'asc' }], select: canalRecibidaSelect },
            },
          })
        : [],
    ]);
    // Los lotes de todas las órdenes se consultan una sola vez (caché compartida).
    const animales = new Map<number, Map<string, { codigo: string; sexo: string | null; tipo: string | null }>>();
    await this.piezasDe(ctx, [...dcs, ...ods].flatMap((o) => o.items), animales);
    const diasFrio = (sacrificio: string, despacho: string) => Math.max(0, Math.round((Date.parse(despacho) - Date.parse(sacrificio)) / 86_400_000) - 1);
    const filasDe = async (items: ItemCanal[], recibidas: CanalRecibida[], fecha: string) => {
      const { piezas } = await this.piezasDe(ctx, items, animales);
      return [
        ...piezas.map((p) => ({
          at: p.at, lote: String(p.lote), fechaSacrificio: p.fechaSacrificio, codigo: p.codigoAnimal, turno: p.turno as number | null, barcode: p.precinto, productoCodigo: p.productoCodigo as string | null, producto: p.producto,
          calienteKg: p.calienteKg, frioKg: p.frioKg, mermaKg: p.mermaKg, mermaPct: p.mermaPct, dias: diasFrio(p.fechaSacrificio, fecha),
        })),
        ...recibidas.map((r) => {
          const caliente = Number(r.pesoKg);
          const frio = r.despachoKg == null ? null : Number(r.despachoKg);
          const merma = frio == null ? null : r2(caliente - frio);
          const sacrificio = d(r.fechaBeneficio ?? r.receiptOrder.processDate);
          return {
            at: (r.despachadoAt ?? r.createdAt).toISOString(), lote: r.lote?.trim() || `RC${r.receiptOrder.receiptNumber}`, fechaSacrificio: sacrificio, codigo: r.identificacion?.trim() || String(r.codigo), turno: null as number | null,
            barcode: r.barcodeExterno, productoCodigo: null as string | null, producto: r.productoExterno?.toUpperCase() ?? 'CANAL RECIBIDA',
            calienteKg: caliente, frioKg: frio, mermaKg: merma, mermaPct: merma == null || !caliente ? null : r2((merma / caliente) * 100), dias: diasFrio(sacrificio, fecha),
          };
        }),
      ];
    };
    const ordenes = [];
    for (const o of dcs) {
      const fecha = d(o.processDate);
      const p = o.puntoEnvio;
      ordenes.push({
        id: o.id, orden: `DC${o.dcNumber}`, fecha, creadaAt: o.createdAt, cliente: o.cliente.concepto, clienteNit: o.cliente.nit,
        destino: p?.razonSocial ?? (o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : 'PRINCIPAL'),
        direccion: p?.direccion ?? o.cliente.direccion ?? null,
        ciudad: p ? [p.municipio, p.departamento].filter(Boolean).join(' / ') || null : (o.cliente.ciudad ?? null),
        piezas: await filasDe(o.items, o.canalesRecibidas, fecha),
      });
    }
    for (const o of ods) {
      const fecha = d(o.processDate);
      ordenes.push({
        id: o.id, orden: `OD${o.odNumber}${o.productionOrders.length ? ` (${o.productionOrders.map((x) => `OP${x.opNumber}`).join(', ')})` : ''}`, fecha, creadaAt: o.createdAt, cliente: o.cliente.concepto, clienteNit: o.cliente.nit,
        destino: 'DESPACHO DE M.P A PROCESO', direccion: 'SALA DE PROCESO', ciudad: 'MALAMBO / ATLÁNTICO',
        piezas: await filasDe(o.items, o.canalesRecibidas, fecha),
      });
    }
    ordenes.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadaAt.getTime() - a.creadaAt.getTime());
    return { tipo, desde, hasta, cliente: filtroCliente, ordenes: ordenes.map(({ creadaAt: _c, ...o }) => o) };
  }

  /** La OD (traslado de canales a proceso) con la forma de una DC de canal fría; `opNumber` = OP desde la que se abrió, si aplica. */
  private async detalleOD(ctx: AuthContext, odId: string, opNumber: number | null) {
    const o = await this.prisma.dispatchOrder.findFirst({
      where: { id: odId, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, odNumber: true, registrationDate: true, processDate: true, status: true, createdAt: true,
        cliente: { select: { concepto: true, nit: true } },
        createdBy: { select: { fullName: true } },
        productionOrders: { where: { deletedAt: null }, select: { id: true, opNumber: true }, orderBy: { opNumber: 'asc' } },
        items: { orderBy: { createdAt: 'asc' }, select: itemCanalSelect },
      },
    });
    if (!o) throw new NotFoundException('La orden de traslado no existe.');
    const { piezas, lotes, totales } = await this.piezasDe(ctx, o.items);
    return {
      id: o.id,
      dc: o.odNumber,
      orden: `OD${o.odNumber}`,
      op: opNumber ?? o.productionOrders[0]?.opNumber ?? null,
      ordenes: o.productionOrders.map((x) => ({ id: x.id, op: x.opNumber })),
      tipo: 'frio' as const,
      fechaRegistro: d(o.registrationDate),
      fecha: d(o.processDate),
      estado: o.status,
      cerrada: o.status !== 'activo',
      cerradaAt: null,
      creadaPor: o.createdBy.fullName,
      creadaAt: o.createdAt.toISOString(),
      cliente: { nombre: o.cliente.concepto, nit: o.cliente.nit },
      destino: { nombre: 'SALA DE DESPOSTE', nit: null, direccion: null, ciudad: null, telefono: null, puntoEnvio: false },
      guia: null,
      lotes,
      fechasSacrificio: [...new Set(piezas.map((x) => x.fechaSacrificio))].sort(),
      piezas,
      totales,
    };
  }
}

const itemCanalSelect = {
  id: true, cavaOrigen: true, pesoCalienteKg: true, despachoKg: true, createdAt: true,
  createdBy: { select: { fullName: true } },
  canalPieza: { select: { pieza: true, turno: true, pesoKg: true, evento: { select: { id: true, sequence: true, canalTipo: true, canalAnimalTipo: true, ordenBeneficio: { select: { reference: true, date: true, cliente: true } } } } } },
} as const;
type ItemCanal = Prisma.DispatchOrderItemGetPayload<{ select: typeof itemCanalSelect }>;

/** Canal recibida de otra planta que salió en la orden (se pistolea con su barcode original). */
const canalRecibidaSelect = {
  id: true, codigo: true, lote: true, identificacion: true, barcodeExterno: true, productoExterno: true, fechaBeneficio: true, pesoKg: true, despachoKg: true, despachadoAt: true, createdAt: true,
  receiptOrder: { select: { receiptNumber: true, processDate: true } },
} as const;
type CanalRecibida = Prisma.CanalReceiptItemGetPayload<{ select: typeof canalRecibidaSelect }>;
