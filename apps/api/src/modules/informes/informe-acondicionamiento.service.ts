import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { idsFantasma, nombreVisible } from '../../common/fantasma';
import { bitacoraOP } from '../../common/op-bitacora';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import type { AvisoOP, EstadoRealOP } from './informe-desposte.service';

export const MODULO_INFORME_ACONDICIONAMIENTO = '/orden-produccion/informe-acondicionamiento';

/* 01.6 Informe acondicionamiento 2.0: órdenes de acondicionamiento (OC) con su orden de traslado
 * de M.P. (postas) a sala (OT). Misma forma que el Informe desposte 2.0 (`op` = OC, `od` = OT)
 * más lo propio del proceso: inyectado / porcionado con rangos distintos, KPI del proceso
 * (% de inyección o merma de porcionado), OT compartida entre OC, reproceso (canastillas que
 * vuelven a una OT), arrume de la OT y transformación entrada → salida por categoría. */

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const isoT = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const kgTxt = (n: number) => `${r1(n).toLocaleString('en-US')} kg`;

export type Proceso = 'porcionado' | 'inyectado';
/** El porcionado pierde masa (merma de corte); el inyectado la gana (salmuera). */
export const RANGOS_ACOND: Record<Proceso, { min: number; max: number; graveMin: number; graveMax: number }> = {
  porcionado: { min: 85, max: 100, graveMin: 60, graveMax: 105 },
  inyectado: { min: 100, max: 120, graveMin: 90, graveMax: 130 },
};
const RANGOS = { eliminadasPct: { aviso: 5, grave: 15 }, horasSinActividad: 2, horasAbierta: 24 };
const NOMBRE_PROCESO: Record<Proceso, string> = { porcionado: 'porcionado', inyectado: 'inyectado' };

interface FilaCruda {
  id: string;
  oc_number: number;
  process_date: Date;
  registration_date: Date;
  status: string;
  proceso: Proceso;
  created_at: Date;
  created_by: string;
  ot_number: number;
  ot_id: string;
  ot_status: string;
  cerrada_at: Date | null;
  ot_proceso: string;
  ot_closed_at: Date | null;
  cliente: string;
  cliente_id: string;
  piezas: number;
  kg_entrada: number;
  etiquetas: number;
  kg_etiquetado: number;
  productos: number;
  eliminadas: number;
  retomas: number;
  otro_dia: number;
  canast_abiertas: number;
  canast_cerradas: number;
  reprocesadas: number;
  despachadas: number;
  primera: Date | null;
  ultima: Date | null;
  estaciones: number;
  operarios: number;
  ot_compartida: number;
}

@Injectable()
export class InformeAcondicionamientoService {
  constructor(private readonly prisma: PrismaService) {}

  private async filas(plantId: string, where: { desde?: string; hasta?: string; cliente?: string | null; id?: string; take?: number }) {
    const desde = where.desde ? plantDateOnly(where.desde) : null;
    const hasta = where.hasta ? plantDateOnly(where.hasta) : null;
    return this.prisma.$queryRaw<FilaCruda[]>`
      select oc.id, oc.oc_number, oc.process_date, oc.registration_date, oc.status::text status, oc.proceso::text proceso, oc.created_at, oc.created_by, oc.cerrada_at,
             ot.ot_number, ot.id ot_id, ot.status::text ot_status, ot.proceso::text ot_proceso, ot.closed_at ot_closed_at, c.concepto cliente, c.id cliente_id,
             (select coalesce(sum(i.unds), 0) from transfer_order_item i where i.transfer_order_id = ot.id)::int piezas,
             (select coalesce(sum(i.neto_kg), 0) from transfer_order_item i where i.transfer_order_id = ot.id)::float kg_entrada,
             (select count(*) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::int etiquetas,
             (select coalesce(sum(e.neto_kg), 0) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::float kg_etiquetado,
             (select count(distinct e.product_id) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::int productos,
             (select count(*) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is not null)::int eliminadas,
             (select count(*) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null and e.retoma)::int retomas,
             (select count(*) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null and (e.created_at at time zone 'America/Bogota')::date not between oc.process_date - 1 and oc.process_date + 1)::int otro_dia,
             (select count(*) from acondicionamiento_canastilla k where k.conditioning_order_id = oc.id and k.cerrada_at is null and exists (select 1 from acondicionamiento_etiqueta e where e.canastilla_id = k.id and e.deleted_at is null))::int canast_abiertas,
             (select count(*) from acondicionamiento_canastilla k where k.conditioning_order_id = oc.id and k.cerrada_at is not null)::int canast_cerradas,
             (select count(*) from transfer_order_item ti join acondicionamiento_canastilla k on k.id = ti.acond_canastilla_id where k.conditioning_order_id = oc.id)::int reprocesadas,
             (select count(*) from dispatch_product_item di join acondicionamiento_canastilla k on k.id = di.acond_canastilla_id where k.conditioning_order_id = oc.id)::int despachadas,
             (select min(e.created_at) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null) primera,
             (select max(e.created_at) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null) ultima,
             (select count(distinct coalesce(e.estacion, '')) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::int estaciones,
             (select count(distinct e.created_by) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::int operarios,
             (select count(*) from conditioning_order o2 where o2.transfer_order_id = ot.id and o2.id <> oc.id and o2.deleted_at is null)::int ot_compartida
      from conditioning_order oc
      join transfer_order ot on ot.id = oc.transfer_order_id
      join cliente c on c.id = oc.cliente_id
      where oc.plant_id = ${plantId}::uuid and oc.deleted_at is null
        and (${where.id ?? null}::uuid is null or oc.id = ${where.id ?? null}::uuid)
        and (${desde}::date is null or oc.process_date >= ${desde}::date)
        and (${hasta}::date is null or oc.process_date <= ${hasta}::date)
        and (${where.cliente ?? null}::text is null or c.concepto = ${where.cliente ?? null})
      order by oc.process_date desc, oc.oc_number desc
      limit ${where.take ?? 2000}`;
  }

  private resumir(f: FilaCruda, hoy: string, ahora = Date.now()) {
    const kgEntrada = num(f.kg_entrada);
    const kgEtiquetado = num(f.kg_etiquetado);
    const rendimiento = kgEntrada > 0 && kgEtiquetado > 0 ? r2((kgEtiquetado / kgEntrada) * 100) : null;
    const cerrada = !!f.cerrada_at || f.status !== 'activo';
    const horasSinActividad = f.ultima ? (ahora - f.ultima.getTime()) / 3_600_000 : null;
    const estadoReal: EstadoRealOP = cerrada ? 'cerrada' : f.etiquetas === 0 ? 'programada' : horasSinActividad != null && horasSinActividad > RANGOS.horasSinActividad ? 'etiquetada' : 'en_proceso';
    const R = RANGOS_ACOND[f.proceso] ?? RANGOS_ACOND.porcionado;
    const avisos: AvisoOP[] = [];
    if (f.piezas === 0) avisos.push({ texto: `La OT${f.ot_number} no tiene empaques: no hay entrada contra qué medir.`, grave: true });
    if (f.ot_compartida) avisos.push({ texto: `La OT${f.ot_number} está asignada a ${f.ot_compartida + 1} órdenes de acondicionamiento: la entrada se cuenta repetida.`, grave: true });
    if (rendimiento != null) {
      if (rendimiento > R.graveMax) avisos.push({ texto: `Salieron ${rendimiento} % de los kg que entraron (${kgTxt(kgEtiquetado)} de ${kgTxt(kgEntrada)}): en ${NOMBRE_PROCESO[f.proceso]} no es posible; revisar la OT o etiquetas de otra orden.`, grave: true });
      else if (rendimiento > R.max) avisos.push({ texto: `Rendimiento ${rendimiento} % por encima de lo normal en ${NOMBRE_PROCESO[f.proceso]} (${R.min}–${R.max} %).`, grave: false });
      else if (rendimiento < R.graveMin) avisos.push({ texto: cerrada ? `Cerrada con solo ${rendimiento} % de la entrada etiquetado (${kgTxt(kgEntrada - kgEtiquetado)} sin salida).` : `Lleva ${rendimiento} % de la entrada: faltan ${kgTxt(kgEntrada - kgEtiquetado)} por etiquetar.`, grave: cerrada });
      else if (rendimiento < R.min) avisos.push({ texto: `Rendimiento ${rendimiento} % por debajo de lo normal en ${NOMBRE_PROCESO[f.proceso]} (${R.min}–${R.max} %).`, grave: false });
    }
    const totalImpresas = f.etiquetas + f.eliminadas;
    const pctElim = totalImpresas ? (f.eliminadas / totalImpresas) * 100 : 0;
    if (f.eliminadas && pctElim >= RANGOS.eliminadasPct.aviso) avisos.push({ texto: `${f.eliminadas} etiquetas eliminadas (${r1(pctElim)} % de las impresas).`, grave: pctElim >= RANGOS.eliminadasPct.grave });
    if (f.retomas) avisos.push({ texto: `${f.retomas} ${f.retomas === 1 ? 'etiqueta fue' : 'etiquetas fueron'} a retoma (bodega 17).`, grave: false });
    if (f.canast_abiertas) avisos.push({ texto: `${f.canast_abiertas} ${f.canast_abiertas === 1 ? 'canastilla con producto sin cerrar' : 'canastillas con producto sin cerrar'}.`, grave: cerrada });
    if (f.reprocesadas) avisos.push({ texto: `${f.reprocesadas} ${f.reprocesadas === 1 ? 'canastilla volvió' : 'canastillas volvieron'} a proceso por otra OT (reproceso).`, grave: false });
    if (f.otro_dia) avisos.push({ texto: `${f.otro_dia} etiquetas se imprimieron a más de un día de la fecha de proceso.`, grave: false });
    if (!cerrada && f.etiquetas > 0 && horasSinActividad != null && horasSinActividad > RANGOS.horasAbierta) avisos.push({ texto: `Abierta sin etiquetas nuevas hace ${horasSinActividad < 48 ? `${Math.round(horasSinActividad)} h` : `${Math.floor(horasSinActividad / 24)} días`}: falta cerrarla.`, grave: horasSinActividad > 72 });
    if (!cerrada && f.etiquetas === 0 && iso(f.process_date)! < hoy) avisos.push({ texto: 'Programada para un día que ya pasó y no se ha etiquetado nada.', grave: false });
    if (f.ot_status === 'activo' && f.etiquetas > 0) avisos.push({ texto: `La OT${f.ot_number} sigue abierta: la entrada puede cambiar.`, grave: false });
    if (f.ot_proceso && f.ot_proceso !== f.proceso) avisos.push({ texto: `La OC es ${NOMBRE_PROCESO[f.proceso]} pero su OT${f.ot_number} está en Traslado ${NOMBRE_PROCESO[f.ot_proceso as Proceso] ?? f.ot_proceso}: la estación recibe las postas por el módulo equivocado.`, grave: true });
    const duracionMin = f.primera && f.ultima ? Math.round((f.ultima.getTime() - f.primera.getTime()) / 60_000) : null;
    return {
      id: f.id,
      op: f.oc_number,
      od: f.ot_number,
      odId: f.ot_id,
      cliente: f.cliente,
      clienteId: f.cliente_id,
      proceso: f.proceso,
      fecha: iso(f.process_date)!,
      fechaRegistro: iso(f.registration_date)!,
      cerrada,
      cerradaAt: isoT(f.cerrada_at),
      estado: f.status,
      estadoReal,
      trasladoEstado: f.ot_status,
      trasladoAbierto: f.ot_status === 'activo',
      trasladoProceso: f.ot_proceso,
      conMovimientos: f.etiquetas + f.eliminadas + f.canast_cerradas + f.canast_abiertas + f.piezas > 0,
      canales: f.piezas,
      kgEntrada: r2(kgEntrada),
      etiquetas: f.etiquetas,
      productos: f.productos,
      kgEtiquetado: r2(kgEtiquetado),
      rendimiento,
      rangoRnd: R,
      // KPI del proceso (ganancia por inyección o merma de porcionado): solo cuando la salida ya es comparable.
      kpi: rendimiento == null || (!cerrada && rendimiento < R.min) || rendimiento > R.graveMax ? null : f.proceso === 'inyectado' ? { nombre: 'Inyección', valor: r2(rendimiento - 100) } : { nombre: 'Merma de porcionado', valor: r2(100 - rendimiento) },
      mermaKg: r2(kgEtiquetado - kgEntrada),
      eliminadas: f.eliminadas,
      retomas: f.retomas,
      sobrantes: 0,
      otCompartida: f.ot_compartida,
      canastillas: { cerradas: f.canast_cerradas, abiertas: f.canast_abiertas, trasladadas: f.reprocesadas, despachadas: f.despachadas },
      tiempos: { primera: isoT(f.primera), ultima: isoT(f.ultima), duracionMin, kgHora: duracionMin && duracionMin > 0 ? r1(kgEtiquetado / (duracionMin / 60)) : null, etiquetasHora: duracionMin && duracionMin > 0 ? r1(f.etiquetas / (duracionMin / 60)) : null },
      estaciones: f.estaciones,
      operarios: f.operarios,
      tiendas: 0,
      avisos,
    };
  }

  async lista(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_ACONDICIONAMIENTO);
    return this.listaInterna(ctx.plantId, desdeParam, hastaParam, cliente);
  }

  /** Misma lista sin exigir el módulo del informe (la usa 04.1 Listar). */
  async listaInterna(plantId: string, desdeParam?: string, hastaParam?: string, cliente?: string) {
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const hoy = plantToday();
    const desde = desdeParam ?? hoy;
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    const [filas, clientes] = await Promise.all([
      this.filas(plantId, { desde, hasta, cliente: filtroCliente }),
      this.prisma.$queryRaw<{ cliente: string }[]>`select distinct c.concepto cliente from conditioning_order oc join cliente c on c.id = oc.cliente_id where oc.plant_id = ${plantId}::uuid and oc.deleted_at is null order by 1`,
    ]);
    return { tipo: 'acondicionamiento' as const, desde, hasta, cliente: filtroCliente, clientes: clientes.map((c) => c.cliente), rangosProceso: RANGOS_ACOND, filas: filas.map((f) => this.resumir(f, hoy)) };
  }

  async porNumero(ctx: AuthContext, oc: number) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_ACONDICIONAMIENTO);
    const o = await this.prisma.conditioningOrder.findFirst({ where: { plantId: ctx.plantId, ocNumber: oc, deletedAt: null }, select: { id: true } });
    if (!o) throw new NotFoundException(`No existe la OC${oc}.`);
    return { id: o.id };
  }

  /** Informe de producción 2.0 de una OC. */
  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_ACONDICIONAMIENTO);
    return this.detalleInterno(ctx, id);
  }

  /** Mismo detalle sin exigir el módulo del informe (lo usa la ficha de 04.1 Listar). */
  async detalleInterno(ctx: AuthContext, id: string) {
    const hoy = plantToday();
    const [fila] = await this.filas(ctx.plantId, { id });
    if (!fila) throw new NotFoundException('La orden de acondicionamiento no existe.');
    const base = this.resumir(fila, hoy);
    const oc = await this.prisma.conditioningOrder.findFirstOrThrow({ where: { id }, select: { id: true, ocNumber: true, proceso: true, createdById: true, createdAt: true, cerradaAt: true, cerradaById: true, fechaSacrificio: true, cliente: { select: { concepto: true, nit: true } }, transferOrder: { select: { id: true, otNumber: true, processDate: true, createdAt: true, createdById: true, closedAt: true, closedById: true, status: true, proceso: true, arrumes: { select: { numero: true, pesoBrutoKg: true, taraCanastillaKg: true, taraEstibaKg: true, terminadoAt: true }, orderBy: { numero: 'asc' } } } } } });
    const otId = oc.transferOrder.id;
    const plantId = ctx.plantId;
    const [entrada, salida, fechas, personal, porHora, salidaTrazas, bodegas, eliminadas, inventarios, vecinos, historico, pluFaltantes, otrasOC, origenEntrada] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) nombre, p.categoria,
               coalesce(sum(i.unds), 0)::int piezas, coalesce(sum(i.neto_kg), 0)::float kg, coalesce(sum(i.neto_etiqueta_kg), 0)::float kg_etiqueta,
               count(*) filter (where i.acond_canastilla_id is not null or i.acond_etiqueta_id is not null)::int reproceso
        from transfer_order_item i join transfer_order ot on ot.id = i.transfer_order_id join product p on p.id = i.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = ot.cliente_id
        where i.transfer_order_id = ${otId}::uuid group by 1, 2, 3 order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) nombre, p.categoria, e.empaque, (cp.product_id is null) sin_plu,
               count(*)::int unds,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas,
               coalesce(sum(e.neto_kg), 0)::float kg,
               count(*) filter (where e.retoma)::int retomas,
               min(e.created_at) primera, max(e.created_at) ultima
        from acondicionamiento_etiqueta e join conditioning_order oc on oc.id = e.conditioning_order_id join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = oc.cliente_id
        left join acondicionamiento_canastilla c on c.id = e.canastilla_id
        where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is null
        group by 1, 2, 3, 4, 5 order by 1`,
      this.prisma.$queryRaw<{ fecha: Date }[]>`
        select distinct re.fecha_sacrificio fecha from transfer_order_item i left join rotulado_etiqueta re on re.id = i.etiqueta_id where i.transfer_order_id = ${otId}::uuid and re.fecha_sacrificio is not null
        union select distinct re.fecha_sacrificio from transfer_order_item i join rotulado_etiqueta re on re.canastilla_id = i.canastilla_id where i.transfer_order_id = ${otId}::uuid and i.canastilla_id is not null
        union select distinct p.fecha_sacrificio from transfer_order_item i join posta_receipt_item p on p.id = i.posta_item_id where i.transfer_order_id = ${otId}::uuid and p.fecha_sacrificio is not null
        union select distinct e.fecha_sacrificio from acondicionamiento_etiqueta e where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is null
        order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(e.estacion, '—') estacion, e.created_by, count(*)::int etiquetas, coalesce(sum(e.neto_kg), 0)::float kg,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas, count(distinct e.product_id)::int productos, min(e.created_at) primera, max(e.created_at) ultima
        from acondicionamiento_etiqueta e left join acondicionamiento_canastilla c on c.id = e.canastilla_id
        where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is null group by 1, 2 order by 1, 4 desc`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select date_trunc('hour', e.created_at at time zone 'America/Bogota') hora, count(*)::int etiquetas, coalesce(sum(e.neto_kg), 0)::float kg
        from acondicionamiento_etiqueta e where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is null group by 1 order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select 'ot' tipo, t.ot_number numero, t.process_date fecha, t.status::text estado, ('reproceso ' || t.proceso::text) destino, count(*)::int canastillas, coalesce(sum(ti.neto_kg), 0)::float kg, count(distinct ti.product_id)::int productos
        from transfer_order_item ti join acondicionamiento_canastilla k on k.id = ti.acond_canastilla_id join transfer_order t on t.id = ti.transfer_order_id
        where k.conditioning_order_id = ${oc.id}::uuid group by 1, 2, 3, 4, 5
        union all
        select 'dc', d.dc_number, d.process_date, d.status::text, coalesce(ti.nombre, cl.concepto), count(*)::int, coalesce(sum(di.neto_kg), 0)::float, count(distinct di.product_id)::int
        from dispatch_product_item di join acondicionamiento_canastilla k on k.id = di.acond_canastilla_id join canal_dispatch_order d on d.id = di.canal_dispatch_order_id
        join cliente cl on cl.id = d.cliente_id left join cliente_tienda ti on ti.id = d.tienda_id
        where k.conditioning_order_id = ${oc.id}::uuid group by 1, 2, 3, 4, 5
        order by 3, 2`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(b.code::text || ' · ' || b.nombre, 'SIN BODEGA') bodega, count(*)::int etiquetas, coalesce(sum(e.neto_kg), 0)::float kg,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas
        from acondicionamiento_etiqueta e left join bodega b on b.id = e.bodega_id left join acondicionamiento_canastilla c on c.id = e.canastilla_id
        where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is null group by 1 order by 2 desc`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select max(e.deleted_at) deleted_at, e.deleted_by, count(*)::int n, coalesce(sum(e.neto_kg), 0)::float kg
        from acondicionamiento_etiqueta e where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is not null
        group by (e.deleted_at at time zone 'America/Bogota')::date, e.deleted_by order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select io.oi_number, io.status::text estado, io.process_date fecha, io.created_at, io.created_by, io.closed_at, count(ii.id)::int canastillas
        from inventory_order io join inventory_order_item ii on ii.inventory_order_id = io.id join acondicionamiento_canastilla k on k.id = ii.acond_canastilla_id
        where k.conditioning_order_id = ${oc.id}::uuid and io.deleted_at is null group by 1, 2, 3, 4, 5, 6 order by 1`,
      this.prisma.conditioningOrder.findMany({ where: { plantId, deletedAt: null, ocNumber: { in: [oc.ocNumber - 1, oc.ocNumber + 1] } }, select: { id: true, ocNumber: true } }),
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        with ocs as (
          select oc.id, oc.transfer_order_id from conditioning_order oc
          where oc.plant_id = ${plantId}::uuid and oc.deleted_at is null and oc.cliente_id = ${fila.cliente_id}::uuid and oc.proceso = ${oc.proceso}::"ConditioningProceso" and oc.id <> ${oc.id}::uuid
            and oc.status <> 'activo' and exists (select 1 from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)
          order by oc.process_date desc, oc.oc_number desc limit 10),
        ent as (select o.id, (select coalesce(sum(i.neto_kg), 0) from transfer_order_item i where i.transfer_order_id = o.transfer_order_id) kg from ocs o),
        sal as (select e.conditioning_order_id id, coalesce(nullif(cp.plu, ''), p.codigo) codigo, sum(e.neto_kg) kg, count(*)::int unds
                from acondicionamiento_etiqueta e join conditioning_order oc on oc.id = e.conditioning_order_id join product p on p.id = e.product_id
                left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = oc.cliente_id
                where e.conditioning_order_id in (select id from ocs) and e.deleted_at is null group by 1, 2)
        select s.codigo, count(*)::int ops, avg(case when en.kg > 0 then s.kg / en.kg * 100 end)::float rnd, avg(s.kg)::float kg, avg(s.unds)::float unds
        from sal s join ent en on en.id = s.id group by 1
        union all
        select '__total__', count(*)::int, avg(case when en.kg > 0 then t.kg / en.kg * 100 end)::float, avg(t.kg)::float, null
        from (select id, sum(kg) kg from sal group by id) t join ent en on en.id = t.id`,
      this.prisma.$queryRaw<{ n: number }[]>`
        select count(distinct e.product_id)::int n from acondicionamiento_etiqueta e join conditioning_order oc on oc.id = e.conditioning_order_id
        where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is null and not exists (select 1 from cliente_producto cp where cp.product_id = e.product_id and cp.cliente_id = oc.cliente_id)`,
      this.prisma.conditioningOrder.findMany({ where: { transferOrderId: otId, deletedAt: null, id: { not: oc.id } }, select: { id: true, ocNumber: true, status: true, processDate: true } }),
      // De qué OP / OC viene la materia prima que entró por la OT.
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select 'OP' tipo, op.op_number numero, count(*)::int items, coalesce(sum(i.neto_kg), 0)::float kg
        from transfer_order_item i
        left join rotulado_canastilla k on k.id = i.canastilla_id left join rotulado_etiqueta e on e.id = i.etiqueta_id
        join production_order op on op.id = coalesce(k.production_order_id, e.production_order_id)
        where i.transfer_order_id = ${otId}::uuid group by 1, 2
        union all
        select 'OC', oc2.oc_number, count(*)::int, coalesce(sum(i.neto_kg), 0)::float
        from transfer_order_item i
        left join acondicionamiento_canastilla k on k.id = i.acond_canastilla_id left join acondicionamiento_etiqueta e on e.id = i.acond_etiqueta_id
        join conditioning_order oc2 on oc2.id = coalesce(k.conditioning_order_id, e.conditioning_order_id)
        where i.transfer_order_id = ${otId}::uuid group by 1, 2
        union all
        select 'RP', ro.receipt_number, count(*)::int, coalesce(sum(i.neto_kg), 0)::float
        from transfer_order_item i join posta_receipt_item p on p.id = i.posta_item_id join posta_receipt_order ro on ro.id = p.receipt_order_id
        where i.transfer_order_id = ${otId}::uuid group by 1, 2
        order by 1, 2`,
    ]);

    const propia = await bitacoraOP(this.prisma, 'acondicionamiento', oc.id);
    const idsUsuarios = new Set<string>([oc.createdById, oc.transferOrder.createdById]);
    if (oc.cerradaById) idsUsuarios.add(oc.cerradaById);
    propia.forEach((b) => idsUsuarios.add(b.userId));
    if (oc.transferOrder.closedById) idsUsuarios.add(oc.transferOrder.closedById);
    personal.forEach((p) => idsUsuarios.add(String(p.created_by)));
    eliminadas.forEach((e) => e.deleted_by && idsUsuarios.add(String(e.deleted_by)));
    inventarios.forEach((i) => idsUsuarios.add(String(i.created_by)));
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: [...idsUsuarios] } }, select: { id: true, fullName: true, role: true } });
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);

    const traslado = entrada.map((e) => ({ codigo: String(e.codigo), producto: String(e.nombre), categoria: e.categoria ? String(e.categoria) : null, piezas: num(e.piezas), kg: r2(num(e.kg)), kgCaliente: r2(num(e.kg_etiqueta)), conFrio: num(e.piezas), reproceso: num(e.reproceso) }));
    const kgEntrada = traslado.reduce((s, t) => s + t.kg, 0);
    const piezasEntrada = traslado.reduce((s, t) => s + t.piezas, 0);
    const hist = new Map(historico.map((h) => [String(h.codigo), { ops: num(h.ops), rnd: h.rnd == null ? null : r2(num(h.rnd)) }]));
    const produccion = salida.map((s) => {
      const kg = num(s.kg);
      const rnd = kgEntrada > 0 ? r2((kg / kgEntrada) * 100) : null;
      const h = hist.get(String(s.codigo));
      return { codigo: String(s.codigo), producto: String(s.nombre), categoria: s.categoria ? String(s.categoria) : null, empaque: String(s.empaque), sinPlu: !!s.sin_plu, canastillas: num(s.canastillas), unds: num(s.unds), kg: r2(kg), rnd, esperadas: null as number | null, diferencia: null as number | null, retomas: num(s.retomas), sobrantes: 0, primera: isoT(s.primera as Date), ultima: isoT(s.ultima as Date), historico: h ? { ops: h.ops, rnd: h.rnd, diferenciaRnd: h.rnd != null && rnd != null ? r2(rnd - h.rnd) : null } : null };
    });
    const kgSalida = produccion.reduce((s, p) => s + p.kg, 0);
    const porGrupo = (clave: (p: (typeof produccion)[number]) => string) => {
      const m = new Map<string, { nombre: string; productos: number; canastillas: number; unds: number; kg: number }>();
      for (const p of produccion) {
        const k = clave(p);
        const g = m.get(k) ?? { nombre: k, productos: 0, canastillas: 0, unds: 0, kg: 0 };
        g.productos++;
        g.canastillas += p.canastillas;
        g.unds += p.unds;
        g.kg += p.kg;
        m.set(k, g);
      }
      return [...m.values()].map((g) => ({ ...g, kg: r2(g.kg), rnd: kgEntrada > 0 ? r2((g.kg / kgEntrada) * 100) : null })).sort((a, b) => b.kg - a.kg);
    };
    // Transformación entrada → salida por categoría (un producto entra y sale como otro).
    const cats = new Map<string, { categoria: string; kgEntrada: number; kgSalida: number; productosEntrada: string[]; productosSalida: string[] }>();
    for (const t of traslado) {
      const k = t.categoria ?? 'SIN CATEGORÍA';
      const c = cats.get(k) ?? { categoria: k, kgEntrada: 0, kgSalida: 0, productosEntrada: [], productosSalida: [] };
      c.kgEntrada += t.kg;
      c.productosEntrada.push(t.producto);
      cats.set(k, c);
    }
    for (const p of produccion) {
      const k = p.categoria ?? 'SIN CATEGORÍA';
      const c = cats.get(k) ?? { categoria: k, kgEntrada: 0, kgSalida: 0, productosEntrada: [], productosSalida: [] };
      c.kgSalida += p.kg;
      c.productosSalida.push(p.producto);
      cats.set(k, c);
    }
    const transformacion = [...cats.values()].map((c) => ({ ...c, kgEntrada: r2(c.kgEntrada), kgSalida: r2(c.kgSalida), pct: c.kgEntrada > 0 ? r2((c.kgSalida / c.kgEntrada) * 100) : null })).sort((a, b) => b.kgEntrada + b.kgSalida - (a.kgEntrada + a.kgSalida));
    const histTotal = hist.get('__total__');

    const estaciones = new Map<string, { estacion: string; etiquetas: number; kg: number; canastillas: number; primera: Date; ultima: Date; operarios: { usuario: string; etiquetas: number; kg: number; canastillas: number; productos: number; primera: string; ultima: string }[] }>();
    for (const p of personal) {
      if (ocultos.has(String(p.created_by))) continue;
      const k = String(p.estacion);
      const e = estaciones.get(k) ?? { estacion: k, etiquetas: 0, kg: 0, canastillas: 0, primera: p.primera as Date, ultima: p.ultima as Date, operarios: [] };
      e.etiquetas += num(p.etiquetas);
      e.kg += num(p.kg);
      e.canastillas += num(p.canastillas);
      if ((p.primera as Date) < e.primera) e.primera = p.primera as Date;
      if ((p.ultima as Date) > e.ultima) e.ultima = p.ultima as Date;
      e.operarios.push({ usuario: nombre.get(String(p.created_by)) ?? '—', etiquetas: num(p.etiquetas), kg: r2(num(p.kg)), canastillas: num(p.canastillas), productos: num(p.productos), primera: (p.primera as Date).toISOString(), ultima: (p.ultima as Date).toISOString() });
      estaciones.set(k, e);
    }
    const kgVisible = [...estaciones.values()].reduce((s, e) => s + e.kg, 0) || 1;
    const personalSalida = [...estaciones.values()]
      .map((e) => {
        const min = Math.round((e.ultima.getTime() - e.primera.getTime()) / 60_000);
        return { estacion: e.estacion, etiquetas: e.etiquetas, kg: r2(e.kg), pct: r1((e.kg / kgVisible) * 100), canastillas: e.canastillas, primera: e.primera.toISOString(), ultima: e.ultima.toISOString(), duracionMin: min, kgHora: min > 0 ? r1(e.kg / (min / 60)) : null, operarios: e.operarios.sort((a, b) => b.kg - a.kg) };
      })
      .sort((a, b) => b.kg - a.kg);

    const bitacora: { fecha: string; usuario: string; accion: string; detalle: string }[] = [];
    const anotar = (fecha: Date | null | undefined, userId: string | null, accion: string, detalle: string) => {
      if (!fecha || (userId && ocultos.has(userId))) return;
      bitacora.push({ fecha: fecha.toISOString(), usuario: userId ? (nombre.get(userId) ?? '—') : '—', accion, detalle });
    };
    anotar(oc.transferOrder.createdAt, oc.transferOrder.createdById, 'traslado', `Orden de traslado OT${oc.transferOrder.otNumber} (${oc.transferOrder.proceso}) a sala: ${piezasEntrada} empaques · ${kgTxt(kgEntrada)}`);
    for (const a of oc.transferOrder.arrumes) anotar(a.terminadoAt, null, 'arrume', `Arrume ${a.numero}: bruto ${kgTxt(Number(a.pesoBrutoKg))} − canastillas ${kgTxt(Number(a.taraCanastillaKg))} − estiba ${kgTxt(Number(a.taraEstibaKg))}`);
    anotar(oc.transferOrder.closedAt, oc.transferOrder.closedById, 'traslado_cerrado', `OT${oc.transferOrder.otNumber} cerrada`);
    if (!propia.some((b) => b.accion === 'creada')) anotar(oc.createdAt, oc.createdById, 'creada', `OC${oc.ocNumber} (${oc.proceso}) registrada para ${fila.cliente}, proceso ${iso(fila.process_date)}`);
    for (const b of propia) anotar(b.createdAt, b.userId, b.accion, b.motivo ? `${b.detalle} · Motivo: ${b.motivo}` : b.detalle);
    if (fila.primera) anotar(fila.primera, null, 'etiquetado', 'Primera etiqueta impresa');
    for (const e of eliminadas) anotar(e.deleted_at as Date, e.deleted_by ? String(e.deleted_by) : null, 'eliminadas', `${num(e.n)} ${num(e.n) === 1 ? 'etiqueta eliminada' : 'etiquetas eliminadas'} (${kgTxt(num(e.kg))})`);
    for (const i of inventarios) anotar(i.created_at as Date, String(i.created_by), 'inventario', `Orden de inventario OI${num(i.oi_number)} (${num(i.canastillas)} canastillas)${i.closed_at ? ' · cerrada' : ''}`);
    for (const s of salidaTrazas) anotar(s.fecha as Date, null, String(s.tipo) === 'ot' ? 'traslado_proceso' : 'despacho', `${String(s.tipo) === 'ot' ? `Reproceso por OT${num(s.numero)}` : `Despacho DC${num(s.numero)}${s.destino ? ` → ${String(s.destino)}` : ''}`}: ${num(s.canastillas)} canastillas · ${kgTxt(num(s.kg))}`);
    if (fila.ultima) anotar(fila.ultima, null, 'etiquetado', 'Última etiqueta impresa');
    // Cierre: si lo hizo Editar ya hay fila propia 'cerrada'; si lo hizo la estación, se sintetiza.
    if (!propia.some((b) => b.accion === 'cerrada')) anotar(oc.cerradaAt, oc.cerradaById, 'cerrada', 'Orden cerrada');
    bitacora.sort((a, b) => b.fecha.localeCompare(a.fecha));

    const avisos = [...base.avisos];
    if (num(pluFaltantes[0]?.n)) avisos.push({ texto: `${num(pluFaltantes[0].n)} productos no tienen PLU del cliente (salen con el código general).`, grave: false });
    if (histTotal?.rnd != null && base.rendimiento != null && Math.abs(base.rendimiento - histTotal.rnd) > 5 && base.estadoReal === 'cerrada') avisos.push({ texto: `Rendimiento ${base.rendimiento} % vs ${histTotal.rnd} % promedio de las últimas ${histTotal.ops} OC ${NOMBRE_PROCESO[oc.proceso as Proceso]}s del cliente.`, grave: false });
    const reprocesoEntrada = traslado.reduce((s, t) => s + t.reproceso, 0);
    if (reprocesoEntrada) avisos.push({ texto: `${reprocesoEntrada} empaques de la entrada vienen de otra orden de acondicionamiento (reproceso).`, grave: false });

    const arrumes = oc.transferOrder.arrumes.map((a) => ({ numero: a.numero, brutoKg: Number(a.pesoBrutoKg), taraCanastillasKg: Number(a.taraCanastillaKg), taraEstibaKg: Number(a.taraEstibaKg), netoKg: r2(Number(a.pesoBrutoKg) - Number(a.taraCanastillaKg) - Number(a.taraEstibaKg)), terminadoAt: isoT(a.terminadoAt) }));
    return {
      ...base,
      tipo: 'acondicionamiento' as const,
      clienteNit: oc.cliente.nit,
      productoTerminado: oc.proceso === 'inyectado' ? 'POSTAS DE RES INYECTADAS' : 'POSTAS DE RES PORCIONADAS',
      fechasSacrificio: oc.fechaSacrificio ? [iso(oc.fechaSacrificio)!] : fechas.map((f) => iso(f.fecha)!),
      fechaIngreso: base.fecha,
      creadaPor: nombre.get(oc.createdById) ?? '—',
      cerradaPor: oc.cerradaById ? (nombre.get(oc.cerradaById) ?? '—') : null,
      anterior: vecinos.find((v) => v.ocNumber === oc.ocNumber - 1) ? { id: vecinos.find((v) => v.ocNumber === oc.ocNumber - 1)!.id, opNumber: oc.ocNumber - 1 } : null,
      siguiente: vecinos.find((v) => v.ocNumber === oc.ocNumber + 1) ? { id: vecinos.find((v) => v.ocNumber === oc.ocNumber + 1)!.id, opNumber: oc.ocNumber + 1 } : null,
      traslado,
      totalesTraslado: { piezas: piezasEntrada, kg: r2(kgEntrada), conFrio: piezasEntrada },
      ot: { estado: oc.transferOrder.status, cerradaAt: isoT(oc.transferOrder.closedAt), proceso: oc.transferOrder.proceso, arrumes, otrasOC: otrasOC.map((o) => ({ id: o.id, oc: o.ocNumber, estado: o.status, fecha: iso(o.processDate)! })), origen: origenEntrada.map((o) => ({ tipo: String(o.tipo), numero: num(o.numero), items: num(o.items), kg: r2(num(o.kg)) })) },
      produccion,
      porCategoria: porGrupo((p) => p.categoria ?? 'SIN CATEGORÍA'),
      porEmpaque: porGrupo((p) => p.empaque),
      transformacion,
      totales: { canastillas: fila.canast_cerradas, unds: produccion.reduce((s, p) => s + p.unds, 0), kg: r2(kgSalida), mermaKg: r2(kgSalida - kgEntrada), mermaPct: kgEntrada > 0 ? r2(((kgSalida - kgEntrada) / kgEntrada) * 100) : null, esperadas: null },
      comparativo: histTotal ? { ops: histTotal.ops, rnd: histTotal.rnd, kgPromedio: 0 } : null,
      personal: personalSalida,
      porHora: porHora.map((h) => ({ hora: (h.hora as Date).toISOString(), etiquetas: num(h.etiquetas), kg: r2(num(h.kg)) })),
      salida: {
        documentos: salidaTrazas.map((s) => ({ tipo: String(s.tipo) as 'ot' | 'dc', numero: num(s.numero), fecha: iso(s.fecha as Date)!, estado: String(s.estado), destino: s.destino ? String(s.destino) : null, canastillas: num(s.canastillas), kg: r2(num(s.kg)), productos: num(s.productos) })),
        bodegas: bodegas.map((b) => ({ bodega: String(b.bodega), etiquetas: num(b.etiquetas), kg: r2(num(b.kg)), canastillas: num(b.canastillas) })),
        enInventario: Math.max(0, fila.canast_cerradas - fila.reprocesadas - fila.despachadas),
        inventarios: inventarios.map((i) => ({ oi: num(i.oi_number), estado: String(i.estado), fecha: iso(i.fecha as Date), canastillas: num(i.canastillas), cerrada: !!i.closed_at })),
      },
      tiendasPreparacion: [],
      bitacora,
      avisos,
    };
  }

  /** Consolidado del periodo: por proceso, cliente y producto, con el periodo anterior de igual duración. */
  async consolidado(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_ACONDICIONAMIENTO);
    if (!esFecha(desdeParam) || !esFecha(hastaParam)) throw new BadRequestException('Indica desde y hasta (AAAA-MM-DD).');
    if (desdeParam > hastaParam) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    const dias = Math.round((Date.parse(hastaParam) - Date.parse(desdeParam)) / 86_400_000) + 1;
    const antHasta = new Date(Date.parse(desdeParam) - 86_400_000).toISOString().slice(0, 10);
    const antDesde = new Date(Date.parse(antHasta) - (dias - 1) * 86_400_000).toISOString().slice(0, 10);
    const hoy = plantToday();
    const consulta = (desde: string, hasta: string) =>
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select c.concepto cliente, oc.proceso::text proceso, coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) producto, p.categoria,
               count(distinct oc.id)::int ops, count(*)::int unds, coalesce(sum(e.neto_kg), 0)::float kg,
               count(distinct case when k.cerrada_at is not null then e.canastilla_id end)::int canastillas
        from acondicionamiento_etiqueta e
        join conditioning_order oc on oc.id = e.conditioning_order_id
        join cliente c on c.id = oc.cliente_id
        join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = oc.cliente_id
        left join acondicionamiento_canastilla k on k.id = e.canastilla_id
        where oc.plant_id = ${ctx.plantId}::uuid and oc.deleted_at is null and e.deleted_at is null
          and oc.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
        group by 1, 2, 3, 4, 5 order by 1, 2, 8 desc`;
    const [actual, anterior, filas, filasAnt] = await Promise.all([consulta(desdeParam, hastaParam), consulta(antDesde, antHasta), this.filas(ctx.plantId, { desde: desdeParam, hasta: hastaParam, cliente: filtroCliente }), this.filas(ctx.plantId, { desde: antDesde, hasta: antHasta, cliente: filtroCliente })]);
    const ops = filas.map((f) => this.resumir(f, hoy));
    type Grupo = { cliente: string; proceso: string; ops: number; canales: number; kgEntrada: number; kgSalida: number; etiquetas: number; canastillas: number; eliminadas: number; retomas: number; avisos: number; graves: number; minutos: number };
    const grupos = new Map<string, Grupo>();
    for (const o of ops) {
      const k = `${o.cliente}|${o.proceso}`;
      const c = grupos.get(k) ?? { cliente: o.cliente, proceso: o.proceso, ops: 0, canales: 0, kgEntrada: 0, kgSalida: 0, etiquetas: 0, canastillas: 0, eliminadas: 0, retomas: 0, avisos: 0, graves: 0, minutos: 0 };
      c.ops++;
      c.canales += o.canales;
      c.kgEntrada += o.kgEntrada;
      c.kgSalida += o.kgEtiquetado;
      c.etiquetas += o.etiquetas;
      c.canastillas += o.canastillas.cerradas;
      c.eliminadas += o.eliminadas;
      c.retomas += o.retomas;
      c.avisos += o.avisos.length;
      c.graves += o.avisos.filter((a) => a.grave).length;
      c.minutos += o.tiempos.duracionMin ?? 0;
      grupos.set(k, c);
    }
    const kgEntradaGrupo = (cl: string, pr: string) => grupos.get(`${cl}|${pr}`)?.kgEntrada ?? 0;
    const antPorProducto = new Map(anterior.map((a) => [`${a.cliente}|${a.proceso}|${a.codigo}`, { kg: num(a.kg) }]));
    const productos = actual.map((a) => {
      const kg = num(a.kg);
      const ant = antPorProducto.get(`${a.cliente}|${a.proceso}|${a.codigo}`);
      const kgEnt = kgEntradaGrupo(String(a.cliente), String(a.proceso));
      return { cliente: String(a.cliente), proceso: String(a.proceso), codigo: String(a.codigo), producto: String(a.producto), categoria: a.categoria ? String(a.categoria) : null, ops: num(a.ops), unds: num(a.unds), canastillas: num(a.canastillas), kg: r2(kg), rnd: kgEnt > 0 ? r2((kg / kgEnt) * 100) : null, anteriorKg: ant ? r2(ant.kg) : null, variacionPct: ant && ant.kg > 0 ? r1(((kg - ant.kg) / ant.kg) * 100) : null };
    });
    const total = (xs: ReturnType<typeof this.resumir>[]) => ({ ops: xs.length, canales: xs.reduce((s, o) => s + o.canales, 0), kgEntrada: r2(xs.reduce((s, o) => s + o.kgEntrada, 0)), kgSalida: r2(xs.reduce((s, o) => s + o.kgEtiquetado, 0)), etiquetas: xs.reduce((s, o) => s + o.etiquetas, 0), canastillas: xs.reduce((s, o) => s + o.canastillas.cerradas, 0), eliminadas: xs.reduce((s, o) => s + o.eliminadas, 0), retomas: xs.reduce((s, o) => s + o.retomas, 0) });
    const rnd = (x: { kgEntrada: number; kgSalida: number }) => (x.kgEntrada > 0 ? r2((x.kgSalida / x.kgEntrada) * 100) : null);
    const t = total(ops);
    const ta = total(filasAnt.map((f) => this.resumir(f, hoy)));
    const porProceso = (['porcionado', 'inyectado'] as Proceso[]).map((pr) => {
      const xs = ops.filter((o) => o.proceso === pr);
      const xa = filasAnt.map((f) => this.resumir(f, hoy)).filter((o) => o.proceso === pr);
      const tt = total(xs);
      const tta = total(xa);
      return { proceso: pr, ...tt, rendimiento: rnd(tt), anterior: { ...tta, rendimiento: rnd(tta) }, kgHora: (() => { const m = xs.reduce((s, o) => s + (o.tiempos.duracionMin ?? 0), 0); return m > 0 ? r1(tt.kgSalida / (m / 60)) : null; })() };
    });
    return {
      desde: desdeParam,
      hasta: hastaParam,
      cliente: filtroCliente,
      anterior: { desde: antDesde, hasta: antHasta, ...ta, rendimiento: rnd(ta) },
      totales: { ...t, rendimiento: rnd(t), kgHora: (() => { const min = ops.reduce((s, o) => s + (o.tiempos.duracionMin ?? 0), 0); return min > 0 ? r1(t.kgSalida / (min / 60)) : null; })() },
      porProceso,
      clientes: [...grupos.values()].map((c) => ({ ...c, kgEntrada: r2(c.kgEntrada), kgSalida: r2(c.kgSalida), rendimiento: rnd(c), kgHora: c.minutos > 0 ? r1(c.kgSalida / (c.minutos / 60)) : null })).sort((a, b) => b.kgSalida - a.kgSalida),
      productos,
      ops: ops.map((o) => ({ id: o.id, op: o.op, od: o.od, cliente: o.cliente, proceso: o.proceso, fecha: o.fecha, estadoReal: o.estadoReal, canales: o.canales, kgEntrada: o.kgEntrada, kgEtiquetado: o.kgEtiquetado, rendimiento: o.rendimiento, etiquetas: o.etiquetas, avisos: o.avisos.length, graves: o.avisos.filter((a) => a.grave).length, duracionMin: o.tiempos.duracionMin, kgHora: o.tiempos.kgHora })),
    };
  }

  /**
   * Detalle de embalaje de una OC (sin preparación de tiendas): como en desposte, **una fila por
   * canastilla** (la madre de sus paquetes al vacío, con su código, los paquetes como piezas y el kg
   * consolidado); los paquetes a granel (sin canastilla) van uno por fila con su propia etiqueta.
   */
  async embalaje(ctx: AuthContext, id: string) {
    const detalle = await this.detalle(ctx, id);
    const filas = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      with et as (
        select e.*, coalesce(nullif(cp.plu, ''), p.codigo) producto_codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) producto,
               u.document_id operario_documento, u.full_name operario, u.role operario_rol, t.codigo tienda_codigo, t.nombre tienda
        from acondicionamiento_etiqueta e
        join conditioning_order oc on oc.id = e.conditioning_order_id
        join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = oc.cliente_id
        join app_user u on u.id = e.created_by
        join cliente_tienda t on t.id = e.tienda_id
        where e.conditioning_order_id = ${detalle.id}::uuid and e.deleted_at is null
      )
      select c.id::text id, c.codigo, c.numero pieza, et.producto_codigo, et.producto,
             (array_agg(et.empaque order by et.created_at))[1] empaque,
             count(*)::int unds, sum(et.neto_kg)::float neto_kg,
             coalesce(c.bruto_kg, sum(et.bruto_kg))::float bruto_kg, coalesce(c.tara_kg, 0)::float tara_kg,
             coalesce(c.cerrada_at, max(et.created_at)) fecha, c.estacion,
             coalesce(uc.document_id, (array_agg(et.operario_documento order by et.created_at))[1]) operario_documento,
             coalesce(uc.full_name, (array_agg(et.operario order by et.created_at))[1]) operario,
             coalesce(uc.role::text, (array_agg(et.operario_rol::text order by et.created_at))[1]) operario_rol,
             et.tienda_codigo, et.tienda, c.numero canastilla, c.codigo canastilla_codigo, c.cerrada_at canastilla_cerrada
      from et
      join acondicionamiento_canastilla c on c.id = et.canastilla_id
      left join app_user uc on uc.id = c.cerrada_by
      group by c.id, c.codigo, c.numero, c.bruto_kg, c.tara_kg, c.cerrada_at, c.estacion, uc.document_id, uc.full_name, uc.role,
               et.producto_codigo, et.producto, et.tienda_codigo, et.tienda
      union all
      select et.id::text, et.codigo, et.pieza, et.producto_codigo, et.producto, et.empaque,
             1, et.neto_kg::float, et.bruto_kg::float, et.tara_kg::float, et.created_at, et.estacion,
             et.operario_documento, et.operario, et.operario_rol::text,
             et.tienda_codigo, et.tienda, null, null, null
      from et
      where et.canastilla_id is null
      order by fecha, codigo`;
    const etiquetas = filas.map((f) => ({
      id: String(f.id),
      codigo: f.codigo ? String(f.codigo) : null,
      pieza: num(f.pieza),
      productoCodigo: String(f.producto_codigo),
      producto: String(f.producto),
      empaque: String(f.empaque),
      unds: num(f.unds),
      kg: num(f.neto_kg),
      brutoKg: num(f.bruto_kg),
      taraKg: num(f.tara_kg),
      fecha: (f.fecha as Date).toISOString(),
      estacion: f.estacion ? String(f.estacion) : null,
      sobrante: false,
      operarioDocumento: f.operario_documento ? String(f.operario_documento) : null,
      operario: nombreVisible({ fullName: String(f.operario), role: f.operario_rol ? String(f.operario_rol) : null }),
      tiendaCodigo: String(f.tienda_codigo),
      tienda: String(f.tienda),
      canastilla: f.canastilla == null ? null : num(f.canastilla),
      canastillaCodigo: f.canastilla_codigo ? String(f.canastilla_codigo) : null,
      canastillaCerrada: !!f.canastilla_cerrada,
    })).sort((a, b) => a.producto.localeCompare(b.producto, 'es', { sensitivity: 'base', numeric: true }));
    const porProducto = new Map<string, { codigo: string; producto: string; unds: number; kg: number }>();
    for (const e of etiquetas) {
      const p = porProducto.get(e.productoCodigo) ?? { codigo: e.productoCodigo, producto: e.producto, unds: 0, kg: 0 };
      p.unds += e.unds;
      p.kg += e.kg;
      porProducto.set(e.productoCodigo, p);
    }
    const unds = etiquetas.reduce((s, e) => s + e.unds, 0);
    const kg = etiquetas.reduce((s, e) => s + e.kg, 0);
    const kgEntrada = detalle.totalesTraslado.kg;
    return {
      ...detalle,
      etiquetas,
      porProducto: [...porProducto.values()].sort((a, b) => a.codigo.localeCompare(b.codigo)),
      tiendas: [] as { codigo: string; nombre: string; ciudad: string | null; canales: number }[],
      totalesEtiquetas: { etiquetas: etiquetas.length, unds, kg, mermaKg: kg - kgEntrada, mermaPct: kgEntrada > 0 ? ((kg - kgEntrada) / kgEntrada) * 100 : null },
    };
  }
}
