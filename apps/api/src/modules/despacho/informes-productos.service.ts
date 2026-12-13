import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { vistaProductosCliente } from '../../common/producto-cliente';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { idsFantasma, nombreVisible } from '../../common/fantasma';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { MODULO_INFORME_PRODUCTOS } from './informes-canales.service';

/* 08A Despacho → 01.7 Informes → Productos · 2.0: las órdenes de despacho de posta (DC de productos
 * rotulados) y las OT (materia prima a acondicionamiento), por rango de fecha y cliente, con
 * estado real, avisos (vacía, sin guía, empaques vencidos o justos al despachar, producto de una OP
 * de otro cliente, arrumes descuadrados), tiempos de pistoleo y personal; por orden el detalle
 * empaque por empaque (origen OP/OC/RC, fecha de empaque, vencimiento y días de vida al despachar,
 * arrume, estación), control de arrumes (báscula vs etiquetas), resúmenes por producto / tienda /
 * origen, bitácora y enlaces; y el consolidado del rango (por cliente, producto, tienda, día y
 * saldo por OP). De aquí salen los reportes "Despacho de posta (cortes) a cliente". */

const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const d = (x: Date) => x.toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** Diferencia de un arrume que se considera normal: 1 kg o 1 % de lo esperado, lo que sea mayor. */
const tolArrume = (esperado: number) => Math.max(1, esperado * 0.01);
/** Días de vida al despachar que se consideran "justos". */
const DIAS_JUSTOS = 3;

type Aviso = { texto: string; grave: boolean };
type ClaseOrigen = 'OP' | 'OC' | 'RC';
type TipoEmpaque = 'canastilla' | 'acondicionamiento' | 'pieza' | 'posta';
type EstadoReal = 'abierta_vacia' | 'en_pistoleo' | 'cerrada_sin_guia' | 'cerrada' | 'inactiva';

export interface Empaque {
  no: number;
  id: string;
  codigo: string;
  tipo: TipoEmpaque;
  productoCodigo: string;
  producto: string;
  unds: number;
  brutoKg: number;
  taraKg: number;
  kg: number;
  etiquetaKg: number;
  lote: string | null;
  origen: { clase: ClaseOrigen; numero: number; id: string; clienteId: string | null } | null;
  fechaEmpaque: string | null;
  fechaVencimiento: string | null;
  /** Días de vida que le quedaban al despachar (negativo = vencido). */
  diasVida: number | null;
  diasDesdeEmpaque: number | null;
  estacion: string | null;
  arrume: number | null;
  arrumeId: string | null;
  ref: string | null;
  tienda: string | null;
  operario: string;
  operarioId: string;
  at: string;
  avisos: Aviso[];
}

/* Selects compartidos entre DC (DispatchProductItem) y OT (TransferOrderItem). */
const selOrigenOP = { select: { id: true, opNumber: true, clienteId: true } } as const;
const selOrigenOC = { select: { id: true, ocNumber: true, clienteId: true } } as const;
const selEtiqueta = { select: { fechaEmpaque: true, fechaVencimiento: true, estacion: true, productionOrder: selOrigenOP } } as const;
const selCanastilla = { select: { estacion: true, productionOrder: selOrigenOP, etiquetas: { where: { deletedAt: null }, orderBy: { fechaVencimiento: { sort: 'asc', nulls: 'last' } }, take: 1, select: { fechaEmpaque: true, fechaVencimiento: true } } } } as const;
const selAcondEtiqueta = { select: { fechaEmpaque: true, fechaVencimiento: true, estacion: true, conditioningOrder: selOrigenOC } } as const;
const selAcondCanastilla = { select: { estacion: true, conditioningOrder: selOrigenOC, etiquetas: { where: { deletedAt: null }, orderBy: { fechaVencimiento: { sort: 'asc', nulls: 'last' } }, take: 1, select: { fechaEmpaque: true, fechaVencimiento: true } } } } as const;
const selItemBase = {
  id: true, codigo: true, unds: true, pesoKg: true, taraKg: true, netoKg: true, netoEtiquetaKg: true, createdAt: true, createdById: true,
  etiquetaId: true, canastillaId: true, acondEtiquetaId: true, acondCanastillaId: true, arrumeId: true,
  etiqueta: selEtiqueta, canastilla: selCanastilla, acondEtiqueta: selAcondEtiqueta, acondCanastilla: selAcondCanastilla,
  arrume: { select: { numero: true } },
  product: { select: { id: true, codigo: true, nombre: true } },
  createdBy: { select: { fullName: true, role: true } },
} as const;
const selItemDC = {
  ...selItemBase,
  lote: true, postaItemId: true,
  postaItem: { select: { lote: true, fechaVencimiento: true, createdAt: true, receiptOrder: { select: { id: true, receiptNumber: true, clienteId: true } } } },
  picking: { select: { ocNumero: true, tiendaCodigo: true, tiendaNombre: true } },
} as const;
const selArrume = { select: { id: true, numero: true, pesoBrutoKg: true, taraCanastillaKg: true, taraEstibaKg: true, terminadoAt: true, createdAt: true, createdById: true }, orderBy: { numero: 'asc' } } as const;

type ItemDC = { [K in keyof typeof selItemDC]: unknown } & Record<string, any>;
type ItemOT = { [K in keyof typeof selItemBase]: unknown } & Record<string, any>;
type ArrumeRow = { id: string; numero: number | null; pesoBrutoKg: unknown; taraCanastillaKg: unknown; taraEstibaKg: unknown; terminadoAt: Date | null; createdAt: Date; createdById: string };

@Injectable()
export class InformesProductosService {
  constructor(private readonly prisma: PrismaService) {}

  /* ───────────────────────── helpers ───────────────────────── */

  private nombreTienda(t: { tiendaCodigo: string | null; tiendaNombre: string | null } | null | undefined) {
    return t ? [t.tiendaCodigo, t.tiendaNombre].filter(Boolean).join(' - ') || null : null;
  }

  /** Forma común de un empaque (DC u OT) con origen, vencimiento, arrume y avisos propios. */
  private empaque(p: ItemDC | ItemOT, k: number, fecha: string, clienteId: string, ver: (x: { id: string; codigo: string; nombre: string }) => { codigo: string; nombre: string }, tiendaDC: string | null, esDC: boolean): Empaque {
    const c = p.canastilla as { estacion: string | null; productionOrder: { id: string; opNumber: number; clienteId: string }; etiquetas: { fechaEmpaque: Date; fechaVencimiento: Date | null }[] } | null;
    const e = p.etiqueta as { fechaEmpaque: Date; fechaVencimiento: Date | null; estacion: string | null; productionOrder: { id: string; opNumber: number; clienteId: string } } | null;
    const ac = p.acondCanastilla as { estacion: string | null; conditioningOrder: { id: string; ocNumber: number; clienteId: string }; etiquetas: { fechaEmpaque: Date; fechaVencimiento: Date | null }[] } | null;
    const ae = p.acondEtiqueta as { fechaEmpaque: Date; fechaVencimiento: Date | null; estacion: string | null; conditioningOrder: { id: string; ocNumber: number; clienteId: string } } | null;
    const po = (esDC ? (p as ItemDC).postaItem : null) as { lote: string | null; fechaVencimiento: Date | null; createdAt: Date; receiptOrder: { id: string; receiptNumber: number; clienteId: string } } | null;
    const tipo: TipoEmpaque = c || ac ? 'canastilla' : po ? 'posta' : ae ? 'acondicionamiento' : 'pieza';
    const origen = c
      ? { clase: 'OP' as const, numero: c.productionOrder.opNumber, id: c.productionOrder.id, clienteId: c.productionOrder.clienteId }
      : e
        ? { clase: 'OP' as const, numero: e.productionOrder.opNumber, id: e.productionOrder.id, clienteId: e.productionOrder.clienteId }
        : ac
          ? { clase: 'OC' as const, numero: ac.conditioningOrder.ocNumber, id: ac.conditioningOrder.id, clienteId: ac.conditioningOrder.clienteId }
          : ae
            ? { clase: 'OC' as const, numero: ae.conditioningOrder.ocNumber, id: ae.conditioningOrder.id, clienteId: ae.conditioningOrder.clienteId }
            : po
              ? { clase: 'RC' as const, numero: po.receiptOrder.receiptNumber, id: po.receiptOrder.id, clienteId: po.receiptOrder.clienteId }
              : null;
    const etq = c?.etiquetas[0] ?? ac?.etiquetas[0] ?? e ?? ae ?? null;
    const fechaEmpaque = etq ? d(etq.fechaEmpaque) : po ? d(po.createdAt) : null;
    const fechaVencimiento = etq?.fechaVencimiento ? d(etq.fechaVencimiento) : po?.fechaVencimiento ? d(po.fechaVencimiento) : null;
    const diasVida = fechaVencimiento ? dias(fecha, fechaVencimiento) : null;
    const kg = Number(p.netoKg);
    const etiquetaKg = Number(p.netoEtiquetaKg);
    const avisos: Aviso[] = [];
    if (diasVida != null && diasVida < 0) avisos.push({ texto: `Vencido al despachar (${-diasVida} ${diasVida === -1 ? 'día' : 'días'}).`, grave: true });
    else if (diasVida != null && diasVida <= DIAS_JUSTOS) avisos.push({ texto: `Le quedaban ${diasVida} ${diasVida === 1 ? 'día' : 'días'} de vida al despachar.`, grave: false });
    if (origen && origen.clienteId !== clienteId) avisos.push({ texto: `Producto de la ${origen.clase}${origen.numero}, que es de otro cliente.`, grave: false });
    if (Math.abs(kg - etiquetaKg) > 0.05) avisos.push({ texto: `Neto ${kg} kg distinto al de la etiqueta (${etiquetaKg} kg).`, grave: false });
    const vista = ver(p.product as { id: string; codigo: string; nombre: string });
    const lote = esDC
      ? ((p as ItemDC).lote as string | null)
      : origen
        ? `${origen.clase}${origen.numero}`
        : null;
    const pick = esDC ? ((p as ItemDC).picking as { ocNumero: string | null; tiendaCodigo: string | null; tiendaNombre: string | null } | null) : null;
    return {
      no: k + 1,
      id: p.id as string,
      codigo: p.codigo as string,
      tipo,
      productoCodigo: vista.codigo,
      producto: vista.nombre,
      unds: p.unds as number,
      brutoKg: Number(p.pesoKg),
      taraKg: Number(p.taraKg),
      kg,
      etiquetaKg,
      lote: lote ?? (origen ? `${origen.clase}${origen.numero}` : po?.lote ?? null),
      origen,
      fechaEmpaque,
      fechaVencimiento,
      diasVida,
      diasDesdeEmpaque: fechaEmpaque ? dias(fechaEmpaque, fecha) : null,
      estacion: c?.estacion ?? e?.estacion ?? ac?.estacion ?? ae?.estacion ?? null,
      arrume: (p.arrume as { numero: number | null } | null)?.numero ?? null,
      arrumeId: (p.arrumeId as string | null) ?? null,
      ref: pick?.ocNumero ?? null,
      tienda: this.nombreTienda(pick) ?? tiendaDC,
      operario: nombreVisible(p.createdBy as { fullName: string; role: string | null }),
      operarioId: p.createdById as string,
      at: (p.createdAt as Date).toISOString(),
      avisos,
    };
  }

  /** Control de arrumes: báscula frente a la suma de netos + taras + tara de la estiba. */
  private arrumes(filas: ArrumeRow[], empaques: Empaque[]) {
    return filas.map((a) => {
      const del = empaques.filter((e) => e.arrumeId === a.id);
      const neto = del.reduce((s, e) => s + e.kg, 0);
      const taras = del.reduce((s, e) => s + e.taraKg, 0);
      const bruto = Number(a.pesoBrutoKg);
      const taraEstiba = Number(a.taraEstibaKg);
      const taraCanastillas = Number(a.taraCanastillaKg);
      const esperado = neto + taras + taraEstiba;
      const pesado = bruto > 0;
      const dif = pesado ? r2(bruto - esperado) : null;
      const difPct = pesado && esperado ? r2((bruto - esperado) / esperado * 100) : null;
      const fuera = dif != null && Math.abs(dif) > tolArrume(esperado);
      return { id: a.id, numero: a.numero, empaques: del.length, unds: del.reduce((s, e) => s + e.unds, 0), netoKg: r2(neto), tarasKg: r2(taras), taraEstibaKg: taraEstiba, taraCanastillaKg: taraCanastillas, esperadoKg: r2(esperado), brutoKg: pesado ? bruto : null, difKg: dif, difPct, fuera, grave: fuera && Math.abs(dif!) > Math.max(10, esperado * 0.05), terminadoAt: a.terminadoAt?.toISOString() ?? null, creadoAt: a.createdAt.toISOString(), creadoPorId: a.createdById };
    });
  }

  /** Estado real, avisos y tiempos de una orden a partir de cabecera, empaques y arrumes. */
  private evaluar(o: { clase: 'DC' | 'OT'; estado: string; creadaAt: Date; guia: string | null; fecha: string }, empaques: Empaque[], arrumes: ReturnType<InformesProductosService['arrumes']>, hoy: string) {
    const tiempos = empaques.map((e) => Date.parse(e.at));
    const primera = tiempos.length ? new Date(Math.min(...tiempos)) : null;
    const ultima = tiempos.length ? new Date(Math.max(...tiempos)) : null;
    const minutos = primera && ultima ? Math.round((ultima.getTime() - primera.getTime()) / 60_000) : null;
    const esperaMin = primera ? Math.max(0, Math.round((primera.getTime() - o.creadaAt.getTime()) / 60_000)) : null;
    const horasAbierta = (Date.now() - o.creadaAt.getTime()) / 3_600_000;
    const cerrada = o.estado !== 'activo';
    const estadoReal: EstadoReal = o.estado === 'inactivo' ? 'inactiva' : !cerrada ? (empaques.length ? 'en_pistoleo' : 'abierta_vacia') : o.clase === 'DC' && !o.guia ? 'cerrada_sin_guia' : 'cerrada';
    const avisos: Aviso[] = [];
    if (estadoReal === 'abierta_vacia' && horasAbierta > 6) avisos.push({ texto: `Abierta sin ningún empaque hace ${horasAbierta < 48 ? `${Math.round(horasAbierta)} h` : `${Math.floor(horasAbierta / 24)} días`}.`, grave: horasAbierta > 48 });
    if (estadoReal === 'en_pistoleo' && o.fecha < hoy) avisos.push({ texto: 'Sigue abierta con empaques de un día anterior: falta cerrarla.', grave: true });
    if (estadoReal === 'cerrada_sin_guia') avisos.push({ texto: 'Cerrada sin guía de transporte.', grave: false });
    const vencidos = empaques.filter((e) => e.diasVida != null && e.diasVida < 0).length;
    const justos = empaques.filter((e) => e.diasVida != null && e.diasVida >= 0 && e.diasVida <= DIAS_JUSTOS).length;
    if (vencidos) avisos.push({ texto: `${vencidos} ${vencidos === 1 ? 'empaque vencido' : 'empaques vencidos'} al despachar.`, grave: true });
    if (justos) avisos.push({ texto: `${justos} ${justos === 1 ? 'empaque con' : 'empaques con'} ${DIAS_JUSTOS} días o menos de vida al despachar.`, grave: false });
    const otroCliente = empaques.filter((e) => e.avisos.some((a) => a.texto.includes('otro cliente')));
    if (otroCliente.length) {
      const ordenes = [...new Set(otroCliente.map((e) => `${e.origen!.clase}${e.origen!.numero}`))];
      avisos.push({ texto: `${otroCliente.length} ${otroCliente.length === 1 ? 'empaque viene' : 'empaques vienen'} de ${ordenes.join(', ')}, producidas para otro cliente.`, grave: false });
    }
    const descuadrados = arrumes.filter((a) => a.fuera);
    if (descuadrados.length) avisos.push({ texto: `${descuadrados.length} ${descuadrados.length === 1 ? 'arrume descuadrado' : 'arrumes descuadrados'}: ${descuadrados.map((a) => `N.º ${a.numero ?? '?'} ${a.difKg! > 0 ? '+' : ''}${a.difKg} kg`).join(', ')}.`, grave: descuadrados.some((a) => a.grave) });
    const sinPesar = arrumes.filter((a) => a.brutoKg == null && a.empaques > 0).length;
    if (sinPesar && arrumes.some((a) => a.brutoKg != null)) avisos.push({ texto: `${sinPesar} ${sinPesar === 1 ? 'arrume sin pesar' : 'arrumes sin pesar'} en báscula.`, grave: false });
    if (esperaMin != null && esperaMin > 240) avisos.push({ texto: `Pasaron ${Math.floor(esperaMin / 60)} h entre registrar la orden y el primer empaque.`, grave: false });
    const difNeto = empaques.filter((e) => Math.abs(e.kg - e.etiquetaKg) > 0.05).length;
    if (difNeto) avisos.push({ texto: `${difNeto} ${difNeto === 1 ? 'empaque con neto distinto' : 'empaques con neto distinto'} al de la etiqueta.`, grave: false });
    return {
      estadoReal,
      avisos,
      tiempos: { primera: primera?.toISOString() ?? null, ultima: ultima?.toISOString() ?? null, minutos, esperaMin, empaquesHora: minutos && empaques.length > 1 ? r1((empaques.length / minutos) * 60) : null },
      vencimiento: { vencidos, justos, sinFecha: empaques.filter((e) => e.fechaVencimiento == null).length, vidaMin: empaques.reduce<number | null>((m, e) => (e.diasVida == null ? m : m == null ? e.diasVida : Math.min(m, e.diasVida)), null), diasDesdeEmpaqueProm: (() => { const x = empaques.map((e) => e.diasDesdeEmpaque).filter((v): v is number => v != null); return x.length ? r1(x.reduce((s, v) => s + v, 0) / x.length) : null; })() },
    };
  }

  private async nombresDe(ids: (string | null | undefined)[]) {
    const unicos = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unicos.length) return { nombre: new Map<string, string>(), ocultos: new Set<string>() };
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: unicos } }, select: { id: true, fullName: true, role: true } });
    return { nombre: new Map(usuarios.map((u) => [u.id, nombreVisible(u)])), ocultos: idsFantasma(usuarios) };
  }

  private totales(items: { unds: number; kg: number; etiquetaKg: number }[], productos: number) {
    return {
      empaques: items.length,
      unds: items.reduce((s, i) => s + i.unds, 0),
      kg: r2(items.reduce((s, i) => s + i.kg, 0)),
      etiquetaKg: r2(items.reduce((s, i) => s + i.etiquetaKg, 0)),
      productos,
    };
  }

  /** Consolidado por producto (orden por código, como FrigoAPP) con el desglose por referencia. */
  private consolidar(items: { productoCodigo: string; producto: string; unds: number; kg: number; ref: string | null }[]) {
    const porProducto = new Map<string, { productoCodigo: string; producto: string; empaques: number; unds: number; kg: number; porRef: Map<string, { empaques: number; unds: number; kg: number }> }>();
    for (const i of items) {
      const g = porProducto.get(i.productoCodigo) ?? { productoCodigo: i.productoCodigo, producto: i.producto, empaques: 0, unds: 0, kg: 0, porRef: new Map() };
      g.empaques += 1;
      g.unds += i.unds;
      g.kg += i.kg;
      const ref = i.ref ?? '—';
      const r = g.porRef.get(ref) ?? { empaques: 0, unds: 0, kg: 0 };
      r.empaques += 1;
      r.unds += i.unds;
      r.kg += i.kg;
      g.porRef.set(ref, r);
      porProducto.set(i.productoCodigo, g);
    }
    return [...porProducto.values()]
      .sort((a, b) => a.productoCodigo.localeCompare(b.productoCodigo))
      .map((g, k) => ({
        no: k + 1,
        productoCodigo: g.productoCodigo,
        producto: g.producto,
        empaques: g.empaques,
        unds: g.unds,
        promedioKg: g.unds ? r2(g.kg / g.unds) : null,
        kg: r2(g.kg),
        porRef: [...g.porRef.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ref, r]) => ({ ref, empaques: r.empaques, unds: r.unds, kg: r2(r.kg) })),
      }));
  }

  /** Agrupación genérica de empaques (por tienda, por origen, por estación…). */
  private agrupar(items: Empaque[], clave: (e: Empaque) => string | null, etiqueta: (k: string, e: Empaque) => string) {
    const m = new Map<string, { clave: string; etiqueta: string; empaques: number; unds: number; kg: number; productos: Set<string>; vencidos: number; justos: number; vidaMin: number | null; origenId?: string | null; clase?: ClaseOrigen | null }>();
    for (const e of items) {
      const k = clave(e) ?? '—';
      const g = m.get(k) ?? { clave: k, etiqueta: etiqueta(k, e), empaques: 0, unds: 0, kg: 0, productos: new Set<string>(), vencidos: 0, justos: 0, vidaMin: null, origenId: e.origen?.id ?? null, clase: e.origen?.clase ?? null };
      g.empaques++;
      g.unds += e.unds;
      g.kg += e.kg;
      g.productos.add(e.productoCodigo);
      if (e.diasVida != null && e.diasVida < 0) g.vencidos++;
      else if (e.diasVida != null && e.diasVida <= DIAS_JUSTOS) g.justos++;
      if (e.diasVida != null) g.vidaMin = g.vidaMin == null ? e.diasVida : Math.min(g.vidaMin, e.diasVida);
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.kg - a.kg).map((g) => ({ ...g, kg: r2(g.kg), productos: g.productos.size }));
  }

  /* ───────────────────────── listar ───────────────────────── */

  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    const r = await this.cargar(ctx, desdeParam, hastaParam, cliente);
    return { ...r, filas: r.filas.map(({ _empaques, ...f }) => f) };
  }

  /** Carga las órdenes del filtro con sus empaques ya normalizados (base de listar y consolidado). */
  private async cargar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_PRODUCTOS);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const hoy = plantToday();
    const filtroCliente = cliente?.trim() || null;
    const rango = { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) };
    const [ordenes, traslados, clientes, clientesOT] = await Promise.all([
      this.prisma.canalDispatchOrder.findMany({
        where: { plantId: ctx.plantId, tipo: 'posta', deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
        orderBy: { dcNumber: 'desc' },
        select: {
          id: true, dcNumber: true, processDate: true, status: true, cerradaAt: true, createdAt: true, clienteId: true,
          cliente: { select: { concepto: true, nit: true } },
          puntoEnvio: { select: { razonSocial: true } },
          tienda: { select: { codigo: true, nombre: true } },
          guiaTransporte: { select: { id: true, numero: true, codigo: true } },
          pickings: { select: { ocNumero: true, tiendaCodigo: true, tiendaNombre: true } },
          productos: { select: selItemDC, orderBy: { createdAt: 'asc' } },
          arrumes: selArrume,
        },
      }),
      this.prisma.transferOrder.findMany({
        where: { plantId: ctx.plantId, deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
        orderBy: { otNumber: 'desc' },
        select: {
          id: true, otNumber: true, processDate: true, status: true, closedAt: true, createdAt: true, clienteId: true, proceso: true,
          cliente: { select: { concepto: true, nit: true } },
          conditioningOrders: { where: { deletedAt: null }, orderBy: { ocNumber: 'asc' }, select: { id: true, ocNumber: true } },
          items: { select: selItemBase, orderBy: { createdAt: 'asc' } },
          arrumes: selArrume,
        },
      }),
      this.prisma.cliente.findMany({ where: { ordenesDespachoCanales: { some: { plantId: ctx.plantId, tipo: 'posta', deletedAt: null } } }, select: { concepto: true } }),
      this.prisma.cliente.findMany({ where: { ordenesTraslado: { some: { plantId: ctx.plantId, deletedAt: null } } }, select: { concepto: true } }),
    ]);
    // La vista de productos (PLU y nombre del cliente) se resuelve una vez por cliente.
    const vistas = new Map<string, Awaited<ReturnType<typeof vistaProductosCliente>>>();
    const vistaDe = (clienteId: string) => vistas.get(clienteId) ?? ((p: { codigo: string; nombre: string }) => ({ codigo: p.codigo, nombre: p.nombre }));
    const productIdsPorCliente = new Map<string, Set<string>>();
    for (const o of ordenes) for (const p of o.productos) (productIdsPorCliente.get(o.clienteId) ?? productIdsPorCliente.set(o.clienteId, new Set()).get(o.clienteId)!).add(p.product.id);
    for (const o of traslados) for (const p of o.items) (productIdsPorCliente.get(o.clienteId) ?? productIdsPorCliente.set(o.clienteId, new Set()).get(o.clienteId)!).add(p.product.id);
    for (const [cid, ids] of productIdsPorCliente) vistas.set(cid, await vistaProductosCliente(this.prisma, cid, [...ids]));

    const filasDC = await Promise.all(
      ordenes.map(async (o) => {
        const fecha = d(o.processDate);
        const ver = vistaDe(o.clienteId);
        const tiendaDC = o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null;
        const empaques = o.productos.map((p, k) => this.empaque(p as unknown as ItemDC, k, fecha, o.clienteId, ver, tiendaDC, true));
        const arr = this.arrumes(o.arrumes, empaques);
        const guia = o.guiaTransporte ? (o.guiaTransporte.codigo ?? `GM${o.guiaTransporte.numero}`) : null;
        const ev = this.evaluar({ clase: 'DC', estado: o.status, creadaAt: o.createdAt, guia, fecha }, empaques, arr, hoy);
        const tiendas = [...new Set([...o.pickings.map((t) => this.nombreTienda(t)), ...empaques.map((e) => e.tienda)].filter((x): x is string => !!x))];
        const origenes = [...new Set(empaques.map((e) => (e.origen ? `${e.origen.clase}${e.origen.numero}` : null)).filter((x): x is string => !!x))];
        return {
          id: o.id,
          tipo: 'DC' as const,
          orden: `DC${o.dcNumber}`,
          numero: o.dcNumber,
          dc: o.dcNumber,
          ot: null as number | null,
          fecha,
          cliente: o.cliente.concepto,
          clienteNit: o.cliente.nit,
          destino: o.puntoEnvio?.razonSocial ?? (tiendaDC ?? (tiendas.length === 1 ? tiendas[0] : tiendas.length > 1 ? `${tiendas.length} tiendas` : null)),
          tiendas,
          referencias: [...new Set(o.pickings.map((p) => p.ocNumero).filter((x): x is string => !!x))],
          origenes,
          ocs: [] as { id: string; numero: number }[],
          estado: o.status,
          cerradaAt: o.cerradaAt?.toISOString() ?? null,
          creadaAt: o.createdAt.toISOString(),
          guia,
          guiaId: o.guiaTransporte?.id ?? null,
          empaques: empaques.length,
          unds: empaques.reduce((s, p) => s + p.unds, 0),
          kg: r2(empaques.reduce((s, p) => s + p.kg, 0)),
          productos: new Set(empaques.map((e) => e.productoCodigo)).size,
          operarios: new Set(empaques.map((e) => e.operarioId)).size,
          arrumes: arr.length,
          arrumesFuera: arr.filter((a) => a.fuera).length,
          arrumesDifKg: r2(arr.reduce((s, a) => s + (a.difKg ?? 0), 0)),
          ...ev,
          _empaques: empaques,
        };
      }),
    );
    const filasOT = await Promise.all(
      traslados.map(async (o) => {
        const fecha = d(o.processDate);
        const ver = vistaDe(o.clienteId);
        const empaques = o.items.map((p, k) => this.empaque(p as unknown as ItemOT, k, fecha, o.clienteId, ver, null, false));
        const arr = this.arrumes(o.arrumes, empaques);
        const ev = this.evaluar({ clase: 'OT', estado: o.status, creadaAt: o.createdAt, guia: null, fecha }, empaques, arr, hoy);
        const origenes = [...new Set(empaques.map((e) => (e.origen ? `${e.origen.clase}${e.origen.numero}` : null)).filter((x): x is string => !!x))];
        return {
          id: o.id,
          tipo: 'OT' as const,
          orden: `OT${o.otNumber}`,
          numero: o.otNumber,
          dc: null as number | null,
          ot: o.otNumber,
          fecha,
          cliente: o.cliente.concepto,
          clienteNit: o.cliente.nit,
          destino: `ACONDICIONAMIENTO${o.conditioningOrders.length ? ` · ${o.conditioningOrders.map((c) => `OC${c.ocNumber}`).join(', ')}` : ''}`,
          tiendas: [] as string[],
          referencias: o.conditioningOrders.map((c) => `OC${c.ocNumber}`),
          origenes,
          ocs: o.conditioningOrders.map((c) => ({ id: c.id, numero: c.ocNumber })),
          estado: o.status,
          cerradaAt: o.closedAt?.toISOString() ?? null,
          creadaAt: o.createdAt.toISOString(),
          guia: null as string | null,
          guiaId: null as string | null,
          empaques: empaques.length,
          unds: empaques.reduce((s, p) => s + p.unds, 0),
          kg: r2(empaques.reduce((s, p) => s + p.kg, 0)),
          productos: new Set(empaques.map((e) => e.productoCodigo)).size,
          operarios: new Set(empaques.map((e) => e.operarioId)).size,
          arrumes: arr.length,
          arrumesFuera: arr.filter((a) => a.fuera).length,
          arrumesDifKg: r2(arr.reduce((s, a) => s + (a.difKg ?? 0), 0)),
          ...ev,
          _empaques: empaques,
        };
      }),
    );
    const filas = [...filasDC, ...filasOT].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero - a.numero);
    const resumen = {
      ordenes: filas.length,
      dc: filasDC.length,
      ot: filasOT.length,
      empaques: filas.reduce((s, f) => s + f.empaques, 0),
      unds: filas.reduce((s, f) => s + f.unds, 0),
      kg: r2(filas.reduce((s, f) => s + f.kg, 0)),
      abiertas: filas.filter((f) => f.estadoReal === 'en_pistoleo' || f.estadoReal === 'abierta_vacia').length,
      sinGuia: filas.filter((f) => f.estadoReal === 'cerrada_sin_guia').length,
      avisos: filas.filter((f) => f.avisos.length).length,
      graves: filas.filter((f) => f.avisos.some((a) => a.grave)).length,
      vencidos: filas.reduce((s, f) => s + f.vencimiento.vencidos, 0),
      justos: filas.reduce((s, f) => s + f.vencimiento.justos, 0),
      arrumes: filas.reduce((s, f) => s + f.arrumes, 0),
      arrumesFuera: filas.reduce((s, f) => s + f.arrumesFuera, 0),
    };
    return {
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: [...new Set([...clientes, ...clientesOT].map((c) => c.concepto))].sort((a, b) => a.localeCompare(b, 'es')),
      filas,
      resumen,
      diasJustos: DIAS_JUSTOS,
    };
  }

  /* ───────────────────────── consolidado ───────────────────────── */

  /**
   * Consolidado del filtro (DC de posta y OT a proceso): agregados por cliente / producto / tienda /
   * día y saldo por OP u OC; con `conDetalle` también cada orden con su detalle empaque por empaque
   * (Excel por remisión / total).
   */
  async consolidado(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string, conDetalle = false) {
    const lista = await this.cargar(ctx, desdeParam, hastaParam, cliente);
    const todos = lista.filas.flatMap((f) => f._empaques.map((e) => ({ ...e, _orden: f })));
    const agg = (clave: (i: (typeof todos)[number]) => string) => {
      const m = new Map<string, { clave: string; ordenes: Set<string>; empaques: number; unds: number; kg: number; productos: Set<string>; vencidos: number; justos: number }>();
      for (const i of todos) {
        const k = clave(i);
        const g = m.get(k) ?? { clave: k, ordenes: new Set<string>(), empaques: 0, unds: 0, kg: 0, productos: new Set<string>(), vencidos: 0, justos: 0 };
        g.ordenes.add(i._orden.id);
        g.empaques++;
        g.unds += i.unds;
        g.kg += i.kg;
        g.productos.add(i.productoCodigo);
        if (i.diasVida != null && i.diasVida < 0) g.vencidos++;
        else if (i.diasVida != null && i.diasVida <= DIAS_JUSTOS) g.justos++;
        m.set(k, g);
      }
      return [...m.values()].sort((a, b) => b.kg - a.kg).map((g) => ({ clave: g.clave, ordenes: g.ordenes.size, empaques: g.empaques, unds: g.unds, kg: r2(g.kg), promedioKg: g.unds ? r2(g.kg / g.unds) : null, productos: g.productos.size, vencidos: g.vencidos, justos: g.justos }));
    };
    const saldoOP = await this.saldoPorOrigen([...new Set(todos.map((i) => i.origen).filter((o): o is NonNullable<typeof o> => !!o && o.clase !== 'RC').map((o) => `${o.clase}:${o.id}`))]);
    const ordenes: Awaited<ReturnType<InformesProductosService['detalle']>>[] = [];
    if (conDetalle) {
      // De a 5 en paralelo: cada detalle es una consulta grande.
      for (let k = 0; k < lista.filas.length; k += 5) ordenes.push(...(await Promise.all(lista.filas.slice(k, k + 5).map((f) => this.detalle(ctx, f.id)))));
    }
    return {
      desde: lista.desde,
      hasta: lista.hasta,
      cliente: lista.cliente,
      ordenes,
      porCliente: agg((i) => i._orden.cliente),
      porProducto: agg((i) => `${i.productoCodigo} - ${i.producto}`),
      porTienda: agg((i) => i.tienda ?? (i._orden.tipo === 'OT' ? 'Acondicionamiento' : 'Sin tienda')),
      porDia: agg((i) => i._orden.fecha).sort((a, b) => a.clave.localeCompare(b.clave)),
      saldoOP,
    };
  }
  /** Producido vs despachado/trasladado por OP (desposte) u OC (acondicionamiento): lo que queda en inventario. */
  private async saldoPorOrigen(claves: string[]) {
    const ops = claves.filter((c) => c.startsWith('OP:')).map((c) => c.slice(3));
    const ocs = claves.filter((c) => c.startsWith('OC:')).map((c) => c.slice(3));
    const filas: { clase: ClaseOrigen; id: string; numero: number; cliente: string; fecha: string; producidoKg: number; producidoEmp: number; despachadoKg: number; despachadoEmp: number; trasladadoKg: number; trasladadoEmp: number }[] = [];
    if (ops.length) {
      const r = await this.prisma.$queryRaw<{ id: string; numero: number; cliente: string; fecha: Date; prod_kg: number; prod_emp: number; desp_kg: number; desp_emp: number; tras_kg: number; tras_emp: number }[]>`
        select op.id, op.op_number numero, cl.concepto cliente, op.process_date fecha,
          coalesce((select sum(c.neto_kg) from rotulado_canastilla c where c.production_order_id = op.id and c.cerrada_at is not null), 0)::float prod_kg,
          (select count(*) from rotulado_canastilla c where c.production_order_id = op.id and c.cerrada_at is not null)::int prod_emp,
          coalesce((select sum(i.neto_kg) from dispatch_product_item i join rotulado_canastilla c on c.id = i.canastilla_id join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where c.production_order_id = op.id), 0)::float desp_kg,
          (select count(*) from dispatch_product_item i join rotulado_canastilla c on c.id = i.canastilla_id join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where c.production_order_id = op.id)::int desp_emp,
          coalesce((select sum(i.neto_kg) from transfer_order_item i join rotulado_canastilla c on c.id = i.canastilla_id join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where c.production_order_id = op.id), 0)::float tras_kg,
          (select count(*) from transfer_order_item i join rotulado_canastilla c on c.id = i.canastilla_id join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where c.production_order_id = op.id)::int tras_emp
        from production_order op join cliente cl on cl.id = op.cliente_id where op.id = any(${ops}::uuid[])`;
      for (const x of r) filas.push({ clase: 'OP', id: x.id, numero: x.numero, cliente: x.cliente, fecha: d(x.fecha), producidoKg: r2(x.prod_kg), producidoEmp: x.prod_emp, despachadoKg: r2(x.desp_kg), despachadoEmp: x.desp_emp, trasladadoKg: r2(x.tras_kg), trasladadoEmp: x.tras_emp });
    }
    if (ocs.length) {
      const r = await this.prisma.$queryRaw<{ id: string; numero: number; cliente: string; fecha: Date; prod_kg: number; prod_emp: number; desp_kg: number; desp_emp: number; tras_kg: number; tras_emp: number }[]>`
        select oc.id, oc.oc_number numero, cl.concepto cliente, oc.process_date fecha,
          coalesce((select sum(c.neto_kg) from acondicionamiento_canastilla c where c.conditioning_order_id = oc.id and c.cerrada_at is not null), 0)::float prod_kg,
          (select count(*) from acondicionamiento_canastilla c where c.conditioning_order_id = oc.id and c.cerrada_at is not null)::int prod_emp,
          coalesce((select sum(i.neto_kg) from dispatch_product_item i join acondicionamiento_canastilla c on c.id = i.acond_canastilla_id join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where c.conditioning_order_id = oc.id), 0)::float desp_kg,
          (select count(*) from dispatch_product_item i join acondicionamiento_canastilla c on c.id = i.acond_canastilla_id join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where c.conditioning_order_id = oc.id)::int desp_emp,
          coalesce((select sum(i.neto_kg) from transfer_order_item i join acondicionamiento_canastilla c on c.id = i.acond_canastilla_id join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where c.conditioning_order_id = oc.id), 0)::float tras_kg,
          (select count(*) from transfer_order_item i join acondicionamiento_canastilla c on c.id = i.acond_canastilla_id join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where c.conditioning_order_id = oc.id)::int tras_emp
        from conditioning_order oc join cliente cl on cl.id = oc.cliente_id where oc.id = any(${ocs}::uuid[])`;
      for (const x of r) filas.push({ clase: 'OC', id: x.id, numero: x.numero, cliente: x.cliente, fecha: d(x.fecha), producidoKg: r2(x.prod_kg), producidoEmp: x.prod_emp, despachadoKg: r2(x.desp_kg), despachadoEmp: x.desp_emp, trasladadoKg: r2(x.tras_kg), trasladadoEmp: x.tras_emp });
    }
    return filas
      .map((f) => ({ ...f, saldoKg: r2(f.producidoKg - f.despachadoKg - f.trasladadoKg), saldoEmp: f.producidoEmp - f.despachadoEmp - f.trasladadoEmp, despachadoPct: f.producidoKg ? r1(((f.despachadoKg + f.trasladadoKg) / f.producidoKg) * 100) : null }))
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero - a.numero);
  }

  /* ───────────────────────── detalle ───────────────────────── */

  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_PRODUCTOS);
    const hoy = plantToday();
    const o = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null, tipo: 'posta' },
      select: {
        id: true, dcNumber: true, registrationDate: true, processDate: true, status: true, cerradaAt: true, createdAt: true, createdById: true,
        clienteId: true,
        cliente: { select: { concepto: true, nit: true, direccion: true, ciudad: true, telefono: true, celular: true } },
        puntoEnvio: { select: { razonSocial: true, nit: true, direccion: true, municipio: true, departamento: true, telefono: true } },
        tienda: { select: { codigo: true, nombre: true } },
        guiaTransporte: { select: { id: true, numero: true, codigo: true, fecha: true, placa: true, tipoVehiculo: true, conductor: true, cedula: true, createdAt: true, createdById: true } },
        createdBy: { select: { fullName: true, role: true } },
        pickings: { select: { id: true, ocNumero: true, tiendaCodigo: true, tiendaNombre: true, remisionNumero: true, status: true } },
        productos: { orderBy: { createdAt: 'asc' }, select: selItemDC },
        arrumes: selArrume,
      },
    });
    if (!o) return this.detalleOT(ctx, id);
    const fecha = d(o.processDate);
    const tiendaDC = o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null;
    const ver = await vistaProductosCliente(this.prisma, o.clienteId, o.productos.map((p) => p.product.id));
    const items = o.productos.map((p, k) => this.empaque(p as unknown as ItemDC, k, fecha, o.clienteId, ver, tiendaDC, true));
    const arrumes = this.arrumes(o.arrumes, items);
    const guia = o.guiaTransporte ? (o.guiaTransporte.codigo ?? `GM${o.guiaTransporte.numero}`) : null;
    const extras = await this.extras({ clase: 'DC', numero: `DC${o.dcNumber}`, estado: o.status, fecha, creadaAt: o.createdAt, createdById: o.createdById, cerradaAt: o.cerradaAt, cerradaById: null, guia, guiaAt: o.guiaTransporte?.createdAt ?? null, guiaPor: o.guiaTransporte?.createdById ?? null }, items, arrumes, hoy);
    const productos = this.consolidar(items);
    const c = o.cliente;
    const p = o.puntoEnvio;
    const tiendas = [...new Set(items.map((i) => i.tienda).filter((x): x is string => !!x))];
    return {
      id: o.id,
      tipo: 'DC' as const,
      orden: `DC${o.dcNumber}`,
      dc: o.dcNumber as number | null,
      ot: null as number | null,
      ocs: [] as { id: string; numero: number }[],
      fechaRegistro: d(o.registrationDate),
      fecha,
      estado: o.status,
      cerrada: o.status === 'facturado',
      cerradaAt: o.cerradaAt?.toISOString() ?? null,
      creadaPor: nombreVisible(o.createdBy),
      creadaAt: o.createdAt.toISOString(),
      cliente: { nombre: c.concepto, nit: c.nit },
      destino: p
        ? { nombre: p.razonSocial, nit: p.nit, direccion: p.direccion, ciudad: [p.municipio, p.departamento].filter(Boolean).join(' - ') || null, telefono: p.telefono, puntoEnvio: true }
        : { nombre: tiendaDC ?? (tiendas.length === 1 ? tiendas[0] : c.concepto), nit: c.nit, direccion: c.direccion, ciudad: c.ciudad, telefono: c.telefono ?? c.celular, puntoEnvio: false },
      guia: o.guiaTransporte
        ? { id: o.guiaTransporte.id, numero: o.guiaTransporte.numero, codigo: guia!, fecha: o.guiaTransporte.fecha ? d(o.guiaTransporte.fecha) : null, placa: o.guiaTransporte.placa, tipoVehiculo: o.guiaTransporte.tipoVehiculo, conductor: o.guiaTransporte.conductor, cedula: o.guiaTransporte.cedula }
        : null,
      remisiones: o.pickings.map((k) => ({ id: k.id, numero: k.remisionNumero, tienda: this.nombreTienda(k), estado: k.status })),
      referencias: [...new Set(items.map((i) => i.ref).filter((x): x is string => !!x))].sort(),
      tiendas,
      items,
      productos,
      totales: this.totales(items, productos.length),
      arrumes,
      ...extras,
    };
  }

  /**
   * Orden de traslado (OT): despacho de materia prima a proceso (acondicionamiento). Misma forma
   * que el detalle de una DC para compartir la pantalla y los reportes; la referencia es su OC.
   */
  private async detalleOT(ctx: AuthContext, id: string) {
    const hoy = plantToday();
    const o = await this.prisma.transferOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, otNumber: true, registrationDate: true, processDate: true, status: true, closedAt: true, closedById: true, createdAt: true, createdById: true, proceso: true,
        clienteId: true,
        cliente: { select: { concepto: true, nit: true, direccion: true, ciudad: true, telefono: true, celular: true } },
        createdBy: { select: { fullName: true, role: true } },
        conditioningOrders: { where: { deletedAt: null }, orderBy: { ocNumber: 'asc' }, select: { id: true, ocNumber: true } },
        items: { orderBy: { createdAt: 'asc' }, select: selItemBase },
        arrumes: selArrume,
      },
    });
    if (!o) throw new NotFoundException('La orden de despacho no existe.');
    const fecha = d(o.processDate);
    const ver = await vistaProductosCliente(this.prisma, o.clienteId, o.items.map((p) => p.product.id));
    const ocs = o.conditioningOrders.map((c) => ({ id: c.id, numero: c.ocNumber }));
    const ref = ocs.length ? ocs.map((c) => `OC${c.numero}`).join(', ') : null;
    const items = o.items.map((p, k) => ({ ...this.empaque(p as unknown as ItemOT, k, fecha, o.clienteId, ver, null, false), ref }));
    const arrumes = this.arrumes(o.arrumes, items);
    const extras = await this.extras({ clase: 'OT', numero: `OT${o.otNumber}`, estado: o.status, fecha, creadaAt: o.createdAt, createdById: o.createdById, cerradaAt: o.closedAt, cerradaById: o.closedById, guia: null, guiaAt: null, guiaPor: null }, items, arrumes, hoy);
    const productos = this.consolidar(items);
    const c = o.cliente;
    return {
      id: o.id,
      tipo: 'OT' as const,
      orden: `OT${o.otNumber}`,
      dc: null as number | null,
      ot: o.otNumber as number | null,
      ocs,
      proceso: o.proceso,
      fechaRegistro: d(o.registrationDate),
      fecha,
      estado: o.status,
      cerrada: o.status === 'facturado',
      cerradaAt: o.closedAt?.toISOString() ?? null,
      creadaPor: nombreVisible(o.createdBy),
      creadaAt: o.createdAt.toISOString(),
      cliente: { nombre: c.concepto, nit: c.nit },
      destino: { nombre: `ACONDICIONAMIENTO${ref ? ` · ${ref}` : ''}`, nit: c.nit, direccion: null as string | null, ciudad: null as string | null, telefono: null as string | null, puntoEnvio: false },
      guia: null,
      remisiones: [] as { id: string; numero: number | null; tienda: string | null; estado: string }[],
      referencias: ref ? [ref] : [],
      tiendas: [] as string[],
      items,
      productos,
      totales: this.totales(items, productos.length),
      arrumes,
      ...extras,
    };
  }

  /** Estado real, avisos, tiempos, vencimiento, resúmenes (tienda / origen / estación), personal y bitácora. */
  private async extras(cab: { clase: 'DC' | 'OT'; numero: string; estado: string; fecha: string; creadaAt: Date; createdById: string; cerradaAt: Date | null; cerradaById: string | null; guia: string | null; guiaAt: Date | null; guiaPor: string | null }, items: Empaque[], arrumes: ReturnType<InformesProductosService['arrumes']>, hoy: string) {
    const ev = this.evaluar({ clase: cab.clase, estado: cab.estado, creadaAt: cab.creadaAt, guia: cab.guia, fecha: cab.fecha }, items, arrumes, hoy);
    const { nombre, ocultos } = await this.nombresDe([cab.createdById, cab.cerradaById, cab.guiaPor, ...arrumes.map((a) => a.creadoPorId), ...items.map((i) => i.operarioId)]);
    const n = (id: string | null | undefined) => (id ? (nombre.get(id) ?? '—') : '—');
    // Personal.
    const porOperario = new Map<string, { id: string; nombre: string; empaques: number; unds: number; kg: number; primera: string; ultima: string }>();
    for (const i of items) {
      if (ocultos.has(i.operarioId)) continue;
      const g = porOperario.get(i.operarioId) ?? { id: i.operarioId, nombre: n(i.operarioId), empaques: 0, unds: 0, kg: 0, primera: i.at, ultima: i.at };
      g.empaques++;
      g.unds += i.unds;
      g.kg += i.kg;
      if (i.at < g.primera) g.primera = i.at;
      if (i.at > g.ultima) g.ultima = i.at;
      porOperario.set(i.operarioId, g);
    }
    // Bitácora.
    const bitacora: { fecha: string; usuario: string; accion: string; detalle: string }[] = [];
    const anotar = (fecha: Date | string | null | undefined, userId: string | null, accion: string, detalle: string) => {
      if (!fecha || (userId && ocultos.has(userId))) return;
      bitacora.push({ fecha: typeof fecha === 'string' ? fecha : fecha.toISOString(), usuario: n(userId), accion, detalle });
    };
    const porHora = [...items].sort((x, y) => x.at.localeCompare(y.at));
    anotar(cab.creadaAt, cab.createdById, 'creada', `${cab.numero} registrada, proceso ${cab.fecha}`);
    if (porHora.length) anotar(porHora[0].at, porHora[0].operarioId, 'pistoleo', `Primer empaque leído${ev.tiempos.minutos != null && items.length > 1 ? ` · ${items.length} empaques en ${ev.tiempos.minutos} min (${ev.tiempos.empaquesHora} empaques/h)` : ''}`);
    if (porHora.length > 1) anotar(porHora[porHora.length - 1].at, porHora[porHora.length - 1].operarioId, 'pistoleo', 'Último empaque leído');
    for (const a of arrumes) anotar(a.terminadoAt ?? a.creadoAt, a.creadoPorId, 'arrume', `Arrume N.º ${a.numero ?? '?'} terminado · ${a.empaques} empaques · ${a.netoKg} kg neto${a.brutoKg != null ? ` · báscula ${a.brutoKg} kg (${a.difKg! > 0 ? '+' : ''}${a.difKg} kg)` : ' · sin pesar'}`);
    if (cab.guiaAt) anotar(cab.guiaAt, cab.guiaPor, 'guia', `Guía de transporte ${cab.guia} asignada`);
    if (cab.cerradaAt) anotar(cab.cerradaAt, cab.cerradaById, 'cerrada', `${cab.numero} cerrada`);
    bitacora.sort((a, b) => b.fecha.localeCompare(a.fecha));
    const avisos = [...ev.avisos];
    return {
      ...ev,
      avisos,
      diasJustos: DIAS_JUSTOS,
      porTienda: this.agrupar(items, (e) => e.tienda, (k) => k),
      porOrigen: this.agrupar(items, (e) => (e.origen ? `${e.origen.clase}${e.origen.numero}` : null), (k) => k),
      porEstacion: this.agrupar(items, (e) => e.estacion, (k) => k),
      personal: [...porOperario.values()].map((p) => ({ ...p, kg: r2(p.kg) })).sort((a, b) => b.empaques - a.empaques),
      bitacora,
    };
  }

  /* ───────────────────────── inicio ───────────────────────── */

  /** Resumen para el inicio (sin permiso de módulo): DC de posta vacías, cerradas sin guía (7 días), arrumes descuadrados y empaques vencidos despachados hoy. */
  async resumenProductos(plantId: string) {
    const hoy = plantToday();
    const hace7 = new Date(Date.parse(hoy) - 7 * 86_400_000).toISOString().slice(0, 10);
    const [vacias, sinGuia, arrumesHoy, vencidosHoy] = await Promise.all([
      this.prisma.$queryRaw<{ dc: number; cliente: string; horas: number }[]>`
        select dc.dc_number dc, cl.concepto cliente, floor(extract(epoch from now() - dc.created_at) / 3600)::int horas
        from canal_dispatch_order dc join cliente cl on cl.id = dc.cliente_id
        where dc.plant_id = ${plantId}::uuid and dc.tipo = 'posta' and dc.deleted_at is null and dc.status = 'activo'
          and not exists (select 1 from dispatch_product_item i where i.canal_dispatch_order_id = dc.id)
          and dc.created_at < now() - interval '6 hours'
        order by dc.created_at`,
      this.prisma.$queryRaw<{ dc: number; cliente: string; fecha: Date }[]>`
        select dc.dc_number dc, cl.concepto cliente, dc.process_date fecha
        from canal_dispatch_order dc join cliente cl on cl.id = dc.cliente_id
        where dc.plant_id = ${plantId}::uuid and dc.tipo = 'posta' and dc.deleted_at is null and dc.status = 'facturado' and dc.guia_transporte_id is null
          and dc.process_date >= ${plantDateOnly(hace7)} and exists (select 1 from dispatch_product_item i where i.canal_dispatch_order_id = dc.id)
        order by dc.process_date desc, dc.dc_number desc`,
      this.prisma.$queryRaw<{ dc: number; cliente: string; numero: number | null; bruto: number; esperado: number }[]>`
        select dc.dc_number dc, cl.concepto cliente, a.numero, a.peso_bruto_kg::float bruto, (a.tara_estiba_kg + coalesce(sum(i.neto_kg + i.tara_kg), 0))::float esperado
        from arrume a join canal_dispatch_order dc on dc.id = a.canal_dispatch_order_id and dc.deleted_at is null join cliente cl on cl.id = dc.cliente_id
          left join dispatch_product_item i on i.arrume_id = a.id
        where a.plant_id = ${plantId}::uuid and a.peso_bruto_kg > 0 and dc.process_date = ${plantDateOnly(hoy)}
        group by dc.dc_number, cl.concepto, a.numero, a.peso_bruto_kg, a.tara_estiba_kg`,
      this.prisma.$queryRaw<{ dc: number; cliente: string; n: number }[]>`
        select dc.dc_number dc, cl.concepto cliente, count(*)::int n
        from dispatch_product_item i join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null join cliente cl on cl.id = dc.cliente_id
          left join lateral (select min(e.fecha_vencimiento) fv from rotulado_etiqueta e where e.canastilla_id = i.canastilla_id and e.deleted_at is null) re on true
          left join lateral (select min(e.fecha_vencimiento) fv from acondicionamiento_etiqueta e where e.canastilla_id = i.acond_canastilla_id and e.deleted_at is null) ae on true
          left join rotulado_etiqueta e1 on e1.id = i.etiqueta_id
          left join acondicionamiento_etiqueta e2 on e2.id = i.acond_etiqueta_id
        where dc.plant_id = ${plantId}::uuid and dc.process_date = ${plantDateOnly(hoy)}
          and coalesce(re.fv, ae.fv, e1.fecha_vencimiento, e2.fecha_vencimiento) < dc.process_date
        group by dc.dc_number, cl.concepto`,
    ]);
    return {
      vacias,
      sinGuia: sinGuia.map((x) => ({ dc: x.dc, cliente: x.cliente, fecha: d(x.fecha) })),
      arrumes: arrumesHoy.filter((a) => Math.abs(a.bruto - a.esperado) > tolArrume(a.esperado)).map((a) => ({ dc: a.dc, cliente: a.cliente, numero: a.numero, difKg: r2(a.bruto - a.esperado) })),
      vencidos: vencidosHoy,
    };
  }
}
