import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { codigoAnimal, consecutivoBasesDia, consecutivoBasesSemana, turnoDiario } from '../../common/turno-semanal';

export const MODULO_INFORME_SACRIFICIO = '/recibo-materia-prima/informe-sacrificio';
export const MODULO_CONSOLIDADO_HISTORICO = '/recibo-materia-prima/consolidado-historico';
export const MODULO_CONSULTAR_ANIMAL = '/recibo-materia-prima/consultar-animal';
export const MODULO_INFORME_DESPOSTE = '/orden-produccion/informe-desposte';

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
/** Sebo por res para el reporte de beneficio (no se pesa en planta). */
const SEBO_KG_POR_RES = 7;

@Injectable()
export class InformesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 02.0 Informe sacrificio: lista de órdenes de beneficio (OB) por rango de fecha de proceso y
   * cliente, con lo recibido (guías, proveedor, procedencia, animales) y lo producido
   * (sacrificados, canales pesadas, kg canal caliente).
   */
  async sacrificio(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_SACRIFICIO);
    // Sin parámetros se consulta hoy; con parámetros, deben ser fechas completas
    // (una fecha a medio escribir no debe convertirse en "hoy" silenciosamente).
    const hoy = plantToday();
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? hoy;
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const plantId = ctx.plantId;
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    // Periodo anterior de la misma duración, para las variaciones del panel.
    const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1;
    const sumarDias = (f: string, n: number) => new Date(Date.parse(f) + n * 86_400_000).toISOString().slice(0, 10);
    const antDesde = sumarDias(desde, -dias);
    const antHasta = sumarDias(desde, -1);
    const histDesde = sumarDias(desde, -120);

    const [filas, clientes, anterior, historicoProveedor] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select ob.reference, ob.date, ob.cliente, ob.guias, ob.animal_count, ob.status::text status, ob.observaciones,
               ob.pieles_cerrada_at, ob.canal_caliente_cerrada_at, ob.created_at,
               (select string_agg(distinct pe.proveedor, ', ') from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null) proveedor,
               (select string_agg(distinct pe.procedencia, ', ') from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null) procedencia,
               (select coalesce(sum(pe.peso_total_kg), 0) from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null)::float kg_pie,
               (select count(*) from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null and upper(pe.tipo_animal) like 'MACHO%')::int machos,
               (select count(*) from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null and upper(pe.tipo_animal) like 'HEMBRA%')::int hembras,
               (select count(*) from orden_beneficio_evento e where e.orden_beneficio_id = ob.id)::int sacrificados,
               (select count(*) from orden_beneficio_evento e where e.orden_beneficio_id = ob.id and e.pielado_at is not null)::int pieles,
               (select coalesce(sum(e.peso_piel_kg), 0) from orden_beneficio_evento e where e.orden_beneficio_id = ob.id)::float kg_piel,
               (select count(*) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id = ob.id)::int piezas,
               (select count(distinct e.id) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id = ob.id)::int con_canal,
               (select coalesce(sum(cp.peso_kg), 0) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id = ob.id)::float kg_canal,
               (select min(e.stunned_at) from orden_beneficio_evento e where e.orden_beneficio_id = ob.id) box_inicio,
               (select extract(epoch from max(e.stunned_at) - min(e.stunned_at)) from orden_beneficio_evento e where e.orden_beneficio_id = ob.id)::float box_segundos,
               (select extract(epoch from max(cp.weighed_at) - min(cp.weighed_at)) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id = ob.id)::float canal_segundos
        from orden_beneficio ob
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null
          and ob.date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or ob.cliente = ${filtroCliente})
        order by ob.date desc, ob.reference desc`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct cliente from orden_beneficio where plant_id = ${plantId}::uuid and deleted_at is null order by 1`,
      // Periodo anterior (misma duración): totales para las variaciones del panel.
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        with o as (
          select ob.id from orden_beneficio ob
          where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null
            and ob.date between ${plantDateOnly(antDesde)} and ${plantDateOnly(antHasta)}
            and (${filtroCliente}::text is null or ob.cliente = ${filtroCliente}))
        select (select count(*) from o)::int ordenes,
               (select count(*) from orden_beneficio_evento e where e.orden_beneficio_id in (select id from o))::int reses,
               (select coalesce(sum(pe.peso_total_kg), 0) from peso_en_pie pe where pe.orden_beneficio_id in (select id from o) and pe.deleted_at is null)::float kg_pie,
               (select coalesce(sum(cp.peso_kg), 0) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id in (select id from o))::float kg_canal,
               (select coalesce(sum(e.peso_piel_kg), 0) from orden_beneficio_evento e where e.orden_beneficio_id in (select id from o))::float kg_piel`,
      // Referencia por proveedor: rendimiento de sus órdenes de los 120 días anteriores al rango.
      this.prisma.$queryRaw<{ proveedor: string; ordenes: number; rendimiento: number | null }[]>`
        with o as (
          select ob.id, (select string_agg(distinct pe.proveedor, ', ') from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null) proveedor,
                 (select coalesce(sum(pe.peso_total_kg), 0) from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null)::float kg_pie,
                 (select coalesce(sum(cp.peso_kg), 0) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id = ob.id)::float kg_canal
          from orden_beneficio ob
          where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and ob.date between ${plantDateOnly(histDesde)} and ${plantDateOnly(antHasta)})
        select proveedor, count(*)::int ordenes, (sum(kg_canal) / nullif(sum(kg_pie), 0) * 100)::float rendimiento
        from o where proveedor is not null and kg_pie > 0 and kg_canal > 0 group by proveedor`,
    ]);

    const ant = anterior[0] ?? {};
    const antKgPie = num(ant.kg_pie);
    const antKgCanal = num(ant.kg_canal);
    const refProveedor = new Map(historicoProveedor.map((h) => [h.proveedor, { ordenes: h.ordenes, rendimiento: h.rendimiento == null ? null : Number(h.rendimiento) }]));
    const ahora = Date.now();

    return {
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: clientes.map((c) => c.cliente),
      anterior: {
        desde: antDesde,
        hasta: antHasta,
        ordenes: num(ant.ordenes),
        reses: num(ant.reses),
        kgPie: antKgPie,
        kgCanal: antKgCanal,
        kgPiel: num(ant.kg_piel),
        rendimiento: antKgPie > 0 && antKgCanal > 0 ? (antKgCanal / antKgPie) * 100 : null,
      },
      filas: filas.map((f) => {
        const kgPie = num(f.kg_pie);
        const kgCanal = num(f.kg_canal);
        const sacrificados = num(f.sacrificados);
        const boxSeg = f.box_segundos == null ? null : num(f.box_segundos);
        const canalSeg = f.canal_segundos == null ? null : num(f.canal_segundos);
        const proveedor = f.proveedor ? String(f.proveedor) : null;
        const ref = proveedor ? refProveedor.get(proveedor) : undefined;
        const activa = String(f.status) === 'activo';
        return {
          ob: num(f.reference),
          fecha: (f.date as Date).toISOString().slice(0, 10),
          cliente: String(f.cliente),
          proveedor,
          procedencia: f.procedencia ? String(f.procedencia) : null,
          guias: (f.guias as string[]) ?? [],
          animales: num(f.animal_count),
          machos: num(f.machos),
          hembras: num(f.hembras),
          sacrificados,
          pieles: num(f.pieles),
          kgPiel: num(f.kg_piel),
          piezas: num(f.piezas),
          /** Animales con al menos una canal pesada. */
          conCanal: num(f.con_canal),
          kgPie,
          kgCanal,
          rendimiento: kgPie > 0 && kgCanal > 0 ? (kgCanal / kgPie) * 100 : null,
          /** Rendimiento histórico del proveedor (120 días antes del rango) y con cuántas órdenes. */
          referenciaProveedor: ref?.rendimiento != null ? { rendimiento: ref.rendimiento, ordenes: ref.ordenes } : null,
          estado: String(f.status),
          cerrada: !!f.canal_caliente_cerrada_at,
          pielesCerrada: !!f.pieles_cerrada_at,
          /** Horas que lleva activa desde su creación (solo si sigue activa). */
          horasAbierta: activa ? Math.floor((ahora - (f.created_at as Date).getTime()) / 3_600_000) : null,
          // Digitación posterior: 5 o más reses tumbadas (o canales pesadas) en menos de 20 s por res.
          digitadaPosterior: sacrificados >= 5 && ((boxSeg != null && boxSeg < sacrificados * 20) || (canalSeg != null && num(f.con_canal) >= 5 && canalSeg < num(f.con_canal) * 20)),
          observaciones: f.observaciones ? String(f.observaciones) : null,
        };
      }),
    };
  }

  /**
   * 02.0 Informe consolidado histórico: una fila por lote de sacrificio (histórico de beneficio:
   * el Excel de la planta más las OB que ya terminaron Canal Caliente) entre `desde` y `hasta`,
   * opcionalmente de un firmador. Reses por tipo, piel, peso en pie, peso en caliente y promedio.
   */
  async consolidadoHistorico(ctx: AuthContext, desdeParam?: string, hastaParam?: string, firmador?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSOLIDADO_HISTORICO);
    const hoy = plantToday();
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? hoy;
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const plantId = ctx.plantId;
    const filtroFirmador = firmador?.trim() ? firmador.trim() : null;

    const [filas, firmadores] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select h.id, h.fecha, h.proveedor, h.firmador, h.cliente, h.granja, h.municipio, h.guia_ica, h.lote,
               h.novillo, h.novilla, h.vaca, h.toro, h.bufalo, h.pieles,
               h.peso_pie_kg::float peso_pie_kg, h.peso_caliente_kg::float peso_caliente_kg,
               (h.orden_beneficio_id is not null) de_orden
        from historico_beneficio h
        where h.plant_id = ${plantId}::uuid and h.deleted_at is null
          and h.fecha between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroFirmador}::text is null or h.firmador = ${filtroFirmador})
        order by h.fecha asc, h.lote asc nulls last, h.created_at asc`,
      this.prisma.$queryRaw<{ firmador: string }[]>`
        select distinct firmador from historico_beneficio
        where plant_id = ${plantId}::uuid and deleted_at is null and firmador is not null and firmador <> ''
        order by 1`,
    ]);

    const r1 = (n: number) => Math.round(n * 10) / 10;
    const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    return {
      desde,
      hasta,
      firmador: filtroFirmador,
      firmadores: firmadores.map((f) => f.firmador),
      filas: filas.map((f) => {
        const reses = { novillo: num(f.novillo), novilla: num(f.novilla), vaca: num(f.vaca), toro: num(f.toro), bufalo: num(f.bufalo) };
        const totales = reses.novillo + reses.novilla + reses.vaca + reses.toro + reses.bufalo;
        const pecKg = f.peso_caliente_kg == null ? null : num(f.peso_caliente_kg);
        return {
          id: f.id as string,
          fecha: (f.fecha as Date).toISOString().slice(0, 10),
          proveedor: texto(f.proveedor),
          firmador: texto(f.firmador),
          cliente: texto(f.cliente),
          procedencia: texto(f.granja),
          municipio: texto(f.municipio),
          guia: texto(f.guia_ica),
          lote: f.lote == null ? null : num(f.lote),
          ...reses,
          totales,
          pielKg: f.pieles == null ? null : num(f.pieles),
          pepKg: f.peso_pie_kg == null ? null : num(f.peso_pie_kg),
          pecKg,
          promKg: pecKg != null && totales > 0 ? r1(pecKg / totales) : null,
          deOrden: Boolean(f.de_orden),
        };
      }),
    };
  }

  /**
   * REPORTE BENEFICIO DE ANIMALES de una orden (mismo contenido que el informe de PLANTA): guías
   * con su proveedor y procedencia codificados, y por animal la guía, referencia, tipo, código de
   * báscula en pie (AASSTTTT), turno, gancho, PEP, PEC, PECF, piel, rendimiento y la logística de
   * Canal Caliente (observación, cava y destino). El PEP es el peso individual de Peso en Pie: el
   * animal N de la orden es el N de su guía (desplazado si la guía se repartió en varias órdenes).
   */
  async sacrificioDetalle(ctx: AuthContext, obParam: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_SACRIFICIO);
    return this.detalleOrden(ctx, obParam);
  }

  /**
   * 01.6 Informe desposte: órdenes de producción (OP) con su orden de traslado de M.P. a sala
   * (la OD a proceso que se pistolea en Canal Fría), cliente, fecha de proceso y estado, más lo
   * que entró (canales y kg) y lo que salió etiquetado, por rango de fecha de proceso.
   */
  async desposte(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const plantId = ctx.plantId;
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    const [filas, clientes] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select op.id, op.op_number, op.process_date, op.status::text status, op.cerrada_at, od.od_number, c.concepto cliente,
               ((select count(*) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select count(*) from canal_receipt_item r where r.dispatch_order_id = od.id))::int canales,
               ((select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.dispatch_order_id = od.id))::float kg_entrada,
               (select count(*) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int etiquetas,
               (select coalesce(sum(e.neto_kg), 0) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::float kg_etiquetado,
               (select count(distinct e.product_id) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int productos
        from production_order op
        join dispatch_order od on od.id = op.dispatch_order_id
        join cliente c on c.id = op.cliente_id
        where op.plant_id = ${plantId}::uuid and op.deleted_at is null
          and op.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
        order by op.process_date desc, op.op_number desc`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct c.concepto cliente from production_order op join cliente c on c.id = op.cliente_id where op.plant_id = ${plantId}::uuid and op.deleted_at is null order by 1`,
    ]);
    return {
      tipo: 'desposte' as const,
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: clientes.map((c) => c.cliente),
      filas: filas.map((f) => {
        const kgEntrada = num(f.kg_entrada);
        const kgEtiquetado = num(f.kg_etiquetado);
        return {
          id: String(f.id),
          op: num(f.op_number),
          od: num(f.od_number),
          cliente: String(f.cliente),
          fecha: (f.process_date as Date).toISOString().slice(0, 10),
          // Cerrada si el supervisor la cerró o ya no está activa.
          cerrada: !!f.cerrada_at || String(f.status) !== 'activo',
          estado: String(f.status),
          canales: num(f.canales),
          kgEntrada,
          etiquetas: num(f.etiquetas),
          productos: num(f.productos),
          kgEtiquetado,
          rendimiento: kgEntrada > 0 && kgEtiquetado > 0 ? (kgEtiquetado / kgEntrada) * 100 : null,
        };
      }),
    };
  }

  /**
   * Informe de producción de una OP (icono de la hoja en Informe desposte): cliente y producto
   * terminado, consecutivo OP-OD, fechas, lote y estado; lo que entró por la orden de traslado de
   * M.P. a sala (canales por tipo, piezas y kg) y lo que salió del desposte por producto
   * (canastillas cerradas, unidades = etiquetas, kg y % sobre la entrada), con totales y merma.
   */
  async desposteDetalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    const op = await this.prisma.productionOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, opNumber: true, registrationDate: true, processDate: true, status: true, cerradaAt: true, createdAt: true,
        cliente: { select: { concepto: true, nit: true } },
        dispatchOrder: { select: { id: true, odNumber: true, processDate: true } },
      },
    });
    if (!op) throw new NotFoundException('La orden de producción no existe.');
    const odId = op.dispatchOrder.id;
    const [entrada, externas, salida, fechas, canastillas] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select e.canal_tipo::text canal_tipo, cp.pieza::text pieza, count(*)::int piezas, coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0)::float kg
        from dispatch_order_item i
        join canal_pieza cp on cp.id = i.canal_pieza_id
        join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id
        where i.dispatch_order_id = ${odId}::uuid
        group by 1, 2 order by 2`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(r.producto_externo, 'CANAL RECIBIDA') producto, count(*)::int piezas, coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0)::float kg
        from canal_receipt_item r where r.dispatch_order_id = ${odId}::uuid group by 1 order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) nombre, p.categoria, e.empaque,
               count(*)::int unds,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas,
               coalesce(sum(e.neto_kg), 0)::float kg
        from rotulado_etiqueta e
        join production_order op on op.id = e.production_order_id
        join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = op.cliente_id
        left join rotulado_canastilla c on c.id = e.canastilla_id
        where e.production_order_id = ${op.id}::uuid and e.deleted_at is null
        group by 1, 2, 3, 4 order by 1`,
      this.prisma.$queryRaw<{ fecha: Date }[]>`
        select distinct ob.date fecha
        from dispatch_order_item i
        join canal_pieza cp on cp.id = i.canal_pieza_id
        join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id
        join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where i.dispatch_order_id = ${odId}::uuid
        union select distinct r.fecha_beneficio from canal_receipt_item r where r.dispatch_order_id = ${odId}::uuid and r.fecha_beneficio is not null
        order by 1`,
      this.prisma.rotuladoCanastilla.count({ where: { productionOrderId: op.id, cerradaAt: { not: null } } }),
    ]);

    const NOMBRE: Record<string, { codigo: string; nombre: string }> = {
      canal: { codigo: '10001', nombre: 'CANAL COMPLETA DE RES' },
      cizq: { codigo: '10002', nombre: 'MEDIA CANAL CON COLA DE RES' },
      cder: { codigo: '10003', nombre: 'MEDIA CANAL SR DE RES' },
    };
    const traslado = [
      ...entrada.map((e) => ({ codigo: NOMBRE[String(e.pieza)]?.codigo ?? '—', producto: NOMBRE[String(e.pieza)]?.nombre ?? String(e.pieza), piezas: num(e.piezas), kg: num(e.kg) })),
      ...externas.map((e) => ({ codigo: '—', producto: String(e.producto), piezas: num(e.piezas), kg: num(e.kg) })),
    ];
    const kgEntrada = traslado.reduce((s, t) => s + t.kg, 0);
    const piezasEntrada = traslado.reduce((s, t) => s + t.piezas, 0);
    const produccion = salida.map((s) => {
      const kg = num(s.kg);
      return { codigo: String(s.codigo), producto: String(s.nombre), categoria: s.categoria ? String(s.categoria) : null, empaque: String(s.empaque), canastillas: num(s.canastillas), unds: num(s.unds), kg, rnd: kgEntrada > 0 ? (kg / kgEntrada) * 100 : null };
    });
    const kgSalida = produccion.reduce((s, p) => s + p.kg, 0);
    const d = (x: Date) => x.toISOString().slice(0, 10);
    return {
      tipo: 'desposte' as const,
      id: op.id,
      op: op.opNumber,
      od: op.dispatchOrder.odNumber,
      cliente: op.cliente.concepto,
      clienteNit: op.cliente.nit,
      productoTerminado: 'POSTAS DE RES',
      fechasSacrificio: fechas.map((f) => d(f.fecha)),
      fechaIngreso: d(op.processDate),
      fechaRegistro: d(op.registrationDate),
      cerrada: !!op.cerradaAt || op.status !== 'activo',
      cerradaAt: op.cerradaAt?.toISOString() ?? null,
      traslado,
      totalesTraslado: { piezas: piezasEntrada, kg: kgEntrada },
      produccion,
      totales: {
        canastillas,
        unds: produccion.reduce((s, p) => s + p.unds, 0),
        kg: kgSalida,
        mermaKg: kgSalida - kgEntrada,
        mermaPct: kgEntrada > 0 ? ((kgSalida - kgEntrada) / kgEntrada) * 100 : null,
      },
    };
  }

  /**
   * Informe detallado de embalaje: una fila por **canastilla** de la OP (la madre de sus paquetes),
   * en el orden en que se cerraron (código de barras de la canastilla, producto, paquetes, peso
   * neto, operario que la cerró, tienda), con totales generales y por producto. Los paquetes no se
   * listan: los que aún no están en ninguna canastilla (anteriores) se agrupan por producto y tienda.
   */
  async desposteEmbalaje(ctx: AuthContext, id: string) {
    const detalle = await this.desposteDetalle(ctx, id);
    const [filas, asignacion] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
      with et as (
        select e.*, coalesce(nullif(cp.plu, ''), p.codigo) producto_codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) producto,
               u.document_id operario_documento, u.full_name operario, t.codigo tienda_codigo, t.nombre tienda
        from rotulado_etiqueta e
        join production_order op on op.id = e.production_order_id
        join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = op.cliente_id
        join app_user u on u.id = e.created_by
        join cliente_tienda t on t.id = e.tienda_id
        where e.production_order_id = ${detalle.id}::uuid and e.deleted_at is null
      )
      select c.id::text id, c.codigo, c.numero pieza, et.producto_codigo, et.producto,
             (array_agg(et.empaque order by et.created_at))[1] empaque,
             count(*)::int unds, sum(et.neto_kg)::float neto_kg,
             coalesce(c.bruto_kg, sum(et.bruto_kg))::float bruto_kg, coalesce(c.tara_kg, 0)::float tara_kg,
             coalesce(c.cerrada_at, max(et.created_at)) fecha, c.estacion, bool_or(et.sobrante) sobrante,
             coalesce(uc.document_id, (array_agg(et.operario_documento order by et.created_at))[1]) operario_documento,
             coalesce(uc.full_name, (array_agg(et.operario order by et.created_at))[1]) operario,
             et.tienda_codigo, et.tienda, c.numero canastilla, c.codigo canastilla_codigo, c.cerrada_at canastilla_cerrada
      from et
      join rotulado_canastilla c on c.id = et.canastilla_id
      left join app_user uc on uc.id = c.cerrada_by
      group by c.id, c.codigo, c.numero, c.bruto_kg, c.tara_kg, c.cerrada_at, c.estacion, uc.document_id, uc.full_name,
               et.producto_codigo, et.producto, et.tienda_codigo, et.tienda
      union all
      select 'suelto-' || et.product_id::text || '-' || et.tienda_id::text, null, 0, et.producto_codigo, et.producto,
             (array_agg(et.empaque order by et.created_at))[1],
             count(*)::int, sum(et.neto_kg)::float, sum(et.bruto_kg)::float, sum(et.tara_kg)::float,
             max(et.created_at), null, bool_or(et.sobrante),
             (array_agg(et.operario_documento order by et.created_at))[1], (array_agg(et.operario order by et.created_at))[1],
             et.tienda_codigo, et.tienda, null, null, null
      from et
      where et.canastilla_id is null
      group by et.product_id, et.tienda_id, et.producto_codigo, et.producto, et.tienda_codigo, et.tienda
      order by fecha, codigo`,
      this.prisma.productionOrderTienda.findMany({
        where: { productionOrderId: detalle.id },
        select: { cantidad: true, tienda: { select: { codigo: true, nombre: true, ciudad: true } } },
        orderBy: { tienda: { codigo: 'asc' } },
      }),
    ]);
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
      sobrante: !!f.sobrante,
      operarioDocumento: f.operario_documento ? String(f.operario_documento) : null,
      operario: String(f.operario),
      tiendaCodigo: String(f.tienda_codigo),
      tienda: String(f.tienda),
      canastilla: f.canastilla == null ? null : num(f.canastilla),
      canastillaCodigo: f.canastilla_codigo ? String(f.canastilla_codigo) : null,
      canastillaCerrada: !!f.canastilla_cerrada,
    }));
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
      // Canales repartidas a cada tienda en la preparación (el clip), para el informe x tiendas.
      tiendas: asignacion.map((a) => ({ codigo: a.tienda.codigo, nombre: a.tienda.nombre, ciudad: a.tienda.ciudad, canales: a.cantidad })),
      // UNIDADES = etiquetas impresas; EMPAQUES = suma de unidades; merma sobre los kg que entraron a sala.
      totalesEtiquetas: { etiquetas: etiquetas.length, unds, kg, mermaKg: kg - kgEntrada, mermaPct: kgEntrada > 0 ? ((kg - kgEntrada) / kgEntrada) * 100 : null },
    };
  }

  /** Invierte el código AASSTTTT: orden de beneficio (referencia) y secuencia del animal en ella. */
  async ubicarAnimal(ctx: AuthContext, codigoParam: string) {
    const codigo = codigoParam.trim();
    if (!/^\d{8}$/.test(codigo)) throw new BadRequestException('El código del animal tiene 8 dígitos: año, semana y número semanal (ej. 26500029).');
    const anio = 2000 + Number(codigo.slice(0, 2));
    const semana = Number(codigo.slice(2, 4));
    const numero = Number(codigo.slice(4));
    if (semana < 1 || semana > 53 || numero < 1) throw new BadRequestException('Código de animal inválido.');

    // Lunes de la semana ISO: el 4 de enero siempre cae en la semana 1.
    const enero4 = new Date(Date.UTC(anio, 0, 4));
    const lunes1 = new Date(enero4.getTime() - ((enero4.getUTCDay() + 6) % 7) * 86_400_000);
    const lunes = new Date(lunes1.getTime() + (semana - 1) * 7 * 86_400_000);
    const domingo = new Date(lunes.getTime() + 6 * 86_400_000);

    const ordenes = await this.prisma.ordenBeneficio.findMany({
      where: { plantId: ctx.plantId, deletedAt: null, date: { gte: lunes, lte: domingo } },
      orderBy: [{ date: 'asc' }, { reference: 'asc' }],
      select: { reference: true, animalCount: true },
    });
    let base = 0;
    for (const o of ordenes) {
      if (numero > base && numero <= base + o.animalCount) return { codigo, reference: o.reference, sequence: numero - base };
      base += o.animalCount;
    }
    throw new NotFoundException(`No hay ningún animal con el código ${codigo} (semana ${semana} de ${anio}).`);
  }

  async detalleOrden(ctx: AuthContext, obParam: string) {
    const ob = Number(obParam);
    if (!Number.isInteger(ob) || ob <= 0) throw new BadRequestException('Número de orden inválido.');
    const plantId = ctx.plantId;

    const orden = await this.prisma.ordenBeneficio.findFirst({
      where: { plantId, reference: ob, deletedAt: null },
      select: {
        id: true,
        reference: true,
        cliente: true,
        date: true,
        status: true,
        guias: true,
        animalCount: true,
        observaciones: true,
        pielesCerradaAt: true,
        canalCalienteCerradaAt: true,
        eventos: {
          orderBy: { sequence: 'asc' },
          select: {
            id: true,
            sequence: true,
            // Turno del día que asignó el Box al tumbarlo (el de Pieles, Canal Caliente y el precinto).
            turnoDia: true,
            stunnedAt: true,
            pesoPielKg: true,
            canalAnimalTipo: true,
            canalTipo: true,
            conCola: true,
            canalPiezas: {
              select: {
                pieza: true,
                pesoKg: true,
                turno: true,
                cava: true,
                destino: true,
                observaciones: true,
                // Peso en frío = peso de despacho (OD a proceso o DC frío/caliente), si ya se pesó.
                despacho: { select: { despachoKg: true, dispatchOrder: { select: { odNumber: true, cliente: { select: { concepto: true } } } } } },
                despachoCanal: { select: { despachoKg: true, canalDispatchOrder: { select: { dcNumber: true, cliente: { select: { concepto: true } } } } } },
              },
            },
          },
        },
      },
    });
    if (!orden) throw new NotFoundException(`No existe la orden de beneficio OB${ob}.`);

    const guias = orden.guias.map((g) => g.trim()).filter(Boolean);
    // Solo se cruza animal por animal con Peso en Pie si la orden tiene una única guía.
    const guia = guias.length === 1 ? guias[0] : null;
    const seleccionPie = { id: true, reference: true, guia: true, pesoTotalKg: true, tipoAnimal: true, procedencia: true, proveedor: true, lote: true, ordenBeneficioId: true, ordenSequence: true } as const;
    const [previas, animalesPie, camiones, baseDia, baseSemana, cliente] = await Promise.all([
      guia
        ? this.prisma.ordenBeneficio.aggregate({
            _sum: { animalCount: true },
            where: { plantId, deletedAt: null, date: orden.date, guias: { has: guia }, reference: { lt: orden.reference } },
          })
        : null,
      guia
        ? this.prisma.pesoEnPie.findMany({
            // Pesados el día de la orden o asignados a ella (pudieron pesarse días antes y repesarse).
            where: { plantId, deletedAt: null, guia, OR: [{ date: orden.date }, { ordenBeneficioId: orden.id }] },
            select: seleccionPie,
          })
        : this.prisma.pesoEnPie.findMany({ where: { plantId, deletedAt: null, ordenBeneficioId: orden.id }, select: seleccionPie }),
      guias.length
        ? this.prisma.pesoCamion.findMany({
            where: { plantId, deletedAt: null, guia: { in: guias } },
            orderBy: { reference: 'asc' },
            select: { guia: true, proveedor: true, procedencia: true, referenciaLote: true },
          })
        : [],
      consecutivoBasesDia(this.prisma, plantId, [orden.date]),
      consecutivoBasesSemana(this.prisma, plantId, [orden.date]),
      this.prisma.cliente.findUnique({ where: { concepto: orden.cliente }, select: { nit: true } }),
    ]);

    // Código de proveedor (NIT) y de procedencia (RSPP) para el bloque de guías.
    const nombresProveedor = [...new Set([...camiones.map((c) => c.proveedor), ...animalesPie.map((a) => a.proveedor)].filter((x): x is string => !!x))];
    const nombresProcedencia = [...new Set([...camiones.map((c) => c.procedencia), ...animalesPie.map((a) => a.procedencia)].filter((x): x is string => !!x))];
    const [proveedores, procedencias] = await Promise.all([
      nombresProveedor.length ? this.prisma.proveedor.findMany({ where: { concepto: { in: nombresProveedor } }, select: { concepto: true, nit: true, code: true } }) : [],
      nombresProcedencia.length ? this.prisma.procedencia.findMany({ where: { concepto: { in: nombresProcedencia } }, select: { concepto: true, rspp: true, nit: true, code: true } }) : [],
    ]);
    const codProveedor = new Map(proveedores.map((p) => [p.concepto, p.nit || String(p.code)]));
    const codProcedencia = new Map(procedencias.map((p) => [p.concepto, p.rspp || p.nit || String(p.code)]));
    const conCodigo = (nombre: string | null | undefined, codigo?: string) => (nombre ? (codigo ? `${codigo} - ${nombre}` : nombre) : null);
    const camionPorGuia = new Map(camiones.map((c) => [c.guia?.trim() ?? '', c]));
    const pieDeGuia = new Map<string, (typeof animalesPie)[number]>();
    for (const a of animalesPie) if (a.guia && !pieDeGuia.has(a.guia)) pieDeGuia.set(a.guia, a);
    const guiasDetalle = guias.map((g) => {
      const c = camionPorGuia.get(g);
      const pie = pieDeGuia.get(g);
      const proveedor = c?.proveedor ?? pie?.proveedor ?? null;
      const procedencia = c?.procedencia ?? pie?.procedencia ?? null;
      return {
        guia: g,
        referencia: c?.referenciaLote ?? null,
        proveedor: conCodigo(proveedor, proveedor ? codProveedor.get(proveedor) : undefined),
        procedencia: conCodigo(procedencia, procedencia ? codProcedencia.get(procedencia) : undefined),
      };
    });

    const desfase = previas?._sum.animalCount ?? 0;
    const piePorReferencia = new Map(animalesPie.map((a) => [a.reference, a]));
    // Animales asignados explícitamente a la orden; si no hay (órdenes antiguas), por posición dentro de la guía.
    const piePorSecuencia = new Map(animalesPie.filter((a) => a.ordenBeneficioId === orden.id && a.ordenSequence != null).map((a) => [a.ordenSequence as number, a]));
    const pieDeSecuencia = (seq: number) => (piePorSecuencia.size ? piePorSecuencia.get(seq) : piePorReferencia.get(desfase + seq));
    const turnoBase = baseDia.get(orden.id) ?? 0;
    const semanaBase = baseSemana.get(orden.id) ?? 0;
    const finca = camiones[0]?.procedencia ?? animalesPie[0]?.procedencia ?? null;
    const r1 = (n: number) => Math.round(n * 100) / 100;
    const unicos = (vals: (string | null)[]) => [...new Set(vals.map((v) => v?.trim()).filter(Boolean))].join(' / ') || null;
    const ordenPieza: Record<string, number> = { canal: 0, cizq: 1, cder: 2 };

    const animales = orden.eventos.map((e) => {
      const pie = pieDeSecuencia(e.sequence);
      const pepKg = pie?.pesoTotalKg == null ? null : Number(pie.pesoTotalKg);
      const piezas = [...e.canalPiezas].sort((a, b) => ordenPieza[a.pieza] - ordenPieza[b.pieza]);
      const pecKg = piezas.length ? r1(piezas.reduce((s, p) => s + Number(p.pesoKg), 0)) : null;
      const piezasFrio = piezas.filter((p) => p.despacho?.despachoKg != null || p.despachoCanal?.despachoKg != null);
      const pecfKg = piezasFrio.length ? r1(piezasFrio.reduce((s, p) => s + Number(p.despacho?.despachoKg ?? p.despachoCanal?.despachoKg ?? 0), 0)) : null;
      const turno = piezas.find((p) => p.turno != null)?.turno ?? turnoDiario(e, turnoBase);
      return {
        sequence: e.sequence,
        eventoId: e.id,
        pieId: pie?.id ?? null,
        turno,
        // Gancho = lote de la orden + turno diario (p. ej. 3-29).
        gancho: `${orden.reference}-${turno}`,
        // Código del animal tomado en báscula en pie: año + semana ISO + consecutivo semanal.
        codigo: codigoAnimal(orden.date, semanaBase + e.sequence),
        guia: guia ?? pie?.guia ?? (guias.join(', ') || null),
        referencia: camionPorGuia.get(guia ?? pie?.guia ?? '')?.referenciaLote ?? null,
        proveedor: pie?.proveedor ?? camionPorGuia.get(guia ?? pie?.guia ?? '')?.proveedor ?? null,
        procedencia: pie?.procedencia ?? camionPorGuia.get(guia ?? pie?.guia ?? '')?.procedencia ?? null,
        lote: pie?.lote ?? null,
        tipo: e.canalAnimalTipo?.toUpperCase() ?? pie?.tipoAnimal ?? null,
        // Sexo de báscula en pie (MACHO/HEMBRA), aparte de la clasificación de la canal.
        sexo: pie?.tipoAnimal ?? null,
        canalAnimalTipo: e.canalAnimalTipo,
        canalTipo: e.canalTipo,
        conCola: e.conCola,
        piezas: piezas.map((p) => ({ pieza: p.pieza, turno: p.turno, pesoKg: Number(p.pesoKg), destino: p.destino, cava: p.cava, observacion: p.observaciones })),
        stunnedAt: e.stunnedAt.toISOString(),
        pepKg,
        pecKg,
        pecfKg,
        pielKg: e.pesoPielKg == null ? null : Number(e.pesoPielKg),
        rendimiento: pepKg && pecKg != null ? r1((pecKg / pepKg) * 100) : null,
        mermaFrioKg: pecKg != null && pecfKg != null ? r1(pecKg - pecfKg) : null,
        // Orden en la que salió la canal (OD a proceso o DC de despacho de canales), si ya se despachó.
        ordenDespacho: unicos(piezas.map((p) => (p.despacho ? `OD${p.despacho.dispatchOrder.odNumber}` : p.despachoCanal ? `DC${p.despachoCanal.canalDispatchOrder.dcNumber}` : null))),
        clienteDespacho: unicos(piezas.map((p) => p.despacho?.dispatchOrder.cliente.concepto ?? p.despachoCanal?.canalDispatchOrder.cliente.concepto ?? null)),
        observacion: unicos(piezas.map((p) => p.observaciones)),
        ubicacion: unicos(piezas.map((p) => p.cava)),
        destino: unicos(piezas.map((p) => p.destino)),
      };
    });
    // En el orden en que se sacrificaron (turno del Box = orden del riel, Pieles y Canal Caliente),
    // no en el de la báscula en pie: así la columna Turno va 1, 2, 3… en pantalla, PDF y Excel.
    animales.sort((a, b) => a.turno - b.turno || a.sequence - b.sequence);

    const suma = (k: 'pepKg' | 'pecKg' | 'pecfKg' | 'pielKg') => r1(animales.reduce((s, a) => s + (a[k] ?? 0), 0));
    // El rendimiento total solo cuenta animales con PEP y PEC.
    const conAmbos = animales.filter((a) => a.pepKg && a.pecKg != null);
    const pepAmbos = conAmbos.reduce((s, a) => s + a.pepKg!, 0);
    const pecAmbos = conAmbos.reduce((s, a) => s + a.pecKg!, 0);
    const pecKg = suma('pecKg');

    // Comparación con las últimas 5 órdenes anteriores del mismo proveedor (y finca si coincide).
    const proveedorOB = camiones[0]?.proveedor ?? animalesPie[0]?.proveedor ?? null;
    const previas5 = proveedorOB
      ? await this.prisma.$queryRaw<Record<string, unknown>[]>`
          with o as (
            select ob.id, ob.reference, ob.date,
                   (select string_agg(distinct pe.proveedor, ', ') from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null) proveedor,
                   (select string_agg(distinct pe.procedencia, ', ') from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null) finca,
                   (select count(*) from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null)::int reses,
                   (select coalesce(sum(pe.peso_total_kg), 0) from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null)::float kg_pie,
                   (select coalesce(sum(cp.peso_kg), 0) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id = ob.id)::float kg_canal,
                   (select coalesce(sum(e.peso_piel_kg), 0) from orden_beneficio_evento e where e.orden_beneficio_id = ob.id)::float kg_piel
            from orden_beneficio ob
            where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and ob.id <> ${orden.id}::uuid
              and (ob.date < ${orden.date} or (ob.date = ${orden.date} and ob.reference < ${orden.reference})))
          select reference, date, finca, reses, kg_pie, kg_canal, kg_piel from o
          where proveedor = ${proveedorOB} and kg_pie > 0 and kg_canal > 0
          order by date desc, reference desc limit 5`
      : [];
    const histReses = previas5.reduce((s, p) => s + num(p.reses), 0);
    const histPie = previas5.reduce((s, p) => s + num(p.kg_pie), 0);
    const histCanal = previas5.reduce((s, p) => s + num(p.kg_canal), 0);
    const histPiel = previas5.reduce((s, p) => s + num(p.kg_piel), 0);
    const historicoProveedor = previas5.length
      ? {
          proveedor: proveedorOB,
          ordenes: previas5.map((p) => ({ ob: num(p.reference), fecha: (p.date as Date).toISOString().slice(0, 10), finca: p.finca ? String(p.finca) : null, reses: num(p.reses), rendimiento: r1((num(p.kg_canal) / num(p.kg_pie)) * 100), pepProm: r1(num(p.kg_pie) / Math.max(1, num(p.reses))) })),
          reses: histReses,
          rendimiento: r1((histCanal / histPie) * 100),
          pepProm: histReses ? r1(histPie / histReses) : null,
          pecProm: histReses ? r1(histCanal / histReses) : null,
          pielPct: histPie ? r1((histPiel / histPie) * 100) : null,
        }
      : null;

    return {
      id: orden.id,
      reference: orden.reference,
      date: orden.date.toISOString().slice(0, 10),
      status: orden.status,
      cliente: orden.cliente,
      clienteNit: cliente?.nit ?? null,
      guias: orden.guias,
      guiasDetalle,
      finca,
      animalCount: orden.animalCount,
      observaciones: orden.observaciones,
      pielesCerrada: !!orden.pielesCerradaAt,
      canalCalienteCerrada: !!orden.canalCalienteCerradaAt,
      animales,
      historicoProveedor,
      totales: {
        animales: animales.length,
        pepKg: suma('pepKg'),
        pecKg,
        pecfKg: suma('pecfKg'),
        pielKg: suma('pielKg'),
        // No se pesa en planta: 7 kg por res, como en la hoja de retomas.
        seboKg: animales.length * SEBO_KG_POR_RES,
        promedioKg: animales.length ? r1(pecKg / animales.length) : null,
        rendimiento: pepAmbos > 0 ? r1((pecAmbos / pepAmbos) * 100) : null,
      },
    };
  }
}
