import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { generarAlertas } from './alertas';
import { EtiquetasService } from '../embalaje/etiquetas.service';
import { InformesCanalesService } from '../despacho/informes-canales.service';
import { InformesProductosService } from '../despacho/informes-productos.service';
import { OrdenesDespachoService } from '../despacho/ordenes-despacho.service';
import { GeneralProductosService } from '../inventario/general-productos.service';
import { GeneralCanalesService } from '../inventario/general-canales.service';
import { DashboardAnalisisService } from './dashboard-analisis.service';

const num = (d: unknown) => (d == null ? 0 : Number(d));
const ymd = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
/** Minuto del día de un bloque "HH:MM", para ordenar los bloques de la jornada. */
const minutoPlanta = (bloque: string) => Number(bloque.slice(0, 2)) * 60 + Number(bloque.slice(3, 5));
const ordenarBloques = <T extends { bloque: string }>(bloques: T[]) => [...bloques].sort((a, b) => minutoPlanta(a.bloque) - minutoPlanta(b.bloque));

/** Ventana de la jornada: el día de calendario en Bogotá, de 00:00 a 24:00. */
function ventanaJornada(fecha: string) {
  // Bogotá es UTC-5 sin horario de verano: 00:00 local = 05:00 UTC.
  const inicio = new Date(`${fecha}T05:00:00.000Z`);
  const fin = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
  return { inicio, fin };
}

function diasAbierta(desde: Date, fecha: Date) {
  return Math.max(0, Math.round((fecha.getTime() - desde.getTime()) / 86_400_000));
}

/** Día de calendario (Bogotá) de un timestamptz, en SQL. */
const diaPlanta = (col: string) => Prisma.raw(`((${col}) at time zone 'America/Bogota')::date`);

type Fila = Record<string, unknown>;

export interface PuntoDiario {
  dia: string;
  animalesPie: number;
  kgPie: number;
  sacrificados: number;
  piezas: number;
  kgCanal: number;
  etiquetas: number;
  kgEtiquetado: number;
  despachos: number;
  despachosCerrados: number;
}

/**
 * Resumen para el tablero del administrativo: la jornada elegida (día de calendario en Bogotá),
 * su comparación con los últimos 30 días, la tendencia anual del beneficio, el inventario de
 * canales en cavas, la productividad del desposte y los despachos por cliente.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly etiquetas: EtiquetasService,
    private readonly canales: InformesCanalesService,
    private readonly productos: InformesProductosService,
    private readonly ordenesDespacho: OrdenesDespachoService,
    private readonly inventarioProductos: GeneralProductosService,
    private readonly inventarioCanales: GeneralCanalesService,
    private readonly analisis: DashboardAnalisisService,
  ) {}

  async resumen(ctx: AuthContext, fechaParam?: string) {
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(fechaParam ?? '') ? fechaParam! : plantToday();
    const dia = plantDateOnly(fecha);
    const { inicio, fin } = ventanaJornada(fecha);
    const plantId = ctx.plantId;
    const enJornada = { gte: inicio, lt: fin };
    // Ventana de contexto: 30 días de planta hasta la jornada elegida (inclusive).
    const inicio30 = new Date(inicio.getTime() - 29 * 86_400_000);
    const dia30 = new Date(dia.getTime() - 29 * 86_400_000);
    const inicio7 = new Date(inicio.getTime() - 6 * 86_400_000);
    const p = this.prisma;

    const [
      guias,
      guiasAbiertas,
      pesoEnPie,
      ordenesBeneficio,
      obActivas,
      sacrificados,
      pieles,
      piezas,
      obCanalAbierta,
      ops,
      opsActivas,
      etiquetas,
      etiquetasEliminadas,
      canastillasCerradas,
      ocs,
      etiquetasAcond,
      dcsPorTipo,
      dcsCerradasPorTipo,
      ots,
      otsActivas,
      arrumesTerminados,
      opsAtrasadas,
      otsAtrasadas,
      dcsAtrasadas,
      estaciones,
      diarioPie,
      diarioSacrificio,
      diarioCanal,
      diarioEtiquetas,
      diarioDespachos,
      mensual,
      rendClientes,
      pesoPieTipo,
      pesoCanalTipo,
      cavas,
      estacionesJornada,
      estaciones7,
      porHora,
      topProductos,
      opsRecientes,
      despachosClientes,
      calidad30,
      lineaBloques,
      lineaLotes,
      lineaCiclo,
      lineaPausas,
      lineaSerie,
      despBloques,
      despSerie,
      despCategorias,
      despPausas,
      despEntrada,
      despRend30,
      logBloques,
      logOrdenes,
      logSerie,
      logTiempos,
    ] = await Promise.all([
      p.pesoCamion.aggregate({ where: { plantId, date: dia, deletedAt: null }, _count: true, _sum: { netoKg: true } }),
      p.pesoCamion.count({ where: { plantId, date: dia, deletedAt: null, status: 'abierta' } }),
      p.pesoEnPie.aggregate({ where: { plantId, date: dia, deletedAt: null }, _count: true, _sum: { animalCount: true, pesoTotalKg: true } }),
      p.ordenBeneficio.aggregate({ where: { plantId, date: dia, deletedAt: null }, _count: true, _sum: { animalCount: true } }),
      p.ordenBeneficio.count({ where: { plantId, date: dia, deletedAt: null, status: 'activo' } }),
      p.ordenBeneficioEvento.count({ where: { ordenBeneficio: { plantId, deletedAt: null }, stunnedAt: enJornada } }),
      p.ordenBeneficioEvento.aggregate({ where: { ordenBeneficio: { plantId, deletedAt: null }, pieladoAt: enJornada }, _count: true, _sum: { pesoPielKg: true } }),
      p.canalPieza.aggregate({ where: { evento: { ordenBeneficio: { plantId, deletedAt: null } }, weighedAt: enJornada }, _count: true, _sum: { pesoKg: true } }),
      p.ordenBeneficio.count({ where: { plantId, date: dia, deletedAt: null, canalCalienteCerradaAt: null } }),
      p.productionOrder.count({ where: { plantId, processDate: dia, deletedAt: null } }),
      p.productionOrder.count({ where: { plantId, processDate: dia, deletedAt: null, status: 'activo' } }),
      p.rotuladoEtiqueta.aggregate({ where: { plantId, createdAt: enJornada, deletedAt: null }, _count: true, _sum: { netoKg: true } }),
      p.rotuladoEtiqueta.count({ where: { plantId, createdAt: enJornada, deletedAt: { not: null } } }),
      p.rotuladoCanastilla.count({ where: { plantId, cerradaAt: enJornada } }),
      p.conditioningOrder.count({ where: { plantId, processDate: dia, deletedAt: null } }),
      p.acondicionamientoEtiqueta.aggregate({ where: { plantId, createdAt: enJornada, deletedAt: null }, _count: true, _sum: { netoKg: true } }),
      p.canalDispatchOrder.groupBy({ by: ['tipo'], where: { plantId, processDate: dia, deletedAt: null }, _count: { _all: true } }),
      p.canalDispatchOrder.groupBy({ by: ['tipo'], where: { plantId, processDate: dia, deletedAt: null, cerradaAt: { not: null } }, _count: { _all: true } }),
      p.transferOrder.count({ where: { plantId, processDate: dia, deletedAt: null } }),
      p.transferOrder.count({ where: { plantId, processDate: dia, deletedAt: null, status: 'activo' } }),
      p.arrume.count({ where: { plantId, terminadoAt: enJornada } }),
      p.productionOrder.findMany({
        where: { plantId, deletedAt: null, status: 'activo', processDate: { lt: dia } },
        select: { opNumber: true, processDate: true, cliente: { select: { concepto: true } } },
        orderBy: { processDate: 'asc' },
        take: 10,
      }),
      p.transferOrder.findMany({
        where: { plantId, deletedAt: null, status: 'activo', processDate: { lt: dia } },
        select: { otNumber: true, processDate: true, cliente: { select: { concepto: true } } },
        orderBy: { processDate: 'asc' },
        take: 10,
      }),
      p.canalDispatchOrder.findMany({
        where: { plantId, deletedAt: null, status: 'activo', cerradaAt: null, processDate: { lt: dia } },
        select: { dcNumber: true, tipo: true, processDate: true, cliente: { select: { concepto: true } } },
        orderBy: { processDate: 'asc' },
        take: 10,
      }),
      p.estacion.findMany({ where: { plantId }, select: { numero: true, equipo: true, ultimoReporte: true }, orderBy: { numero: 'asc' } }),

      // --- Series diarias (30 días de planta) ---
      p.$queryRaw<Fila[]>`
        select date as dia, coalesce(sum(animal_count),0)::int animales, coalesce(sum(peso_total_kg),0)::float kg
        from peso_en_pie where plant_id = ${plantId}::uuid and deleted_at is null and date between ${dia30} and ${dia}
        group by 1 order by 1`,
      p.$queryRaw<Fila[]>`
        select ${diaPlanta('ev.stunned_at')} as dia, count(*)::int animales
        from orden_beneficio_evento ev join orden_beneficio ob on ob.id = ev.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and ev.stunned_at >= ${inicio30} and ev.stunned_at < ${fin}
        group by 1 order by 1`,
      p.$queryRaw<Fila[]>`
        select ${diaPlanta('cp.weighed_at')} as dia, count(*)::int piezas, coalesce(sum(cp.peso_kg),0)::float kg
        from canal_pieza cp join orden_beneficio_evento ev on ev.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = ev.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and cp.weighed_at >= ${inicio30} and cp.weighed_at < ${fin}
        group by 1 order by 1`,
      p.$queryRaw<Fila[]>`
        select ${diaPlanta('created_at')} as dia, count(*)::int etiquetas, coalesce(sum(neto_kg),0)::float kg
        from rotulado_etiqueta where plant_id = ${plantId}::uuid and deleted_at is null and created_at >= ${inicio30} and created_at < ${fin}
        group by 1 order by 1`,
      p.$queryRaw<Fila[]>`
        select process_date as dia, count(*)::int ordenes, count(cerrada_at)::int cerradas
        from canal_dispatch_order where plant_id = ${plantId}::uuid and deleted_at is null and process_date between ${dia30} and ${dia}
        group by 1 order by 1`,

      // --- Tendencia mensual del beneficio (histórico, 12 meses hasta la jornada) ---
      p.$queryRaw<Fila[]>`
        select to_char(fecha, 'YYYY-MM') mes, count(*)::int lotes,
               coalesce(sum(novillo + novilla + vaca + toro + bufalo),0)::int animales,
               coalesce(sum(peso_pie_kg),0)::float kg_pie, coalesce(sum(peso_caliente_kg),0)::float kg_caliente
        from historico_beneficio
        where plant_id = ${plantId}::uuid and deleted_at is null
          and fecha >= (date_trunc('month', ${dia}::date) - interval '11 month')::date and fecha <= ${dia}
        group by 1 order by 1`,
      // Rendimiento por cliente en los últimos 30 días (quién trae mejor ganado).
      p.$queryRaw<Fila[]>`
        select cliente, count(*)::int lotes, coalesce(sum(novillo + novilla + vaca + toro + bufalo),0)::int animales,
               coalesce(sum(peso_pie_kg),0)::float kg_pie, coalesce(sum(peso_caliente_kg),0)::float kg_caliente
        from historico_beneficio
        where plant_id = ${plantId}::uuid and deleted_at is null and fecha between ${dia30} and ${dia} and peso_pie_kg > 0
        group by 1 order by 3 desc limit 8`,
      p.$queryRaw<Fila[]>`
        select coalesce(tipo_animal, 'SIN TIPO') tipo, sum(animal_count)::int animales, (sum(peso_total_kg) / nullif(sum(animal_count),0))::float promedio_kg
        from peso_en_pie where plant_id = ${plantId}::uuid and deleted_at is null and date between ${dia30} and ${dia}
        group by 1 order by 2 desc`,
      p.$queryRaw<Fila[]>`
        select coalesce(ev.canal_animal_tipo::text, 'sin tipo') tipo, count(*)::int piezas, avg(cp.peso_kg)::float promedio_kg
        from canal_pieza cp join orden_beneficio_evento ev on ev.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = ev.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and cp.weighed_at >= ${inicio30} and cp.weighed_at < ${fin}
        group by 1 order by 2 desc`,

      // --- Canales en cavas (no despachadas ni enviadas a desposte) ---
      p.$queryRaw<Fila[]>`
        select coalesce(cp.bodega, 'Sin bodega') bodega, coalesce(cp.cava, 'Sin cava') cava, count(*)::int piezas, coalesce(sum(cp.peso_kg),0)::float kg,
               avg(extract(epoch from (now() - cp.weighed_at)) / 86400)::float dias_promedio,
               max(extract(epoch from (now() - cp.weighed_at)) / 86400)::float dias_max,
               count(*) filter (where cp.weighed_at < now() - interval '4 days')::int piezas_mas_4_dias
        from canal_pieza cp join orden_beneficio_evento ev on ev.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = ev.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null
          and not exists (select 1 from canal_dispatch_order_item i where i.canal_pieza_id = cp.id)
          and not exists (select 1 from dispatch_order_item di where di.canal_pieza_id = cp.id)
        group by 1, 2 order by 4 desc`,

      // --- Desposte: productividad por estación (jornada y 7 días) ---
      p.$queryRaw<Fila[]>`
        select coalesce(estacion, 'Sin estación') estacion, count(*)::int etiquetas, coalesce(sum(neto_kg),0)::float kg
        from rotulado_etiqueta where plant_id = ${plantId}::uuid and deleted_at is null and created_at >= ${inicio} and created_at < ${fin}
        group by 1 order by 3 desc`,
      p.$queryRaw<Fila[]>`
        select coalesce(estacion, 'Sin estación') estacion, count(*)::int etiquetas, coalesce(sum(neto_kg),0)::float kg,
               count(distinct ${diaPlanta('created_at')})::int dias
        from rotulado_etiqueta where plant_id = ${plantId}::uuid and deleted_at is null and created_at >= ${inicio7} and created_at < ${fin}
        group by 1 order by 3 desc`,
      // Curva de la jornada: etiquetas y kg por hora (hora Bogotá).
      p.$queryRaw<Fila[]>`
        select extract(hour from created_at at time zone 'America/Bogota')::int hora, count(*)::int etiquetas, coalesce(sum(neto_kg),0)::float kg
        from rotulado_etiqueta where plant_id = ${plantId}::uuid and deleted_at is null and created_at >= ${inicio} and created_at < ${fin}
        group by 1 order by 1`,
      p.$queryRaw<Fila[]>`
        select pr.codigo, pr.nombre, count(*)::int etiquetas, coalesce(sum(e.neto_kg),0)::float kg
        from rotulado_etiqueta e join product pr on pr.id = e.product_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at is null and e.created_at >= ${inicio7} and e.created_at < ${fin}
        group by 1, 2 order by 4 desc limit 8`,
      // Últimas OP: lo que entró (canales de la OD) contra lo que salió etiquetado.
      p.$queryRaw<Fila[]>`
        select po.op_number, po.process_date, po.status, po.created_at, po.cerrada_at, c.concepto cliente,
               (select count(*) from dispatch_order_item di where di.dispatch_order_id = po.dispatch_order_id)::int canales,
               (select coalesce(sum(cp.peso_kg),0) from dispatch_order_item di join canal_pieza cp on cp.id = di.canal_pieza_id where di.dispatch_order_id = po.dispatch_order_id)::float kg_canal,
               (select count(*) from rotulado_etiqueta e where e.production_order_id = po.id and e.deleted_at is null)::int etiquetas,
               (select coalesce(sum(e.neto_kg),0) from rotulado_etiqueta e where e.production_order_id = po.id and e.deleted_at is null)::float kg_etiquetado,
               (select min(e.created_at) from rotulado_etiqueta e where e.production_order_id = po.id and e.deleted_at is null) primera_etiqueta,
               (select max(e.created_at) from rotulado_etiqueta e where e.production_order_id = po.id and e.deleted_at is null) ultima_etiqueta,
               (select count(distinct date_trunc('hour', e.created_at) + (floor(extract(minute from e.created_at) / 15) * 15) * interval '1 minute') from rotulado_etiqueta e where e.production_order_id = po.id and e.deleted_at is null)::int bloques
        from production_order po join cliente c on c.id = po.cliente_id
        where po.plant_id = ${plantId}::uuid and po.deleted_at is null and po.process_date <= ${dia}
        order by po.process_date desc, po.op_number desc limit 6`,

      // --- Logística: despachos por cliente en 30 días (kg neto de arrumes terminados) ---
      p.$queryRaw<Fila[]>`
        select c.concepto cliente, count(distinct d.id)::int ordenes, count(distinct d.id) filter (where d.cerrada_at is not null)::int cerradas,
               coalesce(sum(i.neto_kg), 0)::float kg
        from canal_dispatch_order d join cliente c on c.id = d.cliente_id
        left join dispatch_product_item i on i.canal_dispatch_order_id = d.id
        where d.plant_id = ${plantId}::uuid and d.deleted_at is null and d.process_date between ${dia30} and ${dia}
        group by 1 order by 4 desc limit 8`,
      p.$queryRaw<Fila[]>`
        select count(*) filter (where deleted_at is not null)::int eliminadas, count(*)::int total
        from rotulado_etiqueta where plant_id = ${plantId}::uuid and created_at >= ${inicio30} and created_at < ${fin}`,

      // --- Línea de sacrificio (insensibilizado → pielado → canal caliente pesada) ---
      // Qué pasó en cada bloque de 15 minutos de la jornada, por etapa.
      p.$queryRaw<Fila[]>`
        with ev as (
          select e.stunned_at t, 'stun' tipo from orden_beneficio_evento e join orden_beneficio ob on ob.id = e.orden_beneficio_id
            where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and e.stunned_at >= ${inicio} and e.stunned_at < ${fin}
          union all
          select e.pielado_at, 'piel' from orden_beneficio_evento e join orden_beneficio ob on ob.id = e.orden_beneficio_id
            where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and e.pielado_at >= ${inicio} and e.pielado_at < ${fin}
          union all
          select cp.weighed_at, 'canal' from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
            where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and cp.weighed_at >= ${inicio} and cp.weighed_at < ${fin}
        )
        select to_char(date_trunc('hour', t at time zone 'America/Bogota') + (floor(extract(minute from t at time zone 'America/Bogota') / 15) * 15) * interval '1 minute', 'HH24:MI') bloque,
               count(*) filter (where tipo = 'stun')::int insensibilizados,
               count(*) filter (where tipo = 'piel')::int pielados,
               count(*) filter (where tipo = 'canal')::int canales
        from ev group by 1 order by 1`,
      // Cada lote (orden de beneficio) de la jornada: cuándo empezó y terminó, cuánto tardó cada etapa.
      p.$queryRaw<Fila[]>`
        select ob.reference, ob.cliente, count(e.id)::int animales,
               min(e.stunned_at) inicio, max(cp.weighed_at) fin,
               count(cp.id)::int canales,
               avg(extract(epoch from (e.pielado_at - e.stunned_at)) / 60)::float stun_piel_min,
               avg(extract(epoch from (cp.weighed_at - e.pielado_at)) / 60)::float piel_canal_min,
               avg(extract(epoch from (cp.weighed_at - e.stunned_at)) / 60)::float ciclo_min
        from orden_beneficio ob join orden_beneficio_evento e on e.orden_beneficio_id = ob.id
        left join canal_pieza cp on cp.orden_beneficio_evento_id = e.id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and e.stunned_at >= ${inicio} and e.stunned_at < ${fin}
        group by ob.id, ob.reference, ob.cliente order by min(e.stunned_at)`,
      // Tiempo de ciclo de la jornada y de los 30 días (promedio y mediana sacrificio → canal).
      p.$queryRaw<Fila[]>`
        select
          avg(extract(epoch from (cp.weighed_at - e.stunned_at)) / 60) filter (where e.stunned_at >= ${inicio})::float ciclo_jornada,
          percentile_cont(0.5) within group (order by extract(epoch from (cp.weighed_at - e.stunned_at)) / 60) filter (where e.stunned_at >= ${inicio})::float mediana_jornada,
          avg(extract(epoch from (e.pielado_at - e.stunned_at)) / 60) filter (where e.stunned_at >= ${inicio})::float stun_piel_jornada,
          avg(extract(epoch from (cp.weighed_at - e.pielado_at)) / 60) filter (where e.stunned_at >= ${inicio})::float piel_canal_jornada,
          avg(extract(epoch from (cp.weighed_at - e.stunned_at)) / 60)::float ciclo_30,
          percentile_cont(0.5) within group (order by extract(epoch from (e.stunned_at - e.prev)) / 60) filter (where e.stunned_at >= ${inicio} and e.prev is not null and e.stunned_at - e.prev < interval '20 minutes')::float cadencia_jornada
        from (
          select e.*, lag(e.stunned_at) over (order by e.stunned_at) prev
          from orden_beneficio_evento e join orden_beneficio ob on ob.id = e.orden_beneficio_id
          where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and e.stunned_at >= ${inicio30} and e.stunned_at < ${fin}
        ) e left join canal_pieza cp on cp.orden_beneficio_evento_id = e.id`,
      // Pausas de la línea: más de 20 minutos sin insensibilizar un animal dentro de la jornada.
      p.$queryRaw<Fila[]>`
        select to_char(prev at time zone 'America/Bogota', 'HH24:MI') desde, to_char(stunned_at at time zone 'America/Bogota', 'HH24:MI') hasta,
               (extract(epoch from (stunned_at - prev)) / 60)::float minutos
        from (
          select e.stunned_at, lag(e.stunned_at) over (order by e.stunned_at) prev
          from orden_beneficio_evento e join orden_beneficio ob on ob.id = e.orden_beneficio_id
          where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and e.stunned_at >= ${inicio} and e.stunned_at < ${fin}
        ) x where prev is not null and stunned_at - prev > interval '20 minutes' order by prev`,
      // Velocidad por jornada en 30 días: canales pesadas por hora activa (bloques de 15 min con pesaje).
      p.$queryRaw<Fila[]>`
        select ${diaPlanta('cp.weighed_at')} as dia, count(*)::int canales,
               count(distinct date_trunc('hour', cp.weighed_at) + (floor(extract(minute from cp.weighed_at) / 15) * 15) * interval '1 minute')::int bloques,
               avg(extract(epoch from (cp.weighed_at - e.stunned_at)) / 60)::float ciclo_min,
               min(e.stunned_at) inicio, max(cp.weighed_at) fin
        from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and cp.weighed_at >= ${inicio30} and cp.weighed_at < ${fin}
        group by 1 order by 1`,

      // --- Desposte: ritmo de etiquetado ---
      // Kg y etiquetas por bloque de 15 minutos y estación (para ver quién trabaja y cuándo se detiene la sala).
      p.$queryRaw<Fila[]>`
        select to_char(date_trunc('hour', created_at at time zone 'America/Bogota') + (floor(extract(minute from created_at at time zone 'America/Bogota') / 15) * 15) * interval '1 minute', 'HH24:MI') bloque,
               coalesce(estacion, 'Sin estación') estacion, count(*)::int etiquetas, coalesce(sum(neto_kg),0)::float kg
        from rotulado_etiqueta where plant_id = ${plantId}::uuid and deleted_at is null and created_at >= ${inicio} and created_at < ${fin}
        group by 1, 2 order by 1`,
      // Velocidad por jornada en 30 días: kg etiquetados por hora activa (bloques de 15 min con etiquetado).
      p.$queryRaw<Fila[]>`
        select ${diaPlanta('created_at')} as dia, count(*)::int etiquetas, coalesce(sum(neto_kg),0)::float kg,
               count(distinct date_trunc('hour', created_at) + (floor(extract(minute from created_at) / 15) * 15) * interval '1 minute')::int bloques,
               count(distinct estacion)::int estaciones
        from rotulado_etiqueta where plant_id = ${plantId}::uuid and deleted_at is null and created_at >= ${inicio30} and created_at < ${fin}
        group by 1 order by 1`,
      // Qué se está sacando: kg por categoría de producto en la jornada y en 30 días.
      p.$queryRaw<Fila[]>`
        select coalesce(pr.categoria, 'Sin categoría') categoria,
               count(*) filter (where e.created_at >= ${inicio})::int etiquetas,
               coalesce(sum(e.neto_kg) filter (where e.created_at >= ${inicio}),0)::float kg,
               coalesce(sum(e.neto_kg),0)::float kg_30
        from rotulado_etiqueta e join product pr on pr.id = e.product_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at is null and e.created_at >= ${inicio30} and e.created_at < ${fin}
        group by 1 order by 4 desc`,
      // Pausas de la sala: más de 20 minutos sin imprimir una etiqueta en ninguna estación.
      p.$queryRaw<Fila[]>`
        select to_char(prev at time zone 'America/Bogota', 'HH24:MI') desde, to_char(created_at at time zone 'America/Bogota', 'HH24:MI') hasta,
               (extract(epoch from (created_at - prev)) / 60)::float minutos
        from (
          select created_at, lag(created_at) over (order by created_at) prev
          from rotulado_etiqueta where plant_id = ${plantId}::uuid and deleted_at is null and created_at >= ${inicio} and created_at < ${fin}
        ) x where prev is not null and created_at - prev > interval '20 minutes' order by prev`,
      // Lo que entró a la sala en la jornada: canales enviadas a desposte (orden de despacho a desposte).
      p.$queryRaw<Fila[]>`
        select count(*)::int canales, coalesce(sum(cp.peso_kg),0)::float kg
        from dispatch_order_item di join canal_pieza cp on cp.id = di.canal_pieza_id join dispatch_order od on od.id = di.dispatch_order_id
        where od.plant_id = ${plantId}::uuid and od.deleted_at is null and di.created_at >= ${inicio} and di.created_at < ${fin}`,
      // Rendimiento del desposte en 30 días: kg etiquetados contra kg de canal de las OP cerradas.
      p.$queryRaw<Fila[]>`
        select coalesce(sum(kg_canal),0)::float kg_canal, coalesce(sum(kg_etiquetado),0)::float kg_etiquetado, count(*)::int ops
        from (
          select (select coalesce(sum(cp.peso_kg),0) from dispatch_order_item di join canal_pieza cp on cp.id = di.canal_pieza_id where di.dispatch_order_id = po.dispatch_order_id) kg_canal,
                 (select coalesce(sum(e.neto_kg),0) from rotulado_etiqueta e where e.production_order_id = po.id and e.deleted_at is null) kg_etiquetado
          from production_order po
          where po.plant_id = ${plantId}::uuid and po.deleted_at is null and po.cerrada_at is not null and po.process_date between ${dia30} and ${dia}
        ) x where kg_canal > 0`,

      // --- Despacho: ritmo del pistoleo y las órdenes ---
      // Canastillas y kg pistoleados por bloque de 15 minutos de la jornada.
      p.$queryRaw<Fila[]>`
        select to_char(date_trunc('hour', i.created_at at time zone 'America/Bogota') + (floor(extract(minute from i.created_at at time zone 'America/Bogota') / 15) * 15) * interval '1 minute', 'HH24:MI') bloque,
               count(*)::int items, coalesce(sum(i.neto_kg),0)::float kg
        from dispatch_product_item i join canal_dispatch_order d on d.id = i.canal_dispatch_order_id
        where d.plant_id = ${plantId}::uuid and d.deleted_at is null and i.created_at >= ${inicio} and i.created_at < ${fin}
        group by 1 order by 1`,
      // Órdenes de despacho con actividad en la jornada: cuándo se empezó a pistolear y cuándo se cerró.
      p.$queryRaw<Fila[]>`
        select d.dc_number, d.tipo::text tipo, d.status::text status, c.concepto cliente, d.created_at creada, d.cerrada_at cerrada,
               (select count(*) from arrume a where a.canal_dispatch_order_id = d.id and a.terminado_at is not null)::int arrumes,
               (select count(*) from dispatch_product_item i where i.canal_dispatch_order_id = d.id)::int items,
               (select coalesce(sum(i.neto_kg),0) from dispatch_product_item i where i.canal_dispatch_order_id = d.id)::float kg,
               (select min(i.created_at) from dispatch_product_item i where i.canal_dispatch_order_id = d.id) primer_item,
               (select max(i.created_at) from dispatch_product_item i where i.canal_dispatch_order_id = d.id) ultimo_item
        from canal_dispatch_order d join cliente c on c.id = d.cliente_id
        where d.plant_id = ${plantId}::uuid and d.deleted_at is null
          and (d.process_date = ${dia} or (d.created_at >= ${inicio} and d.created_at < ${fin}) or (d.cerrada_at >= ${inicio} and d.cerrada_at < ${fin}))
        order by coalesce((select min(i.created_at) from dispatch_product_item i where i.canal_dispatch_order_id = d.id), d.created_at)`,
      // Velocidad del despacho por jornada en 30 días: kg pistoleados por hora activa.
      p.$queryRaw<Fila[]>`
        select ${diaPlanta('i.created_at')} as dia, count(*)::int items, coalesce(sum(i.neto_kg),0)::float kg,
               count(distinct date_trunc('hour', i.created_at) + (floor(extract(minute from i.created_at) / 15) * 15) * interval '1 minute')::int bloques,
               count(distinct i.canal_dispatch_order_id)::int ordenes
        from dispatch_product_item i join canal_dispatch_order d on d.id = i.canal_dispatch_order_id
        where d.plant_id = ${plantId}::uuid and d.deleted_at is null and i.created_at >= ${inicio30} and i.created_at < ${fin}
        group by 1 order by 1`,
      // Tiempo por orden (creación → cierre) y kg por arrume, jornada y 30 días.
      p.$queryRaw<Fila[]>`
        select avg(extract(epoch from (d.cerrada_at - d.created_at)) / 60) filter (where d.cerrada_at >= ${inicio})::float min_orden_jornada,
               avg(extract(epoch from (d.cerrada_at - d.created_at)) / 60)::float min_orden_30,
               (select avg(x.kg) from (select coalesce(sum(i.neto_kg),0) kg from arrume a join dispatch_product_item i on i.arrume_id = a.id
                  where a.plant_id = ${plantId}::uuid and a.terminado_at >= ${inicio} and a.terminado_at < ${fin} group by a.id) x)::float kg_arrume_jornada,
               (select avg(x.kg) from (select coalesce(sum(i.neto_kg),0) kg from arrume a join dispatch_product_item i on i.arrume_id = a.id
                  where a.plant_id = ${plantId}::uuid and a.terminado_at >= ${inicio30} and a.terminado_at < ${fin} group by a.id) x)::float kg_arrume_30
        from canal_dispatch_order d
        where d.plant_id = ${plantId}::uuid and d.deleted_at is null and d.cerrada_at is not null and d.cerrada_at >= ${inicio30} and d.cerrada_at < ${fin}`,
    ]);

    const porTipo = (tipo: 'caliente' | 'frio' | 'posta') => ({
      total: dcsPorTipo.find((d) => d.tipo === tipo)?._count._all ?? 0,
      cerradas: dcsCerradasPorTipo.find((d) => d.tipo === tipo)?._count._all ?? 0,
    });

    const ahora = Date.now();
    const ENCENDIDA_MS = 2.5 * 60_000;
    const encendidas = estaciones.filter((e) => e.ultimoReporte && ahora - e.ultimoReporte.getTime() < ENCENDIDA_MS);

    // Serie diaria unificada: un punto por cada uno de los 30 días (con ceros donde no hubo actividad).
    const porDia = new Map<string, PuntoDiario>();
    for (let i = 0; i < 30; i++) {
      const d = ymd(new Date(dia30.getTime() + i * 86_400_000));
      porDia.set(d, { dia: d, animalesPie: 0, kgPie: 0, sacrificados: 0, piezas: 0, kgCanal: 0, etiquetas: 0, kgEtiquetado: 0, despachos: 0, despachosCerrados: 0 });
    }
    const aplicar = (filas: Fila[], fn: (pt: PuntoDiario, f: Fila) => void) =>
      filas.forEach((f) => {
        const pt = porDia.get(ymd(f.dia));
        if (pt) fn(pt, f);
      });
    aplicar(diarioPie, (pt, f) => { pt.animalesPie = num(f.animales); pt.kgPie = num(f.kg); });
    aplicar(diarioSacrificio, (pt, f) => { pt.sacrificados = num(f.animales); });
    aplicar(diarioCanal, (pt, f) => { pt.piezas = num(f.piezas); pt.kgCanal = num(f.kg); });
    aplicar(diarioEtiquetas, (pt, f) => { pt.etiquetas = num(f.etiquetas); pt.kgEtiquetado = num(f.kg); });
    aplicar(diarioDespachos, (pt, f) => { pt.despachos = num(f.ordenes); pt.despachosCerrados = num(f.cerradas); });
    const serie = [...porDia.values()];

    // Promedio de los días con actividad (sin la jornada elegida) para comparar.
    const previos = serie.filter((pt) => pt.dia !== fecha);
    const promedio = (sel: (pt: PuntoDiario) => number) => {
      const activos = previos.map(sel).filter((v) => v > 0);
      return activos.length ? activos.reduce((a, b) => a + b, 0) / activos.length : 0;
    };

    const kgPieJornada = num(pesoEnPie._sum.pesoTotalKg);
    const kgCanalJornada = num(piezas._sum.pesoKg);
    const pie30 = serie.reduce((a, pt) => a + pt.kgPie, 0);
    const canal30 = serie.reduce((a, pt) => a + pt.kgCanal, 0);
    const pct = (parte: number, total: number) => (total > 0 ? (parte / total) * 100 : null);
    const minOrNull = (v: unknown) => (v == null ? null : Number(v));

    // Velocidad de la línea: canales pesadas por hora activa (cada bloque de 15 min con pesaje cuenta 0,25 h).
    const velocidadDia = lineaSerie.map((f) => {
      const canales = num(f.canales);
      const horas = num(f.bloques) * 0.25;
      return { dia: ymd(f.dia), canales, horasActivas: horas, canalesHora: horas > 0 ? canales / horas : 0, cicloMin: minOrNull(f.ciclo_min) };
    });
    const hoyVel = velocidadDia.find((v) => v.dia === fecha);
    const previasVel = velocidadDia.filter((v) => v.dia !== fecha && v.canalesHora > 0);
    const ciclo = lineaCiclo[0] ?? {};
    const sacrificio = {
      bloques: ordenarBloques(lineaBloques.map((f) => ({ bloque: String(f.bloque), insensibilizados: num(f.insensibilizados), pielados: num(f.pielados), canales: num(f.canales) }))),
      lotes: lineaLotes.map((f) => {
        const ini = f.inicio as Date | null;
        const finL = f.fin as Date | null;
        const duracionMin = ini && finL ? (finL.getTime() - ini.getTime()) / 60_000 : null;
        return {
          lote: num(f.reference),
          cliente: f.cliente ? String(f.cliente) : null,
          animales: num(f.animales),
          canales: num(f.canales),
          inicio: ini?.toISOString() ?? null,
          fin: finL?.toISOString() ?? null,
          duracionMin,
          stunPielMin: minOrNull(f.stun_piel_min),
          pielCanalMin: minOrNull(f.piel_canal_min),
          cicloMin: minOrNull(f.ciclo_min),
        };
      }),
      ciclo: {
        promedioMin: minOrNull(ciclo.ciclo_jornada),
        medianaMin: minOrNull(ciclo.mediana_jornada),
        stunPielMin: minOrNull(ciclo.stun_piel_jornada),
        pielCanalMin: minOrNull(ciclo.piel_canal_jornada),
        promedio30Min: minOrNull(ciclo.ciclo_30),
        cadenciaMin: minOrNull(ciclo.cadencia_jornada),
      },
      velocidad: {
        canalesHora: hoyVel?.canalesHora ?? 0,
        horasActivas: hoyVel?.horasActivas ?? 0,
        canalesHora30: previasVel.length ? previasVel.reduce((a, v) => a + v.canalesHora, 0) / previasVel.length : 0,
      },
      pausas: lineaPausas.map((f) => ({ desde: String(f.desde), hasta: String(f.hasta), minutos: num(f.minutos) })),
      serie: velocidadDia,
    };

    // Ritmo por jornada (kg por hora activa) para una serie de filas con dia/kg/bloques.
    const ritmoDiario = <T extends Record<string, number>>(filas: Fila[], extra: (f: Fila) => T) =>
      filas.map((f) => {
        const kg = num(f.kg);
        const horas = num(f.bloques) * 0.25;
        return { dia: ymd(f.dia), kg, horasActivas: horas, kgHora: horas > 0 ? kg / horas : 0, ...extra(f) };
      });
    const promedioPrevio = (filas: { dia: string; kgHora: number }[]) => {
      const previas = filas.filter((v) => v.dia !== fecha && v.kgHora > 0);
      return previas.length ? previas.reduce((a, v) => a + v.kgHora, 0) / previas.length : 0;
    };

    // Desposte: bloques de 15 min con una columna por estación.
    const estacionesDesposte = [...new Set(despBloques.map((f) => String(f.estacion)))].sort();
    const bloquesDesposte = new Map<string, { bloque: string; kg: number; etiquetas: number; porEstacion: Record<string, number> }>();
    for (const f of despBloques) {
      const clave = String(f.bloque);
      const b = bloquesDesposte.get(clave) ?? { bloque: clave, kg: 0, etiquetas: 0, porEstacion: {} };
      b.kg += num(f.kg);
      b.etiquetas += num(f.etiquetas);
      b.porEstacion[String(f.estacion)] = (b.porEstacion[String(f.estacion)] ?? 0) + num(f.kg);
      bloquesDesposte.set(clave, b);
    }
    const despSerieDia = ritmoDiario(despSerie, (f) => ({ etiquetas: num(f.etiquetas), estaciones: num(f.estaciones) }));
    const despHoy = despSerieDia.find((v) => v.dia === fecha);
    const kgCat30 = despCategorias.reduce((a, f) => a + num(f.kg_30), 0);
    const ritmoDesposte = {
      kgHora: despHoy?.kgHora ?? 0,
      etiquetasHora: despHoy && despHoy.horasActivas > 0 ? despHoy.etiquetas / despHoy.horasActivas : 0,
      horasActivas: despHoy?.horasActivas ?? 0,
      kgHora30: promedioPrevio(despSerieDia),
      estaciones: estacionesDesposte,
      bloques: ordenarBloques([...bloquesDesposte.values()]),
      pausas: despPausas.map((f) => ({ desde: String(f.desde), hasta: String(f.hasta), minutos: num(f.minutos) })),
      entrada: { canales: num(despEntrada[0]?.canales), kg: num(despEntrada[0]?.kg) },
      rendimiento30: pct(num(despRend30[0]?.kg_etiquetado), num(despRend30[0]?.kg_canal)),
      categorias: despCategorias.map((f) => ({
        categoria: String(f.categoria),
        etiquetas: num(f.etiquetas),
        kg: num(f.kg),
        participacion30: pct(num(f.kg_30), kgCat30),
      })),
      serie: despSerieDia,
    };

    // Despacho: ritmo del pistoleo y órdenes de la jornada.
    const logSerieDia = ritmoDiario(logSerie, (f) => ({ items: num(f.items), ordenes: num(f.ordenes) }));
    const logHoy = logSerieDia.find((v) => v.dia === fecha);
    const tiempos = logTiempos[0] ?? {};
    const ritmoDespacho = {
      kgHora: logHoy?.kgHora ?? 0,
      canastillasHora: logHoy && logHoy.horasActivas > 0 ? logHoy.items / logHoy.horasActivas : 0,
      horasActivas: logHoy?.horasActivas ?? 0,
      kgHora30: promedioPrevio(logSerieDia),
      kgJornada: logHoy?.kg ?? 0,
      canastillasJornada: logHoy?.items ?? 0,
      minutosPorOrden: minOrNull(tiempos.min_orden_jornada),
      minutosPorOrden30: minOrNull(tiempos.min_orden_30),
      kgPorArrume: minOrNull(tiempos.kg_arrume_jornada),
      kgPorArrume30: minOrNull(tiempos.kg_arrume_30),
      bloques: ordenarBloques(logBloques.map((f) => ({ bloque: String(f.bloque), canastillas: num(f.items), kg: num(f.kg) }))),
      ordenes: logOrdenes.map((f) => {
        const creada = f.creada as Date;
        const cerrada = f.cerrada as Date | null;
        const primer = f.primer_item as Date | null;
        const ultimo = f.ultimo_item as Date | null;
        return {
          dc: num(f.dc_number),
          tipo: String(f.tipo),
          estado: String(f.status),
          cliente: String(f.cliente),
          arrumes: num(f.arrumes),
          canastillas: num(f.items),
          kg: num(f.kg),
          inicio: (primer ?? creada).toISOString(),
          fin: cerrada?.toISOString() ?? ultimo?.toISOString() ?? null,
          cerrada: !!cerrada,
          duracionMin: cerrada ? (cerrada.getTime() - (primer ?? creada).getTime()) / 60_000 : null,
        };
      }),
      serie: logSerieDia,
    };

    const resumen = {
      fecha,
      hoy: fecha === plantToday(),
      generadoAt: new Date().toISOString(),
      recepcion: {
        guias: guias._count,
        guiasAbiertas,
        kgCamion: num(guias._sum.netoKg),
        pesajesPie: pesoEnPie._count,
        animalesPie: pesoEnPie._sum.animalCount ?? 0,
        kgPie: kgPieJornada,
        promedioAnimales30: promedio((pt) => pt.animalesPie),
        pesoPorTipo: pesoPieTipo.map((f) => ({ tipo: String(f.tipo), animales: num(f.animales), promedioKg: num(f.promedio_kg) })),
      },
      beneficio: {
        ordenes: ordenesBeneficio._count,
        ordenesActivas: obActivas,
        animalesProgramados: ordenesBeneficio._sum.animalCount ?? 0,
        sacrificados,
        promedioSacrificados30: promedio((pt) => pt.sacrificados),
        pieles: pieles._count,
        kgPieles: num(pieles._sum.pesoPielKg),
        rendimientoJornada: pct(kgCanalJornada, kgPieJornada),
        rendimiento30: pct(canal30, pie30),
        rendimientoClientes: rendClientes.map((f) => ({
          cliente: String(f.cliente),
          lotes: num(f.lotes),
          animales: num(f.animales),
          rendimiento: pct(num(f.kg_caliente), num(f.kg_pie)),
        })),
        mensual: mensual.map((f) => ({
          mes: String(f.mes),
          lotes: num(f.lotes),
          animales: num(f.animales),
          kgPie: num(f.kg_pie),
          kgCaliente: num(f.kg_caliente),
          rendimiento: pct(num(f.kg_caliente), num(f.kg_pie)),
        })),
      },
      canalCaliente: {
        piezas: piezas._count,
        kg: kgCanalJornada,
        promedioKg30: promedio((pt) => pt.kgCanal),
        lotesAbiertos: obCanalAbierta,
        pesoPorTipo: pesoCanalTipo.map((f) => ({ tipo: String(f.tipo), piezas: num(f.piezas), promedioKg: num(f.promedio_kg) })),
      },
      sacrificio,
      cavas: cavas.map((f) => ({
        bodega: String(f.bodega),
        cava: String(f.cava),
        piezas: num(f.piezas),
        kg: num(f.kg),
        diasPromedio: num(f.dias_promedio),
        diasMax: num(f.dias_max),
        piezasMas4Dias: num(f.piezas_mas_4_dias),
      })),
      desposte: {
        ordenes: ops,
        ordenesActivas: opsActivas,
        etiquetas: etiquetas._count,
        etiquetasEliminadas,
        kg: num(etiquetas._sum.netoKg),
        promedioKg30: promedio((pt) => pt.kgEtiquetado),
        canastillasCerradas,
        ordenesAcondicionamiento: ocs,
        etiquetasAcondicionamiento: etiquetasAcond._count,
        kgAcondicionamiento: num(etiquetasAcond._sum.netoKg),
        estacionesJornada: estacionesJornada.map((f) => ({ estacion: String(f.estacion), etiquetas: num(f.etiquetas), kg: num(f.kg) })),
        estaciones7: estaciones7.map((f) => ({ estacion: String(f.estacion), etiquetas: num(f.etiquetas), kg: num(f.kg), dias: num(f.dias) })),
        porHora: porHora.map((f) => ({ hora: num(f.hora), etiquetas: num(f.etiquetas), kg: num(f.kg) })),
        topProductos: topProductos.map((f) => ({ codigo: String(f.codigo), nombre: String(f.nombre), etiquetas: num(f.etiquetas), kg: num(f.kg) })),
        ordenesRecientes: opsRecientes.map((f) => {
          const creada = f.created_at as Date;
          const cerrada = f.cerrada_at as Date | null;
          const primera = f.primera_etiqueta as Date | null;
          const ultima = f.ultima_etiqueta as Date | null;
          const horasActivas = num(f.bloques) * 0.25;
          return {
            op: num(f.op_number),
            fecha: ymd(f.process_date),
            cliente: String(f.cliente),
            estado: String(f.status),
            canales: num(f.canales),
            kgCanal: num(f.kg_canal),
            etiquetas: num(f.etiquetas),
            kgEtiquetado: num(f.kg_etiquetado),
            horas: cerrada ? (cerrada.getTime() - creada.getTime()) / 3_600_000 : null,
            horasEtiquetado: primera && ultima ? (ultima.getTime() - primera.getTime()) / 3_600_000 : null,
            kgHora: horasActivas > 0 ? num(f.kg_etiquetado) / horasActivas : null,
          };
        }),
        eliminadas30: { eliminadas: num(calidad30[0]?.eliminadas), total: num(calidad30[0]?.total) },
        ritmo: ritmoDesposte,
      },
      logistica: {
        caliente: porTipo('caliente'),
        frio: porTipo('frio'),
        posta: porTipo('posta'),
        traslados: ots,
        trasladosActivos: otsActivas,
        arrumesTerminados,
        promedioDespachos30: promedio((pt) => pt.despachos),
        porCliente: despachosClientes.map((f) => ({ cliente: String(f.cliente), ordenes: num(f.ordenes), cerradas: num(f.cerradas), kg: num(f.kg) })),
        ritmo: ritmoDespacho,
      },
      serie,
      pendientes: [
        ...opsAtrasadas.map((o) => ({ tipo: 'OP' as const, numero: o.opNumber, cliente: o.cliente.concepto, dias: diasAbierta(o.processDate, dia), ruta: '/orden-produccion' })),
        ...otsAtrasadas.map((o) => ({ tipo: 'OT' as const, numero: o.otNumber, cliente: o.cliente.concepto, dias: diasAbierta(o.processDate, dia), ruta: '/orden-traslado' })),
        ...dcsAtrasadas.map((o) => ({ tipo: 'DC' as const, numero: o.dcNumber, detalle: o.tipo, cliente: o.cliente.concepto, dias: diasAbierta(o.processDate, dia), ruta: '/despacho-canales' })),
      ].sort((a, b) => b.dias - a.dias),
      estaciones: {
        total: estaciones.length,
        encendidas: encendidas.length,
        lista: estaciones.map((e) => ({ numero: e.numero, equipo: e.equipo, encendida: encendidas.includes(e), ultimoReporte: e.ultimoReporte?.toISOString() ?? null })),
      },
    };
    // Vencimientos del inventario de postas (Etiquetas por vencer 2.0): alimenta la alerta del inicio.
    const [vencimientos, pendientesEtiquetas, canalFria, despachoProductos, despachoHoy, inventarioProductos, inventarioCanales] = await Promise.all([this.etiquetas.resumenVencimientos(ctx.plantId), this.etiquetas.resumenPendientes(ctx.plantId), this.canales.resumenCanalFria(ctx.plantId), this.productos.resumenProductos(ctx.plantId), this.ordenesDespacho.resumenDespachoHoy(ctx.plantId), this.inventarioProductos.resumenInventarioProductos(ctx.plantId), this.inventarioCanales.resumenInventarioCanales(ctx.plantId)]);
    const completo = { ...resumen, vencimientos, pendientesEtiquetas, canalFria, despachoProductos, despachoHoy, inventarioProductos, inventarioCanales };
    const alertas = generarAlertas(completo);
    // Foto del día para la historia de alertas (solo la jornada actual; no bloquea la respuesta).
    if (fecha === plantToday()) void this.analisis.guardarSnapshot(plantId, fecha, alertas.map((a) => ({ id: a.id, nivel: a.nivel, titulo: a.titulo })), { sacrificados: completo.beneficio.sacrificados, kgCanal: completo.canalCaliente.kg, kgDesposte: completo.desposte.kg, kgDespachado: completo.logistica.ritmo.kgJornada, rendimiento: completo.beneficio.rendimientoJornada, pendientes: completo.pendientes.length, alertas: alertas.length, criticas: alertas.filter((a) => a.nivel === 'critica').length });
    return { ...completo, alertas };
  }
}
