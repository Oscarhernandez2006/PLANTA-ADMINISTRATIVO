import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { idsFantasma, nombreVisible, ROL_FANTASMA } from '../../common/fantasma';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { anotarOP, bitacoraOP } from '../../common/op-bitacora';
import { verificarPinSupervisor } from '../../common/auth/supervisor-pin';
import type { AnularOrdenDespachoDto, CerrarOrdenDespachoDto, CrearLoteOrdenesDespachoDto, CrearOrdenDespachoDto, EditarOrdenDespachoDto, LoteOrdenesDespachoDto } from './dto/despacho.dto';

export const MODULO_DESPACHO_LISTAR = '/despacho/listar';
export const MODULO_DESPACHO_REGISTRAR = '/despacho/registrar';
export const MODULO_DESPACHO_EDITAR = '/despacho/editar';

/*
 * 08A Despacho → 08.1 Listar / 08.2 Registrar / 08.3 Editar información: las órdenes de despacho
 * (DC) con que la estación despacha canales en caliente, canales en frío o posta (productos).
 * Misma tabla y mismas reglas que el API de la estación (PLANTA `canal-dispatch-order`): una sola
 * numeración DC para los tres tipos; estado activo = abierta y visible en la estación, inactivo =
 * no se muestra, facturado = "alistada": la estación la cerró y generó la remisión (y la guía de
 * transporte, si la puso al cerrar). El administrativo nunca pone una orden en alistada ni la
 * vuelve a abrir: eso solo pasa en la estación.
 */

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
const d = (x: Date) => x.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

type GuiaNumero = { numero: number; codigo: string | null };
/** Número de la guía de movilización (INVIMA-consecutivo-año); GM{n} si aún no lo tiene. */
export const codigoGuia = (g: GuiaNumero) => g.codigo ?? `GM${g.numero}`;
/** DC3-466BD-1-26 (remisión única) o DC3-466BD-1-26-T01 (remisión de la tienda N.º 1 de la orden). */
export const codigoRemision = (dcNumber: number, guia: GuiaNumero | null, tienda: number | null) =>
  [`DC${dcNumber}`, guia ? codigoGuia(guia) : null, tienda != null ? `T${String(tienda).padStart(2, '0')}` : null].filter(Boolean).join('-');
export const nombreTienda = (t: { tiendaCodigo: string | null; tiendaNombre: string | null }) => [t.tiendaCodigo, t.tiendaNombre].filter(Boolean).join(' - ') || null;

type Aviso = { texto: string; grave: boolean };
export type EstadoRealDC = 'abierta_vacia' | 'en_alistamiento' | 'alistada_sin_guia' | 'alistada' | 'inactiva';
const min = (a: Date | null | undefined, b: Date | null | undefined) => (a && b ? Math.round((b.getTime() - a.getTime()) / 60_000) : null);

/** Estado real, avisos y tiempos de una DC a partir de su cabecera y sus lecturas (cualquier tipo). */
function evaluarDC(o: { estado: string; tipo: string; fecha: string; fechaRegistro: string; creadaDia: string; creadaAt: Date; cerradaAt: Date | null; primera: Date | null; ultima: Date | null; empaques: number; sinGuia: number }, hoy: string) {
  const horasAbierta = (Date.now() - o.creadaAt.getTime()) / 3_600_000;
  const estadoReal: EstadoRealDC = o.estado === 'inactivo' ? 'inactiva' : o.estado === 'activo' ? (o.empaques ? 'en_alistamiento' : 'abierta_vacia') : o.sinGuia > 0 ? 'alistada_sin_guia' : 'alistada';
  // Registro "desfasado": la estación la creó pasada la medianoche y guardó la fecha de registro del día anterior.
  const registroDesfasado = o.fechaRegistro !== o.fecha && o.creadaDia === o.fecha;
  const programada = o.fechaRegistro !== o.fecha && !registroDesfasado && o.fecha > o.fechaRegistro;
  const tiempos = {
    creadaAt: o.creadaAt.toISOString(),
    primera: o.primera?.toISOString() ?? null,
    ultima: o.ultima?.toISOString() ?? null,
    cerradaAt: o.cerradaAt?.toISOString() ?? null,
    esperaMin: min(o.creadaAt, o.primera),
    minutosAlistamiento: min(o.primera, o.ultima),
    minutosTotal: min(o.creadaAt, o.cerradaAt),
    minutosHastaGuia: null as number | null,
    empaquesHora: null as number | null,
  };
  const dur = tiempos.minutosAlistamiento;
  if (dur && o.empaques > 1) tiempos.empaquesHora = Math.round((o.empaques / dur) * 60 * 10) / 10;
  const avisos: Aviso[] = [];
  if (estadoReal === 'abierta_vacia' && horasAbierta > 6) avisos.push({ texto: `Abierta sin ningún registro hace ${horasAbierta < 48 ? `${Math.round(horasAbierta)} h` : `${Math.floor(horasAbierta / 24)} días`}.`, grave: horasAbierta > 48 });
  if (estadoReal === 'en_alistamiento' && o.fecha < hoy) avisos.push({ texto: 'Sigue abierta con registros de un día anterior: falta cerrarla en la estación.', grave: true });
  if (estadoReal === 'alistada_sin_guia') avisos.push({ texto: `Alistada sin guía de transporte${o.sinGuia > 1 ? ` (${o.sinGuia} remisiones)` : ''}.`, grave: false });
  if (estadoReal === 'inactiva' && o.empaques) avisos.push({ texto: `Inactiva con ${o.empaques} registros: no se ve en la estación.`, grave: false });
  if (registroDesfasado) avisos.push({ texto: `Fecha de registro ${o.fechaRegistro} distinta a la de proceso: la estación la creó pasada la medianoche.`, grave: false });
  if (tiempos.esperaMin != null && tiempos.esperaMin > 240) avisos.push({ texto: `Pasaron ${Math.floor(tiempos.esperaMin / 60)} h entre registrarla y el primer empaque.`, grave: false });
  if (tiempos.minutosTotal != null && tiempos.minutosTotal > 24 * 60) avisos.push({ texto: `Tardó ${Math.floor(tiempos.minutosTotal / 60)} h entre registrarla y cerrarla.`, grave: false });
  return { estadoReal, avisos, tiempos, registroDesfasado, programada };
}

@Injectable()
export class OrdenesDespachoService {
  constructor(private readonly prisma: PrismaService) {}

  /* ───────────────────────── listar 2.0 ───────────────────────── */

  /**
   * Lista de órdenes de despacho con estado real, avisos, tiempos y personal; más el resumen del
   * rango, la vista por día, el consolidado cliente × tipo, las DC anuladas y los saltos de
   * numeración.
   */
  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string, tipo?: string, modulo = MODULO_DESPACHO_LISTAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const hoy = plantToday();
    const filtroCliente = cliente?.trim() || null;
    const filtroTipo = tipo && ['caliente', 'frio', 'posta'].includes(tipo) ? tipo : null;
    const [filas, clientes, anuladasRaw, operariosRaw] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select dc.id, dc.dc_number, dc.tipo::text tipo, dc.registration_date, dc.process_date, dc.status::text status, dc.cerrada_at, dc.created_at,
               (dc.created_at at time zone 'America/Bogota')::date creada_dia,
               c.concepto cliente, c.nit, t.codigo tienda_codigo, t.nombre tienda_nombre, pe.razon_social punto_envio,
               g.numero guia_numero, g.codigo guia_codigo, g.placa guia_placa, g.conductor guia_conductor, g.created_at guia_at,
               u.full_name creada_por, u.role creada_rol,
               (select count(*) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id)::int canales,
               (select count(*) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id)::int productos,
               (select count(*) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id)::int recibidas,
               (select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id)::float canales_kg,
               (select coalesce(sum(p.neto_kg), 0) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id)::float productos_kg,
               (select coalesce(sum(p.unds), 0) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id)::int productos_unds,
               (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id)::float recibidas_kg,
               (select count(*) from picking k where k.canal_dispatch_order_id = dc.id and k.remision_numero is not null)::int remisiones,
               (select count(*) from picking k where k.canal_dispatch_order_id = dc.id and k.remision_numero is not null and k.guia_transporte_id is not null)::int remisiones_con_guia,
               (select string_agg(distinct coalesce(gk.codigo, 'GM' || gk.numero), ', ') from picking k join guia_transporte gk on gk.id = k.guia_transporte_id where k.canal_dispatch_order_id = dc.id and gk.deleted_at is null) guias_tiendas,
               m.primera, m.ultima, m.operarios,
               (select count(*) from arrume a where a.canal_dispatch_order_id = dc.id)::int arrumes
        from canal_dispatch_order dc
        join cliente c on c.id = dc.cliente_id
        left join cliente_tienda t on t.id = dc.tienda_id
        left join punto_envio pe on pe.id = dc.punto_envio_id
        left join guia_transporte g on g.id = dc.guia_transporte_id and g.deleted_at is null
        join app_user u on u.id = dc.created_by
        left join lateral (
          select min(x.at) primera, max(x.at) ultima, count(distinct x.usuario) filter (where ux.role::text is distinct from ${ROL_FANTASMA}::text)::int operarios
          from (
            select i.created_at at, i.created_by usuario from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id
            union all select p.created_at, p.created_by from dispatch_product_item p where p.canal_dispatch_order_id = dc.id
            union all select coalesce(r.despachado_at, r.created_at), coalesce(r.despachado_by, r.created_by) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id
          ) x left join app_user ux on ux.id = x.usuario
        ) m on true
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null
          and dc.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
          and (${filtroTipo}::text is null or dc.tipo::text = ${filtroTipo})
        order by dc.dc_number desc`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct c.concepto cliente from canal_dispatch_order dc join cliente c on c.id = dc.cliente_id
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null order by 1`,
      // Anuladas (eliminadas) del rango: explican los saltos del consecutivo.
      this.prisma.$queryRaw<{ id: string; dc_number: number; tipo: string; status: string; process_date: Date; created_at: Date; deleted_at: Date; cliente: string; creada_por: string; creada_rol: string | null; registros: number }[]>`
        select dc.id, dc.dc_number, dc.tipo::text tipo, dc.status::text status, dc.process_date, dc.created_at, dc.deleted_at, c.concepto cliente, u.full_name creada_por, u.role creada_rol,
               ((select count(*) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id) + (select count(*) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id) + (select count(*) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id))::int registros
        from canal_dispatch_order dc join cliente c on c.id = dc.cliente_id join app_user u on u.id = dc.created_by
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is not null
          and dc.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
          and (${filtroTipo}::text is null or dc.tipo::text = ${filtroTipo})
        order by dc.dc_number desc`,
      // Personal de la estación en el rango: quién leyó cuántos empaques en cuántas órdenes.
      this.prisma.$queryRaw<{ id: string; nombre: string; ordenes: number; empaques: number; kg: number }[]>`
        select x.usuario id, ux.full_name nombre, count(distinct x.dc)::int ordenes, count(*)::int empaques, coalesce(sum(x.kg), 0)::float kg
        from (
          select i.created_by usuario, i.canal_dispatch_order_id dc, coalesce(i.despacho_kg, i.peso_caliente_kg) kg from canal_dispatch_order_item i
          union all select p.created_by, p.canal_dispatch_order_id, p.neto_kg from dispatch_product_item p
          union all select coalesce(r.despachado_by, r.created_by), r.canal_dispatch_order_id, coalesce(r.despacho_kg, r.peso_kg) from canal_receipt_item r where r.canal_dispatch_order_id is not null
        ) x
        join canal_dispatch_order dc on dc.id = x.dc join cliente c on c.id = dc.cliente_id join app_user ux on ux.id = x.usuario
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null
          and dc.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
          and (${filtroTipo}::text is null or dc.tipo::text = ${filtroTipo})
          and ux.role::text is distinct from ${ROL_FANTASMA}::text
        group by x.usuario, ux.full_name order by 4 desc`,
    ]);
    const filasOut = filas.map((f) => {
      const remisiones = num(f.remisiones);
      const estado = String(f.status) as DispatchOrderStatus;
      const guiaDC = f.guia_numero != null ? codigoGuia({ numero: num(f.guia_numero), codigo: f.guia_codigo ? String(f.guia_codigo) : null }) : null;
      const empaques = num(f.canales) + num(f.productos) + num(f.recibidas);
      const sinGuia = estado !== 'facturado' ? 0 : remisiones ? remisiones - num(f.remisiones_con_guia) : guiaDC ? 0 : 1;
      const creadaAt = f.created_at as Date;
      const fecha = d(f.process_date as Date);
      const fechaRegistro = d(f.registration_date as Date);
      const creadaDia = d(f.creada_dia as Date);
      const cerradaAt = (f.cerrada_at as Date | null) ?? null;
      const primera = (f.primera as Date | null) ?? null;
      const ultima = (f.ultima as Date | null) ?? null;
      const ev = evaluarDC({ estado, fecha, fechaRegistro, creadaDia, creadaAt, cerradaAt, primera, ultima, empaques, sinGuia, tipo: String(f.tipo) }, hoy);
      const hastaGuia = min(cerradaAt, (f.guia_at as Date | null) ?? null);
      ev.tiempos.minutosHastaGuia = hastaGuia == null ? null : Math.max(0, hastaGuia);
      return {
        id: String(f.id),
        dc: num(f.dc_number),
        tipo: String(f.tipo) as 'caliente' | 'frio' | 'posta',
        fechaRegistro,
        fecha,
        cliente: String(f.cliente),
        clienteNit: f.nit ? String(f.nit) : null,
        tienda: f.tienda_codigo ? `${f.tienda_codigo} - ${f.tienda_nombre}` : null,
        destino: f.punto_envio ? String(f.punto_envio) : f.tienda_codigo ? `${f.tienda_codigo} - ${f.tienda_nombre}` : null,
        estado,
        cerradaAt: cerradaAt?.toISOString() ?? null,
        creadaAt: creadaAt.toISOString(),
        creadaPor: nombreVisible({ fullName: String(f.creada_por), role: (f.creada_rol as string | null) ?? null }),
        empaques,
        unds: String(f.tipo) === 'posta' ? num(f.productos_unds) : empaques,
        canales: num(f.canales),
        productos: num(f.productos),
        recibidas: num(f.recibidas),
        kg: r2(num(f.canales_kg) + num(f.productos_kg) + num(f.recibidas_kg)),
        arrumes: num(f.arrumes),
        operarios: num(f.operarios),
        /** Guía(s) de la orden: la propia o las de sus remisiones por tienda. */
        guia: guiaDC ?? (f.guias_tiendas ? String(f.guias_tiendas) : null),
        guiaPlaca: f.guia_placa ? String(f.guia_placa) : null,
        guiaConductor: f.guia_conductor ? String(f.guia_conductor) : null,
        remisiones: remisiones || (estado === 'facturado' ? 1 : 0),
        /** Remisiones alistadas que todavía no tienen guía de transporte. */
        sinGuia,
        ...ev,
      };
    });
    const anuladas = anuladasRaw.map((a) => ({
      id: a.id,
      dc: Number(a.dc_number),
      tipo: a.tipo as 'caliente' | 'frio' | 'posta',
      estado: a.status as DispatchOrderStatus,
      fecha: d(a.process_date),
      creadaAt: a.created_at.toISOString(),
      anuladaAt: a.deleted_at.toISOString(),
      cliente: a.cliente,
      creadaPor: nombreVisible({ fullName: a.creada_por, role: a.creada_rol }),
      registros: Number(a.registros),
    }));
    // Saltos: números entre el menor y el mayor del rango que no están ni activos ni anulados (otro rango o tipo filtrado).
    const presentes = new Set([...filasOut.map((f) => f.dc), ...anuladas.map((a) => a.dc)]);
    const todosNums = [...presentes];
    const saltos: number[] = [];
    if (!filtroCliente && !filtroTipo && todosNums.length) {
      const min = Math.min(...todosNums);
      const max = Math.max(...todosNums);
      for (let n = min; n <= max; n++) if (!presentes.has(n)) saltos.push(n);
    }
    const porTipo = (xs: typeof filasOut) => {
      const o: Record<'caliente' | 'frio' | 'posta', { ordenes: number; empaques: number; kg: number }> = { caliente: { ordenes: 0, empaques: 0, kg: 0 }, frio: { ordenes: 0, empaques: 0, kg: 0 }, posta: { ordenes: 0, empaques: 0, kg: 0 } };
      for (const f of xs) {
        o[f.tipo].ordenes++;
        o[f.tipo].empaques += f.empaques;
        o[f.tipo].kg = r2(o[f.tipo].kg + f.kg);
      }
      return o;
    };
    const prom = (xs: (number | null)[]) => {
      const v = xs.filter((x): x is number => x != null);
      return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;
    };
    const max = (xs: (number | null)[]) => {
      const v = xs.filter((x): x is number => x != null);
      return v.length ? Math.max(...v) : null;
    };
    const porDiaMap = new Map<string, typeof filasOut>();
    for (const f of filasOut) (porDiaMap.get(f.fecha) ?? porDiaMap.set(f.fecha, []).get(f.fecha)!).push(f);
    const porClienteTipoMap = new Map<string, typeof filasOut>();
    for (const f of filasOut) {
      const k = `${f.cliente}|${f.tipo}`;
      (porClienteTipoMap.get(k) ?? porClienteTipoMap.set(k, []).get(k)!).push(f);
    }
    return {
      desde,
      hasta,
      hoy,
      cliente: filtroCliente,
      tipo: filtroTipo,
      clientes: clientes.map((c) => c.cliente),
      filas: filasOut,
      resumen: {
        ordenes: filasOut.length,
        empaques: filasOut.reduce((s, f) => s + f.empaques, 0),
        kg: r2(filasOut.reduce((s, f) => s + f.kg, 0)),
        porTipo: porTipo(filasOut),
        abiertas: filasOut.filter((f) => f.estadoReal === 'abierta_vacia' || f.estadoReal === 'en_alistamiento').length,
        sinGuia: filasOut.filter((f) => f.estadoReal === 'alistada_sin_guia').length,
        avisos: filasOut.filter((f) => f.avisos.length).length,
        graves: filasOut.filter((f) => f.avisos.some((a) => a.grave)).length,
        desfasadas: filasOut.filter((f) => f.registroDesfasado).length,
        anuladas: anuladas.length,
        saltos: saltos.length,
      },
      porDia: [...porDiaMap.entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([fecha, xs]) => ({
          fecha,
          ordenes: xs.length,
          empaques: xs.reduce((s, f) => s + f.empaques, 0),
          kg: r2(xs.reduce((s, f) => s + f.kg, 0)),
          abiertas: xs.filter((f) => f.estadoReal === 'abierta_vacia' || f.estadoReal === 'en_alistamiento').length,
          sinGuia: xs.filter((f) => f.estadoReal === 'alistada_sin_guia').length,
          avisos: xs.filter((f) => f.avisos.length).length,
          porTipo: porTipo(xs),
          clientes: [...new Set(xs.map((f) => f.cliente))].length,
          primera: xs.map((f) => f.tiempos.primera).filter((x): x is string => !!x).sort()[0] ?? null,
          ultima: xs.map((f) => f.tiempos.ultima).filter((x): x is string => !!x).sort().reverse()[0] ?? null,
          ordenesIds: xs.map((f) => f.id),
        })),
      porClienteTipo: [...porClienteTipoMap.entries()]
        .map(([k, xs]) => ({ cliente: k.split('|')[0], tipo: k.split('|')[1] as 'caliente' | 'frio' | 'posta', ordenes: xs.length, empaques: xs.reduce((s, f) => s + f.empaques, 0), kg: r2(xs.reduce((s, f) => s + f.kg, 0)), sinGuia: xs.filter((f) => f.estadoReal === 'alistada_sin_guia').length, alistamientoProm: prom(xs.map((f) => f.tiempos.minutosAlistamiento)) }))
        .sort((a, b) => b.kg - a.kg),
      tiempos: {
        alistamientoProm: prom(filasOut.map((f) => f.tiempos.minutosAlistamiento)),
        alistamientoMax: max(filasOut.map((f) => f.tiempos.minutosAlistamiento)),
        esperaProm: prom(filasOut.map((f) => f.tiempos.esperaMin)),
        esperaMax: max(filasOut.map((f) => f.tiempos.esperaMin)),
        cierreProm: prom(filasOut.map((f) => f.tiempos.minutosTotal)),
        cierreMax: max(filasOut.map((f) => f.tiempos.minutosTotal)),
        guiaProm: prom(filasOut.map((f) => f.tiempos.minutosHastaGuia)),
      },
      personal: operariosRaw.map((o) => ({ id: o.id, nombre: o.nombre, ordenes: Number(o.ordenes), empaques: Number(o.empaques), kg: r2(Number(o.kg)) })),
      anuladas,
      saltos,
    };
  }

  /* ───────────────────────── detalle 2.0 ───────────────────────── */

  /** La orden: fechas, tipo, cliente, destino, estado real y avisos, contenido según el tipo, línea de tiempo, personal y remisiones. */
  async detalle(ctx: AuthContext, id: string, modulo = MODULO_DESPACHO_LISTAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    const hoy = plantToday();
    const o = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, dcNumber: true, tipo: true, registrationDate: true, processDate: true, status: true, cerradaAt: true, createdAt: true, createdById: true,
        cliente: { select: { id: true, concepto: true, nit: true } },
        tienda: { select: { id: true, codigo: true, nombre: true } },
        puntoEnvio: { select: { razonSocial: true, municipio: true } },
        guiaTransporte: { select: { id: true, numero: true, codigo: true, placa: true, conductor: true, deletedAt: true, createdAt: true, createdById: true, fecha: true } },
        createdBy: { select: { fullName: true, role: true } },
        _count: { select: { items: true, productos: true, canalesRecibidas: true, pickings: true } },
        pickings: {
          orderBy: [{ remisionNumero: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, ocNumero: true, tiendaCodigo: true, tiendaNombre: true, remisionNumero: true, status: true, guiaTransporte: { select: { id: true, numero: true, codigo: true, placa: true, conductor: true, deletedAt: true } }, _count: { select: { despachoItems: true } } },
        },
        arrumes: { orderBy: { numero: 'asc' }, select: { id: true, numero: true, pesoBrutoKg: true, taraEstibaKg: true, terminadoAt: true, createdAt: true, createdById: true } },
      },
    });
    if (!o) throw new NotFoundException('La orden de despacho no existe.');
    // Lecturas de la estación (los tres tipos de empaque) para tiempos, personal y contenido.
    const [canales, productos, recibidas] = await Promise.all([
      this.prisma.$queryRaw<{ at: Date; usuario: string; caliente: number; frio: number | null; animal: string; lote: number; cava: string | null }[]>`
        select i.created_at at, i.created_by usuario, i.peso_caliente_kg::float caliente, i.despacho_kg::float frio, e.id animal, ob.reference lote, cp.cava
        from canal_dispatch_order_item i join canal_pieza cp on cp.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where i.canal_dispatch_order_id = ${o.id}::uuid`,
      this.prisma.$queryRaw<{ at: Date; usuario: string; neto: number; tara: number; unds: number; producto: string; arrume_id: string | null; origen: string | null }[]>`
        select p.created_at at, p.created_by usuario, p.neto_kg::float neto, p.tara_kg::float tara, p.unds, pr.nombre producto, p.arrume_id,
               coalesce('OP' || opc.op_number, 'OP' || ope.op_number, 'OC' || occ.oc_number, 'OC' || oce.oc_number, case when p.posta_item_id is not null then 'RC' end) origen
        from dispatch_product_item p join product pr on pr.id = p.product_id
          left join rotulado_canastilla rc on rc.id = p.canastilla_id left join production_order opc on opc.id = rc.production_order_id
          left join rotulado_etiqueta re on re.id = p.etiqueta_id left join production_order ope on ope.id = re.production_order_id
          left join acondicionamiento_canastilla ac on ac.id = p.acond_canastilla_id left join conditioning_order occ on occ.id = ac.conditioning_order_id
          left join acondicionamiento_etiqueta ae on ae.id = p.acond_etiqueta_id left join conditioning_order oce on oce.id = ae.conditioning_order_id
        where p.canal_dispatch_order_id = ${o.id}::uuid`,
      this.prisma.$queryRaw<{ at: Date; usuario: string; caliente: number; frio: number | null }[]>`
        select coalesce(r.despachado_at, r.created_at) at, coalesce(r.despachado_by, r.created_by) usuario, r.peso_kg::float caliente, r.despacho_kg::float frio
        from canal_receipt_item r where r.canal_dispatch_order_id = ${o.id}::uuid`,
    ]);
    const lecturas = [
      ...canales.map((x) => ({ at: x.at, by: x.usuario, kg: x.frio ?? x.caliente })),
      ...productos.map((x) => ({ at: x.at, by: x.usuario, kg: x.neto })),
      ...recibidas.map((x) => ({ at: x.at, by: x.usuario, kg: x.frio ?? x.caliente })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    const bit = await bitacoraOP(this.prisma, 'despacho', o.id);
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: [...new Set([o.createdById, o.guiaTransporte?.createdById, ...lecturas.map((l) => l.by), ...o.arrumes.map((a) => a.createdById), ...bit.map((b) => b.userId)].filter((x): x is string => !!x))] } }, select: { id: true, fullName: true, role: true } });
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);
    const n = (id: string | null | undefined) => (id ? (nombre.get(id) ?? '—') : '—');

    const kg = r2(lecturas.reduce((s, l) => s + l.kg, 0));
    const empaques = o._count.items + o._count.productos + o._count.canalesRecibidas;
    const guiaViva = (g: { id: string; numero: number; codigo: string | null; placa: string; conductor: string; deletedAt: Date | null } | null) =>
      g && !g.deletedAt ? { id: g.id, codigo: codigoGuia(g), placa: g.placa, conductor: g.conductor } : null;
    const alistada = o.status === DispatchOrderStatus.facturado;
    const porTienda = o.pickings.filter((p) => p.remisionNumero != null);
    const remisiones = alistada
      ? porTienda.length
        ? porTienda.map((p) => ({ pickingId: p.id, codigo: codigoRemision(o.dcNumber, p.guiaTransporte && !p.guiaTransporte.deletedAt ? p.guiaTransporte : null, p.remisionNumero), tienda: nombreTienda(p), ocNumero: p.ocNumero, empaques: p._count.despachoItems, guia: guiaViva(p.guiaTransporte) }))
        : [{ pickingId: null, codigo: codigoRemision(o.dcNumber, guiaViva(o.guiaTransporte) ? o.guiaTransporte : null, null), tienda: o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null, ocNumero: null, empaques, guia: guiaViva(o.guiaTransporte) }]
      : [];
    const sinGuia = remisiones.filter((r) => !r.guia).length;
    const fecha = d(o.processDate);
    const primera = lecturas[0]?.at ?? null;
    const ultima = lecturas.length ? lecturas[lecturas.length - 1].at : null;
    const creadaDia = new Date(o.createdAt.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
    const ev = evaluarDC({ estado: o.status, fecha, fechaRegistro: d(o.registrationDate), creadaDia, creadaAt: o.createdAt, cerradaAt: o.cerradaAt, primera, ultima, empaques, sinGuia, tipo: o.tipo }, hoy);
    const guiaOk = o.guiaTransporte && !o.guiaTransporte.deletedAt ? o.guiaTransporte : null;
    const hastaGuia = min(o.cerradaAt, guiaOk?.createdAt ?? null);
    ev.tiempos.minutosHastaGuia = hastaGuia == null ? null : Math.max(0, hastaGuia);

    // Contenido según el tipo.
    const canalesConFrio = canales.filter((c) => c.frio != null);
    const calienteConFrio = canalesConFrio.reduce((s, c) => s + c.caliente, 0);
    const frioKg = canalesConFrio.reduce((s, c) => s + (c.frio ?? 0), 0);
    const porOrigenMap = new Map<string, { origen: string; empaques: number; unds: number; kg: number }>();
    for (const p of productos) {
      const k = p.origen ?? '—';
      const g = porOrigenMap.get(k) ?? { origen: k, empaques: 0, unds: 0, kg: 0 };
      g.empaques++;
      g.unds += p.unds;
      g.kg = r2(g.kg + p.neto);
      porOrigenMap.set(k, g);
    }
    const arrumes = o.arrumes.map((a) => {
      const del = productos.filter((p) => p.arrume_id === a.id);
      const esperado = del.reduce((s, p) => s + p.neto + p.tara, 0) + Number(a.taraEstibaKg);
      const bruto = Number(a.pesoBrutoKg);
      const dif = bruto > 0 ? r2(bruto - esperado) : null;
      return { numero: a.numero, empaques: del.length, esperadoKg: r2(esperado), brutoKg: bruto > 0 ? bruto : null, difKg: dif, fuera: dif != null && Math.abs(dif) > Math.max(1, esperado * 0.01), terminadoAt: (a.terminadoAt ?? a.createdAt).toISOString(), por: a.createdById };
    });
    const contenido = {
      canales: {
        piezas: canales.length,
        animales: new Set(canales.map((c) => c.animal)).size,
        lotes: [...new Set(canales.map((c) => c.lote))].sort((a, b) => a - b),
        cavas: [...new Set(canales.map((c) => c.cava).filter((x): x is string => !!x))].sort(),
        calienteKg: r2(canales.reduce((s, c) => s + c.caliente, 0)),
        frioKg: canalesConFrio.length ? r2(frioKg) : null,
        mermaPct: calienteConFrio ? r2(((calienteConFrio - frioKg) / calienteConFrio) * 100) : null,
        sinPesoFrio: canales.length - canalesConFrio.length,
        recibidas: recibidas.length,
        recibidasKg: r2(recibidas.reduce((s, r) => s + (r.frio ?? r.caliente), 0)),
      },
      productos: {
        empaques: productos.length,
        unds: productos.reduce((s, p) => s + p.unds, 0),
        kg: r2(productos.reduce((s, p) => s + p.neto, 0)),
        productos: new Set(productos.map((p) => p.producto)).size,
        porOrigen: [...porOrigenMap.values()].sort((a, b) => b.kg - a.kg),
        arrumes,
        arrumesFuera: arrumes.filter((a) => a.fuera).length,
        arrumesDifKg: r2(arrumes.reduce((s, a) => s + (a.difKg ?? 0), 0)),
      },
    };
    const avisos = [...ev.avisos];
    if (o.tipo !== 'posta' && alistada && contenido.canales.sinPesoFrio && o.tipo === 'frio') avisos.push({ texto: `${contenido.canales.sinPesoFrio} ${contenido.canales.sinPesoFrio === 1 ? 'canal sin peso en frío' : 'canales sin peso en frío'}.`, grave: false });
    if (contenido.productos.arrumesFuera) avisos.push({ texto: `${contenido.productos.arrumesFuera} ${contenido.productos.arrumesFuera === 1 ? 'arrume descuadrado' : 'arrumes descuadrados'} (báscula frente a etiquetas: ${contenido.productos.arrumesDifKg > 0 ? '+' : ''}${contenido.productos.arrumesDifKg} kg).`, grave: arrumes.some((a) => a.fuera && Math.abs(a.difKg!) > Math.max(10, a.esperadoKg * 0.05)) });

    // Personal.
    const porOperario = new Map<string, { id: string; nombre: string; empaques: number; kg: number; primera: string; ultima: string }>();
    for (const l of lecturas) {
      if (ocultos.has(l.by)) continue;
      const g = porOperario.get(l.by) ?? { id: l.by, nombre: n(l.by), empaques: 0, kg: 0, primera: l.at.toISOString(), ultima: l.at.toISOString() };
      g.empaques++;
      g.kg = r2(g.kg + l.kg);
      g.ultima = l.at.toISOString();
      porOperario.set(l.by, g);
    }
    // Línea de tiempo.
    const linea: { fecha: string; usuario: string; accion: string; detalle: string }[] = [];
    const anotar = (fecha: Date | null | undefined, userId: string | null, accion: string, detalle: string) => {
      if (!fecha || (userId && ocultos.has(userId))) return;
      linea.push({ fecha: fecha.toISOString(), usuario: n(userId), accion, detalle });
    };
    anotar(o.createdAt, o.createdById, 'creada', `DC${o.dcNumber} registrada · ${o.tipo === 'posta' ? 'productos' : o.tipo === 'frio' ? 'canal fría' : 'canal caliente'} · proceso ${fecha}`);
    if (lecturas.length) anotar(lecturas[0].at, lecturas[0].by, 'pistoleo', `Primer empaque leído${ev.tiempos.minutosAlistamiento != null && lecturas.length > 1 ? ` · ${lecturas.length} empaques en ${ev.tiempos.minutosAlistamiento} min` : ''}`);
    if (lecturas.length > 1) anotar(ultima, lecturas[lecturas.length - 1].by, 'pistoleo', 'Último empaque leído');
    for (const a of arrumes) anotar(new Date(a.terminadoAt), a.por, 'arrume', `Arrume N.º ${a.numero ?? '?'} terminado · ${a.empaques} empaques${a.brutoKg != null ? ` · báscula ${a.brutoKg} kg (${a.difKg! > 0 ? '+' : ''}${a.difKg} kg)` : ' · sin pesar'}`);
    if (o.cerradaAt) anotar(o.cerradaAt, null, 'cerrada', `DC${o.dcNumber} alistada (cerrada en la estación)${remisiones.length ? ` · remisión ${remisiones.map((r) => r.codigo).join(', ')}` : ''}`);
    if (guiaOk) anotar(guiaOk.createdAt, guiaOk.createdById, 'guia', `Guía de transporte ${codigoGuia(guiaOk)} asignada · ${guiaOk.placa} · ${guiaOk.conductor}`);
    // Lo hecho desde el administrativo (Editar 2.0): ediciones, reapertura, cierre, anulación, con su motivo.
    for (const b of bit) anotar(b.createdAt, b.userId, b.accion, `${b.motivo ? ` Motivo: ${b.motivo}` : ''}`);
    linea.sort((a, b) => b.fecha.localeCompare(a.fecha));

    return {
      id: o.id,
      dc: o.dcNumber,
      tipo: o.tipo,
      fechaRegistro: d(o.registrationDate),
      fecha,
      estado: o.status,
      alistada,
      cerradaAt: o.cerradaAt?.toISOString() ?? null,
      creadaAt: o.createdAt.toISOString(),
      creadaPor: nombreVisible(o.createdBy),
      cliente: o.cliente,
      tienda: o.tienda,
      destino: o.puntoEnvio ? `${o.puntoEnvio.razonSocial}${o.puntoEnvio.municipio ? ` · ${o.puntoEnvio.municipio}` : ''}` : o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null,
      registrado: { canales: o._count.items, productos: o._count.productos, recibidas: o._count.canalesRecibidas, preordenes: o._count.pickings, empaques, kg },
      remisiones,
      /** Pre-órdenes (tiendas) de un despacho posta al cliente, alistadas o en curso. */
      preordenes: o.pickings.map((p) => ({ id: p.id, tienda: nombreTienda(p), ocNumero: p.ocNumero, estado: p.status, empaques: p._count.despachoItems })),
      /* 2.0 */
      ...ev,
      avisos,
      contenido,
      personal: [...porOperario.values()].sort((a, b) => b.empaques - a.empaques),
      linea,
      guia: guiaOk ? { id: guiaOk.id, codigo: codigoGuia(guiaOk), placa: guiaOk.placa, conductor: guiaOk.conductor, fecha: d(guiaOk.fecha), creadaAt: guiaOk.createdAt.toISOString(), creadaPor: n(guiaOk.createdById) } : null,
    };
  }

  /** Resumen para el inicio (sin permiso de módulo): el despacho de hoy por tipo y lo que falta. */
  async resumenDespachoHoy(plantId: string) {
    const hoy = plantToday();
    const filas = await this.prisma.$queryRaw<{ tipo: string; status: string; empaques: number; kg: number; sin_guia: boolean; desfasada: boolean }[]>`
      select dc.tipo::text tipo, dc.status::text status,
             ((select count(*) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id) + (select count(*) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id) + (select count(*) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id))::int empaques,
             ((select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id) + (select coalesce(sum(p.neto_kg), 0) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id) + (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id))::float kg,
             (dc.status = 'facturado' and dc.guia_transporte_id is null and not exists (select 1 from picking k where k.canal_dispatch_order_id = dc.id and k.guia_transporte_id is not null)) sin_guia,
             (dc.registration_date <> dc.process_date and (dc.created_at at time zone 'America/Bogota')::date = dc.process_date) desfasada
      from canal_dispatch_order dc
      where dc.plant_id = ${plantId}::uuid and dc.deleted_at is null and dc.process_date = ${plantDateOnly(hoy)}`;
    const porTipo: Record<'caliente' | 'frio' | 'posta', { ordenes: number; abiertas: number; alistadas: number; empaques: number; kg: number }> = { caliente: { ordenes: 0, abiertas: 0, alistadas: 0, empaques: 0, kg: 0 }, frio: { ordenes: 0, abiertas: 0, alistadas: 0, empaques: 0, kg: 0 }, posta: { ordenes: 0, abiertas: 0, alistadas: 0, empaques: 0, kg: 0 } };
    for (const f of filas) {
      const t = porTipo[f.tipo as 'caliente' | 'frio' | 'posta'];
      if (!t) continue;
      t.ordenes++;
      if (f.status === 'activo') t.abiertas++;
      if (f.status === 'facturado') t.alistadas++;
      t.empaques += Number(f.empaques);
      t.kg = r2(t.kg + Number(f.kg));
    }
    return {
      fecha: hoy,
      ordenes: filas.length,
      abiertas: filas.filter((f) => f.status === 'activo').length,
      alistadas: filas.filter((f) => f.status === 'facturado').length,
      sinGuia: filas.filter((f) => f.sin_guia).length,
      desfasadas: filas.filter((f) => f.desfasada).length,
      empaques: filas.reduce((s, f) => s + Number(f.empaques), 0),
      kg: r2(filas.reduce((s, f) => s + Number(f.kg), 0)),
      porTipo,
    };
  }

  /* ───────────────────────── registrar 2.0 ───────────────────────── */

  /** Para Registrar y Editar: clientes activos con sus tiendas (uso reciente), puntos de envío, el próximo DC No., hoy y mañana. */
  async candidatos(ctx: AuthContext, modulo = MODULO_DESPACHO_REGISTRAR) {
    await asegurarModulo(this.prisma, ctx, modulo);
    const hoy = plantToday();
    const [clientes, agg, usoTiendas, puntos] = await Promise.all([
      this.prisma.cliente.findMany({
        where: { active: true },
        orderBy: { concepto: 'asc' },
        select: { id: true, nit: true, concepto: true, tiendas: { where: { active: true }, orderBy: { codigo: 'asc' }, select: { id: true, codigo: true, nombre: true } } },
      }),
      this.prisma.canalDispatchOrder.aggregate({ _max: { dcNumber: true }, where: { plantId: ctx.plantId } }),
      this.prisma.$queryRaw<{ tienda_id: string; dcs: number; ultima: Date }[]>`
        select dc.tienda_id, count(*)::int dcs, max(dc.process_date) ultima from canal_dispatch_order dc
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null and dc.tienda_id is not null group by dc.tienda_id`,
      this.prisma.puntoEnvio.findMany({ where: { active: true }, orderBy: { razonSocial: 'asc' }, select: { id: true, clienteId: true, razonSocial: true, municipio: true, departamento: true, direccion: true } }),
    ]);
    const uso = new Map(usoTiendas.map((u) => [u.tienda_id, { dcs: Number(u.dcs), ultima: d(u.ultima) }]));
    return {
      fecha: hoy,
      manana: new Date(Date.parse(hoy) + 86_400_000).toISOString().slice(0, 10),
      siguiente: (agg._max.dcNumber ?? 0) + 1,
      clientes: clientes.map((c) => ({
        ...c,
        tiendas: c.tiendas.map((t) => ({ ...t, dcs: uso.get(t.id)?.dcs ?? 0, ultima: uso.get(t.id)?.ultima ?? null })),
        puntosEnvio: puntos.filter((p) => p.clienteId === c.id).map(({ clienteId: _c, ...p }) => p),
      })),
    };
  }

  /**
   * Contexto para registrar: órdenes abiertas del cliente, la última del tipo, tiendas de la última
   * jornada, qué hay para despachar (posta: canastillas cerradas sin despachar por tienda; frío:
   * canales en cava; caliente: OB del día) y alistadas sin guía.
   */
  async contexto(ctx: AuthContext, clienteId: string, tipo?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_REGISTRAR);
    const hoy = plantToday();
    const t = tipo && ['caliente', 'frio', 'posta'].includes(tipo) ? tipo : null;
    const cliente = await this.prisma.cliente.findFirst({ where: { id: clienteId }, select: { id: true, concepto: true } });
    if (!cliente) throw new NotFoundException('El cliente no existe.');
    const [abiertas, ultimas, invPosta, invFrio, obHoy, sinGuia] = await Promise.all([
      this.prisma.$queryRaw<{ id: string; dc: number; tipo: string; fecha: Date; tienda: string | null; punto: string | null; creada_at: Date; creada_por: string; rol: string | null; empaques: number }[]>`
        select dc.id, dc.dc_number dc, dc.tipo::text tipo, dc.process_date fecha, case when t.id is not null then t.codigo || ' - ' || t.nombre end tienda, pe.razon_social punto, dc.created_at creada_at, u.full_name creada_por, u.role::text rol,
               ((select count(*) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id) + (select count(*) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id) + (select count(*) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id))::int empaques
        from canal_dispatch_order dc join app_user u on u.id = dc.created_by left join cliente_tienda t on t.id = dc.tienda_id left join punto_envio pe on pe.id = dc.punto_envio_id
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null and dc.cliente_id = ${clienteId}::uuid and dc.status = 'activo'
        order by dc.dc_number desc`,
      this.prisma.$queryRaw<{ id: string; dc: number; tipo: string; fecha: Date; tienda: string | null; punto: string | null; status: string; cerrada_at: Date | null; created_at: Date; empaques: number; kg: number; primera: Date | null; ultima: Date | null }[]>`
        select dc.id, dc.dc_number dc, dc.tipo::text tipo, dc.process_date fecha, case when t.id is not null then t.codigo || ' - ' || t.nombre end tienda, pe.razon_social punto, dc.status::text status, dc.cerrada_at, dc.created_at,
               ((select count(*) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id) + (select count(*) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id) + (select count(*) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id))::int empaques,
               ((select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id) + (select coalesce(sum(p.neto_kg), 0) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id) + (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id))::float kg,
               (select min(x.at) from (select created_at at from canal_dispatch_order_item where canal_dispatch_order_id = dc.id union all select created_at from dispatch_product_item where canal_dispatch_order_id = dc.id) x) primera,
               (select max(x.at) from (select created_at at from canal_dispatch_order_item where canal_dispatch_order_id = dc.id union all select created_at from dispatch_product_item where canal_dispatch_order_id = dc.id) x) ultima
        from canal_dispatch_order dc left join cliente_tienda t on t.id = dc.tienda_id left join punto_envio pe on pe.id = dc.punto_envio_id
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null and dc.cliente_id = ${clienteId}::uuid and (${t}::text is null or dc.tipo::text = ${t})
        order by dc.process_date desc, dc.dc_number desc limit 12`,
      this.prisma.$queryRaw<{ tienda_id: string | null; tienda: string | null; canastillas: number; kg: number; mas_vieja: Date | null }[]>`
        select rc.tienda_id, t.codigo || ' - ' || t.nombre tienda, count(*)::int canastillas, coalesce(sum(rc.neto_kg), 0)::float kg, min(rc.cerrada_at) mas_vieja
        from rotulado_canastilla rc join production_order op on op.id = rc.production_order_id left join cliente_tienda t on t.id = rc.tienda_id
        where rc.plant_id = ${ctx.plantId}::uuid and op.cliente_id = ${clienteId}::uuid and rc.cerrada_at is not null
          and not exists (select 1 from dispatch_product_item i where i.canastilla_id = rc.id)
          and not exists (select 1 from transfer_order_item i where i.canastilla_id = rc.id)
          and not exists (select 1 from etiqueta_eliminacion el where el.canastilla_id = rc.id)
        group by rc.tienda_id, t.codigo, t.nombre order by 3 desc`,
      this.prisma.$queryRaw<{ piezas: number; kg: number; dias_max: number | null; lotes: number }[]>`
        select count(*)::int piezas, coalesce(sum(cp.peso_kg), 0)::float kg, max((${plantDateOnly(hoy)}::date - ob.date) - 1)::int dias_max, count(distinct ob.id)::int lotes
        from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where ob.plant_id = ${ctx.plantId}::uuid and ob.deleted_at is null and cp.cava is not null and coalesce(cp.cliente, ob.cliente) = ${cliente.concepto}
          and not exists (select 1 from canal_dispatch_order_item i where i.canal_pieza_id = cp.id)
          and not exists (select 1 from dispatch_order_item i where i.canal_pieza_id = cp.id)`,
      this.prisma.$queryRaw<{ lotes: number; animales: number }[]>`
        select count(*)::int lotes, coalesce(sum(ob.animal_count), 0)::int animales
        from orden_beneficio ob
        where ob.plant_id = ${ctx.plantId}::uuid and ob.deleted_at is null and ob.date = ${plantDateOnly(hoy)} and ob.cliente = ${cliente.concepto}`,
      this.prisma.$queryRaw<{ id: string; dc: number; tipo: string; fecha: Date }[]>`
        select dc.id, dc.dc_number dc, dc.tipo::text tipo, dc.process_date fecha from canal_dispatch_order dc
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null and dc.cliente_id = ${clienteId}::uuid and dc.status = 'facturado' and dc.guia_transporte_id is null
          and dc.process_date >= ${plantDateOnly(new Date(Date.parse(hoy) - 7 * 86_400_000).toISOString().slice(0, 10))}
          and not exists (select 1 from picking k where k.canal_dispatch_order_id = dc.id and k.guia_transporte_id is not null)
        order by dc.dc_number desc`,
    ]);
    const ultima = ultimas[0] ?? null;
    const ultimaFecha = ultimas.find((u) => u.tipo === 'posta' && u.tienda)?.fecha ?? null;
    const tiendasUltimaJornada = ultimaFecha ? [...new Set(ultimas.filter((u) => u.tipo === 'posta' && u.tienda && d(u.fecha) === d(ultimaFecha)).map((u) => u.tienda!))] : [];
    return {
      hoy,
      abiertas: abiertas.map((a) => ({ id: a.id, dc: Number(a.dc), tipo: a.tipo as 'caliente' | 'frio' | 'posta', fecha: d(a.fecha), destino: a.punto ?? a.tienda ?? null, creadaAt: a.creada_at.toISOString(), creadaPor: nombreVisible({ fullName: a.creada_por, role: a.rol }), empaques: Number(a.empaques), horas: Math.round((Date.now() - a.creada_at.getTime()) / 3_600_000) })),
      ultima: ultima
        ? { id: ultima.id, dc: Number(ultima.dc), tipo: ultima.tipo as 'caliente' | 'frio' | 'posta', fecha: d(ultima.fecha), destino: ultima.punto ?? ultima.tienda ?? null, estado: ultima.status, empaques: Number(ultima.empaques), kg: r2(Number(ultima.kg)), minutosAlistamiento: min(ultima.primera, ultima.ultima), minutosTotal: min(ultima.created_at, ultima.cerrada_at) }
        : null,
      recientes: ultimas.slice(0, 8).map((u) => ({ id: u.id, dc: Number(u.dc), tipo: u.tipo as 'caliente' | 'frio' | 'posta', fecha: d(u.fecha), destino: u.punto ?? u.tienda ?? null, estado: u.status, empaques: Number(u.empaques), kg: r2(Number(u.kg)) })),
      tiendasUltimaJornada: { fecha: ultimaFecha ? d(ultimaFecha) : null, tiendas: tiendasUltimaJornada },
      inventario: {
        posta: {
          canastillas: invPosta.reduce((s, x) => s + Number(x.canastillas), 0),
          kg: r2(invPosta.reduce((s, x) => s + Number(x.kg), 0)),
          porTienda: invPosta.map((x) => ({ tiendaId: x.tienda_id, tienda: x.tienda ?? 'Sin tienda', canastillas: Number(x.canastillas), kg: r2(Number(x.kg)), diasMasVieja: x.mas_vieja ? Math.floor((Date.now() - x.mas_vieja.getTime()) / 86_400_000) : null })),
        },
        frio: { piezas: Number(invFrio[0]?.piezas ?? 0), kg: r2(Number(invFrio[0]?.kg ?? 0)), diasMax: invFrio[0]?.dias_max == null ? null : Number(invFrio[0].dias_max), lotes: Number(invFrio[0]?.lotes ?? 0) },
        caliente: { lotes: Number(obHoy[0]?.lotes ?? 0), animales: Number(obHoy[0]?.animales ?? 0) },
      },
      sinGuia: sinGuia.map((g) => ({ id: g.id, dc: Number(g.dc), tipo: g.tipo as 'caliente' | 'frio' | 'posta', fecha: d(g.fecha) })),
    };
  }

  /** Órdenes iguales (mismo cliente, tipo y tienda) todavía abiertas, de cualquier fecha: para pedir confirmación. */
  private async duplicadas(plantId: string, clienteId: string, tipo: string, tiendaId: string | null) {
    const xs = await this.prisma.canalDispatchOrder.findMany({
      where: { plantId, deletedAt: null, clienteId, tipo: tipo as 'caliente' | 'frio' | 'posta', tiendaId, status: DispatchOrderStatus.activo },
      select: { id: true, dcNumber: true, processDate: true, createdAt: true, _count: { select: { items: true, productos: true, canalesRecibidas: true } } },
      orderBy: { dcNumber: 'asc' },
    });
    return xs.map((x) => ({ id: x.id, dc: x.dcNumber, fecha: d(x.processDate), creadaAt: x.createdAt.toISOString(), empaques: x._count.items + x._count.productos + x._count.canalesRecibidas }));
  }

  private async fechaProceso(ctx: AuthContext, cuando: 'hoy' | 'manana' | undefined) {
    const hoy = plantToday();
    if (!cuando || cuando === 'hoy') return { hoy, proceso: hoy };
    await asegurarAccion(this.prisma, ctx, MODULO_DESPACHO_REGISTRAR, 'programar');
    return { hoy, proceso: new Date(Date.parse(hoy) + 86_400_000).toISOString().slice(0, 10) };
  }

  /** Abre la orden de despacho con el siguiente DC (misma numeración y mismo candado que la estación). */
  async crear(ctx: AuthContext, dto: CrearOrdenDespachoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_REGISTRAR);
    const cliente = await this.clienteActivo(dto.clienteId);
    const tiendaId = await this.tiendaDe(dto.tipo, dto.clienteId, dto.tiendaId);
    const puntoEnvioId = await this.puntoDe(dto.tipo, dto.clienteId, dto.puntoEnvioId);
    const { hoy, proceso } = await this.fechaProceso(ctx, dto.processDate);
    const status = dto.status ?? DispatchOrderStatus.activo;
    if (!dto.confirmado) {
      const dup = await this.duplicadas(ctx.plantId, dto.clienteId, dto.tipo, tiendaId);
      if (dup.length) throw new BadRequestException({ statusCode: 400, codigo: 'DUPLICADA', message: `Ya hay ${dup.length === 1 ? 'una orden igual abierta' : `${dup.length} órdenes iguales abiertas`} para ${cliente.concepto} (${dup.map((x) => `DC${x.dc}`).join(', ')}). Confirma si de verdad necesitas otra.`, duplicadas: dup });
    }
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:dc`}))`;
      const agg = await tx.canalDispatchOrder.aggregate({ _max: { dcNumber: true }, where: { plantId: ctx.plantId } });
      return tx.canalDispatchOrder.create({
        data: { plantId: ctx.plantId, dcNumber: (agg._max.dcNumber ?? 0) + 1, tipo: dto.tipo, registrationDate: plantDateOnly(hoy), processDate: plantDateOnly(proceso), clienteId: cliente.id, tiendaId, puntoEnvioId, status, createdById: ctx.userId },
        select: { id: true, dcNumber: true, tienda: { select: { codigo: true, nombre: true } }, puntoEnvio: { select: { razonSocial: true } } },
      });
    });
    return { id: r.id, dc: r.dcNumber, tipo: dto.tipo, cliente: cliente.concepto, tienda: r.tienda ? `${r.tienda.codigo} - ${r.tienda.nombre}` : null, puntoEnvio: r.puntoEnvio?.razonSocial ?? null, fecha: proceso, estado: status };
  }

  /** Registrar en lote (permiso `lote`): una DC de posta por tienda, consecutivas, en una sola transacción. */
  async crearLote(ctx: AuthContext, dto: CrearLoteOrdenesDespachoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_REGISTRAR);
    await asegurarAccion(this.prisma, ctx, MODULO_DESPACHO_REGISTRAR, 'lote');
    const cliente = await this.clienteActivo(dto.clienteId);
    const ids = [...new Set(dto.tiendaIds)];
    const tiendas = await this.prisma.clienteTienda.findMany({ where: { id: { in: ids }, clienteId: dto.clienteId, active: true }, select: { id: true, codigo: true, nombre: true }, orderBy: { codigo: 'asc' } });
    if (tiendas.length !== ids.length) throw new BadRequestException('Alguna tienda no pertenece al cliente o está inactiva.');
    const { hoy, proceso } = await this.fechaProceso(ctx, dto.processDate);
    if (!dto.confirmado) {
      const dups: { tienda: string; dc: number }[] = [];
      for (const t of tiendas) for (const x of await this.duplicadas(ctx.plantId, dto.clienteId, 'posta', t.id)) dups.push({ tienda: `${t.codigo} - ${t.nombre}`, dc: x.dc });
      if (dups.length) throw new BadRequestException({ statusCode: 400, codigo: 'DUPLICADA', message: `Ya hay órdenes abiertas para ${dups.length === 1 ? 'esa tienda' : `${dups.length} de esas tiendas`}: ${dups.map((x) => `DC${x.dc} (${x.tienda})`).join(', ')}. Confirma si de verdad necesitas otras.`, duplicadas: dups });
    }
    const creadas = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:dc`}))`;
      const agg = await tx.canalDispatchOrder.aggregate({ _max: { dcNumber: true }, where: { plantId: ctx.plantId } });
      let n = agg._max.dcNumber ?? 0;
      const out: { id: string; dc: number; tienda: string }[] = [];
      for (const t of tiendas) {
        n++;
        const r = await tx.canalDispatchOrder.create({
          data: { plantId: ctx.plantId, dcNumber: n, tipo: 'posta', registrationDate: plantDateOnly(hoy), processDate: plantDateOnly(proceso), clienteId: cliente.id, tiendaId: t.id, status: DispatchOrderStatus.activo, createdById: ctx.userId },
          select: { id: true, dcNumber: true },
        });
        out.push({ id: r.id, dc: r.dcNumber, tienda: `${t.codigo} - ${t.nombre}` });
      }
      return out;
    });
    return { cliente: cliente.concepto, fecha: proceso, tipo: 'posta' as const, ordenes: creadas };
  }

  /** Lo registrado hoy (o para hoy): estado real en vivo para ver que la estación las tomó. */
  async registradasHoy(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_REGISTRAR);
    const hoy = plantToday();
    const filas = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      select dc.id, dc.dc_number, dc.tipo::text tipo, dc.registration_date, dc.process_date, dc.status::text status, dc.cerrada_at, dc.created_at,
             (dc.created_at at time zone 'America/Bogota')::date creada_dia,
             c.concepto cliente, case when t.id is not null then t.codigo || ' - ' || t.nombre end tienda, pe.razon_social punto, u.full_name creada_por, u.role::text rol,
             g.codigo guia_codigo, g.numero guia_numero,
             ((select count(*) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id) + (select count(*) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id) + (select count(*) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id))::int empaques,
             ((select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from canal_dispatch_order_item i where i.canal_dispatch_order_id = dc.id) + (select coalesce(sum(p.neto_kg), 0) from dispatch_product_item p where p.canal_dispatch_order_id = dc.id) + (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.canal_dispatch_order_id = dc.id))::float kg,
             (select min(x.at) from (select created_at at from canal_dispatch_order_item where canal_dispatch_order_id = dc.id union all select created_at from dispatch_product_item where canal_dispatch_order_id = dc.id union all select coalesce(despachado_at, created_at) from canal_receipt_item where canal_dispatch_order_id = dc.id) x) primera,
             (select max(x.at) from (select created_at at from canal_dispatch_order_item where canal_dispatch_order_id = dc.id union all select created_at from dispatch_product_item where canal_dispatch_order_id = dc.id union all select coalesce(despachado_at, created_at) from canal_receipt_item where canal_dispatch_order_id = dc.id) x) ultima
      from canal_dispatch_order dc join cliente c on c.id = dc.cliente_id join app_user u on u.id = dc.created_by
        left join cliente_tienda t on t.id = dc.tienda_id left join punto_envio pe on pe.id = dc.punto_envio_id left join guia_transporte g on g.id = dc.guia_transporte_id and g.deleted_at is null
      where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null
        and (dc.process_date >= ${plantDateOnly(hoy)} or (dc.created_at at time zone 'America/Bogota')::date = ${plantDateOnly(hoy)})
      order by dc.dc_number desc`;
    return {
      hoy,
      filas: filas.map((f) => {
        const estado = String(f.status) as DispatchOrderStatus;
        const empaques = num(f.empaques);
        const cerradaAt = (f.cerrada_at as Date | null) ?? null;
        const fecha = d(f.process_date as Date);
        const ev = evaluarDC({ estado, tipo: String(f.tipo), fecha, fechaRegistro: d(f.registration_date as Date), creadaDia: d(f.creada_dia as Date), creadaAt: f.created_at as Date, cerradaAt, primera: (f.primera as Date | null) ?? null, ultima: (f.ultima as Date | null) ?? null, empaques, sinGuia: estado === 'facturado' && f.guia_numero == null ? 1 : 0 }, hoy);
        return {
          id: String(f.id),
          dc: num(f.dc_number),
          tipo: String(f.tipo) as 'caliente' | 'frio' | 'posta',
          fecha,
          cliente: String(f.cliente),
          destino: (f.punto as string | null) ?? (f.tienda as string | null) ?? null,
          creadaAt: (f.created_at as Date).toISOString(),
          creadaPor: nombreVisible({ fullName: String(f.creada_por), role: (f.rol as string | null) ?? null }),
          estado,
          cerradaAt: cerradaAt?.toISOString() ?? null,
          empaques,
          kg: r2(num(f.kg)),
          guia: f.guia_numero != null ? codigoGuia({ numero: num(f.guia_numero), codigo: f.guia_codigo ? String(f.guia_codigo) : null }) : null,
          ...ev,
        };
      }),
    };
  }

  /* ───────────────────────── editar 2.0 ───────────────────────── */

  /** Lo que impide o condiciona cada acción sobre la orden (misma lógica para la ficha y para las acciones). */
  private async reglas(ctx: AuthContext, id: string) {
    const o = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, dcNumber: true, tipo: true, status: true, clienteId: true, tiendaId: true, puntoEnvioId: true, processDate: true, registrationDate: true, cerradaAt: true,
        guiaTransporte: { select: { id: true, deletedAt: true, numero: true, codigo: true } },
        _count: { select: { items: true, productos: true, canalesRecibidas: true, pickings: true } },
        pickings: { select: { id: true, status: true, tiendaCodigo: true, tiendaNombre: true, ocNumero: true, guiaTransporte: { select: { deletedAt: true } }, _count: { select: { despachoItems: true } } } },
        arrumes: { where: { terminadoAt: null }, select: { id: true } },
        items: { where: { despachoKg: null }, select: { id: true } },
        productos: { select: { pickingId: true } },
      },
    });
    if (!o) throw new NotFoundException('La orden de despacho no existe.');
    const registros = o._count.items + o._count.productos + o._count.canalesRecibidas;
    const alistada = o.status === DispatchOrderStatus.facturado;
    const guiasVivas = (o.guiaTransporte && !o.guiaTransporte.deletedAt ? 1 : 0) + o.pickings.filter((p) => p.guiaTransporte && !p.guiaTransporte.deletedAt).length;
    const preordenesIncompletas = o.pickings.filter((p) => p.status !== 'terminado' && p._count.despachoItems > 0).length;
    const hoy = plantToday();
    const fechasPermitidas = [-1, 0, 1].map((k) => new Date(Date.parse(hoy) + k * 86_400_000).toISOString().slice(0, 10));
    return {
      o,
      registros,
      alistada,
      guiasVivas,
      hoy,
      fechasPermitidas,
      puedeCambiarCliente: !alistada && registros === 0 && o._count.pickings === 0,
      // La tienda se puede fijar aunque haya registros mientras no haya pre-órdenes (en posta al cliente las tiendas van por pre-orden).
      // Ya alistada, se cambia mientras su remisión no tenga guía de transporte (el despacho se redirige a otra tienda).
      puedeCambiarTienda: o.tipo === 'posta' && o._count.pickings === 0 && (!alistada || guiasVivas === 0),
      puedeCambiarFecha: !alistada,
      puedeCambiarPunto: !alistada && o.tipo !== 'posta',
      puedeCambiarEstado: !alistada,
      puedeReabrir: alistada && guiasVivas === 0,
      puedeAnular: !alistada && registros === 0 && o._count.pickings === 0,
      puedeCerrar: o.status === DispatchOrderStatus.activo && registros > 0,
      arrumesAbiertos: o.arrumes.length,
      preordenesIncompletas,
      sinPesoFrio: o.tipo === 'frio' ? o.items.length : 0,
      remisionesConGuia: guiasVivas,
    };
  }

  /** La orden con lo necesario para editarla: ficha 2.0, qué se puede cambiar y por qué, clientes/tiendas/puntos y fechas permitidas. */
  async paraEditar(ctx: AuthContext, id: string) {
    const [det, cand, r] = await Promise.all([this.detalle(ctx, id, MODULO_DESPACHO_EDITAR), this.candidatos(ctx, MODULO_DESPACHO_EDITAR), this.reglas(ctx, id)]);
    const porque: Record<string, string | null> = {
      cliente: r.puedeCambiarCliente ? null : r.alistada ? 'La orden ya está alistada.' : `La estación ya registró ${r.registros} ${det.tipo === 'posta' ? 'empaques' : 'canales'}${r.o._count.pickings ? ` y ${r.o._count.pickings} pre-órdenes` : ''}.`,
      tienda: r.puedeCambiarTienda ? null : det.tipo !== 'posta' ? 'Solo el despacho posta va a una tienda.' : r.o._count.pickings ? 'La orden alista por pre-órdenes (tiendas).' : 'La remisión ya tiene guía de transporte: elimínala en Guías de transporte para cambiar la tienda.',
      fecha: r.puedeCambiarFecha ? null : 'La orden ya está alistada.',
      punto: r.puedeCambiarPunto ? null : det.tipo === 'posta' ? 'El despacho posta va al cliente o a una tienda.' : 'La orden ya está alistada: el punto de envío quedó en la remisión.',
      estado: r.puedeCambiarEstado ? null : r.puedeReabrir ? null : `${r.guiasVivas === 1 ? 'Su remisión ya tiene' : `${r.guiasVivas} remisiones ya tienen`} guía de transporte: elimínala en Guías de transporte para reabrir.`,
      anular: r.puedeAnular ? null : r.alistada ? 'Una orden alistada no se anula; se reabre y la estación quita los registros.' : `Tiene ${r.registros} registros${r.o._count.pickings ? ` y ${r.o._count.pickings} pre-órdenes` : ''}: primero la estación debe quitarlos.`,
      cerrar: r.puedeCerrar ? (r.arrumesAbiertos ? `Hay ${r.arrumesAbiertos} ${r.arrumesAbiertos === 1 ? 'arrume sin terminar' : 'arrumes sin terminar'}: la estación debe terminarlo o cancelarlo.` : r.preordenesIncompletas ? `${r.preordenesIncompletas} ${r.preordenesIncompletas === 1 ? 'pre-orden incompleta' : 'pre-órdenes incompletas'}: se cierra con autorización.` : null) : r.alistada ? 'Ya está alistada.' : det.estado === 'inactivo' ? 'Está inactiva: actívala primero.' : 'No tiene nada registrado.',
    };
    return {
      ...det,
      puedeCambiarCliente: r.puedeCambiarCliente,
      puedeCambiarTienda: r.puedeCambiarTienda,
      puedeCambiarFecha: r.puedeCambiarFecha,
      puedeCambiarPunto: r.puedeCambiarPunto,
      puedeCambiarEstado: r.puedeCambiarEstado,
      puedeReabrir: r.puedeReabrir,
      puedeAnular: r.puedeAnular,
      puedeCerrar: r.puedeCerrar && r.arrumesAbiertos === 0,
      arrumesAbiertos: r.arrumesAbiertos,
      preordenesIncompletas: r.preordenesIncompletas,
      sinPesoFrio: r.sinPesoFrio,
      remisionesConGuia: r.guiasVivas,
      puntoEnvioId: r.o.puntoEnvioId,
      porque,
      fechasPermitidas: r.fechasPermitidas,
      hoy: r.hoy,
      clientes: cand.clientes,
    };
  }

  /**
   * Guarda Editar información 2.0. Tipo y cliente solo sin registros; tienda (posta) mientras no
   * haya pre-órdenes; fecha de proceso ayer/hoy/mañana y punto de envío (canales) mientras no esté
   * alistada; estado activo/inactivo mientras no esté alistada. Una alistada se **reabre** (estado
   * activo, permiso `reabrir`, motivo obligatorio) si ninguna remisión tiene guía; mientras no
   * tenga guía, a una alistada posta también se le cambia la tienda (motivo obligatorio). Todo queda en
   * la bitácora de la orden.
   */
  async editar(ctx: AuthContext, id: string, dto: EditarOrdenDespachoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_EDITAR);
    const r = await this.reglas(ctx, id);
    const o = r.o;
    const motivo = dto.motivo?.trim() || null;
    if (r.alistada) {
      const soloEstado = dto.tipo == null && dto.clienteId == null && dto.tiendaId === undefined && dto.processDate == null && dto.puntoEnvioId === undefined;
      const soloTienda = dto.tipo == null && dto.clienteId == null && dto.tiendaId !== undefined && dto.processDate == null && dto.puntoEnvioId === undefined && (dto.status == null || dto.status === o.status);
      // Alistada sin guía: se redirige el despacho a otra tienda del cliente (la remisión sale con la nueva).
      if (soloTienda) {
        if (!r.puedeCambiarTienda) throw new BadRequestException(o.tipo !== 'posta' ? 'Solo el despacho posta va a una tienda.' : r.guiasVivas ? `La remisión de la DC${o.dcNumber} ya tiene guía de transporte: elimínala en Guías de transporte para cambiar la tienda.` : `La DC${o.dcNumber} alista por pre-órdenes (tiendas).`);
        if (!dto.tiendaId) throw new BadRequestException(`La DC${o.dcNumber} ya está alistada a una tienda: elige la nueva tienda (para despacharla al cliente hay que reabrirla).`);
        if (dto.tiendaId === o.tiendaId) return this.paraEditar(ctx, id);
        if (!motivo || motivo.length < 3) throw new BadRequestException('Escribe el motivo del cambio de tienda (queda en la bitácora).');
        const [antes, nueva] = await Promise.all([
          o.tiendaId ? this.prisma.clienteTienda.findUnique({ where: { id: o.tiendaId }, select: { codigo: true, nombre: true } }) : null,
          this.tiendaDe(o.tipo, o.clienteId, dto.tiendaId).then((tid) => this.prisma.clienteTienda.findUnique({ where: { id: tid! }, select: { id: true, codigo: true, nombre: true } })),
        ]);
        await this.prisma.$transaction(async (tx) => {
          await tx.canalDispatchOrder.update({ where: { id: o.id }, data: { tiendaId: nueva!.id, puntoEnvioId: null } });
          await anotarOP(tx, 'despacho', o.id, ctx.userId, 'editada', `DC${o.dcNumber} (alistada, sin guía): tienda ${antes ? `${antes.codigo} - ${antes.nombre}` : 'al cliente'} → ${nueva!.codigo} - ${nueva!.nombre}.`, motivo);
        });
        return this.paraEditar(ctx, id);
      }
      if (dto.status !== 'activo' || !soloEstado) throw new BadRequestException(`La DC${o.dcNumber} ya está alistada (cerrada desde la estación): solo se puede volver a abrir.`);
      if (r.guiasVivas) throw new BadRequestException(`La DC${o.dcNumber} ya tiene guía de transporte asociada; elimínala en Guías de transporte antes de reabrir la orden.`);
      await asegurarAccion(this.prisma, ctx, MODULO_DESPACHO_EDITAR, 'reabrir');
      if (!motivo || motivo.length < 3) throw new BadRequestException('Escribe el motivo para reabrir la orden (queda en la bitácora).');
      await this.prisma.$transaction(async (tx) => {
        await tx.canalDispatchOrder.update({ where: { id: o.id }, data: { status: DispatchOrderStatus.activo, cerradaAt: null, puntoEnvioId: null, guiaTransporteId: null } });
        // Las remisiones se vuelven a numerar cuando la estación la cierre otra vez.
        await tx.picking.updateMany({ where: { canalDispatchOrderId: o.id }, data: { remisionNumero: null } });
        await anotarOP(tx, 'despacho', o.id, ctx.userId, 'reabierta', `DC${o.dcNumber} reabierta desde el administrativo: vuelve a la estación${o.cerradaAt ? ` (estaba alistada desde ${o.cerradaAt.toISOString()})` : ''}.`, motivo);
      });
      return this.paraEditar(ctx, id);
    }
    const tipo = dto.tipo ?? o.tipo;
    const clienteId = dto.clienteId ?? o.clienteId;
    const cambiaTienda = dto.tiendaId !== undefined && (dto.tiendaId || null) !== o.tiendaId;
    const cambiaIdentidad = tipo !== o.tipo || clienteId !== o.clienteId;
    const data: Prisma.CanalDispatchOrderUncheckedUpdateInput = {};
    const cambios: string[] = [];
    if (cambiaIdentidad) {
      if (!r.puedeCambiarCliente) throw new BadRequestException(`La DC${o.dcNumber} ya tiene ${r.registros} registro(s) en la estación: el tipo y el cliente ya no se cambian.`);
      const cliente = await this.clienteActivo(clienteId);
      data.tipo = tipo;
      data.clienteId = clienteId;
      data.tiendaId = await this.tiendaDe(tipo, clienteId, dto.tiendaId !== undefined ? dto.tiendaId : clienteId === o.clienteId ? o.tiendaId : null);
      if (tipo !== 'posta') data.puntoEnvioId = clienteId === o.clienteId ? (dto.puntoEnvioId !== undefined ? await this.puntoDe(tipo, clienteId, dto.puntoEnvioId) : o.puntoEnvioId) : null;
      else data.puntoEnvioId = null;
      if (tipo !== o.tipo) cambios.push(`tipo ${o.tipo} → ${tipo}`);
      if (clienteId !== o.clienteId) cambios.push(`cliente → ${cliente.concepto}`);
    } else if (cambiaTienda) {
      if (!r.puedeCambiarTienda) throw new BadRequestException(`La tienda de la DC${o.dcNumber} ya no se cambia: ${o.tipo !== 'posta' ? 'solo el despacho posta va a una tienda' : 'la orden alista por pre-órdenes'}.`);
      data.tiendaId = await this.tiendaDe(tipo, clienteId, dto.tiendaId);
      cambios.push(dto.tiendaId ? 'tienda cambiada' : 'tienda quitada (al cliente)');
    }
    if (!cambiaIdentidad && dto.puntoEnvioId !== undefined && (dto.puntoEnvioId || null) !== o.puntoEnvioId) {
      if (!r.puedeCambiarPunto) throw new BadRequestException(o.tipo === 'posta' ? 'El despacho posta va al cliente o a una tienda, no a un punto de envío.' : 'La orden ya está alistada.');
      data.puntoEnvioId = await this.puntoDe(tipo, clienteId, dto.puntoEnvioId);
      cambios.push(dto.puntoEnvioId ? 'punto de envío cambiado' : 'punto de envío quitado (al cliente)');
    }
    if (dto.processDate && dto.processDate !== d(o.processDate)) {
      if (!esFecha(dto.processDate) || !r.fechasPermitidas.includes(dto.processDate)) throw new BadRequestException('La fecha de proceso solo puede ser ayer, hoy o mañana.');
      await asegurarAccion(this.prisma, ctx, MODULO_DESPACHO_EDITAR, 'programar');
      data.processDate = plantDateOnly(dto.processDate);
      cambios.push(`fecha de proceso ${d(o.processDate)} → ${dto.processDate}`);
    }
    if (dto.status && dto.status !== o.status) {
      data.status = dto.status;
      cambios.push(dto.status === 'inactivo' ? 'inactivada (no se muestra en la estación)' : 'activada');
    }
    if (Object.keys(data).length) {
      await this.prisma.$transaction(async (tx) => {
        await tx.canalDispatchOrder.update({ where: { id: o.id }, data });
        await anotarOP(tx, 'despacho', o.id, ctx.userId, 'editada', `DC${o.dcNumber}: ${cambios.join(' · ')}.`, motivo);
      });
    }
    return this.paraEditar(ctx, id);
  }

  /** Anula (permiso `anular`, PIN + motivo) una orden sin registros ni pre-órdenes: queda eliminada y se ve en "Anuladas" de Listar. */
  async anular(ctx: AuthContext, id: string, dto: AnularOrdenDespachoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_EDITAR);
    await asegurarAccion(this.prisma, ctx, MODULO_DESPACHO_EDITAR, 'anular');
    const r = await this.reglas(ctx, id);
    if (!r.puedeAnular) throw new BadRequestException(r.alistada ? `La DC${r.o.dcNumber} está alistada: no se anula.` : `La DC${r.o.dcNumber} tiene ${r.registros} registro(s)${r.o._count.pickings ? ` y ${r.o._count.pickings} pre-órdenes` : ''}: primero la estación debe quitarlos.`);
    const autorizoId = await verificarPinSupervisor(this.prisma, ctx.plantId, dto.pin);
    await this.prisma.$transaction(async (tx) => {
      await tx.canalDispatchOrder.update({ where: { id: r.o.id }, data: { deletedAt: new Date() } });
      await anotarOP(tx, 'despacho', r.o.id, ctx.userId, 'anulada', `DC${r.o.dcNumber} anulada desde el administrativo (autorizó ${autorizoId === ctx.userId ? 'el mismo usuario' : 'supervisor ' + autorizoId}).`, dto.motivo);
    });
    return { ok: true, dc: r.o.dcNumber };
  }

  /**
   * Cierra (alista) la orden desde el administrativo con las reglas de la estación: registros > 0,
   * sin arrumes abiertos, pre-órdenes completas (o PIN), piezas sin peso en frío solo con
   * confirmación; posta al cliente con pre-órdenes → una remisión por tienda. Permiso `cerrar` + PIN.
   */
  async cerrar(ctx: AuthContext, id: string, dto: CerrarOrdenDespachoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_EDITAR);
    await asegurarAccion(this.prisma, ctx, MODULO_DESPACHO_EDITAR, 'cerrar');
    const r = await this.reglas(ctx, id);
    const o = r.o;
    if (o.status !== DispatchOrderStatus.activo) throw new BadRequestException(r.alistada ? `La DC${o.dcNumber} ya está alistada.` : `La DC${o.dcNumber} está inactiva: actívala primero.`);
    if (!r.registros) throw new BadRequestException(`La DC${o.dcNumber} no tiene nada registrado.`);
    if (r.arrumesAbiertos) throw new BadRequestException(`La DC${o.dcNumber} tiene ${r.arrumesAbiertos} ${r.arrumesAbiertos === 1 ? 'arrume sin terminar' : 'arrumes sin terminar'}: la estación debe terminarlo o cancelarlo.`);
    if (r.sinPesoFrio && !dto.confirmarSinPesoFrio) throw new BadRequestException({ statusCode: 400, codigo: 'SIN_PESO_FRIO', message: `${r.sinPesoFrio} ${r.sinPesoFrio === 1 ? 'canal no tiene' : 'canales no tienen'} peso en frío: la remisión saldrá con el peso caliente. Confirma para cerrar así.`, sinPesoFrio: r.sinPesoFrio });
    const puntoEnvioId = o.tiendaId ? null : dto.puntoEnvioId !== undefined ? await this.puntoDe(o.tipo, o.clienteId, dto.puntoEnvioId) : o.puntoEnvioId;
    if (o.tiendaId && dto.puntoEnvioId) throw new BadRequestException('La orden se despacha directamente a su tienda; no admite otro destino.');
    const autorizoId = await verificarPinSupervisor(this.prisma, ctx.plantId, dto.pin);
    // Posta al cliente con pre-órdenes que tienen empaques → una remisión por tienda.
    const porTienda = o.tipo === 'posta' && !o.tiendaId ? o.pickings.filter((p) => p._count.despachoItems > 0 && (p.tiendaCodigo || p.tiendaNombre)) : [];
    const sinPicking = o.tipo === 'posta' && !o.tiendaId && porTienda.length ? o.productos.filter((p) => !p.pickingId).length : 0;
    if (sinPicking) throw new BadRequestException(`${sinPicking} producto(s) de la orden no tienen tienda: la estación debe quitarlos y pistolearlos de nuevo eligiendo la tienda.`);
    const remisiones = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.canalDispatchOrder.updateMany({ where: { id: o.id, status: DispatchOrderStatus.activo }, data: { status: DispatchOrderStatus.facturado, puntoEnvioId: porTienda.length ? null : puntoEnvioId, guiaTransporteId: null, cerradaAt: new Date() } });
      if (!count) throw new BadRequestException('La orden ya fue cerrada.');
      for (const [k, p] of porTienda.entries()) await tx.picking.update({ where: { id: p.id }, data: { remisionNumero: k + 1, status: 'terminado' } });
      await anotarOP(tx, 'despacho', o.id, ctx.userId, 'cerrada', `DC${o.dcNumber} alistada desde el administrativo · ${r.registros} registros${porTienda.length ? ` · ${porTienda.length} remisiones por tienda` : ''}${r.preordenesIncompletas ? ` · ${r.preordenesIncompletas} pre-órdenes incompletas autorizadas` : ''}${r.sinPesoFrio ? ` · ${r.sinPesoFrio} sin peso en frío` : ''} (autorizó ${autorizoId === ctx.userId ? 'el mismo usuario' : 'supervisor'}).`, dto.motivo);
      return porTienda.length || 1;
    });
    return { ok: true, dc: o.dcNumber, remisiones };
  }

  /** Cerrar o anular varias órdenes con un PIN y un motivo; devuelve qué salió bien y qué no, por orden. */
  async lote(ctx: AuthContext, accion: 'cerrar' | 'anular', dto: LoteOrdenesDespachoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_DESPACHO_EDITAR);
    await asegurarAccion(this.prisma, ctx, MODULO_DESPACHO_EDITAR, accion);
    await verificarPinSupervisor(this.prisma, ctx.plantId, dto.pin);
    const ok: { id: string; dc: number }[] = [];
    const errores: { id: string; dc: number | null; error: string }[] = [];
    for (const id of [...new Set(dto.ids)]) {
      try {
        const r = accion === 'cerrar' ? await this.cerrar(ctx, id, { pin: dto.pin, motivo: dto.motivo, confirmarSinPesoFrio: true }) : await this.anular(ctx, id, { pin: dto.pin, motivo: dto.motivo ?? 'Anulación en lote' });
        ok.push({ id, dc: r.dc });
      } catch (e) {
        const dc = await this.prisma.canalDispatchOrder.findFirst({ where: { id }, select: { dcNumber: true } });
        const msg = e instanceof Error ? ((e as { response?: { message?: string } }).response?.message ?? e.message) : 'Error';
        errores.push({ id, dc: dc?.dcNumber ?? null, error: msg });
      }
    }
    return { ok, errores };
  }

  private async clienteActivo(id: string) {
    const c = await this.prisma.cliente.findFirst({ where: { id, active: true }, select: { id: true, concepto: true } });
    if (!c) throw new BadRequestException('El cliente no existe o está inactivo.');
    return c;
  }

  /** El punto de envío solo aplica a canales (caliente / frío) y debe ser del cliente. */
  private async puntoDe(tipo: string, clienteId: string, puntoEnvioId: string | null | undefined) {
    if (!puntoEnvioId) return null;
    if (tipo === 'posta') throw new BadRequestException('El despacho posta va al cliente o a una tienda, no a un punto de envío.');
    const p = await this.prisma.puntoEnvio.findFirst({ where: { id: puntoEnvioId, clienteId, active: true }, select: { id: true } });
    if (!p) throw new BadRequestException('El punto de envío no pertenece al cliente o está inactivo.');
    return p.id;
  }

  /** La tienda solo aplica al despacho posta y debe ser del cliente. */
  private async tiendaDe(tipo: string, clienteId: string, tiendaId: string | null | undefined) {
    if (!tiendaId) return null;
    if (tipo !== 'posta') throw new BadRequestException('Solo el despacho posta se registra a una tienda.');
    const t = await this.prisma.clienteTienda.findFirst({ where: { id: tiendaId, clienteId, active: true }, select: { id: true } });
    if (!t) throw new BadRequestException('La tienda no pertenece al cliente o está inactiva.');
    return t.id;
  }
}
