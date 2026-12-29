import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { CanalDispatchType, CanalPiezaTipo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { idsFantasma, nombreVisible } from '../../common/fantasma';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { InformesService, MODULO_INFORME_DESPOSTE } from '../informes/informes.service';
import { precintoDe } from '../informes/trazabilidad.service';
import { curvaMerma, diasFrioDe, esperadaDe, type Curva } from './curva-merma';
import { PRODUCTO_PIEZA } from './producto-canal';

/* 08A Despacho → 01.7 Informes → Canal caliente / Canal fría · 2.0: las órdenes de despacho de
 * canales (DC) y, en frío, las OD de traslado a proceso, por rango de fecha y cliente; resumen del
 * periodo, estado real, tiempos, merma contra la curva esperada por días en frío, lo que sigue en
 * cava, y por orden el detalle pieza por pieza con días en frío, resúmenes por lote / cava / pieza,
 * personal, bitácora y enlaces. De aquí salen el reporte de traslado de canales (PDF/Excel), el de
 * despacho de canales a cliente (PDF) y el consolidado "control mermas y frío". */

export const MODULO_INFORME_CANAL_CALIENTE = '/despacho/informe-canal-caliente';
export const MODULO_INFORME_CANAL_FRIA = '/despacho/informe-canal-fria';
export const MODULO_INFORME_PRODUCTOS = '/despacho/informe-productos';

const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const d = (x: Date) => x.toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v == null ? 0 : Number(v));
/** Tolerancia (puntos porcentuales) alrededor de la merma esperada antes de avisar; grave al doble. */
const TOLERANCIA_MERMA = 1.5;
type Aviso = { texto: string; grave: boolean };
type Animales = Map<number, Map<string, { codigo: string; sexo: string | null; tipo: string | null }>>;

/** Fila pieza por pieza del detalle: pieza propia (lote = OB) o canal recibida de otra planta (lote externo, sin turno). */
interface PiezaFila {
  no: number;
  id: string;
  canalPiezaId: string | null;
  lote: number | string;
  fechaSacrificio: string;
  codigoAnimal: string | null;
  turno: number | null;
  sexo: string | null;
  tipoAnimal: string | null;
  genero: string | null;
  precinto: string | null;
  pieza: CanalPiezaTipo;
  productoCodigo: string;
  producto: string;
  calienteKg: number;
  frioKg: number | null;
  mermaKg: number | null;
  mermaPct: number | null;
  mermaEsperada: number | null;
  diasFrio: number;
  avisos: Aviso[];
  cava: string;
  operario: string;
  operarioId: string;
  at: string;
  recibida: boolean;
}

const claveAnimal = (p: PiezaFila) => (p.recibida ? `R${p.lote}-${p.codigoAnimal}` : `${p.lote}-${p.turno}`);

/** Tipo de pieza de una canal recibida según el nombre del producto de FrigoAPP. */
const piezaRecibida = (producto: string | null): CanalPiezaTipo => {
  const t = (producto ?? '').toUpperCase();
  if (!t.includes('MEDIA')) return 'canal';
  return t.includes('CON COLA') ? 'cizq' : 'cder';
};

function avisosPieza(caliente: number, frio: number | null, mermaPct: number | null, mermaEsperada: number | null, diasFrio: number): Aviso[] {
  if (frio == null) return [{ texto: 'Sin peso en frío.', grave: false }];
  if (frio > caliente) return [{ texto: `Pesó más en frío (${frio} kg) que en caliente (${caliente} kg).`, grave: true }];
  if (mermaPct != null && mermaEsperada != null && Math.abs(mermaPct - mermaEsperada) > TOLERANCIA_MERMA) return [{ texto: `Merma ${mermaPct} % frente a ${mermaEsperada} % esperada (${diasFrio} días en frío).`, grave: Math.abs(mermaPct - mermaEsperada) > TOLERANCIA_MERMA * 2 }];
  return [];
}

function totalesDe(piezas: PiezaFila[], curva: Curva) {
  const calienteKg = r2(piezas.reduce((s, p) => s + p.calienteKg, 0));
  const conFrio = piezas.filter((p) => p.frioKg != null);
  const frioKg = r2(conFrio.reduce((s, p) => s + (p.frioKg ?? 0), 0));
  const calienteConFrio = conFrio.reduce((s, p) => s + p.calienteKg, 0);
  const mermaKg = r2(calienteConFrio - frioKg);
  return {
    piezas: piezas.length,
    animales: new Set(piezas.map(claveAnimal)).size,
    calienteKg,
    frioKg: conFrio.length ? frioKg : null,
    promedioKg: piezas.length ? r2(calienteKg / piezas.length) : null,
    mermaKg: conFrio.length ? mermaKg : null,
    mermaPct: conFrio.length && calienteConFrio ? r2((mermaKg / calienteConFrio) * 100) : null,
    mermaEsperada: piezas.length && curva.length ? r2(piezas.reduce((s, p) => s + (p.mermaEsperada ?? 0), 0) / piezas.length) : null,
    diasFrioProm: piezas.length ? r1(piezas.reduce((s, p) => s + p.diasFrio, 0) / piezas.length) : null,
    sinPesoFrio: piezas.length - conFrio.length,
  };
}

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

  private rango(desdeParam?: string, hastaParam?: string) {
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    return { desde, hasta, rango: { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) } };
  }

  private curvaMerma(plantId: string): Promise<Curva> {
    return curvaMerma(this.prisma, plantId);
  }

  /** Avisos y estado real de una orden a partir de sus piezas (con sacrificio) y su cabecera. */
  private evaluarOrden(o: { clase: 'dc' | 'od'; estado: string; cerradaAt: Date | null; creadaAt: Date; guia: string | null; fecha: string }, piezas: { caliente: number; frio: number | null; sacrificio: string; at: Date }[], curva: Curva, hoy: string) {
    const conFrio = piezas.filter((p) => p.frio != null);
    const calienteKg = piezas.reduce((s, p) => s + p.caliente, 0);
    const calienteConFrio = conFrio.reduce((s, p) => s + p.caliente, 0);
    const frioKg = conFrio.reduce((s, p) => s + (p.frio ?? 0), 0);
    const mermaPct = conFrio.length && calienteConFrio ? r2(((calienteConFrio - frioKg) / calienteConFrio) * 100) : null;
    const dias = piezas.map((p) => diasFrioDe(p.sacrificio, o.fecha));
    const diasProm = dias.length ? r1(dias.reduce((s, x) => s + x, 0) / dias.length) : null;
    // La curva de merma solo se carga para canal fría: en caliente no hay merma esperada.
    const esperada = dias.length && curva.length ? r2(dias.reduce((s, x) => s + esperadaDe(curva, x), 0) / dias.length) : null;
    const tiempos = piezas.map((p) => p.at.getTime());
    const primera = tiempos.length ? new Date(Math.min(...tiempos)) : null;
    const ultima = tiempos.length ? new Date(Math.max(...tiempos)) : null;
    const minutos = primera && ultima ? Math.round((ultima.getTime() - primera.getTime()) / 60_000) : null;
    const horasAbierta = (Date.now() - o.creadaAt.getTime()) / 3_600_000;
    const cerrada = o.estado !== 'activo';
    const estadoReal: 'abierta_vacia' | 'en_pistoleo' | 'abierta' | 'cerrada_sin_guia' | 'cerrada' | 'inactiva' = o.estado === 'inactivo' ? 'inactiva' : !cerrada ? (piezas.length ? 'en_pistoleo' : 'abierta_vacia') : o.clase === 'dc' && !o.guia ? 'cerrada_sin_guia' : 'cerrada';
    const avisos: Aviso[] = [];
    if (estadoReal === 'abierta_vacia' && horasAbierta > 6) avisos.push({ texto: `Abierta sin ninguna pieza hace ${horasAbierta < 48 ? `${Math.round(horasAbierta)} h` : `${Math.floor(horasAbierta / 24)} días`}.`, grave: horasAbierta > 48 });
    if (estadoReal === 'en_pistoleo' && o.fecha < hoy) avisos.push({ texto: 'Sigue abierta con piezas de un día anterior: falta cerrarla.', grave: true });
    if (estadoReal === 'cerrada_sin_guia') avisos.push({ texto: 'Cerrada sin guía de transporte.', grave: false });
    const sinFrio = piezas.length - conFrio.length;
    if (sinFrio && o.clase === 'dc') avisos.push({ texto: `${sinFrio} ${sinFrio === 1 ? 'pieza sin peso en frío' : 'piezas sin peso en frío'}.`, grave: cerrada });
    const negativas = conFrio.filter((p) => (p.frio ?? 0) > p.caliente).length;
    if (negativas) avisos.push({ texto: `${negativas} ${negativas === 1 ? 'pieza pesó más en frío que en caliente' : 'piezas pesaron más en frío que en caliente'}: revisar báscula o pieza.`, grave: true });
    if (mermaPct != null && esperada != null) {
      const dif = mermaPct - esperada;
      if (Math.abs(dif) > TOLERANCIA_MERMA) avisos.push({ texto: `Merma ${mermaPct} % frente a ${esperada} % esperada para ${diasProm} días en frío (${dif > 0 ? '+' : ''}${r1(dif)} pt).`, grave: Math.abs(dif) > TOLERANCIA_MERMA * 2 });
    }
    const diasMax = dias.length ? Math.max(...dias) : 0;
    if (diasMax > 7) avisos.push({ texto: `Canales con ${diasMax} días en frío al despachar.`, grave: false });
    return {
      estadoReal,
      avisos,
      calienteKg: r2(calienteKg),
      frioKg: conFrio.length ? r2(frioKg) : null,
      mermaKg: conFrio.length ? r2(calienteConFrio - frioKg) : null,
      mermaPct,
      mermaEsperada: esperada,
      diasFrioProm: diasProm,
      diasFrioMax: diasMax,
      sinPesoFrio: sinFrio,
      tiempos: { primera: primera?.toISOString() ?? null, ultima: ultima?.toISOString() ?? null, minutos, piezasHora: minutos && minutos > 0 ? r1(piezas.length / (minutos / 60)) : null },
    };
  }

  /**
   * Lista 2.0 de órdenes de despacho de canales del tipo, por fecha de proceso y cliente. En canal
   * fría se incluyen también las OD de traslado de canales a proceso, el resumen del periodo, la
   * curva de merma, y lo que sigue en cava.
   */
  async listar(ctx: AuthContext, tipoParam: string, desdeParam?: string, hastaParam?: string, cliente?: string) {
    const { tipo, modulo } = this.tipoDe(tipoParam);
    await asegurarModulo(this.prisma, ctx, modulo);
    const { desde, hasta, rango } = this.rango(desdeParam, hastaParam);
    const filtroCliente = cliente?.trim() || null;
    const conOD = tipo === 'frio';
    const hoy = plantToday();
    const itemSel = { pesoCalienteKg: true, despachoKg: true, createdAt: true, createdById: true, canalPieza: { select: { evento: { select: { ordenBeneficio: { select: { date: true } } } } } } } as const;
    const recibidaSel = { pesoKg: true, despachoKg: true, despachadoAt: true, despachadoById: true, createdAt: true, fechaBeneficio: true, receiptOrder: { select: { processDate: true } } } as const;
    const [ordenes, clientes, ods, clientesOD, curva, enCava] = await Promise.all([
      this.prisma.canalDispatchOrder.findMany({
        where: { plantId: ctx.plantId, tipo, deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
        orderBy: { dcNumber: 'desc' },
        select: {
          id: true, dcNumber: true, processDate: true, status: true, cerradaAt: true, createdAt: true,
          cliente: { select: { concepto: true, nit: true } },
          puntoEnvio: { select: { razonSocial: true } },
          tienda: { select: { codigo: true, nombre: true } },
          guiaTransporte: { select: { id: true, numero: true, codigo: true } },
          items: { select: itemSel },
          canalesRecibidas: { select: recibidaSel },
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
              productionOrders: { where: { deletedAt: null }, select: { id: true, opNumber: true }, orderBy: { opNumber: 'asc' } },
              items: { select: itemSel },
              canalesRecibidas: { select: recibidaSel },
            },
          })
        : [],
      conOD ? this.prisma.cliente.findMany({ where: { ordenesDespacho: { some: { plantId: ctx.plantId, deletedAt: null } } }, select: { concepto: true } }) : [],
      tipo === 'frio' ? this.curvaMerma(ctx.plantId) : Promise.resolve([] as Curva),
      // Lo que sigue en cava (no despachado ni a cliente ni a proceso), por cliente dueño y cava.
      tipo === 'frio'
        ? this.prisma.$queryRaw<Record<string, unknown>[]>`
            select coalesce(p.cliente, ob.cliente) cliente, coalesce(p.cava, 'SIN CAVA') cava, count(*)::int piezas, coalesce(sum(p.peso_kg), 0)::float kg,
                   min(ob.date) sacrificio_min, max(ob.date) sacrificio_max, max(current_date - ob.date)::int dias_max, count(*) filter (where current_date - ob.date > 4)::int mas_4, count(*) filter (where p.pieza = 'canal')::int completas
            from canal_pieza p join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
            where ob.plant_id = ${ctx.plantId}::uuid and ob.deleted_at is null and p.cava is not null
              and not exists (select 1 from dispatch_order_item x where x.canal_pieza_id = p.id) and not exists (select 1 from canal_dispatch_order_item x where x.canal_pieza_id = p.id)
            group by 1, 2 order by 1, 2`
        : Promise.resolve([] as Record<string, unknown>[]),
    ]);
    type RecibidaLista = { pesoKg: Prisma.Decimal; despachoKg: Prisma.Decimal | null; despachadoAt: Date | null; despachadoById: string | null; createdAt: Date; fechaBeneficio: Date | null; receiptOrder: { processDate: Date } };
    const piezasDe = (items: { pesoCalienteKg: Prisma.Decimal; despachoKg: Prisma.Decimal | null; createdAt: Date; canalPieza: { evento: { ordenBeneficio: { date: Date } } } }[], recibidas: RecibidaLista[]) => [
      ...items.map((i) => ({ caliente: Number(i.pesoCalienteKg), frio: i.despachoKg == null ? null : Number(i.despachoKg), sacrificio: d(i.canalPieza.evento.ordenBeneficio.date), at: i.createdAt })),
      ...recibidas.map((r) => ({ caliente: Number(r.pesoKg), frio: r.despachoKg == null ? null : Number(r.despachoKg), sacrificio: d(r.fechaBeneficio ?? r.receiptOrder.processDate), at: r.despachadoAt ?? r.createdAt })),
    ];
    const operariosDe = (items: { createdById: string }[], recibidas: RecibidaLista[]) => new Set([...items.map((i) => i.createdById), ...recibidas.map((r) => r.despachadoById).filter((x): x is string => !!x)]).size;
    const filas = [
      ...ordenes.map((o) => {
        const fecha = d(o.processDate);
        const guia = o.guiaTransporte ? (o.guiaTransporte.codigo ?? `GM${o.guiaTransporte.numero}`) : null;
        const ev = this.evaluarOrden({ clase: 'dc', estado: o.status, cerradaAt: o.cerradaAt, creadaAt: o.createdAt, guia, fecha }, piezasDe(o.items, o.canalesRecibidas), curva, hoy);
        return {
          id: o.id,
          clase: 'dc' as const,
          dc: o.dcNumber,
          orden: `DC${o.dcNumber}`,
          fecha,
          creadaAt: o.createdAt,
          cliente: o.cliente.concepto,
          clienteNit: o.cliente.nit,
          destino: o.puntoEnvio?.razonSocial ?? (o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null),
          estado: o.status,
          cerradaAt: o.cerradaAt?.toISOString() ?? null,
          guia,
          guiaId: o.guiaTransporte?.id ?? null,
          ops: [] as { id: string; op: number }[],
          piezas: o.items.length + o.canalesRecibidas.length,
          recibidas: o.canalesRecibidas.length,
          operarios: operariosDe(o.items, o.canalesRecibidas),
          ...ev,
        };
      }),
      ...ods.map((o) => {
        const fecha = d(o.processDate);
        const ev = this.evaluarOrden({ clase: 'od', estado: o.status, cerradaAt: null, creadaAt: o.createdAt, guia: null, fecha }, piezasDe(o.items, o.canalesRecibidas), curva, hoy);
        return {
          id: o.id,
          clase: 'od' as const,
          dc: o.odNumber,
          orden: `OD${o.odNumber}`,
          fecha,
          creadaAt: o.createdAt,
          cliente: o.cliente.concepto,
          clienteNit: o.cliente.nit,
          destino: `SALA DE DESPOSTE${o.productionOrders.length ? ` · ${o.productionOrders.map((p) => `OP${p.opNumber}`).join(', ')}` : ''}`,
          estado: o.status,
          cerradaAt: null,
          guia: null,
          guiaId: null,
          ops: o.productionOrders.map((p) => ({ id: p.id, op: p.opNumber })),
          piezas: o.items.length + o.canalesRecibidas.length,
          recibidas: o.canalesRecibidas.length,
          operarios: operariosDe(o.items, o.canalesRecibidas),
          ...ev,
        };
      }),
    ]
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadaAt.getTime() - a.creadaAt.getTime())
      .map(({ creadaAt: _c, ...f }) => f);
    const suma = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
    const conFrio = filas.filter((f) => f.frioKg != null);
    const resumen = {
      ordenes: filas.length,
      dc: filas.filter((f) => f.clase === 'dc').length,
      od: filas.filter((f) => f.clase === 'od').length,
      piezas: suma(filas, (f) => f.piezas),
      calienteKg: r2(suma(filas, (f) => f.calienteKg)),
      frioKg: r2(suma(conFrio, (f) => f.frioKg ?? 0)),
      mermaPct: (() => {
        const cal = suma(conFrio, (f) => f.calienteKg - (f.sinPesoFrio ? 0 : 0));
        const mer = suma(conFrio, (f) => f.mermaKg ?? 0);
        return cal > 0 ? r2((mer / cal) * 100) : null;
      })(),
      diasFrioProm: (() => {
        const xs = filas.filter((f) => f.diasFrioProm != null);
        const p = suma(xs, (f) => f.piezas);
        return p ? r1(suma(xs, (f) => (f.diasFrioProm ?? 0) * f.piezas) / p) : null;
      })(),
      abiertas: filas.filter((f) => f.estadoReal === 'en_pistoleo' || f.estadoReal === 'abierta_vacia').length,
      avisos: suma(filas, (f) => f.avisos.length),
      graves: suma(filas, (f) => f.avisos.filter((a) => a.grave).length),
    };
    return {
      tipo,
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: [...new Set([...clientes, ...clientesOD].map((c) => c.concepto))].sort((a, b) => a.localeCompare(b, 'es')),
      filas,
      resumen,
      curva,
      tolerancia: TOLERANCIA_MERMA,
      enCava: enCava.map((c) => ({ cliente: String(c.cliente), cava: String(c.cava), piezas: num(c.piezas), kg: r2(num(c.kg)), completas: num(c.completas), sacrificioMin: d(c.sacrificio_min as Date), sacrificioMax: d(c.sacrificio_max as Date), diasMax: num(c.dias_max), mas4Dias: num(c.mas_4) })),
    };
  }

  /** Detalle de una DC de canales (o de una OD de traslado a proceso): cabecera, piezas con días en frío y merma esperada, resúmenes, personal, bitácora y enlaces. */
  async detalle(ctx: AuthContext, id: string) {
    const o = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null, tipo: { in: ['caliente', 'frio'] } },
      select: {
        id: true, dcNumber: true, tipo: true, registrationDate: true, processDate: true, status: true, cerradaAt: true, createdAt: true, createdById: true,
        cliente: { select: { concepto: true, nit: true, direccion: true, ciudad: true, telefono: true, celular: true } },
        puntoEnvio: { select: { razonSocial: true, nit: true, direccion: true, municipio: true, departamento: true, telefono: true } },
        tienda: { select: { codigo: true, nombre: true } },
        guiaTransporte: { select: { id: true, numero: true, codigo: true, fecha: true, placa: true, tipoVehiculo: true, conductor: true, cedula: true, createdAt: true, createdById: true } },
        items: { orderBy: { createdAt: 'asc' }, select: itemCanalSelect },
        canalesRecibidas: { orderBy: [{ despachadoAt: 'asc' }, { codigo: 'asc' }], select: canalRecibidaSelect },
        pickings: { select: { id: true, remisionNumero: true, tiendaCodigo: true, tiendaNombre: true, status: true } },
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
    const fecha = d(o.processDate);
    const curva = await this.curvaMerma(ctx.plantId);
    const { piezas, lotes, lotesExternos, totales } = await this.piezasConRecibidas(ctx, o.items, o.canalesRecibidas, fecha, curva);
    const guia = o.guiaTransporte ? (o.guiaTransporte.codigo ?? `GM${o.guiaTransporte.numero}`) : null;
    const extras = await this.extrasDe(ctx, { clase: 'dc', estado: o.status, cerradaAt: o.cerradaAt, creadaAt: o.createdAt, createdById: o.createdById, guia, guiaAt: o.guiaTransporte?.createdAt ?? null, guiaPor: o.guiaTransporte?.createdById ?? null, fecha, numero: `DC${o.dcNumber}` }, o.items, piezas, curva);
    const c = o.cliente;
    const p = o.puntoEnvio;
    return {
      id: o.id,
      dc: o.dcNumber,
      tipo: o.tipo as 'caliente' | 'frio',
      fechaRegistro: d(o.registrationDate),
      fecha,
      estado: o.status,
      cerrada: o.status === 'facturado',
      cerradaAt: o.cerradaAt?.toISOString() ?? null,
      creadaPor: extras.nombre(o.createdById),
      creadaAt: o.createdAt.toISOString(),
      cliente: { nombre: c.concepto, nit: c.nit },
      destino: p
        ? { nombre: p.razonSocial, nit: p.nit, direccion: p.direccion, ciudad: [p.municipio, p.departamento].filter(Boolean).join(' - ') || null, telefono: p.telefono, puntoEnvio: true }
        : { nombre: o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : c.concepto, nit: c.nit, direccion: c.direccion, ciudad: c.ciudad, telefono: c.telefono ?? c.celular, puntoEnvio: false },
      guia: o.guiaTransporte
        ? { id: o.guiaTransporte.id, numero: o.guiaTransporte.numero, codigo: guia!, fecha: o.guiaTransporte.fecha ? d(o.guiaTransporte.fecha) : null, placa: o.guiaTransporte.placa, tipoVehiculo: o.guiaTransporte.tipoVehiculo, conductor: o.guiaTransporte.conductor, cedula: o.guiaTransporte.cedula }
        : null,
      remisiones: o.pickings.map((k) => ({ id: k.id, numero: k.remisionNumero, tienda: [k.tiendaCodigo, k.tiendaNombre].filter(Boolean).join(' - ') || null, estado: k.status })),
      lotes,
      lotesExternos,
      fechasSacrificio: [...new Set(piezas.map((x) => x.fechaSacrificio))].sort(),
      piezas,
      totales,
      ...extras.datos,
    };
  }

  /** Filas pieza por pieza (con datos del sacrificio, días en frío y merma esperada) y totales, para una DC o una OD. `animales` se comparte entre órdenes para no repetir lotes. */
  private async piezasDe(ctx: AuthContext, items: ItemCanal[], fecha: string, curva: Curva, animales: Animales = new Map(), nombres?: Map<string, string>) {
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
    // Nombres de operarios (regla fantasma).
    const nombre = nombres ?? (await this.nombresDe(items.map((i) => i.createdById)));
    const piezas = items.map((i, k): PiezaFila => {
      const ev = i.canalPieza.evento;
      const ob = ev.ordenBeneficio;
      const turno = i.canalPieza.turno ?? ev.sequence;
      const animal = animalPorEvento.get(ev.id);
      const caliente = Number(i.pesoCalienteKg);
      const frio = i.despachoKg == null ? null : Number(i.despachoKg);
      const merma = frio == null ? null : r2(caliente - frio);
      const mermaPct = merma == null || !caliente ? null : r2((merma / caliente) * 100);
      const prod = PRODUCTO_PIEZA[i.canalPieza.pieza];
      const tipoAnimal = ev.canalAnimalTipo?.toUpperCase() ?? animal?.tipo ?? null;
      const sacrificio = d(ob.date);
      const diasFrio = diasFrioDe(sacrificio, fecha);
      const mermaEsperada = curva.length ? esperadaDe(curva, diasFrio) : null;
      const avisos = avisosPieza(caliente, frio, mermaPct, mermaEsperada, diasFrio);
      return {
        no: k + 1,
        id: i.id,
        canalPiezaId: i.canalPieza.id,
        lote: ob.reference,
        fechaSacrificio: sacrificio,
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
        mermaPct,
        mermaEsperada,
        diasFrio,
        avisos,
        cava: i.cavaOrigen,
        operario: nombre.get(i.createdById) ?? '—',
        operarioId: i.createdById,
        at: i.createdAt.toISOString(),
        recibida: false,
      };
    });
    return { piezas, lotes: lotes.sort((a, b) => a - b), totales: totalesDe(piezas, curva) };
  }

  /**
   * Piezas propias más las canales recibidas de otra planta (cargue de existencias / FrigoAPP) que
   * salieron en la orden: así el detalle no queda en cero cuando la orden solo tiene recibidas.
   */
  private async piezasConRecibidas(ctx: AuthContext, items: ItemCanal[], recibidas: CanalRecibida[], fecha: string, curva: Curva) {
    const propias = await this.piezasDe(ctx, items, fecha, curva);
    const nombres = await this.nombresDe(recibidas.map((r) => r.despachadoById ?? r.createdById));
    const externas = recibidas.map((r): PiezaFila => {
      const caliente = Number(r.pesoKg);
      const frio = r.despachoKg == null ? null : Number(r.despachoKg);
      const merma = frio == null ? null : r2(caliente - frio);
      const mermaPct = merma == null || !caliente ? null : r2((merma / caliente) * 100);
      const sacrificio = d(r.fechaBeneficio ?? r.receiptOrder.processDate);
      const diasFrio = diasFrioDe(sacrificio, fecha);
      const mermaEsperada = curva.length ? esperadaDe(curva, diasFrio) : null;
      const pieza = piezaRecibida(r.productoExterno);
      const operarioId = r.despachadoById ?? r.createdById;
      return {
        no: 0,
        id: r.id,
        canalPiezaId: null,
        lote: r.lote?.trim() || `RC${r.receiptOrder.receiptNumber}`,
        fechaSacrificio: sacrificio,
        codigoAnimal: r.identificacion?.trim() || String(r.codigo),
        turno: null,
        sexo: null,
        tipoAnimal: null,
        genero: null,
        precinto: r.barcodeExterno,
        pieza,
        productoCodigo: PRODUCTO_PIEZA[pieza].codigo,
        producto: r.productoExterno?.toUpperCase() ?? PRODUCTO_PIEZA[pieza].nombre,
        calienteKg: caliente,
        frioKg: frio,
        mermaKg: merma,
        mermaPct,
        mermaEsperada,
        diasFrio,
        avisos: avisosPieza(caliente, frio, mermaPct, mermaEsperada, diasFrio),
        cava: `CAVA ${r.cava}`,
        operario: nombres.get(operarioId) ?? '—',
        operarioId,
        at: (r.despachadoAt ?? r.createdAt).toISOString(),
        recibida: true,
      };
    });
    const piezas = [...propias.piezas, ...externas].map((p, k) => ({ ...p, no: k + 1 }));
    return {
      piezas,
      lotes: propias.lotes,
      lotesExternos: [...new Set(externas.map((p) => String(p.lote)))].sort(),
      totales: totalesDe(piezas, curva),
    };
  }

  private async nombresDe(ids: (string | null | undefined)[]) {
    const unicos = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unicos.length) return new Map<string, string>();
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: unicos } }, select: { id: true, fullName: true, role: true } });
    return new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
  }

  /**
   * 2.0: resúmenes por lote / cava / tipo de pieza, personal y tiempos, bitácora (creación, pistoleo,
   * correcciones de peso en Editar canal caliente, cierre, guía), avisos y enlaces (OB, OP, guía).
   */
  private async extrasDe(
    ctx: AuthContext,
    cab: { clase: 'dc' | 'od'; estado: string; cerradaAt: Date | null; creadaAt: Date; createdById: string; guia: string | null; guiaAt: Date | null; guiaPor: string | null; fecha: string; numero: string },
    items: ItemCanal[],
    piezas: PiezaFila[],
    curva: Curva,
  ) {
    const hoy = plantToday();
    const refsOB = [...new Set(piezas.filter((p) => !p.recibida).map((p) => Number(p.lote)))];
    const [correcciones, obs, usuarios] = await Promise.all([
      this.prisma.canalPiezaEdicion.findMany({ where: { piezaId: { in: items.map((i) => i.canalPieza.id) } }, select: { piezaId: true, pesoAnteriorKg: true, pesoNuevoKg: true, piezaAnterior: true, piezaNueva: true, editedById: true, editedAt: true }, orderBy: { editedAt: 'asc' } }),
      this.prisma.ordenBeneficio.findMany({ where: { plantId: ctx.plantId, reference: { in: refsOB }, deletedAt: null }, select: { id: true, reference: true, date: true, cliente: true } }),
      this.prisma.appUser.findMany({ where: { id: { in: [...new Set([cab.createdById, cab.guiaPor, ...items.map((i) => i.createdById), ...piezas.map((p) => p.operarioId)].filter((x): x is string => !!x))] } }, select: { id: true, fullName: true, role: true } }),
    ]);
    const correccionesConNombre = correcciones.length ? await this.nombresDe(correcciones.map((c) => c.editedById)) : new Map<string, string>();
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);
    const n = (id: string | null | undefined) => (id ? (nombre.get(id) ?? correccionesConNombre.get(id) ?? '—') : '—');
    const ev = this.evaluarOrden({ clase: cab.clase, estado: cab.estado, cerradaAt: cab.cerradaAt, creadaAt: cab.creadaAt, guia: cab.guia, fecha: cab.fecha }, piezas.map((p) => ({ caliente: p.calienteKg, frio: p.frioKg, sacrificio: p.fechaSacrificio, at: new Date(p.at) })), curva, hoy);
    const grupo = <K extends string | number>(clave: (p: (typeof piezas)[number]) => K, etiqueta: (k: K) => string) => {
      const m = new Map<K, { clave: K; etiqueta: string; piezas: number; animales: Set<string>; caliente: number; frio: number; calienteConFrio: number; dias: number[] }>();
      for (const p of piezas) {
        const k = clave(p);
        const g = m.get(k) ?? { clave: k, etiqueta: etiqueta(k), piezas: 0, animales: new Set<string>(), caliente: 0, frio: 0, calienteConFrio: 0, dias: [] };
        g.piezas++;
        g.animales.add(claveAnimal(p));
        g.caliente += p.calienteKg;
        if (p.frioKg != null) {
          g.frio += p.frioKg;
          g.calienteConFrio += p.calienteKg;
        }
        g.dias.push(p.diasFrio);
        m.set(k, g);
      }
      return [...m.values()].map((g) => ({ clave: String(g.clave), etiqueta: g.etiqueta, piezas: g.piezas, animales: g.animales.size, calienteKg: r2(g.caliente), frioKg: g.calienteConFrio ? r2(g.frio) : null, mermaPct: g.calienteConFrio ? r2(((g.calienteConFrio - g.frio) / g.calienteConFrio) * 100) : null, diasFrio: r1(g.dias.reduce((s, x) => s + x, 0) / g.dias.length) }));
    };
    const obPorRef = new Map(obs.map((o) => [o.reference, o]));
    const porLote = grupo((p) => (p.recibida ? `LOTE ${p.lote} (RECIBIDA)` : p.lote), (k) => (typeof k === 'number' ? `OB${k}` : k))
      .map((g) => {
        const ob = /^\d+$/.test(g.clave) ? obPorRef.get(Number(g.clave)) : undefined;
        return { ...g, obId: ob?.id ?? null, fecha: ob ? d(ob.date) : null, proveedorCliente: ob?.cliente ?? null };
      })
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es', { numeric: true }));
    const porCava = grupo((p) => p.cava, (k) => k).sort((a, b) => b.piezas - a.piezas);
    const porPieza = grupo((p) => p.pieza, (k) => PRODUCTO_PIEZA[k as CanalPiezaTipo].nombre).sort((a, b) => b.piezas - a.piezas);
    // Personal: quién pistoleó, cuántas, en qué lapso.
    const porOperario = new Map<string, { id: string; nombre: string; piezas: number; kg: number; primera: string; ultima: string }>();
    for (const p of piezas) {
      if (ocultos.has(p.operarioId)) continue;
      const g = porOperario.get(p.operarioId) ?? { id: p.operarioId, nombre: n(p.operarioId), piezas: 0, kg: 0, primera: p.at, ultima: p.at };
      g.piezas++;
      g.kg = r2(g.kg + p.calienteKg);
      if (p.at < g.primera) g.primera = p.at;
      if (p.at > g.ultima) g.ultima = p.at;
      porOperario.set(p.operarioId, g);
    }
    // Bitácora.
    const bitacora: { fecha: string; usuario: string; accion: string; detalle: string }[] = [];
    const anotar = (fecha: Date | null | undefined, userId: string | null, accion: string, detalle: string) => {
      if (!fecha || (userId && ocultos.has(userId))) return;
      bitacora.push({ fecha: fecha.toISOString(), usuario: n(userId), accion, detalle });
    };
    const porHora = [...piezas].sort((x, y) => x.at.localeCompare(y.at));
    const primeraPieza = porHora[0];
    const ultimaPieza = porHora[porHora.length - 1];
    anotar(cab.creadaAt, cab.createdById, 'creada', `${cab.numero} registrada, proceso ${cab.fecha}`);
    if (ev.tiempos.primera) anotar(new Date(ev.tiempos.primera), primeraPieza?.operarioId ?? null, 'pistoleo', `Primera pieza pistoleada${ev.tiempos.minutos != null && piezas.length > 1 ? ` · ${piezas.length} piezas en ${ev.tiempos.minutos} min (${ev.tiempos.piezasHora} piezas/h)` : ''}`);
    if (ev.tiempos.ultima && piezas.length > 1) anotar(new Date(ev.tiempos.ultima), ultimaPieza?.operarioId ?? null, 'pistoleo', 'Última pieza pistoleada');
    for (const c of correcciones) {
      const p = piezas.find((x) => x.canalPiezaId === c.piezaId);
      const cambioPeso = Number(c.pesoAnteriorKg) !== Number(c.pesoNuevoKg) ? `peso ${Number(c.pesoAnteriorKg)} → ${Number(c.pesoNuevoKg)} kg` : null;
      const cambioPieza = c.piezaAnterior && c.piezaNueva && c.piezaAnterior !== c.piezaNueva ? `pieza ${c.piezaAnterior} → ${c.piezaNueva}` : null;
      if (cambioPeso || cambioPieza) anotar(c.editedAt, c.editedById, 'correccion', `Editar canal caliente · ${p?.precinto ?? 'pieza'}: ${[cambioPeso, cambioPieza].filter(Boolean).join(' · ')}`);
    }
    if (cab.guiaAt) anotar(cab.guiaAt, cab.guiaPor, 'guia', `Guía de transporte ${cab.guia} asignada`);
    if (cab.cerradaAt) anotar(cab.cerradaAt, null, 'cerrada', `${cab.numero} cerrada`);
    bitacora.sort((a, b) => b.fecha.localeCompare(a.fecha));
    const avisos = [...ev.avisos];
    const piezasConAviso = piezas.filter((p) => p.avisos.length).length;
    if (piezasConAviso && !avisos.some((a) => a.texto.startsWith('Merma'))) avisos.push({ texto: `${piezasConAviso} ${piezasConAviso === 1 ? 'pieza con aviso' : 'piezas con aviso'} de merma o peso.`, grave: piezas.some((p) => p.avisos.some((a) => a.grave)) });
    return {
      nombre: n,
      datos: {
        estadoReal: ev.estadoReal,
        avisos,
        tiempos: ev.tiempos,
        mermaEsperada: ev.mermaEsperada,
        diasFrioProm: ev.diasFrioProm,
        curva,
        tolerancia: TOLERANCIA_MERMA,
        porLote,
        porCava,
        porPieza,
        personal: [...porOperario.values()].sort((a, b) => b.piezas - a.piezas),
        bitacora,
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
   * pieza, con datos del sacrificio, precinto, pesos caliente/frío, merma y días en frío. 2.0: además
   * por cliente, por día y merma vs días en frío.
   */
  async consolidado(ctx: AuthContext, tipoParam: string, desdeParam?: string, hastaParam?: string, cliente?: string) {
    const { tipo, modulo } = this.tipoDe(tipoParam);
    await asegurarModulo(this.prisma, ctx, modulo);
    const { desde, hasta, rango } = this.rango(desdeParam, hastaParam);
    const filtroCliente = cliente?.trim() || null;
    const [dcs, ods, curva] = await Promise.all([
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
      tipo === 'frio' ? this.curvaMerma(ctx.plantId) : Promise.resolve([] as Curva),
    ]);
    // Los lotes de todas las órdenes se consultan una sola vez (caché compartida), igual que los nombres.
    const animales: Animales = new Map();
    const todos = [...dcs, ...ods].flatMap((o) => o.items);
    const nombres = await this.nombresDe(todos.map((i) => i.createdById));
    await this.piezasDe(ctx, todos, desde, curva, animales, nombres);
    const filasDe = async (items: ItemCanal[], recibidas: CanalRecibida[], fecha: string) => {
      const { piezas } = await this.piezasDe(ctx, items, fecha, curva, animales, nombres);
      return [
        ...piezas.map((p) => ({
          at: p.at, lote: String(p.lote), fechaSacrificio: p.fechaSacrificio, codigo: p.codigoAnimal, turno: p.turno as number | null, barcode: p.precinto, productoCodigo: p.productoCodigo as string | null, producto: p.producto,
          calienteKg: p.calienteKg, frioKg: p.frioKg, mermaKg: p.mermaKg, mermaPct: p.mermaPct, mermaEsperada: p.mermaEsperada, dias: p.diasFrio,
        })),
        ...recibidas.map((r) => {
          const caliente = Number(r.pesoKg);
          const frio = r.despachoKg == null ? null : Number(r.despachoKg);
          const merma = frio == null ? null : r2(caliente - frio);
          const sacrificio = d(r.fechaBeneficio ?? r.receiptOrder.processDate);
          return {
            at: (r.despachadoAt ?? r.createdAt).toISOString(), lote: r.lote?.trim() || `RC${r.receiptOrder.receiptNumber}`, fechaSacrificio: sacrificio, codigo: r.identificacion?.trim() || String(r.codigo), turno: null as number | null,
            barcode: r.barcodeExterno, productoCodigo: null as string | null, producto: r.productoExterno?.toUpperCase() ?? 'CANAL RECIBIDA',
            calienteKg: caliente, frioKg: frio, mermaKg: merma, mermaPct: merma == null || !caliente ? null : r2((merma / caliente) * 100), mermaEsperada: null as number | null, dias: diasFrioDe(sacrificio, fecha),
          };
        }),
      ];
    };
    type FilaCons = Awaited<ReturnType<typeof filasDe>>[number];
    const ordenes: { id: string; orden: string; clase: 'dc' | 'od'; fecha: string; creadaAt: Date; cliente: string; clienteNit: string | null; destino: string; direccion: string | null; ciudad: string | null; piezas: FilaCons[] }[] = [];
    for (const o of dcs) {
      const fecha = d(o.processDate);
      const p = o.puntoEnvio;
      ordenes.push({
        id: o.id, orden: `DC${o.dcNumber}`, clase: 'dc' as const, fecha, creadaAt: o.createdAt, cliente: o.cliente.concepto, clienteNit: o.cliente.nit,
        destino: p?.razonSocial ?? (o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : 'PRINCIPAL'),
        direccion: p?.direccion ?? o.cliente.direccion ?? null,
        ciudad: p ? [p.municipio, p.departamento].filter(Boolean).join(' / ') || null : (o.cliente.ciudad ?? null),
        piezas: await filasDe(o.items, o.canalesRecibidas, fecha),
      });
    }
    for (const o of ods) {
      const fecha = d(o.processDate);
      ordenes.push({
        id: o.id, orden: `OD${o.odNumber}${o.productionOrders.length ? ` (${o.productionOrders.map((x) => `OP${x.opNumber}`).join(', ')})` : ''}`, clase: 'od' as const, fecha, creadaAt: o.createdAt, cliente: o.cliente.concepto, clienteNit: o.cliente.nit,
        destino: 'DESPACHO DE M.P A PROCESO', direccion: 'SALA DE PROCESO', ciudad: 'MALAMBO / ATLÁNTICO',
        piezas: await filasDe(o.items, o.canalesRecibidas, fecha),
      });
    }
    ordenes.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creadaAt.getTime() - a.creadaAt.getTime());
    // 2.0: por cliente, por día y merma vs días en frío.
    type Agg = { clave: string; ordenes: Set<string>; piezas: number; caliente: number; frio: number; calienteConFrio: number; dias: number };
    const agg = (clave: (o: (typeof ordenes)[number]) => string) => {
      const m = new Map<string, Agg>();
      for (const o of ordenes)
        for (const p of o.piezas) {
          const k = clave(o);
          const g = m.get(k) ?? { clave: k, ordenes: new Set<string>(), piezas: 0, caliente: 0, frio: 0, calienteConFrio: 0, dias: 0 };
          g.ordenes.add(o.id);
          g.piezas++;
          g.caliente += p.calienteKg;
          g.dias += p.dias;
          if (p.frioKg != null) {
            g.frio += p.frioKg;
            g.calienteConFrio += p.calienteKg;
          }
          m.set(k, g);
        }
      return [...m.values()].map((g) => ({ clave: g.clave, ordenes: g.ordenes.size, piezas: g.piezas, calienteKg: r2(g.caliente), frioKg: g.calienteConFrio ? r2(g.frio) : null, mermaKg: g.calienteConFrio ? r2(g.calienteConFrio - g.frio) : null, mermaPct: g.calienteConFrio ? r2(((g.calienteConFrio - g.frio) / g.calienteConFrio) * 100) : null, diasFrioProm: g.piezas ? r1(g.dias / g.piezas) : null }));
    };
    const porDiasFrio = new Map<number, { dias: number; piezas: number; caliente: number; frio: number }>();
    for (const o of ordenes)
      for (const p of o.piezas) {
        if (p.frioKg == null) continue;
        const g = porDiasFrio.get(p.dias) ?? { dias: p.dias, piezas: 0, caliente: 0, frio: 0 };
        g.piezas++;
        g.caliente += p.calienteKg;
        g.frio += p.frioKg;
        porDiasFrio.set(p.dias, g);
      }
    return {
      tipo,
      desde,
      hasta,
      cliente: filtroCliente,
      ordenes: ordenes.map(({ creadaAt: _c, ...o }) => o),
      porCliente: agg((o) => o.cliente).sort((a, b) => b.piezas - a.piezas),
      porDia: agg((o) => o.fecha).sort((a, b) => a.clave.localeCompare(b.clave)),
      mermaVsDias: [...porDiasFrio.values()].sort((a, b) => a.dias - b.dias).map((g) => ({ dias: g.dias, piezas: g.piezas, mermaPct: g.caliente ? r2(((g.caliente - g.frio) / g.caliente) * 100) : null, esperada: curva.length ? esperadaDe(curva, g.dias) : null })),
      curva,
    };
  }

  /** Resumen para el inicio (sin permiso de módulo): DC abiertas vacías, cerradas sin guía (7 días) y merma anómala hoy. */
  async resumenCanalFria(plantId: string) {
    const hoy = plantToday();
    const [dcs, curva] = await Promise.all([
      this.prisma.canalDispatchOrder.findMany({
        where: { plantId, tipo: 'frio', deletedAt: null, OR: [{ status: 'activo' }, { processDate: { gte: plantDateOnly(d(new Date(Date.parse(hoy) - 7 * 86_400_000))) } }] },
        select: { dcNumber: true, status: true, createdAt: true, processDate: true, guiaTransporteId: true, cliente: { select: { concepto: true } }, items: { select: { pesoCalienteKg: true, despachoKg: true, canalPieza: { select: { evento: { select: { ordenBeneficio: { select: { date: true } } } } } } } } },
      }),
      this.curvaMerma(plantId),
    ]);
    const vacias = dcs.filter((o) => o.status === 'activo' && !o.items.length && Date.now() - o.createdAt.getTime() > 6 * 3_600_000).map((o) => ({ dc: o.dcNumber, cliente: o.cliente.concepto, horas: Math.round((Date.now() - o.createdAt.getTime()) / 3_600_000) }));
    const sinGuia = dcs.filter((o) => o.status === 'facturado' && !o.guiaTransporteId && o.items.length).map((o) => ({ dc: o.dcNumber, cliente: o.cliente.concepto, fecha: d(o.processDate) }));
    const anomalas = dcs
      .filter((o) => d(o.processDate) === hoy && o.items.some((i) => i.despachoKg != null))
      .map((o) => {
        const con = o.items.filter((i) => i.despachoKg != null);
        const cal = con.reduce((s, i) => s + Number(i.pesoCalienteKg), 0);
        const fri = con.reduce((s, i) => s + Number(i.despachoKg), 0);
        const merma = cal ? ((cal - fri) / cal) * 100 : 0;
        const esperada = con.reduce((s, i) => s + esperadaDe(curva, diasFrioDe(d(i.canalPieza.evento.ordenBeneficio.date), d(o.processDate))), 0) / con.length;
        return { dc: o.dcNumber, cliente: o.cliente.concepto, mermaPct: r2(merma), esperada: r2(esperada) };
      })
      .filter((x) => Math.abs(x.mermaPct - x.esperada) > TOLERANCIA_MERMA);
    return { vacias, sinGuia, anomalas };
  }

  /** La OD (traslado de canales a proceso) con la forma de una DC de canal fría; `opNumber` = OP desde la que se abrió, si aplica. */
  private async detalleOD(ctx: AuthContext, odId: string, opNumber: number | null) {
    const o = await this.prisma.dispatchOrder.findFirst({
      where: { id: odId, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, odNumber: true, registrationDate: true, processDate: true, status: true, createdAt: true, createdById: true,
        cliente: { select: { concepto: true, nit: true } },
        productionOrders: { where: { deletedAt: null }, select: { id: true, opNumber: true }, orderBy: { opNumber: 'asc' } },
        items: { orderBy: { createdAt: 'asc' }, select: itemCanalSelect },
        canalesRecibidas: { orderBy: [{ despachadoAt: 'asc' }, { codigo: 'asc' }], select: canalRecibidaSelect },
      },
    });
    if (!o) throw new NotFoundException('La orden de traslado no existe.');
    const fecha = d(o.processDate);
    const curva = await this.curvaMerma(ctx.plantId);
    const { piezas, lotes, lotesExternos, totales } = await this.piezasConRecibidas(ctx, o.items, o.canalesRecibidas, fecha, curva);
    const extras = await this.extrasDe(ctx, { clase: 'od', estado: o.status, cerradaAt: null, creadaAt: o.createdAt, createdById: o.createdById, guia: null, guiaAt: null, guiaPor: null, fecha, numero: `OD${o.odNumber}` }, o.items, piezas, curva);
    return {
      id: o.id,
      dc: o.odNumber,
      orden: `OD${o.odNumber}`,
      op: opNumber ?? o.productionOrders[0]?.opNumber ?? null,
      ordenes: o.productionOrders.map((x) => ({ id: x.id, op: x.opNumber })),
      tipo: 'frio' as const,
      fechaRegistro: d(o.registrationDate),
      fecha,
      estado: o.status,
      cerrada: o.status !== 'activo',
      cerradaAt: null,
      creadaPor: extras.nombre(o.createdById),
      creadaAt: o.createdAt.toISOString(),
      cliente: { nombre: o.cliente.concepto, nit: o.cliente.nit },
      destino: { nombre: 'SALA DE DESPOSTE', nit: null, direccion: null, ciudad: null, telefono: null, puntoEnvio: false },
      guia: null,
      remisiones: [],
      lotes,
      lotesExternos,
      fechasSacrificio: [...new Set(piezas.map((x) => x.fechaSacrificio))].sort(),
      piezas,
      totales,
      ...extras.datos,
    };
  }
}

const itemCanalSelect = {
  id: true, cavaOrigen: true, pesoCalienteKg: true, despachoKg: true, createdAt: true, createdById: true,
  canalPieza: { select: { id: true, pieza: true, turno: true, pesoKg: true, evento: { select: { id: true, sequence: true, canalTipo: true, canalAnimalTipo: true, ordenBeneficio: { select: { reference: true, date: true, cliente: true } } } } } },
} as const;
type ItemCanal = Prisma.DispatchOrderItemGetPayload<{ select: typeof itemCanalSelect }>;

/** Canal recibida de otra planta que salió en la orden (se pistolea con su barcode original). */
const canalRecibidaSelect = {
  id: true, codigo: true, cava: true, lote: true, identificacion: true, barcodeExterno: true, productoExterno: true, fechaBeneficio: true, pesoKg: true, despachoKg: true, despachadoAt: true, despachadoById: true, createdAt: true, createdById: true,
  receiptOrder: { select: { receiptNumber: true, processDate: true } },
} as const;
type CanalRecibida = Prisma.CanalReceiptItemGetPayload<{ select: typeof canalRecibidaSelect }>;
