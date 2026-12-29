import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { idsFantasma } from '../../common/fantasma';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { curvaMerma, diasFrioDe, esperadaDe, type Curva } from '../despacho/curva-merma';
import { existenciasProductos } from '../inventario/existencias';
import { GeneralCanalesService } from '../inventario/general-canales.service';
import { GeneralProductosService } from '../inventario/general-productos.service';

/* Dashboard 2.0 · análisis: bloques independientes (cada uno su endpoint, en paralelo) que
 * responden lo que la jornada no responde: cómo voy frente a ayer / la semana pasada / el
 * promedio, dónde se me va el kilo, cómo va la semana y el mes, qué viene mañana, qué tan
 * disciplinada está la operación y desde cuándo está cada alerta. */

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const ymd = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const sumar = (d: Date, dias: number) => new Date(d.getTime() + dias * 86_400_000);
const diaPlanta = (col: string) => Prisma.raw(`((${col}) at time zone 'America/Bogota')::date`);
const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const pct = (a: number, b: number) => (b ? r1(((a - b) / b) * 100) : null);
const ENCENDIDA_MS = 2.5 * 60_000;
/** Capacidad de canales por cava (misma tabla de la estación de Canal caliente). */
const CAVA_CAPACIDAD: Record<string, number> = { 'CAVA 1': 120, 'CAVA 2': 105, 'CAVA 3': 105, 'CAVA 4': 105, 'CAVA 5': 90, 'SALA DE OREO': 180 };
const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

type Fila = Record<string, unknown>;
export interface DiaMetricas {
  dia: string;
  lotes: number;
  animales: number;
  kgPie: number;
  kgCaliente: number;
  sacrificados: number;
  piezas: number;
  kgCanal: number;
  etiquetas: number;
  kgDesposte: number;
  canalesProceso: number;
  kgEntradaDesposte: number;
  kgDespachado: number;
  despachos: number;
  mermaCaliente: number;
  mermaFrio: number;
  mermaEsperadaKg: number;
}
const diaVacio = (dia: string): DiaMetricas => ({ dia, lotes: 0, animales: 0, kgPie: 0, kgCaliente: 0, sacrificados: 0, piezas: 0, kgCanal: 0, etiquetas: 0, kgDesposte: 0, canalesProceso: 0, kgEntradaDesposte: 0, kgDespachado: 0, despachos: 0, mermaCaliente: 0, mermaFrio: 0, mermaEsperadaKg: 0 });

const rendCanal = (d: Pick<DiaMetricas, 'kgPie' | 'kgCaliente'>) => (d.kgPie > 0 ? r2((d.kgCaliente / d.kgPie) * 100) : null);
const rendDesposte = (d: Pick<DiaMetricas, 'kgEntradaDesposte' | 'kgDesposte'>) => (d.kgEntradaDesposte > 0 ? r2((d.kgDesposte / d.kgEntradaDesposte) * 100) : null);
const mermaPct = (d: Pick<DiaMetricas, 'mermaCaliente' | 'mermaFrio'>) => (d.mermaCaliente > 0 ? r2(((d.mermaCaliente - d.mermaFrio) / d.mermaCaliente) * 100) : null);
const mermaEsperadaPct = (d: Pick<DiaMetricas, 'mermaCaliente' | 'mermaEsperadaKg'>) => (d.mermaCaliente > 0 ? r2((d.mermaEsperadaKg / d.mermaCaliente) * 100) : null);
const agregar = (xs: DiaMetricas[]): DiaMetricas => xs.reduce((a, d) => ({ ...a, lotes: a.lotes + d.lotes, animales: a.animales + d.animales, kgPie: r2(a.kgPie + d.kgPie), kgCaliente: r2(a.kgCaliente + d.kgCaliente), sacrificados: a.sacrificados + d.sacrificados, piezas: a.piezas + d.piezas, kgCanal: r2(a.kgCanal + d.kgCanal), etiquetas: a.etiquetas + d.etiquetas, kgDesposte: r2(a.kgDesposte + d.kgDesposte), canalesProceso: a.canalesProceso + d.canalesProceso, kgEntradaDesposte: r2(a.kgEntradaDesposte + d.kgEntradaDesposte), kgDespachado: r2(a.kgDespachado + d.kgDespachado), despachos: a.despachos + d.despachos, mermaCaliente: r2(a.mermaCaliente + d.mermaCaliente), mermaFrio: r2(a.mermaFrio + d.mermaFrio), mermaEsperadaKg: r2(a.mermaEsperadaKg + d.mermaEsperadaKg) }), diaVacio(''));
const promedio = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null && Number.isFinite(x));
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const desviacion = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null);
  if (v.length < 3) return null;
  const m = v.reduce((s, x) => s + x, 0) / v.length;
  return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length);
};

export interface FiltroCliente {
  id: string | null;
  concepto: string | null;
}

@Injectable()
export class DashboardAnalisisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventarioProductos: GeneralProductosService,
    private readonly inventarioCanales: GeneralCanalesService,
  ) {}

  private fechaDe(fechaParam?: string) {
    return esFecha(fechaParam ?? '') ? fechaParam! : plantToday();
  }

  private async cliente(clienteId?: string): Promise<FiltroCliente> {
    if (!clienteId || !/^[0-9a-f-]{36}$/i.test(clienteId)) return { id: null, concepto: null };
    const c = await this.prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true, concepto: true } });
    return c ? { id: c.id, concepto: c.concepto } : { id: null, concepto: null };
  }

  /** Fragmentos SQL del filtro por cliente para cada fuente (vacíos si no hay filtro). */
  private sqlCliente(c: FiltroCliente) {
    return {
      ob: c.concepto ? Prisma.sql`and ob.cliente = ${c.concepto}` : Prisma.empty,
      hb: c.concepto ? Prisma.sql`and h.cliente = ${c.concepto}` : Prisma.empty,
      po: c.id ? Prisma.sql`and po.cliente_id = ${c.id}::uuid` : Prisma.empty,
      od: c.id ? Prisma.sql`and od.cliente_id = ${c.id}::uuid` : Prisma.empty,
      dc: c.id ? Prisma.sql`and dc.cliente_id = ${c.id}::uuid` : Prisma.empty,
    };
  }

  /** Serie diaria (día de planta) de las métricas de la cadena entre dos fechas inclusive. */
  private async serieDias(plantId: string, desde: string, hasta: string, c: FiltroCliente, curva: Curva): Promise<Map<string, DiaMetricas>> {
    const f = this.sqlCliente(c);
    const dDesde = plantDateOnly(desde);
    const dHasta = plantDateOnly(hasta);
    const tDesde = new Date(`${desde}T05:00:00.000Z`);
    const tFin = new Date(`${hasta}T05:00:00.000Z`);
    tFin.setUTCDate(tFin.getUTCDate() + 1);
    const p = this.prisma;
    const [hb, sac, canal, etq, entrada, desp, merma] = await Promise.all([
      p.$queryRaw<Fila[]>`select h.fecha dia, count(*)::int lotes, coalesce(sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo),0)::int animales, coalesce(sum(h.peso_pie_kg),0)::float kg_pie, coalesce(sum(h.peso_caliente_kg),0)::float kg_caliente
        from historico_beneficio h where h.plant_id = ${plantId}::uuid and h.deleted_at is null and h.fecha between ${dDesde} and ${dHasta} ${f.hb} group by 1`,
      p.$queryRaw<Fila[]>`select ${diaPlanta('ev.stunned_at')} dia, count(*)::int n from orden_beneficio_evento ev join orden_beneficio ob on ob.id = ev.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and ev.stunned_at >= ${tDesde} and ev.stunned_at < ${tFin} ${f.ob} group by 1`,
      p.$queryRaw<Fila[]>`select ${diaPlanta('cp.weighed_at')} dia, count(*)::int piezas, coalesce(sum(cp.peso_kg),0)::float kg from canal_pieza cp join orden_beneficio_evento ev on ev.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = ev.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and cp.weighed_at >= ${tDesde} and cp.weighed_at < ${tFin} ${f.ob} group by 1`,
      p.$queryRaw<Fila[]>`select po.process_date dia, count(*)::int etiquetas, coalesce(sum(e.neto_kg),0)::float kg from rotulado_etiqueta e join production_order po on po.id = e.production_order_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at is null and po.deleted_at is null and po.process_date between ${dDesde} and ${dHasta} ${f.po} group by 1`,
      p.$queryRaw<Fila[]>`select dia, sum(canales)::int canales, sum(kg)::float kg from (
          select po.process_date dia, count(*) canales, coalesce(sum(i.peso_caliente_kg),0) kg from dispatch_order_item i join dispatch_order od on od.id = i.dispatch_order_id join production_order po on po.dispatch_order_id = od.id and po.deleted_at is null
          where od.plant_id = ${plantId}::uuid and od.deleted_at is null and po.process_date between ${dDesde} and ${dHasta} ${f.po} group by 1
          union all
          select po.process_date, count(*), coalesce(sum(r.peso_kg),0) from canal_receipt_item r join dispatch_order od on od.id = r.dispatch_order_id join production_order po on po.dispatch_order_id = od.id and po.deleted_at is null
          where od.plant_id = ${plantId}::uuid and od.deleted_at is null and po.process_date between ${dDesde} and ${dHasta} ${f.po} group by 1) x group by 1`,
      p.$queryRaw<Fila[]>`select dc.process_date dia, count(distinct dc.id)::int despachos, coalesce(sum(x.kg),0)::float kg from canal_dispatch_order dc
        join lateral (select coalesce(sum(i.neto_kg),0) kg from dispatch_product_item i where i.canal_dispatch_order_id = dc.id
                      union all select coalesce(sum(coalesce(ci.despacho_kg, ci.peso_caliente_kg)),0) from canal_dispatch_order_item ci where ci.canal_dispatch_order_id = dc.id
                      union all select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)),0) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id) x on true
        where dc.plant_id = ${plantId}::uuid and dc.deleted_at is null and dc.process_date between ${dDesde} and ${dHasta} ${f.dc} group by 1`,
      p.$queryRaw<Fila[]>`select dc.process_date dia, ob.date sacrificio, i.peso_caliente_kg caliente, i.despacho_kg frio
        from canal_dispatch_order_item i join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id join canal_pieza cp on cp.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where dc.plant_id = ${plantId}::uuid and dc.deleted_at is null and dc.tipo = 'frio' and i.despacho_kg is not null and i.despacho_kg > 0 and dc.process_date between ${dDesde} and ${dHasta} ${f.dc}
        union all
        select od.process_date, ob.date, i.peso_caliente_kg, i.despacho_kg
        from dispatch_order_item i join dispatch_order od on od.id = i.dispatch_order_id join canal_pieza cp on cp.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where od.plant_id = ${plantId}::uuid and od.deleted_at is null and i.despacho_kg is not null and i.despacho_kg > 0 and od.process_date between ${dDesde} and ${dHasta} ${f.od}`,
    ]);
    const m = new Map<string, DiaMetricas>();
    for (let d = new Date(`${desde}T00:00:00Z`); d.getTime() <= Date.parse(`${hasta}T00:00:00Z`); d = sumar(d, 1)) m.set(ymd(d), diaVacio(ymd(d)));
    const get = (dia: unknown) => m.get(ymd(dia)) ?? m.set(ymd(dia), diaVacio(ymd(dia))).get(ymd(dia))!;
    for (const r of hb) Object.assign(get(r.dia), { lotes: num(r.lotes), animales: num(r.animales), kgPie: r2(num(r.kg_pie)), kgCaliente: r2(num(r.kg_caliente)) });
    for (const r of sac) get(r.dia).sacrificados = num(r.n);
    for (const r of canal) Object.assign(get(r.dia), { piezas: num(r.piezas), kgCanal: r2(num(r.kg)) });
    for (const r of etq) Object.assign(get(r.dia), { etiquetas: num(r.etiquetas), kgDesposte: r2(num(r.kg)) });
    for (const r of entrada) Object.assign(get(r.dia), { canalesProceso: num(r.canales), kgEntradaDesposte: r2(num(r.kg)) });
    for (const r of desp) Object.assign(get(r.dia), { despachos: num(r.despachos), kgDespachado: r2(num(r.kg)) });
    for (const r of merma) {
      const d = get(r.dia);
      const caliente = num(r.caliente);
      d.mermaCaliente = r2(d.mermaCaliente + caliente);
      d.mermaFrio = r2(d.mermaFrio + num(r.frio));
      d.mermaEsperadaKg = r2(d.mermaEsperadaKg + (caliente * esperadaDe(curva, diasFrioDe(ymd(r.sacrificio), ymd(r.dia)))) / 100);
    }
    return m;
  }

  /** KPI con su comparación: ayer, mismo día de la semana pasada y promedio de los días con actividad de los últimos 30. */
  private kpi(serie: Map<string, DiaMetricas>, fecha: string, valor: (d: DiaMetricas) => number | null, opts: { subirEsBueno?: boolean; unidad: string; etiqueta: string; decimales?: number } ) {
    const dia = (f: string) => serie.get(f) ?? diaVacio(f);
    const hoy = valor(dia(fecha));
    const ayer = valor(dia(ymd(sumar(new Date(`${fecha}T00:00:00Z`), -1))));
    const semana = valor(dia(ymd(sumar(new Date(`${fecha}T00:00:00Z`), -7))));
    const ultimos: (number | null)[] = [];
    for (let k = 1; k <= 30; k++) {
      const d = dia(ymd(sumar(new Date(`${fecha}T00:00:00Z`), -k)));
      const v = valor(d);
      // Solo días con actividad: los domingos y festivos no bajan el promedio.
      if (v != null && v !== 0) ultimos.push(v);
    }
    const prom30 = promedio(ultimos);
    const dAyer = hoy != null && ayer != null ? pct(hoy, ayer) : null;
    const dSemana = hoy != null && semana != null ? pct(hoy, semana) : null;
    const dProm = hoy != null && prom30 != null ? pct(hoy, prom30) : null;
    return { etiqueta: opts.etiqueta, unidad: opts.unidad, decimales: opts.decimales ?? 0, subirEsBueno: opts.subirEsBueno ?? true, hoy, ayer, semanaPasada: semana, prom30: prom30 == null ? null : r2(prom30), dAyer, dSemana, dProm, diasConActividad: ultimos.length };
  }

  /** Bloque 1: resumen ejecutivo con deltas y semáforo. */
  async ejecutivo(ctx: AuthContext, fechaParam?: string, clienteId?: string) {
    const fecha = this.fechaDe(fechaParam);
    const c = await this.cliente(clienteId);
    const curva = await curvaMerma(this.prisma, ctx.plantId).catch(() => [] as Curva);
    const desde = ymd(sumar(new Date(`${fecha}T00:00:00Z`), -36));
    const [serie, invProd, invCan, pendientes] = await Promise.all([
      this.serieDias(ctx.plantId, desde, fecha, c, curva.length ? curva : [{ clave: 'x', etiqueta: '', min: 0, max: 999, esperada: 2, piezas: 0 }]),
      this.inventarioProductos.resumenInventarioProductos(ctx.plantId).catch(() => null),
      this.inventarioCanales.resumenInventarioCanales(ctx.plantId).catch(() => null),
      this.pendientesAbiertos(ctx.plantId, fecha, c),
    ]);
    const hoy = serie.get(fecha) ?? diaVacio(fecha);
    const kpis = {
      animales: this.kpi(serie, fecha, (d) => d.sacrificados || d.animales, { unidad: 'animales', etiqueta: 'Sacrificados' }),
      kgCanal: this.kpi(serie, fecha, (d) => d.kgCanal || d.kgCaliente, { unidad: 'kg', etiqueta: 'Canal caliente' }),
      rendCanal: this.kpi(serie, fecha, rendCanal, { unidad: '%', etiqueta: 'Rendimiento en canal', decimales: 1 }),
      kgDesposte: this.kpi(serie, fecha, (d) => d.kgDesposte, { unidad: 'kg', etiqueta: 'Desposte etiquetado' }),
      rendDesposte: this.kpi(serie, fecha, rendDesposte, { unidad: '%', etiqueta: 'Rendimiento desposte', decimales: 1 }),
      kgDespachado: this.kpi(serie, fecha, (d) => d.kgDespachado, { unidad: 'kg', etiqueta: 'Despachado' }),
      merma: this.kpi(serie, fecha, mermaPct, { unidad: '%', etiqueta: 'Merma en frío', decimales: 2, subirEsBueno: false }),
    };
    const mermaEsperadaHoy = mermaEsperadaPct(hoy);
    const riesgoKg = r2((invProd?.vencidasKg ?? 0) + (invProd?.porVencerKg ?? 0) + (invCan?.antiguas.kg ?? 0));
    const razones: { nivel: 'critica' | 'atencion'; texto: string }[] = [];
    if (kpis.rendCanal.hoy != null && kpis.rendCanal.prom30 != null && kpis.rendCanal.hoy < kpis.rendCanal.prom30 - 1.5 && hoy.animales >= 10) razones.push({ nivel: 'critica', texto: `Rendimiento en canal ${kpis.rendCanal.hoy} % frente a ${kpis.rendCanal.prom30} % de promedio.` });
    if (kpis.merma.hoy != null && mermaEsperadaHoy != null && kpis.merma.hoy > mermaEsperadaHoy + 1.5) razones.push({ nivel: 'critica', texto: `Merma en frío ${kpis.merma.hoy} % frente a ${mermaEsperadaHoy} % esperada.` });
    if (kpis.rendDesposte.hoy != null && kpis.rendDesposte.prom30 != null && kpis.rendDesposte.hoy < kpis.rendDesposte.prom30 - 3 && hoy.kgEntradaDesposte > 500) razones.push({ nivel: 'atencion', texto: `Rendimiento de desposte ${kpis.rendDesposte.hoy} % frente a ${kpis.rendDesposte.prom30} % de promedio.` });
    if ((invProd?.vencidasKg ?? 0) > 0) razones.push({ nivel: 'critica', texto: `${r1(invProd!.vencidasKg)} kg de producto vencido en inventario.` });
    if ((invCan?.sinCava ?? 0) > 0) razones.push({ nivel: 'critica', texto: `${invCan!.sinCava} canal(es) pesadas sin cava.` });
    if ((invCan?.antiguas.piezas ?? 0) > 0) razones.push({ nivel: 'atencion', texto: `${invCan!.antiguas.piezas} canal(es) con más de 7 días en cava.` });
    if (pendientes.total > 0) razones.push({ nivel: pendientes.total >= 5 ? 'critica' : 'atencion', texto: `${pendientes.total} orden(es) abiertas de días anteriores.` });
    for (const k of ['animales', 'kgDesposte', 'kgDespachado'] as const) if (kpis[k].dProm != null && kpis[k].dProm! < -25 && kpis[k].hoy) razones.push({ nivel: 'atencion', texto: `${kpis[k].etiqueta} ${kpis[k].dProm} % por debajo del promedio de 30 días.` });
    const semaforo = razones.some((r) => r.nivel === 'critica') ? 'critico' : razones.length ? 'atencion' : 'bien';
    return {
      fecha,
      hoy: fecha === plantToday(),
      generadoAt: new Date().toISOString(),
      cliente: c,
      semaforo,
      razones,
      kpis,
      mermaEsperadaHoy,
      cadenaHoy: { kgPie: hoy.kgPie, kgCaliente: hoy.kgCaliente || hoy.kgCanal, kgEntradaDesposte: hoy.kgEntradaDesposte, kgDesposte: hoy.kgDesposte, kgDespachado: hoy.kgDespachado, lotes: hoy.lotes, despachos: hoy.despachos, etiquetas: hoy.etiquetas },
      inventario: invProd && invCan ? { productosKg: invProd.kg, productosUnds: invProd.unidades, vencidasKg: invProd.vencidasKg, porVencerKg: invProd.porVencerKg, viejasKg: invProd.viejasKg, canalesPiezas: invCan.piezas, canalesKg: invCan.kg, canalesKgFrio: invCan.kgFrio, antiguasPiezas: invCan.antiguas.piezas, antiguasKg: invCan.antiguas.kg, sinCava: invCan.sinCava, riesgoKg } : null,
      pendientes,
    };
  }

  private async pendientesAbiertos(plantId: string, fecha: string, c: FiltroCliente) {
    const dia = plantDateOnly(fecha);
    const [op, ot, dc, ob] = await Promise.all([
      this.prisma.productionOrder.count({ where: { plantId, deletedAt: null, status: 'activo', processDate: { lt: dia }, ...(c.id ? { clienteId: c.id } : {}) } }),
      this.prisma.transferOrder.count({ where: { plantId, deletedAt: null, status: 'activo', processDate: { lt: dia }, ...(c.id ? { clienteId: c.id } : {}) } }),
      this.prisma.canalDispatchOrder.count({ where: { plantId, deletedAt: null, status: 'activo', cerradaAt: null, processDate: { lt: dia }, ...(c.id ? { clienteId: c.id } : {}) } }),
      this.prisma.ordenBeneficio.count({ where: { plantId, deletedAt: null, canalCalienteCerradaAt: null, date: { lt: dia }, ...(c.concepto ? { cliente: c.concepto } : {}) } }),
    ]);
    return { op, ot, dc, ob, total: op + ot + dc + ob };
  }

  /** Bloque 2: dónde se va el kilo (semana hasta la fecha) y tendencias de rendimiento / merma. */
  async perdidas(ctx: AuthContext, fechaParam?: string, clienteId?: string) {
    const fecha = this.fechaDe(fechaParam);
    const c = await this.cliente(clienteId);
    const f = this.sqlCliente(c);
    const curva = await curvaMerma(this.prisma, ctx.plantId).catch(() => [] as Curva);
    const curvaOk = curva.length ? curva : [{ clave: 'x', etiqueta: '', min: 0, max: 999, esperada: 2, piezas: 0 }];
    const desde30 = ymd(sumar(new Date(`${fecha}T00:00:00Z`), -29));
    const desde7 = ymd(sumar(new Date(`${fecha}T00:00:00Z`), -6));
    const d7 = plantDateOnly(desde7);
    const d30 = plantDateOnly(desde30);
    const dHasta = plantDateOnly(fecha);
    const t7 = new Date(`${desde7}T05:00:00.000Z`);
    const tFin = sumar(new Date(`${fecha}T05:00:00.000Z`), 1);
    const p = this.prisma;
    const [serie, eliminadas, ops, clientes, lotes, invProd, invCan] = await Promise.all([
      this.serieDias(ctx.plantId, desde30, fecha, c, curvaOk),
      p.$queryRaw<Fila[]>`select count(*)::int n, coalesce(sum(e.neto_kg),0)::float kg from etiqueta_eliminacion el join rotulado_etiqueta e on e.id = el.etiqueta_id join production_order po on po.id = e.production_order_id
        where el.plant_id = ${ctx.plantId}::uuid and el.restaurada_at is null and el.created_at >= ${t7} and el.created_at < ${tFin} ${f.po}`,
      p.$queryRaw<Fila[]>`select po.id, po.op_number, po.process_date, cl.concepto cliente, po.status::text estado,
          ((select coalesce(sum(i.peso_caliente_kg),0) from dispatch_order_item i where i.dispatch_order_id = po.dispatch_order_id) + (select coalesce(sum(r.peso_kg),0) from canal_receipt_item r where r.dispatch_order_id = po.dispatch_order_id))::float kg_canal,
          (select coalesce(sum(e.neto_kg),0) from rotulado_etiqueta e where e.production_order_id = po.id and e.deleted_at is null)::float kg_etq
        from production_order po join cliente cl on cl.id = po.cliente_id
        where po.plant_id = ${ctx.plantId}::uuid and po.deleted_at is null and po.process_date between ${d30} and ${dHasta} ${f.po}`,
      p.$queryRaw<Fila[]>`select h.cliente, count(*)::int lotes, coalesce(sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo),0)::int animales, coalesce(sum(h.peso_pie_kg),0)::float kg_pie, coalesce(sum(h.peso_caliente_kg),0)::float kg_caliente
        from historico_beneficio h where h.plant_id = ${ctx.plantId}::uuid and h.deleted_at is null and h.fecha between ${d30} and ${dHasta} and h.peso_pie_kg > 0 ${f.hb} group by 1 order by 3 desc`,
      p.$queryRaw<Fila[]>`select h.fecha, h.lote, h.cliente, h.proveedor, h.orden_beneficio_id ob_id, (h.novillo + h.novilla + h.vaca + h.toro + h.bufalo)::int animales, h.peso_pie_kg::float kg_pie, h.peso_caliente_kg::float kg_caliente
        from historico_beneficio h where h.plant_id = ${ctx.plantId}::uuid and h.deleted_at is null and h.fecha between ${d7} and ${dHasta} and h.peso_pie_kg > 0 and h.peso_caliente_kg > 0 ${f.hb}`,
      this.inventarioProductos.resumenInventarioProductos(ctx.plantId).catch(() => null),
      this.inventarioCanales.resumenInventarioCanales(ctx.plantId).catch(() => null),
    ]);
    const dias = [...serie.values()].sort((a, b) => a.dia.localeCompare(b.dia));
    const semana = agregar(dias.filter((d) => d.dia >= desde7));
    const mes = agregar(dias);
    const rend30 = rendCanal(mes);
    const rendDesp30 = rendDesposte(mes);
    // OP: rendimiento por orden (kg etiquetados / kg de canal que entró), las bajas frente al promedio.
    const opsCalc = ops.map((o) => ({ id: String(o.id), op: num(o.op_number), fecha: ymd(o.process_date), cliente: String(o.cliente), estado: String(o.estado), kgCanal: r2(num(o.kg_canal)), kgEtq: r2(num(o.kg_etq)), rendimiento: num(o.kg_canal) > 0 ? r2((num(o.kg_etq) / num(o.kg_canal)) * 100) : null }));
    const conRend = opsCalc.filter((o) => o.rendimiento != null && o.kgCanal >= 300 && (o.estado !== 'activo' || o.fecha < fecha));
    const rendOP30 = promedio(conRend.map((o) => o.rendimiento));
    const opsBajas = conRend.filter((o) => o.fecha >= desde7 && rendOP30 != null && o.rendimiento! < rendOP30 - 3).map((o) => ({ ...o, kgFaltantes: r1(((rendOP30! - o.rendimiento!) * o.kgCanal) / 100) })).sort((a, b) => b.kgFaltantes - a.kgFaltantes);
    const mermaExtraKg = r1(dias.filter((d) => d.dia >= desde7).reduce((s, d) => s + Math.max(0, d.mermaCaliente - d.mermaFrio - d.mermaEsperadaKg), 0));
    const perdidas = [
      { clave: 'merma', titulo: 'Merma en frío por encima de la esperada', kg: mermaExtraKg, detalle: semana.mermaCaliente ? `${mermaPct(semana)} % real vs ${mermaEsperadaPct(semana)} % esperada en ${r1(semana.mermaCaliente)} kg pesados en frío` : 'Sin pesajes en frío esta semana', ruta: '/despacho/informe-canales/frio' },
      { clave: 'op', titulo: 'OP con rendimiento bajo (vs promedio 30 d)', kg: r1(opsBajas.reduce((s, o) => s + o.kgFaltantes, 0)), detalle: opsBajas.length ? `${opsBajas.length} OP: ${opsBajas.slice(0, 4).map((o) => `OP${o.op} ${o.rendimiento} %`).join(', ')}` : `Todas dentro del rango (promedio ${rendOP30 == null ? '—' : r1(rendOP30)} %)`, ruta: '/orden-produccion/informe-desposte' },
      { clave: 'eliminadas', titulo: 'Etiquetas eliminadas', kg: r1(num(eliminadas[0]?.kg)), detalle: `${num(eliminadas[0]?.n)} etiqueta(s) en la semana`, ruta: '/embalaje/consultar-etiqueta' },
      { clave: 'vencido', titulo: 'Producto vencido en inventario', kg: r1(invProd?.vencidasKg ?? 0), detalle: invProd ? `${invProd.vencidasUnds} pieza(s) · por vencer ${r1(invProd.porVencerKg)} kg` : '—', ruta: '/inventario/general-productos?f=vencidas' },
      { clave: 'antiguas', titulo: 'Canales con más de 7 días en cava', kg: r1(invCan?.antiguas.kg ?? 0), detalle: invCan ? `${invCan.antiguas.piezas} pieza(s) · la más antigua ${invCan.edadMax ?? '—'} d` : '—', ruta: '/inventario/general-canales/cliente?f=antigua' },
    ];
    const rendClientes = clientes.map((x) => ({ cliente: String(x.cliente), lotes: num(x.lotes), animales: num(x.animales), kgPie: r2(num(x.kg_pie)), kgCaliente: r2(num(x.kg_caliente)), rendimiento: num(x.kg_pie) ? r2((num(x.kg_caliente) / num(x.kg_pie)) * 100) : null })).map((x) => ({ ...x, desviacion: x.rendimiento != null && rend30 != null ? r2(x.rendimiento - rend30) : null }));
    const lotesCalc = lotes.map((l) => ({ fecha: ymd(l.fecha), lote: l.lote == null ? null : num(l.lote), obId: l.ob_id ? String(l.ob_id) : null, cliente: String(l.cliente ?? '—'), proveedor: l.proveedor ? String(l.proveedor) : null, animales: num(l.animales), kgPie: r2(num(l.kg_pie)), kgCaliente: r2(num(l.kg_caliente)), rendimiento: r2((num(l.kg_caliente) / num(l.kg_pie)) * 100) })).map((l) => ({ ...l, desviacion: rend30 != null ? r2(l.rendimiento - rend30) : null }));
    const serieRend = dias.map((d) => ({ dia: d.dia, rendCanal: rendCanal(d), rendDesposte: rendDesposte(d), merma: mermaPct(d), mermaEsperada: mermaEsperadaPct(d) }));
    const banda = (xs: (number | null)[]) => {
      const m = promedio(xs);
      const s = desviacion(xs);
      return m == null ? null : { media: r2(m), inferior: s == null ? null : r2(m - s), superior: s == null ? null : r2(m + s) };
    };
    return {
      fecha, desde: desde7, cliente: c,
      cadena: { semana: { ...semana, rendCanal: rendCanal(semana), rendDesposte: rendDesposte(semana), merma: mermaPct(semana), mermaEsperada: mermaEsperadaPct(semana) }, mes30: { ...mes, rendCanal: rend30, rendDesposte: rendDesp30, merma: mermaPct(mes), mermaEsperada: mermaEsperadaPct(mes) } },
      perdidas: perdidas.sort((a, b) => b.kg - a.kg),
      totalPerdidoKg: r1(perdidas.reduce((s, x) => s + x.kg, 0)),
      serie: serieRend,
      bandas: { rendCanal: banda(serieRend.map((x) => x.rendCanal)), rendDesposte: banda(serieRend.map((x) => x.rendDesposte)), merma: banda(serieRend.map((x) => x.merma)) },
      rendClientes,
      lotesSemana: lotesCalc.sort((a, b) => a.rendimiento - b.rendimiento).slice(0, 8),
      mejoresLotes: [...lotesCalc].sort((a, b) => b.rendimiento - a.rendimiento).slice(0, 3),
      opsBajas: opsBajas.slice(0, 8),
      rendOP30: rendOP30 == null ? null : r2(rendOP30),
      ops7: conRend.filter((o) => o.fecha >= desde7).length,
    };
  }

  /** Bloque 3: semana y mes (acumulados, comparativos, proyección, patrón por día de la semana, 12 meses). */
  async tendencias(ctx: AuthContext, fechaParam?: string, clienteId?: string) {
    const fecha = this.fechaDe(fechaParam);
    const c = await this.cliente(clienteId);
    const f = this.sqlCliente(c);
    const curva = await curvaMerma(this.prisma, ctx.plantId).catch(() => [] as Curva);
    const curvaOk = curva.length ? curva : [{ clave: 'x', etiqueta: '', min: 0, max: 999, esperada: 2, piezas: 0 }];
    const hoyD = new Date(`${fecha}T00:00:00Z`);
    const inicioMes = `${fecha.slice(0, 7)}-01`;
    const mesAnterior = new Date(Date.UTC(hoyD.getUTCFullYear(), hoyD.getUTCMonth() - 1, 1));
    const inicioMesAnt = ymd(mesAnterior);
    const desde = inicioMesAnt < ymd(sumar(hoyD, -69)) ? inicioMesAnt : ymd(sumar(hoyD, -69));
    const [serie, mensual] = await Promise.all([
      this.serieDias(ctx.plantId, desde, fecha, c, curvaOk),
      Promise.all([
        this.prisma.$queryRaw<Fila[]>`select to_char(h.fecha, 'YYYY-MM') mes, count(*)::int lotes, coalesce(sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo),0)::int animales, coalesce(sum(h.peso_pie_kg),0)::float kg_pie, coalesce(sum(h.peso_caliente_kg),0)::float kg_caliente
          from historico_beneficio h where h.plant_id = ${ctx.plantId}::uuid and h.deleted_at is null and h.fecha >= (date_trunc('month', ${plantDateOnly(fecha)}::date) - interval '11 month')::date and h.fecha <= ${plantDateOnly(fecha)} ${f.hb} group by 1 order by 1`,
        this.prisma.$queryRaw<Fila[]>`select to_char(${diaPlanta('e.created_at')}, 'YYYY-MM') mes, count(*)::int etiquetas, coalesce(sum(e.neto_kg),0)::float kg from rotulado_etiqueta e join production_order po on po.id = e.production_order_id
          where e.plant_id = ${ctx.plantId}::uuid and e.deleted_at is null and e.created_at >= (date_trunc('month', ${plantDateOnly(fecha)}::date) - interval '11 month')::timestamptz ${f.po} group by 1 order by 1`,
        this.prisma.$queryRaw<Fila[]>`select to_char(dc.process_date, 'YYYY-MM') mes, count(distinct dc.id)::int despachos, coalesce(sum(i.neto_kg),0)::float kg from canal_dispatch_order dc join dispatch_product_item i on i.canal_dispatch_order_id = dc.id
          where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null and dc.process_date >= (date_trunc('month', ${plantDateOnly(fecha)}::date) - interval '11 month')::date ${f.dc} group by 1 order by 1`,
      ]),
    ]);
    const dias = [...serie.values()].sort((a, b) => a.dia.localeCompare(b.dia));
    const entre = (a: string, b: string) => dias.filter((d) => d.dia >= a && d.dia <= b);
    const resumen = (xs: DiaMetricas[]) => {
      const t = agregar(xs);
      return { animales: t.sacrificados || t.animales, kgCanal: t.kgCanal || t.kgCaliente, kgDesposte: t.kgDesposte, kgDespachado: t.kgDespachado, despachos: t.despachos, rendCanal: rendCanal(t), rendDesposte: rendDesposte(t), diasActivos: xs.filter((d) => d.sacrificados || d.kgDesposte || d.kgDespachado).length };
    };
    const sem = resumen(entre(ymd(sumar(hoyD, -6)), fecha));
    const semAnt = resumen(entre(ymd(sumar(hoyD, -13)), ymd(sumar(hoyD, -7))));
    const diaMes = hoyD.getUTCDate();
    const mes = resumen(entre(inicioMes, fecha));
    const finMesAnt = ymd(sumar(new Date(`${inicioMes}T00:00:00Z`), -1));
    const mismoDiaAnt = ymd(new Date(Date.UTC(mesAnterior.getUTCFullYear(), mesAnterior.getUTCMonth(), Math.min(diaMes, new Date(Date.UTC(mesAnterior.getUTCFullYear(), mesAnterior.getUTCMonth() + 1, 0)).getUTCDate()))));
    const mesAntMismoDia = resumen(entre(inicioMesAnt, mismoDiaAnt));
    const mesAntCompleto = resumen(entre(inicioMesAnt, finMesAnt));
    // Proyección al cierre: ritmo por día hábil (lunes a sábado) transcurrido × días hábiles del mes.
    const diasMes = new Date(Date.UTC(hoyD.getUTCFullYear(), hoyD.getUTCMonth() + 1, 0)).getUTCDate();
    const habiles = (hasta: number) => { let n = 0; for (let d = 1; d <= hasta; d++) if (new Date(Date.UTC(hoyD.getUTCFullYear(), hoyD.getUTCMonth(), d)).getUTCDay() !== 0) n++; return n; };
    const hTrans = Math.max(1, habiles(diaMes));
    const hTotal = habiles(diasMes);
    const proy = (v: number) => Math.round((v / hTrans) * hTotal);
    const proyeccion = { animales: proy(mes.animales), kgCanal: proy(mes.kgCanal), kgDesposte: proy(mes.kgDesposte), kgDespachado: proy(mes.kgDespachado), habilesTranscurridos: hTrans, habilesMes: hTotal };
    // Patrón por día de la semana (últimas 8 semanas, solo días con actividad).
    const patron = DIAS_SEMANA.map((nombre, dow) => {
      const xs = dias.filter((d) => d.dia >= ymd(sumar(hoyD, -55)) && d.dia < fecha && new Date(`${d.dia}T00:00:00Z`).getUTCDay() === dow && (d.sacrificados || d.kgDesposte || d.kgDespachado));
      return { dia: nombre, dow, semanas: xs.length, animales: xs.length ? Math.round(xs.reduce((s, d) => s + (d.sacrificados || d.animales), 0) / xs.length) : 0, kgDesposte: xs.length ? Math.round(xs.reduce((s, d) => s + d.kgDesposte, 0) / xs.length) : 0, kgDespachado: xs.length ? Math.round(xs.reduce((s, d) => s + d.kgDespachado, 0) / xs.length) : 0 };
    });
    const hoyM = serie.get(fecha) ?? diaVacio(fecha);
    const tipico = patron[hoyD.getUTCDay()];
    const [hbMes, etqMes, despMes] = mensual;
    const meses = new Map<string, { mes: string; lotes: number; animales: number; kgPie: number; kgCaliente: number; rendimiento: number | null; kgDesposte: number; etiquetas: number; kgDespachado: number; despachos: number }>();
    const getM = (mes: unknown) => meses.get(String(mes)) ?? meses.set(String(mes), { mes: String(mes), lotes: 0, animales: 0, kgPie: 0, kgCaliente: 0, rendimiento: null, kgDesposte: 0, etiquetas: 0, kgDespachado: 0, despachos: 0 }).get(String(mes))!;
    for (const r of hbMes) Object.assign(getM(r.mes), { lotes: num(r.lotes), animales: num(r.animales), kgPie: r2(num(r.kg_pie)), kgCaliente: r2(num(r.kg_caliente)), rendimiento: num(r.kg_pie) ? r2((num(r.kg_caliente) / num(r.kg_pie)) * 100) : null });
    for (const r of etqMes) Object.assign(getM(r.mes), { etiquetas: num(r.etiquetas), kgDesposte: r2(num(r.kg)) });
    for (const r of despMes) Object.assign(getM(r.mes), { despachos: num(r.despachos), kgDespachado: r2(num(r.kg)) });
    return {
      fecha, cliente: c,
      semana: { actual: sem, anterior: semAnt, desde: ymd(sumar(hoyD, -6)) },
      mes: { actual: mes, anteriorMismoDia: mesAntMismoDia, anteriorCompleto: mesAntCompleto, inicio: inicioMes, mesAnterior: inicioMesAnt.slice(0, 7), proyeccion },
      patron,
      hoyVsTipico: { dia: tipico.dia, animales: hoyM.sacrificados || hoyM.animales, animalesTipico: tipico.animales, kgDesposte: hoyM.kgDesposte, kgDesposteTipico: tipico.kgDesposte, kgDespachado: hoyM.kgDespachado, kgDespachadoTipico: tipico.kgDespachado },
      serie: dias.filter((d) => d.dia >= ymd(sumar(hoyD, -27))).map((d) => ({ dia: d.dia, animales: d.sacrificados || d.animales, kgCanal: d.kgCanal || d.kgCaliente, kgDesposte: d.kgDesposte, kgDespachado: d.kgDespachado })),
      meses: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)),
    };
  }

  /** Bloque 4: lo que viene (mañana y próximos 3 días). */
  async previsto(ctx: AuthContext, fechaParam?: string) {
    const fecha = this.fechaDe(fechaParam);
    const plantId = ctx.plantId;
    const dia = plantDateOnly(fecha);
    const hoyD = new Date(`${fecha}T00:00:00Z`);
    const manana = plantDateOnly(ymd(sumar(hoyD, 1)));
    const en3 = plantDateOnly(ymd(sumar(hoyD, 3)));
    const t7 = new Date(`${ymd(sumar(hoyD, -6))}T05:00:00.000Z`);
    const p = this.prisma;
    const [obs, guiasAbiertas, dcs, dcPendientes, opsAbiertas, filas, salida7, cavas, estaciones, canalesManana] = await Promise.all([
      p.ordenBeneficio.findMany({ where: { plantId, deletedAt: null, date: { gt: dia, lte: en3 } }, select: { id: true, reference: true, date: true, cliente: true, animalCount: true, guias: true }, orderBy: [{ date: 'asc' }, { reference: 'asc' }] }),
      p.pesoCamion.findMany({ where: { plantId, deletedAt: null, pieStatus: 'abierta' }, select: { reference: true, date: true, cliente: true, proveedor: true, cantidad: true, netoKg: true }, orderBy: { date: 'asc' }, take: 20 }),
      p.canalDispatchOrder.findMany({ where: { plantId, deletedAt: null, processDate: { gt: dia, lte: en3 } }, select: { id: true, dcNumber: true, tipo: true, processDate: true, status: true, cliente: { select: { concepto: true } }, tienda: { select: { nombre: true } } }, orderBy: [{ processDate: 'asc' }, { dcNumber: 'asc' }] }),
      p.canalDispatchOrder.findMany({ where: { plantId, deletedAt: null, status: 'activo', cerradaAt: null, processDate: { lte: dia } }, select: { id: true, dcNumber: true, tipo: true, processDate: true, cliente: { select: { concepto: true } } }, orderBy: { processDate: 'asc' }, take: 20 }),
      p.productionOrder.findMany({ where: { plantId, deletedAt: null, status: 'activo' }, select: { id: true, opNumber: true, processDate: true, cliente: { select: { concepto: true } }, _count: { select: { etiquetas: true } } }, orderBy: { processDate: 'asc' }, take: 20 }).catch(() => [] as { id: string; opNumber: number; processDate: Date; cliente: { concepto: string }; _count: { etiquetas: number } }[]),
      existenciasProductos(p, { plantId } as AuthContext).catch(() => []),
      p.$queryRaw<Fila[]>`select pr.codigo, coalesce(sum(x.kg),0)::float kg from (
          select i.product_id pid, i.neto_kg kg from dispatch_product_item i join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where dc.plant_id = ${plantId}::uuid and i.created_at >= ${t7}
          union all select i.product_id, i.neto_kg from transfer_order_item i join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where ot.plant_id = ${plantId}::uuid and i.created_at >= ${t7}
        ) x join product pr on pr.id = x.pid group by 1`,
      p.$queryRaw<Fila[]>`select cp.cava, count(*)::int piezas from canal_pieza cp join orden_beneficio_evento ev on ev.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = ev.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and cp.cava is not null
          and not exists (select 1 from canal_dispatch_order_item i where i.canal_pieza_id = cp.id) and not exists (select 1 from dispatch_order_item di where di.canal_pieza_id = cp.id) group by 1`,
      p.estacion.findMany({ where: { plantId }, select: { numero: true, equipo: true, ultimoReporte: true }, orderBy: { numero: 'asc' } }),
      p.$queryRaw<Fila[]>`select count(*)::int piezas, coalesce(sum(cp.peso_kg),0)::float kg from canal_pieza cp join orden_beneficio_evento ev on ev.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = ev.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and cp.cava is not null and ob.date = ${plantDateOnly(ymd(sumar(hoyD, -7)))}
          and not exists (select 1 from canal_dispatch_order_item i where i.canal_pieza_id = cp.id) and not exists (select 1 from dispatch_order_item di where di.canal_pieza_id = cp.id)`,
    ]);
    const hoyStr = plantToday();
    // Productos: vencen en ≤ 3 días y los que se agotan (cobertura al ritmo de 7 días).
    const porProducto = new Map<string, { codigo: string; producto: string; cliente: string; unidades: number; kg: number; porVencerKg: number; vencidasKg: number; proximo: string | null }>();
    for (const x of filas) {
      const k = `${x.cliente.id}|${x.producto.codigo}`;
      const e = porProducto.get(k) ?? porProducto.set(k, { codigo: x.producto.codigo, producto: x.producto.nombre, cliente: x.cliente.concepto, unidades: 0, kg: 0, porVencerKg: 0, vencidasKg: 0, proximo: null }).get(k)!;
      e.unidades += x.unidades;
      e.kg = r2(e.kg + x.kg);
      const v = x.fechaVencimiento ? ymd(x.fechaVencimiento) : null;
      if (v) {
        const dias = Math.round((Date.parse(v) - Date.parse(hoyStr)) / 86_400_000);
        if (dias < 0) e.vencidasKg = r2(e.vencidasKg + x.kg);
        else if (dias <= 3) e.porVencerKg = r2(e.porVencerKg + x.kg);
        if (!e.proximo || v < e.proximo) e.proximo = v;
      }
    }
    const salidaMap = new Map(salida7.map((s) => [String(s.codigo), num(s.kg)]));
    const productos = [...porProducto.values()].map((e) => {
      const salida = salidaMap.get(e.codigo) ?? 0;
      return { ...e, salida7Kg: r2(salida), cobertura: salida > 0 ? r1(e.kg / (salida / 7)) : null };
    });
    const vencen = productos.filter((x) => x.porVencerKg > 0).sort((a, b) => b.porVencerKg - a.porVencerKg).slice(0, 8);
    const seAgotan = productos.filter((x) => x.cobertura != null && x.cobertura <= 3 && x.salida7Kg >= 50).sort((a, b) => a.cobertura! - b.cobertura!).slice(0, 8);
    const ahora = Date.now();
    return {
      fecha,
      manana: ymd(manana),
      beneficio: { ordenes: obs.map((o) => ({ id: o.id, ob: o.reference, fecha: ymd(o.date), cliente: o.cliente, animales: o.animalCount, guias: o.guias.length })), animales: obs.reduce((s, o) => s + o.animalCount, 0), animalesManana: obs.filter((o) => ymd(o.date) === ymd(manana)).reduce((s, o) => s + o.animalCount, 0), guiasAbiertas: guiasAbiertas.map((g) => ({ referencia: g.reference, fecha: ymd(g.date), cliente: g.cliente, proveedor: g.proveedor, animales: g.cantidad, kg: num(g.netoKg) })) },
      despacho: { programadas: dcs.map((d) => ({ id: d.id, dc: d.dcNumber, tipo: d.tipo, fecha: ymd(d.processDate), estado: d.status, cliente: d.cliente.concepto, tienda: d.tienda?.nombre ?? null })), pendientesAlistar: dcPendientes.map((d) => ({ id: d.id, dc: d.dcNumber, tipo: d.tipo, fecha: ymd(d.processDate), cliente: d.cliente.concepto, dias: Math.round((Date.parse(fecha) - d.processDate.getTime()) / 86_400_000) })) },
      desposte: { opsAbiertas: opsAbiertas.map((o) => ({ id: o.id, op: o.opNumber, fecha: ymd(o.processDate), cliente: o.cliente.concepto, etiquetas: o._count.etiquetas, dias: Math.round((Date.parse(fecha) - o.processDate.getTime()) / 86_400_000) })) },
      productos: { vencen, seAgotan, porVencerKg: r1(productos.reduce((s, x) => s + x.porVencerKg, 0)) },
      canales: { pasanAntiguaManana: { piezas: num(canalesManana[0]?.piezas), kg: r1(num(canalesManana[0]?.kg)) }, cavas: cavas.map((x) => ({ cava: String(x.cava), piezas: num(x.piezas), capacidad: CAVA_CAPACIDAD[String(x.cava)] ?? null, ocupacion: CAVA_CAPACIDAD[String(x.cava)] ? Math.round((num(x.piezas) / CAVA_CAPACIDAD[String(x.cava)]) * 100) : null })).sort((a, b) => (b.ocupacion ?? 0) - (a.ocupacion ?? 0)) },
      estaciones: { total: estaciones.length, apagadas: estaciones.filter((e) => !e.ultimoReporte || ahora - e.ultimoReporte.getTime() >= ENCENDIDA_MS).map((e) => ({ numero: e.numero, equipo: e.equipo, ultimoReporte: e.ultimoReporte?.toISOString() ?? null })) },
    };
  }

  /** Bloque 5: control y disciplina operativa, por semana (últimas 6) y quién concentra las correcciones. */
  async control(ctx: AuthContext, fechaParam?: string) {
    const fecha = this.fechaDe(fechaParam);
    const plantId = ctx.plantId;
    const hoyD = new Date(`${fecha}T00:00:00Z`);
    const dia = plantDateOnly(fecha);
    const desde = new Date(`${ymd(sumar(hoyD, -41))}T05:00:00.000Z`);
    const tFin = sumar(new Date(`${fecha}T05:00:00.000Z`), 1);
    const sem = (col: string) => Prisma.raw(`to_char(date_trunc('week', (${col}) at time zone 'America/Bogota'), 'YYYY-MM-DD')`);
    const p = this.prisma;
    const [edCanal, edPiel, elim, bitacora, anulOP, anulDC, desfasadas, quienes, usuarios, lotesSinCerrar, opsSinArrancar, invCan] = await Promise.all([
      p.$queryRaw<Fila[]>`select ${sem('x.edited_at')} semana, count(*)::int n from canal_pieza_edicion x join canal_pieza cp on cp.id = x.canal_pieza_id join orden_beneficio_evento ev on ev.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = ev.orden_beneficio_id where ob.plant_id = ${plantId}::uuid and x.edited_at >= ${desde} and x.edited_at < ${tFin} group by 1`,
      p.$queryRaw<Fila[]>`select ${sem('x.edited_at')} semana, count(*)::int n from piel_edicion x join orden_beneficio_evento ev on ev.id = x.evento_id join orden_beneficio ob on ob.id = ev.orden_beneficio_id where ob.plant_id = ${plantId}::uuid and x.edited_at >= ${desde} and x.edited_at < ${tFin} group by 1`,
      p.$queryRaw<Fila[]>`select ${sem('el.created_at')} semana, count(*)::int n, coalesce(sum(e.neto_kg),0)::float kg from etiqueta_eliminacion el left join rotulado_etiqueta e on e.id = el.etiqueta_id where el.plant_id = ${plantId}::uuid and el.restaurada_at is null and el.created_at >= ${desde} and el.created_at < ${tFin} group by 1`,
      p.$queryRaw<Fila[]>`select ${sem('b.created_at')} semana, b.servicio, b.accion, count(*)::int n from orden_produccion_bitacora b where b.created_at >= ${desde} and b.created_at < ${tFin} group by 1, 2, 3`,
      p.$queryRaw<Fila[]>`select ${sem('po.deleted_at')} semana, count(*)::int n from production_order po where po.plant_id = ${plantId}::uuid and po.deleted_at >= ${desde} and po.deleted_at < ${tFin} group by 1`,
      p.$queryRaw<Fila[]>`select ${sem('dc.deleted_at')} semana, count(*)::int n from canal_dispatch_order dc where dc.plant_id = ${plantId}::uuid and dc.deleted_at >= ${desde} and dc.deleted_at < ${tFin} group by 1`,
      p.$queryRaw<Fila[]>`select ${sem('dc.created_at')} semana, count(*)::int n from canal_dispatch_order dc where dc.plant_id = ${plantId}::uuid and dc.deleted_at is null and dc.created_at >= ${desde} and dc.created_at < ${tFin} and dc.registration_date <> ${diaPlanta('dc.created_at')} group by 1`,
      p.$queryRaw<Fila[]>`select u.id, u.full_name nombre, u.role::text rol, sum(x.n)::int n, string_agg(distinct x.clase, ', ') clases from (
          select x.edited_by uid, 'peso canal' clase, count(*) n from canal_pieza_edicion x where x.edited_at >= ${desde} and x.edited_at < ${tFin} group by 1
          union all select x.edited_by, 'peso piel', count(*) from piel_edicion x where x.edited_at >= ${desde} and x.edited_at < ${tFin} group by 1
          union all select el.solicito_id, 'etiquetas eliminadas', count(*) from etiqueta_eliminacion el where el.plant_id = ${plantId}::uuid and el.created_at >= ${desde} and el.created_at < ${tFin} group by 1
          union all select b.user_id, b.accion, count(*) from orden_produccion_bitacora b where b.created_at >= ${desde} and b.created_at < ${tFin} and b.accion in ('reabierta', 'anulada') group by 1, 2
        ) x join app_user u on u.id = x.uid group by 1, 2, 3 order by 4 desc limit 12`,
      p.appUser.findMany({ select: { id: true, role: true } }),
      p.ordenBeneficio.count({ where: { plantId, deletedAt: null, canalCalienteCerradaAt: null, date: { lt: dia } } }),
      p.productionOrder.count({ where: { plantId, deletedAt: null, status: 'activo', processDate: { lt: dia }, etiquetas: { none: {} } } }).catch(() => 0),
      this.inventarioCanales.resumenInventarioCanales(plantId).catch(() => null),
    ]);
    const fantasmas = idsFantasma(usuarios);
    const semanas: string[] = [];
    for (let k = 5; k >= 0; k--) {
      const d = sumar(hoyD, -7 * k);
      const lunes = sumar(d, -((d.getUTCDay() + 6) % 7));
      if (!semanas.includes(ymd(lunes))) semanas.push(ymd(lunes));
    }
    const conteo = (filas: Fila[], filtro?: (r: Fila) => boolean, campo = 'n') => Object.fromEntries(semanas.map((s) => [s, filas.filter((r) => String(r.semana) === s && (!filtro || filtro(r))).reduce((a, r) => a + num(r[campo]), 0)]));
    const indicadores = [
      { clave: 'edCanal', titulo: 'Correcciones de peso en canal caliente', porSemana: conteo(edCanal), ruta: '/recibo-materia-prima/editar-canal-caliente' },
      { clave: 'edPiel', titulo: 'Correcciones de peso de pieles', porSemana: conteo(edPiel), ruta: '/recibo-materia-prima/editar-canal-caliente' },
      { clave: 'eliminadas', titulo: 'Etiquetas eliminadas', porSemana: conteo(elim), kgPorSemana: conteo(elim, undefined, 'kg'), ruta: '/embalaje/consultar-etiqueta' },
      { clave: 'reaperturas', titulo: 'Órdenes reabiertas (OP / OC / DC)', porSemana: conteo(bitacora, (r) => String(r.accion).startsWith('reabierta')), ruta: '/orden-produccion/editar' },
      { clave: 'anuladas', titulo: 'Órdenes anuladas (OP + DC)', porSemana: Object.fromEntries(semanas.map((s) => [s, num(conteo(anulOP)[s]) + num(conteo(anulDC)[s])])), ruta: '/despacho/editar' },
      { clave: 'desfasadas', titulo: 'DC con fecha de registro desfasada', porSemana: conteo(desfasadas), ruta: '/despacho/listar' },
    ].map((i) => {
      const vals = semanas.map((s) => num(i.porSemana[s]));
      const actual = vals[vals.length - 1];
      const previas = vals.slice(0, -1);
      const prom = previas.length ? previas.reduce((a, b) => a + b, 0) / previas.length : 0;
      return { ...i, actual, promedioPrevias: r1(prom), tendencia: actual > prom * 1.3 && actual >= 3 ? 'sube' : actual < prom * 0.7 ? 'baja' : 'igual' };
    });
    return {
      fecha,
      semanas,
      indicadores,
      ahora: { lotesSinCerrar, opsSinArrancar, canalesSinCava: invCan?.sinCava ?? 0, canalesAmbiguas: invCan?.ambiguas ?? 0, huerfanas: invCan?.huerfanas ?? 0 },
      quienes: quienes.filter((q) => !fantasmas.has(String(q.id))).map((q) => ({ nombre: String(q.nombre), rol: String(q.rol), n: num(q.n), clases: String(q.clases) })),
    };
  }

  /** Guarda la foto del día (alertas + kpis) para la historia; se llama desde el resumen de hoy. */
  async guardarSnapshot(plantId: string, fecha: string, alertas: { id: string; nivel: string; titulo: string }[], kpis: Record<string, unknown>) {
    const dia = plantDateOnly(fecha);
    await this.prisma.dashboardSnapshot.upsert({ where: { plantId_fecha: { plantId, fecha: dia } }, create: { plantId, fecha: dia, alertas: alertas as unknown as Prisma.InputJsonValue, kpis: kpis as Prisma.InputJsonValue }, update: { alertas: alertas as unknown as Prisma.InputJsonValue, kpis: kpis as Prisma.InputJsonValue } }).catch(() => undefined);
  }

  /** Bloque 6: historia de las alertas a partir de los snapshots (desde cuándo, días seguidos, recurrencia en 30 días, resueltas desde ayer). */
  async historiaAlertas(ctx: AuthContext, fechaParam?: string) {
    const fecha = this.fechaDe(fechaParam);
    const hoyD = new Date(`${fecha}T00:00:00Z`);
    const snaps = await this.prisma.dashboardSnapshot.findMany({ where: { plantId: ctx.plantId, fecha: { gte: plantDateOnly(ymd(sumar(hoyD, -30))), lte: plantDateOnly(fecha) } }, select: { fecha: true, alertas: true, kpis: true }, orderBy: { fecha: 'asc' } });
    const porDia = new Map(snaps.map((s) => [ymd(s.fecha), (s.alertas as { id: string; nivel: string; titulo: string }[]) ?? []]));
    const hoy = porDia.get(fecha) ?? [];
    const ayer = porDia.get(ymd(sumar(hoyD, -1))) ?? [];
    const ids = new Set(hoy.map((a) => a.id));
    const historia = hoy.map((a) => {
      let seguidos = 1;
      for (let k = 1; k <= 30; k++) {
        const d = porDia.get(ymd(sumar(hoyD, -k)));
        if (!d) break;
        if (!d.some((x) => x.id === a.id)) break;
        seguidos++;
      }
      const recurrencia = [...porDia.entries()].filter(([f, xs]) => f < fecha && xs.some((x) => x.id === a.id)).length;
      return { id: a.id, diasSeguidos: seguidos, desde: ymd(sumar(hoyD, -(seguidos - 1))), recurrencia30: recurrencia, nueva: seguidos === 1 && !ayer.some((x) => x.id === a.id) };
    });
    const resueltas = ayer.filter((a) => !ids.has(a.id)).map((a) => ({ id: a.id, nivel: a.nivel, titulo: a.titulo }));
    const recurrentes = new Map<string, { id: string; titulo: string; nivel: string; dias: number }>();
    for (const [f, xs] of porDia) if (f <= fecha) for (const x of xs) { const r = recurrentes.get(x.id) ?? { id: x.id, titulo: x.titulo, nivel: x.nivel, dias: 0 }; r.dias++; recurrentes.set(x.id, r); }
    return { fecha, diasConFoto: snaps.length, historia, resueltas, recurrentes: [...recurrentes.values()].filter((r) => r.dias >= 3 && !['todo-en-orden', 'sin-actividad'].includes(r.id)).sort((a, b) => b.dias - a.dias).slice(0, 8), kpisAyer: (snaps.find((s) => ymd(s.fecha) === ymd(sumar(hoyD, -1)))?.kpis as Record<string, unknown> | undefined) ?? null };
  }
}
