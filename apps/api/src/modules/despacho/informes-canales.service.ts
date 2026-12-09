import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { CanalDispatchType, CanalPiezaTipo } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { InformesService } from '../informes/informes.service';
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

  /** Lista de órdenes de despacho de canales del tipo, por fecha de proceso y cliente. */
  async listar(ctx: AuthContext, tipoParam: string, desdeParam?: string, hastaParam?: string, cliente?: string) {
    const { tipo, modulo } = this.tipoDe(tipoParam);
    await asegurarModulo(this.prisma, ctx, modulo);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() || null;
    const [ordenes, clientes] = await Promise.all([
      this.prisma.canalDispatchOrder.findMany({
        where: { plantId: ctx.plantId, tipo, deletedAt: null, processDate: { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) }, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
        orderBy: { dcNumber: 'desc' },
        select: {
          id: true, dcNumber: true, processDate: true, status: true, cerradaAt: true,
          cliente: { select: { concepto: true, nit: true } },
          puntoEnvio: { select: { razonSocial: true } },
          tienda: { select: { codigo: true, nombre: true } },
          guiaTransporte: { select: { numero: true, codigo: true } },
          items: { select: { pesoCalienteKg: true, despachoKg: true } },
        },
      }),
      this.prisma.cliente.findMany({ where: { ordenesDespachoCanales: { some: { plantId: ctx.plantId, tipo, deletedAt: null } } }, select: { concepto: true }, orderBy: { concepto: 'asc' } }),
    ]);
    return {
      tipo,
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: clientes.map((c) => c.concepto),
      filas: ordenes.map((o) => ({
        id: o.id,
        dc: o.dcNumber,
        fecha: d(o.processDate),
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
    };
  }

  /** Detalle de una DC de canales: cabecera y una fila por pieza, en el orden en que se pistolearon. */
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
        items: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true, cavaOrigen: true, pesoCalienteKg: true, despachoKg: true, createdAt: true,
            createdBy: { select: { fullName: true } },
            canalPieza: { select: { pieza: true, turno: true, pesoKg: true, evento: { select: { id: true, sequence: true, canalTipo: true, canalAnimalTipo: true, ordenBeneficio: { select: { reference: true, date: true, cliente: true } } } } } },
          },
        },
      },
    });
    if (!o) throw new NotFoundException('La orden de despacho no existe.');
    await asegurarModulo(this.prisma, ctx, o.tipo === 'caliente' ? MODULO_INFORME_CANAL_CALIENTE : MODULO_INFORME_CANAL_FRIA);

    // Código del animal y sexo salen del informe de la orden de beneficio (una consulta por lote).
    const lotes = [...new Set(o.items.map((i) => i.canalPieza.evento.ordenBeneficio.reference))];
    const animalPorEvento = new Map<string, { codigo: string; sexo: string | null; tipo: string | null }>();
    for (const ref of lotes) {
      const det = await this.informes.detalleOrden(ctx, String(ref)).catch(() => null);
      det?.animales.forEach((a) => animalPorEvento.set(a.eventoId, { codigo: a.codigo, sexo: a.sexo, tipo: a.tipo }));
    }

    const piezas = o.items.map((i, k) => {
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
      lotes: lotes.sort((a, b) => a - b),
      fechasSacrificio: [...new Set(piezas.map((x) => x.fechaSacrificio))].sort(),
      piezas,
      totales: {
        piezas: piezas.length,
        animales: new Set(o.items.map((i) => i.canalPieza.evento.id)).size,
        calienteKg,
        frioKg: conFrio.length ? frioKg : null,
        promedioKg: piezas.length ? r2(calienteKg / piezas.length) : null,
        mermaKg: conFrio.length ? mermaKg : null,
        mermaPct: conFrio.length && calienteConFrio ? r2((mermaKg / calienteConFrio) * 100) : null,
        sinPesoFrio: piezas.length - conFrio.length,
      },
    };
  }
}
