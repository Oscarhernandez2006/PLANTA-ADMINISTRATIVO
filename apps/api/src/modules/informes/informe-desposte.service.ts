import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { idsFantasma, nombreVisible } from '../../common/fantasma';
import { bitacoraOP } from '../../common/op-bitacora';
import { plantDateOnly, plantToday } from '../../common/plant-date';

export const MODULO_INFORME_DESPOSTE = '/orden-produccion/informe-desposte';

/* 01.6 Informe desposte 2.0: lista de órdenes de producción (OP) con estado real, avance de salida,
 * rendimiento y avisos; informe de producción con tiempos, personal por estación/operario,
 * unidades esperadas (Piezas desposte) vs obtenidas, comparativo con el histórico del cliente,
 * trazabilidad de salida (OT / DC / OI / bodega) y bitácora; y consolidado del periodo por cliente
 * y producto. Todo de solo lectura. */

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const isoT = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const kgTxt = (n: number) => `${r1(n).toLocaleString('en-US')} kg`;

/** Rangos para los avisos: el desposte es un balance de masa (kg etiquetados ≈ kg que entraron). */
export const RANGOS_DESPOSTE = {
  rendimiento: { min: 92, max: 105, graveMin: 85, graveMax: 110 },
  eliminadasPct: { aviso: 5, grave: 15 },
  horasSinActividad: 2,
  horasAbierta: 24,
};

export type EstadoRealOP = 'programada' | 'en_proceso' | 'etiquetada' | 'cerrada';
export interface AvisoOP {
  texto: string;
  grave: boolean;
}

const NOMBRE_PIEZA: Record<string, { codigo: string; nombre: string }> = {
  canal: { codigo: '10001', nombre: 'CANAL COMPLETA DE RES' },
  cizq: { codigo: '10002', nombre: 'MEDIA CANAL CON COLA DE RES' },
  cder: { codigo: '10003', nombre: 'MEDIA CANAL SR DE RES' },
};

interface FilaCruda {
  id: string;
  op_number: number;
  process_date: Date;
  registration_date: Date;
  status: string;
  cerrada_at: Date | null;
  created_at: Date;
  created_by: string;
  od_number: number;
  od_id: string;
  od_status: string;
  cliente: string;
  cliente_id: string;
  canales: number;
  kg_entrada: number;
  etiquetas: number;
  kg_etiquetado: number;
  productos: number;
  eliminadas: number;
  retomas: number;
  sobrantes: number;
  otro_dia: number;
  canast_abiertas: number;
  canast_cerradas: number;
  trasladadas: number;
  despachadas: number;
  primera: Date | null;
  ultima: Date | null;
  estaciones: number;
  operarios: number;
  tiendas: number;
}

@Injectable()
export class InformeDesposteService {
  constructor(private readonly prisma: PrismaService) {}

  /** Consulta base de las OP (la lista y el detalle comparten columnas y reglas de estado/avisos). */
  private async filas(plantId: string, where: { desde?: string; hasta?: string; cliente?: string | null; id?: string; clienteId?: string; excluirId?: string; take?: number }) {
    const desde = where.desde ? plantDateOnly(where.desde) : null;
    const hasta = where.hasta ? plantDateOnly(where.hasta) : null;
    return this.prisma.$queryRaw<FilaCruda[]>`
      select op.id, op.op_number, op.process_date, op.registration_date, op.status::text status, op.cerrada_at, op.created_at, op.created_by,
             od.od_number, od.id od_id, od.status::text od_status, c.concepto cliente, c.id cliente_id,
             ((select count(*) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select count(*) from canal_receipt_item r where r.dispatch_order_id = od.id))::int canales,
             ((select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.dispatch_order_id = od.id))::float kg_entrada,
             (select count(*) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int etiquetas,
             (select coalesce(sum(e.neto_kg), 0) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::float kg_etiquetado,
             (select count(distinct e.product_id) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int productos,
             (select count(*) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is not null)::int eliminadas,
             (select count(*) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null and e.retoma)::int retomas,
             (select count(*) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null and e.sobrante)::int sobrantes,
             (select count(*) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null and (e.created_at at time zone 'America/Bogota')::date not between op.process_date - 1 and op.process_date + 1)::int otro_dia,
             (select count(*) from rotulado_canastilla k where k.production_order_id = op.id and k.cerrada_at is null and exists (select 1 from rotulado_etiqueta e where e.canastilla_id = k.id and e.deleted_at is null))::int canast_abiertas,
             (select count(*) from rotulado_canastilla k where k.production_order_id = op.id and k.cerrada_at is not null)::int canast_cerradas,
             (select count(*) from transfer_order_item ti join rotulado_canastilla k on k.id = ti.canastilla_id where k.production_order_id = op.id)::int trasladadas,
             (select count(*) from dispatch_product_item di join rotulado_canastilla k on k.id = di.canastilla_id where k.production_order_id = op.id)::int despachadas,
             (select min(e.created_at) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null) primera,
             (select max(e.created_at) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null) ultima,
             (select count(distinct coalesce(e.estacion, '')) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int estaciones,
             (select count(distinct e.created_by) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int operarios,
             (select count(*) from production_order_tienda t where t.production_order_id = op.id)::int tiendas
      from production_order op
      join dispatch_order od on od.id = op.dispatch_order_id
      join cliente c on c.id = op.cliente_id
      where op.plant_id = ${plantId}::uuid and op.deleted_at is null
        and (${where.id ?? null}::uuid is null or op.id = ${where.id ?? null}::uuid)
        and (${where.excluirId ?? null}::uuid is null or op.id <> ${where.excluirId ?? null}::uuid)
        and (${where.clienteId ?? null}::uuid is null or op.cliente_id = ${where.clienteId ?? null}::uuid)
        and (${desde}::date is null or op.process_date >= ${desde}::date)
        and (${hasta}::date is null or op.process_date <= ${hasta}::date)
        and (${where.cliente ?? null}::text is null or c.concepto = ${where.cliente ?? null})
      order by op.process_date desc, op.op_number desc
      limit ${where.take ?? 2000}`;
  }

  /** Estado real, avance, rendimiento y avisos de una OP a partir de la fila cruda. */
  private resumir(f: FilaCruda, hoy: string, ahora = Date.now()) {
    const kgEntrada = num(f.kg_entrada);
    const kgEtiquetado = num(f.kg_etiquetado);
    const rendimiento = kgEntrada > 0 && kgEtiquetado > 0 ? r2((kgEtiquetado / kgEntrada) * 100) : null;
    const cerrada = !!f.cerrada_at || f.status !== 'activo';
    const horasSinActividad = f.ultima ? (ahora - f.ultima.getTime()) / 3_600_000 : null;
    const estadoReal: EstadoRealOP = cerrada ? 'cerrada' : f.etiquetas === 0 ? 'programada' : horasSinActividad != null && horasSinActividad > RANGOS_DESPOSTE.horasSinActividad ? 'etiquetada' : 'en_proceso';
    const avisos: AvisoOP[] = [];
    const R = RANGOS_DESPOSTE;
    if (f.canales === 0) avisos.push({ texto: `La OD${f.od_number} no tiene canales: no hay entrada contra qué medir.`, grave: true });
    if (rendimiento != null) {
      if (rendimiento > R.rendimiento.graveMax || rendimiento < R.rendimiento.graveMin) avisos.push({ texto: `Salieron ${rendimiento} % de los kg que entraron (${kgTxt(kgEtiquetado)} de ${kgTxt(kgEntrada)}): revisar etiquetas duplicadas o canales que faltan en la OD.`, grave: true });
      else if (rendimiento > R.rendimiento.max || rendimiento < R.rendimiento.min) avisos.push({ texto: `Rendimiento ${rendimiento} % fuera de lo normal (${R.rendimiento.min}–${R.rendimiento.max} %).`, grave: false });
    }
    const totalImpresas = f.etiquetas + f.eliminadas;
    const pctElim = totalImpresas ? (f.eliminadas / totalImpresas) * 100 : 0;
    if (f.eliminadas && pctElim >= R.eliminadasPct.aviso) avisos.push({ texto: `${f.eliminadas} etiquetas eliminadas (${r1(pctElim)} % de las impresas).`, grave: pctElim >= R.eliminadasPct.grave });
    if (f.retomas) avisos.push({ texto: `${f.retomas} ${f.retomas === 1 ? 'etiqueta fue' : 'etiquetas fueron'} a retoma (bodega 17).`, grave: false });
    if (f.sobrantes) avisos.push({ texto: `${f.sobrantes} ${f.sobrantes === 1 ? 'etiqueta sobrante' : 'etiquetas sobrantes'}.`, grave: false });
    if (f.canast_abiertas) avisos.push({ texto: `${f.canast_abiertas} ${f.canast_abiertas === 1 ? 'canastilla con producto sin cerrar' : 'canastillas con producto sin cerrar'}.`, grave: cerrada });
    if (f.otro_dia) avisos.push({ texto: `${f.otro_dia} etiquetas se imprimieron a más de un día de la fecha de proceso.`, grave: false });
    if (!cerrada && f.etiquetas > 0 && horasSinActividad != null && horasSinActividad > R.horasAbierta) avisos.push({ texto: `Abierta sin etiquetas nuevas hace ${horasSinActividad < 48 ? `${Math.round(horasSinActividad)} h` : `${Math.floor(horasSinActividad / 24)} días`}: falta cerrarla.`, grave: horasSinActividad > 72 });
    if (!cerrada && f.etiquetas === 0 && iso(f.process_date)! < hoy) avisos.push({ texto: 'Programada para un día que ya pasó y no se ha etiquetado nada.', grave: false });
    if (f.tiendas === 0 && f.etiquetas > 0) avisos.push({ texto: 'Sin preparación por tiendas (el clip).', grave: false });
    const duracionMin = f.primera && f.ultima ? Math.round((f.ultima.getTime() - f.primera.getTime()) / 60_000) : null;
    return {
      id: f.id,
      op: f.op_number,
      od: f.od_number,
      odId: f.od_id,
      cliente: f.cliente,
      clienteId: f.cliente_id,
      fecha: iso(f.process_date)!,
      fechaRegistro: iso(f.registration_date)!,
      cerrada,
      cerradaAt: isoT(f.cerrada_at),
      estado: f.status,
      estadoReal,
      trasladoEstado: f.od_status,
      trasladoAbierto: f.od_status === 'activo',
      conMovimientos: f.etiquetas + f.eliminadas + f.canast_cerradas + f.canast_abiertas > 0,
      canales: f.canales,
      kgEntrada: r2(kgEntrada),
      etiquetas: f.etiquetas,
      productos: f.productos,
      kgEtiquetado: r2(kgEtiquetado),
      rendimiento,
      rangoRnd: RANGOS_DESPOSTE.rendimiento,
      mermaKg: r2(kgEtiquetado - kgEntrada),
      eliminadas: f.eliminadas,
      retomas: f.retomas,
      sobrantes: f.sobrantes,
      canastillas: { cerradas: f.canast_cerradas, abiertas: f.canast_abiertas, trasladadas: f.trasladadas, despachadas: f.despachadas },
      tiempos: { primera: isoT(f.primera), ultima: isoT(f.ultima), duracionMin, kgHora: duracionMin && duracionMin > 0 ? r1(kgEtiquetado / (duracionMin / 60)) : null, etiquetasHora: duracionMin && duracionMin > 0 ? r1(f.etiquetas / (duracionMin / 60)) : null },
      estaciones: f.estaciones,
      operarios: f.operarios,
      tiendas: f.tiendas,
      avisos,
    };
  }

  /** Lista 2.0 por rango de fecha de proceso y cliente. */
  async lista(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    return this.listaInterna(ctx.plantId, desdeParam, hastaParam, cliente);
  }

  /** Misma lista sin exigir el módulo del informe (la usa 04.1 Listar). */
  async listaInterna(plantId: string, desdeParam?: string, hastaParam?: string, cliente?: string, opciones: { odEstado?: boolean } = {}) {
    void opciones;
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const hoy = plantToday();
    const desde = desdeParam ?? hoy;
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    const [filas, clientes] = await Promise.all([
      this.filas(plantId, { desde, hasta, cliente: filtroCliente }),
      this.prisma.$queryRaw<{ cliente: string }[]>`select distinct c.concepto cliente from production_order op join cliente c on c.id = op.cliente_id where op.plant_id = ${plantId}::uuid and op.deleted_at is null order by 1`,
    ]);
    return { tipo: 'desposte' as const, desde, hasta, cliente: filtroCliente, clientes: clientes.map((c) => c.cliente), rangos: RANGOS_DESPOSTE, filas: filas.map((f) => this.resumir(f, hoy)) };
  }

  /** Id de la OP por su número (para abrir /informe-desposte?op=11). */
  async porNumero(ctx: AuthContext, op: number) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    const o = await this.prisma.productionOrder.findFirst({ where: { plantId: ctx.plantId, opNumber: op, deletedAt: null }, select: { id: true } });
    if (!o) throw new NotFoundException(`No existe la OP${op}.`);
    return { id: o.id };
  }

  /** Informe de producción 2.0 de una OP. */
  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    return this.detalleInterno(ctx, id);
  }

  /** Mismo detalle sin exigir el módulo del informe (lo usa la ficha de 04.1 Listar). */
  async detalleInterno(ctx: AuthContext, id: string) {
    const hoy = plantToday();
    const [fila] = await this.filas(ctx.plantId, { id });
    if (!fila) throw new NotFoundException('La orden de producción no existe.');
    const base = this.resumir(fila, hoy);
    const op = await this.prisma.productionOrder.findFirstOrThrow({ where: { id }, select: { id: true, opNumber: true, cerradaById: true, cerradaAt: true, createdById: true, createdAt: true, fechaSacrificio: true, cliente: { select: { concepto: true, nit: true } }, dispatchOrder: { select: { id: true, odNumber: true, processDate: true, createdAt: true, createdById: true } } } });
    const odId = op.dispatchOrder.id;
    const plantId = ctx.plantId;
    const [entrada, externas, salida, fechas, personal, porHora, salidaTrazas, bodegas, tiendasPrep, eliminadas, inventarios, vecinos, historico, pluFaltantes] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select cp.pieza::text pieza, count(*)::int piezas, coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0)::float kg, coalesce(sum(i.peso_caliente_kg), 0)::float kg_caliente, count(i.despacho_kg)::int con_frio
        from dispatch_order_item i join canal_pieza cp on cp.id = i.canal_pieza_id
        where i.dispatch_order_id = ${odId}::uuid group by 1 order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(r.producto_externo, 'CANAL RECIBIDA') producto, count(*)::int piezas, coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0)::float kg
        from canal_receipt_item r where r.dispatch_order_id = ${odId}::uuid group by 1 order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) nombre, p.categoria, e.empaque,
               cp.piezas_por_canal, cp.unds_por_caja, (cp.product_id is null) sin_plu,
               count(*)::int unds,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas,
               coalesce(sum(e.neto_kg), 0)::float kg,
               count(*) filter (where e.retoma)::int retomas,
               count(*) filter (where e.sobrante)::int sobrantes,
               min(e.created_at) primera, max(e.created_at) ultima
        from rotulado_etiqueta e
        join production_order op on op.id = e.production_order_id
        join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = op.cliente_id
        left join rotulado_canastilla c on c.id = e.canastilla_id
        where e.production_order_id = ${op.id}::uuid and e.deleted_at is null
        group by 1, 2, 3, 4, 5, 6, 7 order by 1`,
      this.prisma.$queryRaw<{ fecha: Date }[]>`
        select distinct ob.date fecha
        from dispatch_order_item i join canal_pieza cp on cp.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where i.dispatch_order_id = ${odId}::uuid
        union select distinct r.fecha_beneficio from canal_receipt_item r where r.dispatch_order_id = ${odId}::uuid and r.fecha_beneficio is not null
        order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(e.estacion, '—') estacion, e.created_by, u.full_name, u.role,
               count(*)::int etiquetas, coalesce(sum(e.neto_kg), 0)::float kg,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas,
               count(distinct e.product_id)::int productos, min(e.created_at) primera, max(e.created_at) ultima
        from rotulado_etiqueta e join app_user u on u.id = e.created_by left join rotulado_canastilla c on c.id = e.canastilla_id
        where e.production_order_id = ${op.id}::uuid and e.deleted_at is null
        group by 1, 2, 3, 4 order by 1, 6 desc`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select date_trunc('hour', e.created_at at time zone 'America/Bogota') hora, count(*)::int etiquetas, coalesce(sum(e.neto_kg), 0)::float kg
        from rotulado_etiqueta e where e.production_order_id = ${op.id}::uuid and e.deleted_at is null group by 1 order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select 'ot' tipo, t.ot_number numero, t.process_date fecha, t.status::text estado, null::text destino, count(*)::int canastillas, coalesce(sum(ti.neto_kg), 0)::float kg, count(distinct ti.product_id)::int productos
        from transfer_order_item ti join rotulado_canastilla k on k.id = ti.canastilla_id join transfer_order t on t.id = ti.transfer_order_id
        where k.production_order_id = ${op.id}::uuid group by 1, 2, 3, 4, 5
        union all
        select 'dc', d.dc_number, d.process_date, d.status::text, coalesce(ti.nombre, cl.concepto), count(*)::int, coalesce(sum(di.neto_kg), 0)::float, count(distinct di.product_id)::int
        from dispatch_product_item di join rotulado_canastilla k on k.id = di.canastilla_id join canal_dispatch_order d on d.id = di.canal_dispatch_order_id
        join cliente cl on cl.id = d.cliente_id left join cliente_tienda ti on ti.id = d.tienda_id
        where k.production_order_id = ${op.id}::uuid group by 1, 2, 3, 4, 5
        order by 3, 2`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(b.code::text || ' · ' || b.nombre, 'SIN BODEGA') bodega, count(*)::int etiquetas, coalesce(sum(e.neto_kg), 0)::float kg,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas
        from rotulado_etiqueta e left join bodega b on b.id = e.bodega_id left join rotulado_canastilla c on c.id = e.canastilla_id
        where e.production_order_id = ${op.id}::uuid and e.deleted_at is null group by 1 order by 2 desc`,
      this.prisma.productionOrderTienda.findMany({ where: { productionOrderId: op.id }, select: { cantidad: true, createdAt: true, createdById: true, tienda: { select: { codigo: true, nombre: true } } }, orderBy: { tienda: { codigo: 'asc' } } }),
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select max(e.deleted_at) deleted_at, e.deleted_by, count(*)::int n, coalesce(sum(e.neto_kg), 0)::float kg
        from rotulado_etiqueta e where e.production_order_id = ${op.id}::uuid and e.deleted_at is not null
        group by (e.deleted_at at time zone 'America/Bogota')::date, e.deleted_by order by 1`,
      this.prisma.inventoryOrder.findMany({ where: { productionOrderId: op.id, deletedAt: null }, select: { oiNumber: true, status: true, processDate: true, createdAt: true, createdById: true, closedAt: true, _count: { select: { items: true } } }, orderBy: { oiNumber: 'asc' } }),
      this.prisma.productionOrder.findMany({ where: { plantId, deletedAt: null, opNumber: { in: [op.opNumber - 1, op.opNumber + 1] } }, select: { id: true, opNumber: true } }),
      // Últimas 10 OP cerradas del mismo cliente: rendimiento por producto y global, para el comparativo.
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        with ops as (
          select op.id, op.dispatch_order_id from production_order op
          where op.plant_id = ${plantId}::uuid and op.deleted_at is null and op.cliente_id = ${fila.cliente_id}::uuid and op.id <> ${op.id}::uuid
            and (op.cerrada_at is not null or op.status <> 'activo') and exists (select 1 from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)
          order by op.process_date desc, op.op_number desc limit 10),
        ent as (select o.id, (select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from dispatch_order_item i where i.dispatch_order_id = o.dispatch_order_id) + (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.dispatch_order_id = o.dispatch_order_id) kg from ops o),
        sal as (select e.production_order_id id, coalesce(nullif(cp.plu, ''), p.codigo) codigo, sum(e.neto_kg) kg, count(*)::int unds
                from rotulado_etiqueta e join production_order op on op.id = e.production_order_id join product p on p.id = e.product_id
                left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = op.cliente_id
                where e.production_order_id in (select id from ops) and e.deleted_at is null group by 1, 2)
        select s.codigo, count(*)::int ops, avg(case when en.kg > 0 then s.kg / en.kg * 100 end)::float rnd, avg(s.kg)::float kg, avg(s.unds)::float unds
        from sal s join ent en on en.id = s.id group by 1
        union all
        select '__total__', count(*)::int, avg(case when en.kg > 0 then t.kg / en.kg * 100 end)::float, avg(t.kg)::float, null
        from (select id, sum(kg) kg from sal group by id) t join ent en on en.id = t.id`,
      this.prisma.$queryRaw<{ n: number }[]>`
        select count(distinct e.product_id)::int n from rotulado_etiqueta e join production_order op on op.id = e.production_order_id
        where e.production_order_id = ${op.id}::uuid and e.deleted_at is null and not exists (select 1 from cliente_producto cp where cp.product_id = e.product_id and cp.cliente_id = op.cliente_id)`,
    ]);

    // Nombres (regla fantasma).
    const propia = await bitacoraOP(this.prisma, 'desposte', op.id);
    const idsUsuarios = new Set<string>([op.createdById, op.dispatchOrder.createdById]);
    if (op.cerradaById) idsUsuarios.add(op.cerradaById);
    propia.forEach((b) => idsUsuarios.add(b.userId));
    personal.forEach((p) => idsUsuarios.add(String(p.created_by)));
    tiendasPrep.forEach((t) => idsUsuarios.add(t.createdById));
    eliminadas.forEach((e) => e.deleted_by && idsUsuarios.add(String(e.deleted_by)));
    inventarios.forEach((i) => idsUsuarios.add(i.createdById));
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: [...idsUsuarios] } }, select: { id: true, fullName: true, role: true } });
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);

    const traslado = [
      ...entrada.map((e) => ({ codigo: NOMBRE_PIEZA[String(e.pieza)]?.codigo ?? '—', producto: NOMBRE_PIEZA[String(e.pieza)]?.nombre ?? String(e.pieza), piezas: num(e.piezas), kg: r2(num(e.kg)), kgCaliente: r2(num(e.kg_caliente)), conFrio: num(e.con_frio) })),
      ...externas.map((e) => ({ codigo: '—', producto: String(e.producto), piezas: num(e.piezas), kg: r2(num(e.kg)), kgCaliente: null as number | null, conFrio: num(e.piezas) })),
    ];
    const kgEntrada = traslado.reduce((s, t) => s + t.kg, 0);
    const piezasEntrada = traslado.reduce((s, t) => s + t.piezas, 0);
    const conFrio = traslado.reduce((s, t) => s + t.conFrio, 0);
    const canalesEquivalentes = entrada.reduce((s, e) => s + num(e.piezas) * (String(e.pieza) === 'canal' ? 1 : 0.5), 0) + externas.reduce((s, e) => s + num(e.piezas), 0);
    const hist = new Map(historico.map((h) => [String(h.codigo), { ops: num(h.ops), rnd: h.rnd == null ? null : r2(num(h.rnd)), kg: r2(num(h.kg)), unds: h.unds == null ? null : r1(num(h.unds)) }]));
    const produccion = salida.map((s) => {
      const kg = num(s.kg);
      const rnd = kgEntrada > 0 ? r2((kg / kgEntrada) * 100) : null;
      const porCanal = s.piezas_por_canal == null ? null : num(s.piezas_por_canal);
      // Solo tiene sentido en empaque al vacío (una unidad = una pieza); a granel la unidad es la canastilla.
      const esperadas = porCanal && canalesEquivalentes && /VAC/i.test(String(s.empaque)) ? Math.round(porCanal * canalesEquivalentes) : null;
      const h = hist.get(String(s.codigo));
      return {
        codigo: String(s.codigo),
        producto: String(s.nombre),
        categoria: s.categoria ? String(s.categoria) : null,
        empaque: String(s.empaque),
        sinPlu: !!s.sin_plu,
        canastillas: num(s.canastillas),
        unds: num(s.unds),
        kg: r2(kg),
        rnd,
        esperadas,
        diferencia: esperadas == null ? null : num(s.unds) - esperadas,
        retomas: num(s.retomas),
        sobrantes: num(s.sobrantes),
        primera: isoT(s.primera as Date),
        ultima: isoT(s.ultima as Date),
        historico: h ? { ops: h.ops, rnd: h.rnd, diferenciaRnd: h.rnd != null && rnd != null ? r2(rnd - h.rnd) : null } : null,
      };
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

    // Bitácora sintetizada de la OP (no existe tabla propia): registro, OD, preparación, etiquetado, eliminaciones, OI, OT/DC, cierre.
    const bitacora: { fecha: string; usuario: string; accion: string; detalle: string }[] = [];
    const anotar = (fecha: Date | null | undefined, userId: string | null, accion: string, detalle: string) => {
      if (!fecha || (userId && ocultos.has(userId))) return;
      bitacora.push({ fecha: fecha.toISOString(), usuario: userId ? (nombre.get(userId) ?? '—') : '—', accion, detalle });
    };
    anotar(op.dispatchOrder.createdAt, op.dispatchOrder.createdById, 'traslado', `Orden de traslado OD${op.dispatchOrder.odNumber} a sala (${piezasEntrada} piezas · ${kgTxt(kgEntrada)})`);
    // Bitácora propia (Registrar/Editar 2.0) si existe; si no, el registro se sintetiza.
    if (!propia.some((b) => b.accion === 'creada')) anotar(op.createdAt, op.createdById, 'creada', `OP${op.opNumber} registrada para ${fila.cliente}, proceso ${iso(fila.process_date)}`);
    for (const b of propia) anotar(b.createdAt, b.userId, b.accion, b.motivo ? `${b.detalle} · Motivo: ${b.motivo}` : b.detalle);
    for (const t of tiendasPrep) anotar(t.createdAt, t.createdById, 'preparacion', `${t.cantidad} canales para ${t.tienda.codigo} · ${t.tienda.nombre}`);
    if (fila.primera) anotar(fila.primera, null, 'etiquetado', 'Primera etiqueta impresa');
    for (const e of eliminadas) anotar(e.deleted_at as Date, e.deleted_by ? String(e.deleted_by) : null, 'eliminadas', `${num(e.n)} ${num(e.n) === 1 ? 'etiqueta eliminada' : 'etiquetas eliminadas'} (${kgTxt(num(e.kg))})`);
    for (const i of inventarios) anotar(i.createdAt, i.createdById, 'inventario', `Orden de inventario OI${i.oiNumber} (${i._count.items} canastillas)${i.closedAt ? ' · cerrada' : ''}`);
    for (const s of salidaTrazas) anotar(s.fecha as Date, null, String(s.tipo) === 'ot' ? 'traslado_proceso' : 'despacho', `${String(s.tipo) === 'ot' ? `Traslado a proceso OT${num(s.numero)}` : `Despacho DC${num(s.numero)}${s.destino ? ` → ${String(s.destino)}` : ''}`}: ${num(s.canastillas)} canastillas · ${kgTxt(num(s.kg))}`);
    if (fila.ultima) anotar(fila.ultima, null, 'etiquetado', 'Última etiqueta impresa');
    if (!propia.some((b) => b.accion === 'cerrada')) anotar(op.cerradaAt, op.cerradaById, 'cerrada', 'Orden cerrada por el supervisor');
    bitacora.sort((a, b) => b.fecha.localeCompare(a.fecha));

    const avisos = [...base.avisos];
    if (num(pluFaltantes[0]?.n)) avisos.push({ texto: `${num(pluFaltantes[0].n)} productos no tienen PLU del cliente (salen con el código general).`, grave: false });
    if (histTotal?.rnd != null && base.rendimiento != null && Math.abs(base.rendimiento - histTotal.rnd) > 5) avisos.push({ texto: `Rendimiento ${base.rendimiento} % vs ${histTotal.rnd} % promedio de las últimas ${histTotal.ops} OP del cliente.`, grave: false });
    if (conFrio < piezasEntrada) avisos.push({ texto: `${piezasEntrada - conFrio} canales entraron con el peso en caliente (no se repesaron en Canal Fría): el rendimiento se mide contra caliente.`, grave: false });

    return {
      ...base,
      tipo: 'desposte' as const,
      clienteNit: op.cliente.nit,
      productoTerminado: 'POSTAS DE RES',
      fechasSacrificio: op.fechaSacrificio ? [iso(op.fechaSacrificio)!] : fechas.map((f) => iso(f.fecha)!),
      fechaIngreso: base.fecha,
      creadaPor: nombre.get(op.createdById) ?? '—',
      cerradaPor: op.cerradaById ? (nombre.get(op.cerradaById) ?? '—') : null,
      anterior: vecinos.find((v) => v.opNumber === op.opNumber - 1) ?? null,
      siguiente: vecinos.find((v) => v.opNumber === op.opNumber + 1) ?? null,
      traslado,
      totalesTraslado: { piezas: piezasEntrada, kg: r2(kgEntrada), canalesEquivalentes: r1(canalesEquivalentes), conFrio },
      produccion,
      porCategoria: porGrupo((p) => p.categoria ?? 'SIN CATEGORÍA'),
      porEmpaque: porGrupo((p) => p.empaque),
      totales: {
        canastillas: fila.canast_cerradas,
        unds: produccion.reduce((s, p) => s + p.unds, 0),
        kg: r2(kgSalida),
        mermaKg: r2(kgSalida - kgEntrada),
        mermaPct: kgEntrada > 0 ? r2(((kgSalida - kgEntrada) / kgEntrada) * 100) : null,
        esperadas: produccion.some((p) => p.esperadas != null) ? produccion.reduce((s, p) => s + (p.esperadas ?? 0), 0) : null,
      },
      comparativo: histTotal ? { ops: histTotal.ops, rnd: histTotal.rnd, kgPromedio: histTotal.kg } : null,
      personal: personalSalida,
      porHora: porHora.map((h) => ({ hora: (h.hora as Date).toISOString(), etiquetas: num(h.etiquetas), kg: r2(num(h.kg)) })),
      salida: {
        documentos: salidaTrazas.map((s) => ({ tipo: String(s.tipo) as 'ot' | 'dc', numero: num(s.numero), fecha: iso(s.fecha as Date)!, estado: String(s.estado), destino: s.destino ? String(s.destino) : null, canastillas: num(s.canastillas), kg: r2(num(s.kg)), productos: num(s.productos) })),
        bodegas: bodegas.map((b) => ({ bodega: String(b.bodega), etiquetas: num(b.etiquetas), kg: r2(num(b.kg)), canastillas: num(b.canastillas) })),
        enInventario: Math.max(0, fila.canast_cerradas - fila.trasladadas - fila.despachadas),
        inventarios: inventarios.map((i) => ({ oi: i.oiNumber, estado: i.status, fecha: iso(i.processDate), canastillas: i._count.items, cerrada: !!i.closedAt })),
      },
      tiendasPreparacion: tiendasPrep.map((t) => ({ codigo: t.tienda.codigo, nombre: t.tienda.nombre, canales: t.cantidad })),
      bitacora,
      avisos,
      rangos: RANGOS_DESPOSTE,
    };
  }

  /** Consolidado del periodo: por cliente y por producto, con el periodo anterior de igual duración. */
  async consolidado(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    if (!esFecha(desdeParam) || !esFecha(hastaParam)) throw new BadRequestException('Indica desde y hasta (AAAA-MM-DD).');
    if (desdeParam > hastaParam) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    const dias = Math.round((Date.parse(hastaParam) - Date.parse(desdeParam)) / 86_400_000) + 1;
    const antHasta = new Date(Date.parse(desdeParam) - 86_400_000).toISOString().slice(0, 10);
    const antDesde = new Date(Date.parse(antHasta) - (dias - 1) * 86_400_000).toISOString().slice(0, 10);
    const hoy = plantToday();
    const consulta = (desde: string, hasta: string) =>
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select c.concepto cliente, coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) producto, p.categoria,
               count(distinct op.id)::int ops, count(*)::int unds, coalesce(sum(e.neto_kg), 0)::float kg,
               count(distinct case when k.cerrada_at is not null then e.canastilla_id end)::int canastillas
        from rotulado_etiqueta e
        join production_order op on op.id = e.production_order_id
        join cliente c on c.id = op.cliente_id
        join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = op.cliente_id
        left join rotulado_canastilla k on k.id = e.canastilla_id
        where op.plant_id = ${ctx.plantId}::uuid and op.deleted_at is null and e.deleted_at is null
          and op.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
        group by 1, 2, 3, 4 order by 1, 7 desc`;
    const [actual, anterior, filas, filasAnt] = await Promise.all([consulta(desdeParam, hastaParam), consulta(antDesde, antHasta), this.filas(ctx.plantId, { desde: desdeParam, hasta: hastaParam, cliente: filtroCliente }), this.filas(ctx.plantId, { desde: antDesde, hasta: antHasta, cliente: filtroCliente })]);
    const ops = filas.map((f) => this.resumir(f, hoy));
    const porCliente = new Map<string, { cliente: string; ops: number; canales: number; kgEntrada: number; kgSalida: number; etiquetas: number; canastillas: number; eliminadas: number; retomas: number; avisos: number; graves: number; minutos: number }>();
    for (const o of ops) {
      const c = porCliente.get(o.cliente) ?? { cliente: o.cliente, ops: 0, canales: 0, kgEntrada: 0, kgSalida: 0, etiquetas: 0, canastillas: 0, eliminadas: 0, retomas: 0, avisos: 0, graves: 0, minutos: 0 };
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
      porCliente.set(o.cliente, c);
    }
    const kgEntradaCliente = (cl: string) => porCliente.get(cl)?.kgEntrada ?? 0;
    const antPorProducto = new Map(anterior.map((a) => [`${a.cliente}|${a.codigo}`, { kg: num(a.kg), unds: num(a.unds) }]));
    const productos = actual.map((a) => {
      const kg = num(a.kg);
      const ant = antPorProducto.get(`${a.cliente}|${a.codigo}`);
      const kgEnt = kgEntradaCliente(String(a.cliente));
      return { cliente: String(a.cliente), codigo: String(a.codigo), producto: String(a.producto), categoria: a.categoria ? String(a.categoria) : null, ops: num(a.ops), unds: num(a.unds), canastillas: num(a.canastillas), kg: r2(kg), rnd: kgEnt > 0 ? r2((kg / kgEnt) * 100) : null, anteriorKg: ant ? r2(ant.kg) : null, variacionPct: ant && ant.kg > 0 ? r1(((kg - ant.kg) / ant.kg) * 100) : null };
    });
    const total = (xs: ReturnType<typeof this.resumir>[]) => ({ ops: xs.length, canales: xs.reduce((s, o) => s + o.canales, 0), kgEntrada: r2(xs.reduce((s, o) => s + o.kgEntrada, 0)), kgSalida: r2(xs.reduce((s, o) => s + o.kgEtiquetado, 0)), etiquetas: xs.reduce((s, o) => s + o.etiquetas, 0), canastillas: xs.reduce((s, o) => s + o.canastillas.cerradas, 0), eliminadas: xs.reduce((s, o) => s + o.eliminadas, 0), retomas: xs.reduce((s, o) => s + o.retomas, 0) });
    const t = total(ops);
    const ta = total(filasAnt.map((f) => this.resumir(f, hoy)));
    const rnd = (x: { kgEntrada: number; kgSalida: number }) => (x.kgEntrada > 0 ? r2((x.kgSalida / x.kgEntrada) * 100) : null);
    return {
      desde: desdeParam,
      hasta: hastaParam,
      cliente: filtroCliente,
      anterior: { desde: antDesde, hasta: antHasta, ...ta, rendimiento: rnd(ta) },
      totales: { ...t, rendimiento: rnd(t), kgHora: (() => { const min = ops.reduce((s, o) => s + (o.tiempos.duracionMin ?? 0), 0); return min > 0 ? r1(t.kgSalida / (min / 60)) : null; })() },
      clientes: [...porCliente.values()].map((c) => ({ ...c, kgEntrada: r2(c.kgEntrada), kgSalida: r2(c.kgSalida), rendimiento: rnd(c), kgHora: c.minutos > 0 ? r1(c.kgSalida / (c.minutos / 60)) : null })).sort((a, b) => b.kgSalida - a.kgSalida),
      productos,
      ops: ops.map((o) => ({ id: o.id, op: o.op, od: o.od, cliente: o.cliente, fecha: o.fecha, estadoReal: o.estadoReal, canales: o.canales, kgEntrada: o.kgEntrada, kgEtiquetado: o.kgEtiquetado, rendimiento: o.rendimiento, etiquetas: o.etiquetas, avisos: o.avisos.length, graves: o.avisos.filter((a) => a.grave).length, duracionMin: o.tiempos.duracionMin, kgHora: o.tiempos.kgHora })),
    };
  }
}
