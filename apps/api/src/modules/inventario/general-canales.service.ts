import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, Prisma, type CanalPiezaTipo } from '@prisma/client';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { precintoDe } from '../informes/trazabilidad.service';
import { curvaMerma, diasFrioDe, esperadaDe, TRAMOS_FRIO, type Curva } from '../despacho/curva-merma';
import { dia, diasEntre, masAntigua, r2 } from './existencias';

export const MODULO_GENERAL_CANALES = '/inventario/general-canales';

/*
 * 08B Inventario → 01.8.1 General canales 2.0: las canales (propias del beneficio y recibidas de
 * terceros) que están en las cavas/bodegas, por cliente o por bodega → tipo de pieza → orden
 * (OB/RC) → pieza (precinto). Misma regla que la estación (PLANTA `canales-bodega.service`):
 * la canal propia está en la bodega de su nombre y su dueño es el cliente de su último traslado
 * o, si no, el de su orden de beneficio; la canal recibida está en `bodegaId` (si la trasladaron)
 * o en la bodega de su recibo cerrado. Ninguna cuenta si ya salió a proceso o a despacho.
 *
 * 2.0 suma: resumen que filtra (tipo, origen, antigüedad, cava, especie, observaciones, destino),
 * peso frío estimado con la curva de merma de la planta, rotación (entradas / salidas a proceso y
 * despacho, cobertura, FIFO roto), orden FIFO, medias canales huérfanas, incidencias (piezas
 * pesadas sin cava), kardex, inventario a una fecha, comparación, traslado TBB y cambio de cava.
 */

export type ModoCanales = 'cliente' | 'bodega';
export const MODOS: ModoCanales[] = ['cliente', 'bodega'];
/** Cavas de la planta (mismas que la estación de Canal caliente). */
export const CAVAS = ['CAVA 1', 'CAVA 2', 'CAVA 3', 'CAVA 4', 'CAVA 5', 'SALA DE OREO', 'CAVA DESPACHO'];
/** Antigüedad por días desde el sacrificio: fresca ≤ 3, revisar 4–7, antigua > 7. */
export const DIAS_FRESCA = 3;
export const DIAS_ANTIGUA = 7;
/** Piezas pesadas y sin cava: se avisan si llevan más de estas horas sin ubicar. */
const HORAS_SIN_CAVA = 6;

/** Código y nombre de producto de FrigoAPP para cada tipo de pieza. */
const PRODUCTO_PIEZA: Record<CanalPiezaTipo, { codigo: string; nombre: string }> = {
  canal: { codigo: '10001', nombre: 'CANAL COMPLETA DE RES' },
  cizq: { codigo: '10002', nombre: 'MEDIA CANAL CON COLA DE RES' },
  cder: { codigo: '10003', nombre: 'MEDIA CANAL SR DE RES' },
};

export class PiezaTrasladoDto {
  @IsUUID()
  id!: string;

  @IsIn(['canal', 'recibida'])
  tipo!: 'canal' | 'recibida';
}

export class TrasladoCanalesDto {
  @IsUUID('4', { message: 'Bodega de origen no válida.' })
  origenBodegaId!: string;

  @IsUUID('4', { message: 'Selecciona la bodega destino.' })
  destinoBodegaId!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos una pieza.' })
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => PiezaTrasladoDto)
  piezas!: PiezaTrasladoDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observaciones?: string;
}

export class CambioCavaDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos una pieza.' })
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => PiezaTrasladoDto)
  piezas!: PiezaTrasladoDto[];

  @IsIn(CAVAS, { message: 'Selecciona la cava destino.' })
  cava!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe el motivo del cambio de cava (mínimo 3 letras).' })
  @MaxLength(300)
  motivo!: string;
}

interface Canal {
  id: string;
  tipo: 'canal' | 'recibida';
  codigo: string;
  cliente: { id: string; nit: string | null; concepto: string };
  bodega: { id: string; code: number; nombre: string };
  producto: { codigo: string; nombre: string };
  orden: string;
  ordenCliente: string;
  cava: string | null;
  turno: number | null;
  especie: string | null;
  fechaSacrificio: Date | null;
  kg: number;
  /* 2.0 */
  pieza: CanalPiezaTipo | null;
  eventoId: string | null;
  /** Cuándo entró a existencia: pesaje en Canal caliente o cierre del recibo. */
  entradaAt: Date | null;
  destino: string | null;
  observaciones: string | null;
  obId: string | null;
}

type Aviso = { texto: string; grave: boolean };
type Tramo = 'fresca' | 'revisar' | 'antigua' | 'sinFecha';
type Cuenta = { piezas: number; kg: number };

const nombreBodega = (b: { code: number; nombre: string }) => `${b.code} - ${b.nombre}`;
/** Canales equivalentes: canal completa 1, media canal 0.5 (las dos medias del animal son una pieza). */
const equivalente = (f: Canal) => (f.pieza === 'canal' ? 1 : f.pieza ? 0.5 : /MEDIA/i.test(f.producto.nombre) ? 0.5 : 1);
/** Piezas de inventario: cada media canal cuenta 0.5 (5 medias = 2.5 piezas). */
const piezasDe = (xs: Canal[]) => r2(xs.reduce((s, f) => s + equivalente(f), 0));
const cuenta = (xs: Canal[]): Cuenta => ({ piezas: piezasDe(xs), kg: r2(xs.reduce((s, f) => s + f.kg, 0)) });
/** Medias canales físicas del conjunto (en `piezas` cada par suma 1). */
const mediasDe = (xs: Canal[]) => xs.filter((f) => equivalente(f) === 0.5).length;
/** Nombre del tipo: las recibidas (RC) pueden mezclar canal completa y medias con cola / SR. */
const nombreDe = (xs: Canal[]) => [...new Set(xs.map((f) => f.producto.nombre))].sort().join(' + ');
/** Misma regla en SQL: `p` = canal_pieza, `r` = canal_receipt_item. */
const SQL_UNIDAD_PROPIA = Prisma.sql`(case p.pieza when 'canal' then 1 else 0.5 end)::float`;
const SQL_UNIDAD_RECIBIDA = Prisma.sql`(case when r.producto_externo ilike '%MEDIA%' then 0.5 else 1 end)::float`;
const diasDe = (f: Canal, hoy: string) => (f.fechaSacrificio ? diasEntre(dia(f.fechaSacrificio)!, hoy) : null);
export const tramoDe = (dias: number | null): Tramo => (dias == null ? 'sinFecha' : dias <= DIAS_FRESCA ? 'fresca' : dias <= DIAS_ANTIGUA ? 'revisar' : 'antigua');
/** Kg en frío estimados: peso caliente menos la merma esperada para los días que lleva en cava. */
const kgFrioDe = (f: Canal, curva: Curva, hoy: string) => (f.fechaSacrificio ? f.kg * (1 - esperadaDe(curva, diasFrioDe(dia(f.fechaSacrificio)!, hoy)) / 100) : f.kg * (1 - curva[curva.length - 1].esperada / 100));
/** Destino/expendio marcado en Canal caliente que no corresponde al dueño actual ("comprometida para otro expendio"). */
const comprometida = (f: Canal) => !!f.destino && !f.cliente.concepto.toUpperCase().includes(f.destino.trim().toUpperCase());
const curvaPorDefecto = (): Curva => TRAMOS_FRIO.map((t) => ({ clave: t.clave, etiqueta: t.etiqueta, min: t.min, max: t.max, esperada: t.porDefecto, piezas: 0 }));
const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const orden = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

/** Resumen de un conjunto de piezas (cualquier nivel). */
function resumir(filas: Canal[], hoy: string, curva: Curva) {
  const dias = filas.map((f) => diasDe(f, hoy));
  const porTramo = (t: Tramo) => cuenta(filas.filter((_, k) => tramoDe(dias[k]) === t));
  const agrupar = <K extends string>(clave: (f: Canal) => K | null) => {
    const m = new Map<K, Canal[]>();
    filas.forEach((f) => {
      const k = clave(f);
      if (k == null) return;
      (m.get(k) ?? m.set(k, []).get(k)!).push(f);
    });
    return [...m.entries()].map(([k, xs]) => ({ clave: k, ...cuenta(xs) })).sort((a, b) => b.kg - a.kg);
  };
  const conFecha = filas.filter((_, k) => dias[k] != null);
  const kgConFecha = conFecha.reduce((s, f) => s + f.kg, 0);
  return {
    piezas: piezasDe(filas),
    kg: r2(filas.reduce((s, f) => s + f.kg, 0)),
    kgFrio: r2(filas.reduce((s, f) => s + kgFrioDe(f, curva, hoy), 0)),
    canalesEq: piezasDe(filas),
    bodegas: new Set(filas.map((f) => f.bodega.id)).size,
    tipos: agrupar((f) => f.producto.codigo).map((t) => ({ codigo: t.clave, producto: filas.find((f) => f.producto.codigo === t.clave)!.producto.nombre, piezas: t.piezas, kg: t.kg })),
    origen: { canal: cuenta(filas.filter((f) => f.tipo === 'canal')), recibida: cuenta(filas.filter((f) => f.tipo === 'recibida')) },
    antiguedad: { fresca: porTramo('fresca'), revisar: porTramo('revisar'), antigua: porTramo('antigua'), sinFecha: porTramo('sinFecha') },
    edadProm: kgConFecha ? Math.round((conFecha.reduce((s, f) => s + f.kg * (diasDe(f, hoy) ?? 0), 0) / kgConFecha) * 10) / 10 : null,
    edadMax: conFecha.length ? Math.max(...conFecha.map((f) => diasDe(f, hoy) ?? 0)) : null,
    sacrificioMasAntiguo: filas.reduce<string | null>((a, f) => masAntigua(a, dia(f.fechaSacrificio)), null),
    cavas: agrupar((f) => f.cava).map((c) => ({ cava: c.clave, piezas: c.piezas, kg: c.kg })),
    especies: agrupar((f) => f.especie).map((e) => ({ especie: e.clave, piezas: e.piezas, kg: e.kg })),
    conObservaciones: cuenta(filas.filter((f) => f.observaciones)),
    destinos: agrupar((f) => (f.destino ? f.destino.trim().toUpperCase() : null)).map((d) => ({ destino: d.clave, piezas: d.piezas, kg: d.kg })),
    comprometidas: cuenta(filas.filter(comprometida)),
    porBodega: agrupar((f) => f.bodega.id).map((b) => {
      const x = filas.find((f) => f.bodega.id === b.clave)!.bodega;
      return { bodegaId: x.id, bodega: x.nombre, code: x.code, piezas: b.piezas, kg: b.kg };
    }),
    diasFresca: DIAS_FRESCA,
    diasAntigua: DIAS_ANTIGUA,
  };
}
export type ResumenCanales = ReturnType<typeof resumir>;

type FilaKardex = { fecha: Date; clase: 'entrada' | 'recibo' | 'proceso' | 'despacho' | 'tbb' | 'cava'; codigo: string; producto: string; unidades: number; kg: number; referencia: string | null; ref_id: string | null; detalle: string | null };

@Injectable()
export class GeneralCanalesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Canales en inventario; `ambiguas` = canales propias cuya bodega no se pudo resolver (nombre repetido entre clientes). */
  private async existencias(ctx: AuthContext, filtro: { clienteId?: string; bodegaId?: string } = {}, db: Prisma.TransactionClient | PrismaService = this.prisma, ids?: string[]) {
    const todas = await db.bodega.findMany({ select: { id: true, code: true, nombre: true, clienteId: true, cliente: { select: { id: true, nit: true, concepto: true } } } });
    const bodegas = todas.filter((b) => (!filtro.clienteId || b.clienteId === filtro.clienteId) && (!filtro.bodegaId || b.id === filtro.bodegaId));
    if (!bodegas.length) return { filas: [] as Canal[], ambiguas: 0, bodegas };
    const conceptos = [...new Set(bodegas.map((b) => b.cliente.concepto))];
    const idsBodegas = bodegas.map((b) => b.id);
    const [piezas, recibidas] = await Promise.all([
      db.canalPieza.findMany({
        where: {
          ...(ids ? { id: { in: ids } } : {}),
          bodega: { in: [...new Set(bodegas.map((b) => b.nombre))] },
          cava: { not: null },
          despacho: { is: null },
          despachoCanal: { is: null },
          evento: { ordenBeneficio: { plantId: ctx.plantId, deletedAt: null } },
          OR: [{ cliente: { in: conceptos } }, { cliente: null, evento: { ordenBeneficio: { cliente: { in: conceptos } } } }],
        },
        select: {
          id: true, pieza: true, pesoKg: true, turno: true, bodega: true, cliente: true, cava: true, destino: true, observaciones: true, weighedAt: true, eventoId: true,
          evento: { select: { sequence: true, canalTipo: true, canalAnimalTipo: true, expendio: true, ordenBeneficio: { select: { id: true, reference: true, date: true, cliente: true } } } },
        },
      }),
      db.canalReceiptItem.findMany({
        where: {
          plantId: ctx.plantId,
          ...(ids ? { id: { in: ids } } : {}),
          dispatchOrderId: null,
          canalDispatchOrderId: null,
          receiptOrder: { plantId: ctx.plantId, deletedAt: null, status: DispatchOrderStatus.facturado, bodegaId: { not: null } },
          OR: [{ bodegaId: { in: idsBodegas } }, { bodegaId: null, receiptOrder: { bodegaId: { in: idsBodegas } } }],
        },
        select: { id: true, codigo: true, pesoKg: true, cava: true, bodegaId: true, barcodeExterno: true, productoExterno: true, fechaBeneficio: true, createdAt: true, receiptOrder: { select: { receiptNumber: true, processDate: true, bodegaId: true, cerradaAt: true, cliente: { select: { concepto: true } } } } },
      }),
    ]);
    const filas: Canal[] = [];
    let ambiguas = 0;
    for (const p of piezas) {
      const o = p.evento.ordenBeneficio;
      const dueno = p.cliente ?? o.cliente;
      const candidatas = todas.filter((b) => b.nombre === p.bodega && b.cliente.concepto === dueno);
      if (candidatas.length !== 1) {
        ambiguas += 1;
        continue;
      }
      const b = candidatas[0];
      if (!bodegas.some((x) => x.id === b.id)) continue;
      const turno = p.turno ?? p.evento.sequence;
      filas.push({
        id: p.id, tipo: 'canal', codigo: precintoDe(o.reference, turno, p.evento.canalTipo, p.pieza), cliente: b.cliente, bodega: b, producto: PRODUCTO_PIEZA[p.pieza], orden: `OB${o.reference}`, ordenCliente: o.cliente, cava: p.cava, turno, especie: p.evento.canalAnimalTipo?.toUpperCase() ?? null, fechaSacrificio: o.date, kg: Number(p.pesoKg),
        pieza: p.pieza, eventoId: p.eventoId, entradaAt: p.weighedAt ?? null, destino: (p.destino ?? p.evento.expendio)?.trim() || null, observaciones: p.observaciones?.trim() || null, obId: o.id,
      });
    }
    for (const r of recibidas) {
      const b = bodegas.find((x) => x.id === (r.bodegaId ?? r.receiptOrder.bodegaId));
      if (!b) continue;
      filas.push({
        id: r.id, tipo: 'recibida', codigo: r.barcodeExterno ?? `RC${r.receiptOrder.receiptNumber}-${String(r.codigo).padStart(2, '0')}`, cliente: b.cliente, bodega: b, producto: { codigo: 'RC', nombre: r.productoExterno?.toUpperCase() ?? 'CANAL RECIBIDA' }, orden: `RC${r.receiptOrder.receiptNumber}`, ordenCliente: r.receiptOrder.cliente.concepto, cava: r.cava == null ? null : `CAVA ${r.cava}`, turno: null, especie: null, fechaSacrificio: r.fechaBeneficio ?? r.receiptOrder.processDate, kg: Number(r.pesoKg),
        pieza: null, eventoId: null, entradaAt: r.receiptOrder.cerradaAt ?? r.createdAt ?? null, destino: null, observaciones: null, obId: null,
      });
    }
    return { filas, ambiguas, bodegas };
  }

  private filtroDe(modo: string, id?: string) {
    if (!MODOS.includes(modo as ModoCanales)) throw new BadRequestException('El modo debe ser cliente o bodega.');
    return modo === 'cliente' ? { clienteId: id } : { bodegaId: id };
  }

  private async grupo(modo: ModoCanales, id: string) {
    if (modo === 'cliente') {
      const c = await this.prisma.cliente.findUnique({ where: { id }, select: { id: true, nit: true, concepto: true } });
      if (!c) throw new NotFoundException('Cliente no encontrado.');
      return { id: c.id, nombre: c.concepto, nit: c.nit, cliente: c };
    }
    const b = await this.prisma.bodega.findUnique({ where: { id }, select: { id: true, code: true, nombre: true, cliente: { select: { id: true, nit: true, concepto: true } } } });
    if (!b) throw new NotFoundException('Bodega no encontrada.');
    return { id: b.id, nombre: nombreBodega(b), nit: null, cliente: b.cliente, code: b.code };
  }

  private async curva(plantId: string): Promise<Curva> {
    try {
      return await curvaMerma(this.prisma, plantId);
    } catch {
      return curvaPorDefecto();
    }
  }

  /** Medias canales huérfanas: la otra media del mismo animal ya no está con ella (salió, está en otra bodega o no se pesó). */
  private async huerfanas(filas: Canal[], db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const medias = filas.filter((f) => f.tipo === 'canal' && f.pieza !== 'canal' && f.eventoId);
    const res = new Map<string, string>();
    if (!medias.length) return res;
    const hermanas = await db.canalPieza.findMany({
      where: { eventoId: { in: [...new Set(medias.map((f) => f.eventoId!))] }, pieza: { in: ['cizq', 'cder'] } },
      select: { id: true, eventoId: true, pieza: true, bodega: true, cava: true, despacho: { select: { dispatchOrder: { select: { odNumber: true } } } }, despachoCanal: { select: { canalDispatchOrder: { select: { dcNumber: true } } } } },
    });
    for (const f of medias) {
      const otra = hermanas.find((h) => h.eventoId === f.eventoId && h.id !== f.id);
      if (!otra) res.set(f.id, 'La otra media canal no se pesó.');
      else if (otra.despacho) res.set(f.id, `La otra media salió a proceso (OD${otra.despacho.dispatchOrder.odNumber}).`);
      else if (otra.despachoCanal) res.set(f.id, `La otra media salió por despacho (DC${otra.despachoCanal.canalDispatchOrder.dcNumber}).`);
      else if (!otra.cava) res.set(f.id, 'La otra media está pesada sin cava.');
      else if (otra.bodega !== f.bodega.nombre) res.set(f.id, `La otra media está en la bodega ${otra.bodega ?? '—'}.`);
    }
    return res;
  }

  /** Condición SQL del dueño/ubicación para rotación, kardex e inventario a una fecha. */
  private sqlFiltro(modo: ModoCanales, grupo: { id: string; cliente: { concepto: string }; nombre: string; code?: number }, bodegasIds: string[]) {
    const nombre = modo === 'bodega' ? grupo.nombre.replace(/^\d+ - /, '') : grupo.cliente.concepto;
    const propias = modo === 'cliente' ? Prisma.sql`coalesce(p.cliente, ob.cliente) = ${grupo.cliente.concepto}` : Prisma.sql`p.bodega = ${nombre}`;
    const recibidas = Prisma.sql`coalesce(r.bodega_id, ro.bodega_id) = any(${bodegasIds}::uuid[])`;
    return { propias, recibidas };
  }

  /** Rotación de 7 días por tipo de pieza: entradas (pesaje / recibo), salidas a proceso (OD) y por despacho (DC frío), últimas fechas y FIFO roto. */
  private async rotacion(ctx: AuthContext, modo: ModoCanales, grupo: Awaited<ReturnType<GeneralCanalesService['grupo']>>, bodegasIds: string[], hoy: string) {
    const { propias, recibidas } = this.sqlFiltro(modo, grupo, bodegasIds);
    const desde = plantDateOnly(new Date(Date.parse(hoy) - 7 * 86_400_000).toISOString().slice(0, 10));
    const codigoDe = Prisma.sql`case p.pieza when 'canal' then '10001' when 'cizq' then '10002' else '10003' end`;
    type Fila = { codigo: string; clase: string; piezas: number; kg: number; ultima: Date | null };
    const filas = await this.prisma.$queryRaw<Fila[]>`
      select codigo, clase, sum(u)::float piezas, sum(kg)::float kg, max(fecha) ultima from (
        select ${codigoDe} codigo, 'entrada' clase, ${SQL_UNIDAD_PROPIA} u, p.peso_kg kg, p.weighed_at fecha
        from canal_pieza p join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where ob.plant_id = ${ctx.plantId}::uuid and ob.deleted_at is null and ob.date >= ${desde} and ${propias}
        union all
        select 'RC', 'entrada', ${SQL_UNIDAD_RECIBIDA}, r.peso_kg, coalesce(ro.cerrada_at, r.created_at)
        from canal_receipt_item r join canal_receipt_order ro on ro.id = r.receipt_order_id
        where ro.plant_id = ${ctx.plantId}::uuid and ro.deleted_at is null and ro.status::text = 'facturado' and ro.process_date >= ${desde} and ${recibidas}
        union all
        select ${codigoDe}, 'proceso', ${SQL_UNIDAD_PROPIA}, i.peso_caliente_kg, i.created_at
        from dispatch_order_item i join dispatch_order od on od.id = i.dispatch_order_id join canal_pieza p on p.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where od.plant_id = ${ctx.plantId}::uuid and od.deleted_at is null and od.process_date >= ${desde} and ${propias}
        union all
        select ${codigoDe}, 'despacho', ${SQL_UNIDAD_PROPIA}, i.peso_caliente_kg, i.created_at
        from canal_dispatch_order_item i join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id join canal_pieza p on p.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null and dc.tipo = 'frio' and dc.process_date >= ${desde} and ${propias}
        union all
        select 'RC', case when r.dispatch_order_id is not null then 'proceso' else 'despacho' end, ${SQL_UNIDAD_RECIBIDA}, r.peso_kg, coalesce(r.despachado_at, r.created_at)
        from canal_receipt_item r join canal_receipt_order ro on ro.id = r.receipt_order_id
        where ro.plant_id = ${ctx.plantId}::uuid and coalesce(r.dispatch_order_id, r.canal_dispatch_order_id) is not null and coalesce(r.despachado_at, r.created_at) >= ${desde}::timestamptz and ${recibidas}
      ) x group by codigo, clase`;
    // FIFO roto: piezas que salieron en 7 días habiendo otra del mismo tipo y dueño con sacrificio más antiguo que seguía en cava.
    const fifo = await this.prisma.$queryRaw<{ codigo: string; n: number }[]>`
      with sal as (
        select p.id, ${codigoDe} codigo, ob.date sacrificio, p.bodega, coalesce(p.cliente, ob.cliente) dueno, coalesce(od.process_date, dc.process_date) salida
        from canal_pieza p join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        left join dispatch_order_item oi on oi.canal_pieza_id = p.id left join dispatch_order od on od.id = oi.dispatch_order_id and od.deleted_at is null
        left join canal_dispatch_order_item di on di.canal_pieza_id = p.id left join canal_dispatch_order dc on dc.id = di.canal_dispatch_order_id and dc.deleted_at is null
        where ob.plant_id = ${ctx.plantId}::uuid and coalesce(od.process_date, dc.process_date) >= ${desde} and ${propias})
      select s.codigo, count(*)::int n from sal s
      where exists (
        select 1 from canal_pieza p2 join orden_beneficio_evento e2 on e2.id = p2.orden_beneficio_evento_id join orden_beneficio ob2 on ob2.id = e2.orden_beneficio_id
        left join dispatch_order_item oi2 on oi2.canal_pieza_id = p2.id left join dispatch_order od2 on od2.id = oi2.dispatch_order_id
        left join canal_dispatch_order_item di2 on di2.canal_pieza_id = p2.id left join canal_dispatch_order dc2 on dc2.id = di2.canal_dispatch_order_id
        where ob2.deleted_at is null and p2.pieza::text = case s.codigo when '10001' then 'canal' when '10002' then 'cizq' else 'cder' end and p2.cava is not null and p2.bodega = s.bodega and coalesce(p2.cliente, ob2.cliente) = s.dueno and ob2.date < s.sacrificio
          and coalesce(od2.process_date, dc2.process_date, '9999-12-31'::date) > s.salida)
      group by s.codigo`;
    const m = new Map<string, { entrada: Cuenta; proceso: Cuenta; despacho: Cuenta; ultimaEntrada: string | null; ultimaSalida: string | null; fifoRoto: number }>();
    const get = (c: string) => m.get(c) ?? m.set(c, { entrada: { piezas: 0, kg: 0 }, proceso: { piezas: 0, kg: 0 }, despacho: { piezas: 0, kg: 0 }, ultimaEntrada: null, ultimaSalida: null, fifoRoto: 0 }).get(c)!;
    for (const f of filas) {
      const x = get(f.codigo);
      const c = f.clase as 'entrada' | 'proceso' | 'despacho';
      x[c] = { piezas: x[c].piezas + f.piezas, kg: r2(x[c].kg + f.kg) };
      const u = f.ultima?.toISOString() ?? null;
      if (c === 'entrada') x.ultimaEntrada = !x.ultimaEntrada || (u && u > x.ultimaEntrada) ? u : x.ultimaEntrada;
      else x.ultimaSalida = !x.ultimaSalida || (u && u > x.ultimaSalida) ? u : x.ultimaSalida;
    }
    for (const f of fifo) get(f.codigo).fifoRoto = f.n;
    return m;
  }
  private rotacionDe(m: Awaited<ReturnType<GeneralCanalesService['rotacion']>>, codigos: string[], piezasEnStock: number) {
    const xs = codigos.map((c) => m.get(c)).filter((x): x is NonNullable<typeof x> => !!x);
    const suma = (k: 'entrada' | 'proceso' | 'despacho'): Cuenta => ({ piezas: xs.reduce((s, x) => s + x[k].piezas, 0), kg: r2(xs.reduce((s, x) => s + x[k].kg, 0)) });
    const salida = suma('proceso').piezas + suma('despacho').piezas;
    return {
      entrada7: suma('entrada'),
      proceso7: suma('proceso'),
      despacho7: suma('despacho'),
      ultimaEntrada: xs.reduce<string | null>((a, x) => (!a || (x.ultimaEntrada && x.ultimaEntrada > a) ? x.ultimaEntrada : a), null),
      ultimaSalida: xs.reduce<string | null>((a, x) => (!a || (x.ultimaSalida && x.ultimaSalida > a) ? x.ultimaSalida : a), null),
      /** Días que alcanza la existencia al ritmo de salida de los últimos 7 días (null = sin salidas). */
      cobertura: salida ? Math.round((piezasEnStock / (salida / 7)) * 10) / 10 : null,
      sinSalida7: salida === 0,
      fifoRoto: xs.reduce((s, x) => s + x.fifoRoto, 0),
    };
  }

  /** Piezas pesadas en Canal caliente que no se ubicaron en cava ni salieron: no aparecen en ningún inventario. */
  private async sinCava(ctx: AuthContext, modo: ModoCanales, grupo: Awaited<ReturnType<GeneralCanalesService['grupo']>> | null, hoy: string) {
    // Las propias sin cava no tienen bodega: se atribuyen al cliente de la orden (o del último traslado).
    const concepto = grupo ? grupo.cliente.concepto : null;
    if (modo === 'bodega' && grupo && grupo.nombre.replace(/^\d+ - /, '') !== grupo.cliente.concepto) return [];
    const desde = plantDateOnly(new Date(Date.parse(hoy) - 30 * 86_400_000).toISOString().slice(0, 10));
    const piezas = await this.prisma.canalPieza.findMany({
      where: {
        cava: null,
        despacho: { is: null },
        despachoCanal: { is: null },
        evento: { ordenBeneficio: { plantId: ctx.plantId, deletedAt: null, date: { gte: desde } } },
        ...(concepto ? { OR: [{ cliente: concepto }, { cliente: null, evento: { ordenBeneficio: { cliente: concepto } } }] } : {}),
      },
      select: { id: true, pieza: true, pesoKg: true, turno: true, destino: true, weighedAt: true, observaciones: true, evento: { select: { sequence: true, canalTipo: true, canalAnimalTipo: true, ordenBeneficio: { select: { id: true, reference: true, date: true, cliente: true } } } } },
      orderBy: { weighedAt: 'asc' },
    });
    const ahora = Date.now();
    return piezas
      .filter((p) => ahora - p.weighedAt.getTime() > HORAS_SIN_CAVA * 3_600_000)
      .map((p) => {
        const o = p.evento.ordenBeneficio;
        const turno = p.turno ?? p.evento.sequence;
        return { id: p.id, codigo: precintoDe(o.reference, turno, p.evento.canalTipo, p.pieza), orden: `OB${o.reference}`, obId: o.id, cliente: o.cliente, turno, producto: PRODUCTO_PIEZA[p.pieza], especie: p.evento.canalAnimalTipo?.toUpperCase() ?? null, kg: Number(p.pesoKg), destino: p.destino, observaciones: p.observaciones, fechaSacrificio: dia(o.date), dias: diasEntre(dia(o.date)!, hoy), pesadaAt: p.weighedAt.toISOString(), horas: Math.round((ahora - p.weighedAt.getTime()) / 3_600_000) };
      });
  }

  /** Nivel 1: por cliente o por bodega, con resumen y rotación global. */
  async grupos(ctx: AuthContext, modo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    this.filtroDe(modo);
    const hoy = plantToday();
    const [{ filas, ambiguas }, curva, sinCava] = await Promise.all([this.existencias(ctx), this.curva(ctx.plantId), this.sinCava(ctx, modo as ModoCanales, null, hoy)]);
    const huerfanas = await this.huerfanas(filas);
    const m = new Map<string, { id: string; nombre: string; nit: string | null; cliente: string; clienteId: string; code: number | null; filas: Canal[] }>();
    for (const f of filas) {
      const g = modo === 'cliente' ? { id: f.cliente.id, nombre: f.cliente.concepto, nit: f.cliente.nit, cliente: f.cliente.concepto, clienteId: f.cliente.id, code: null } : { id: f.bodega.id, nombre: f.bodega.nombre, nit: null, cliente: f.cliente.concepto, clienteId: f.cliente.id, code: f.bodega.code };
      (m.get(g.id) ?? m.set(g.id, { ...g, filas: [] }).get(g.id)!).filas.push(f);
    }
    const grupos = [...m.values()]
      .map((g) => {
        const r = resumir(g.filas, hoy, curva);
        const sc = sinCava.filter((p) => p.cliente === g.cliente);
        const hu = g.filas.filter((f) => huerfanas.has(f.id));
        const avisos: Aviso[] = [];
        if (r.antiguedad.antigua.piezas) avisos.push({ texto: `${r.antiguedad.antigua.piezas} pieza(s) con más de ${DIAS_ANTIGUA} días (${r.antiguedad.antigua.kg} kg).`, grave: true });
        if (sc.length) avisos.push({ texto: `${sc.length} pieza(s) pesadas sin cava.`, grave: true });
        if (hu.length) avisos.push({ texto: `${hu.length} media(s) canal huérfanas.`, grave: false });
        if (r.comprometidas.piezas) avisos.push({ texto: `${r.comprometidas.piezas} pieza(s) marcadas para otro expendio (${r.destinos.filter((d) => !g.cliente.toUpperCase().includes(d.destino)).map((d) => d.destino).join(', ')}).`, grave: false });
        if (r.conObservaciones.piezas) avisos.push({ texto: `${r.conObservaciones.piezas} pieza(s) con observaciones de calidad.`, grave: false });
        return { id: g.id, nombre: g.nombre, nit: g.nit, cliente: g.cliente, clienteId: g.clienteId, code: g.code, productos: r.tipos.length, unidades: r.piezas, kg: r.kg, kgFrio: r.kgFrio, canalesEq: r.canalesEq, antiguedad: r.antiguedad, edadProm: r.edadProm, edadMax: r.edadMax, cavas: r.cavas, porBodega: r.porBodega, origen: r.origen, comprometidas: r.comprometidas, conObservaciones: r.conObservaciones, sinCava: sc.length, huerfanas: hu.length, avisos };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return {
      generadoAt: new Date().toISOString(),
      fecha: plantToday(),
      modo,
      grupos,
      resumen: resumir(filas, hoy, curva),
      curva,
      incidencias: { sinCava, ambiguas, huerfanas: filas.filter((f) => huerfanas.has(f.id)).length, sinEspecie: filas.filter((f) => f.tipo === 'canal' && !f.especie).length, sinFecha: filas.filter((f) => !f.fechaSacrificio).length },
      ambiguas,
      totales: { grupos: grupos.length, unidades: grupos.reduce((s, g) => s + g.unidades, 0), kg: r2(grupos.reduce((s, g) => s + g.kg, 0)) },
    };
  }

  /** Nivel 2: tipos de pieza del cliente/bodega, con rotación, incidencias y el detalle por orden para los informes. */
  async productos(ctx: AuthContext, modo: string, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    const grupo = await this.grupo(modo as ModoCanales, id);
    const hoy = plantToday();
    const [{ filas, bodegas, ambiguas }, curva, sinCava] = await Promise.all([this.existencias(ctx, this.filtroDe(modo, id)), this.curva(ctx.plantId), this.sinCava(ctx, modo as ModoCanales, grupo, hoy)]);
    const [huerfanas, rot] = await Promise.all([this.huerfanas(filas), this.rotacion(ctx, modo as ModoCanales, grupo, bodegas.map((b) => b.id), hoy).catch(() => new Map() as Awaited<ReturnType<GeneralCanalesService['rotacion']>>)]);
    const m = new Map<string, Canal[]>();
    for (const f of filas) (m.get(f.producto.codigo) ?? m.set(f.producto.codigo, []).get(f.producto.codigo)!).push(f);
    const productos = [...m.entries()]
      .map(([codigo, xs]) => {
        const r = resumir(xs, hoy, curva);
        const rotacion = this.rotacionDe(rot, [codigo], r.piezas);
        const hu = xs.filter((f) => huerfanas.has(f.id)).length;
        const avisos: Aviso[] = [];
        if (r.antiguedad.antigua.piezas) avisos.push({ texto: `${r.antiguedad.antigua.piezas} con más de ${DIAS_ANTIGUA} días`, grave: true });
        if (r.antiguedad.revisar.piezas) avisos.push({ texto: `${r.antiguedad.revisar.piezas} entre ${DIAS_FRESCA + 1} y ${DIAS_ANTIGUA} días`, grave: false });
        if (rotacion.sinSalida7) avisos.push({ texto: 'Sin salida en 7 días', grave: false });
        if (rotacion.fifoRoto) avisos.push({ texto: `FIFO roto en ${rotacion.fifoRoto} salida(s)`, grave: false });
        if (hu) avisos.push({ texto: `${hu} media(s) huérfanas`, grave: false });
        if (r.comprometidas.piezas) avisos.push({ texto: `${r.comprometidas.piezas} para otro expendio`, grave: false });
        if (r.conObservaciones.piezas) avisos.push({ texto: `${r.conObservaciones.piezas} con observaciones`, grave: false });
        return { codigo, producto: nombreDe(xs), ordenes: new Set(xs.map((f) => f.orden)).size, bodegas: [...new Set(xs.map((f) => f.bodega.nombre))].sort(), porBodega: r.porBodega, unidades: r.piezas, medias: mediasDe(xs), kg: r.kg, kgFrio: r.kgFrio, canalesEq: r.canalesEq, sacrificioMasAntiguo: r.sacrificioMasAntiguo, diasMasAntigua: r.edadMax, edadProm: r.edadProm, antiguedad: r.antiguedad, cavas: r.cavas, especies: r.especies, origen: r.origen, comprometidas: r.comprometidas, conObservaciones: r.conObservaciones, huerfanas: hu, rotacion, avisos };
      })
      .sort((a, b) => orden(a.codigo, b.codigo));
    const detalle = this.porOrden(filas, hoy, curva, huerfanas);
    return {
      generadoAt: new Date().toISOString(),
      fecha: hoy,
      modo,
      grupo,
      productos,
      detalle,
      resumen: resumir(filas, hoy, curva),
      rotacion: this.rotacionDe(rot, [...m.keys()], piezasDe(filas)),
      curva,
      incidencias: { sinCava, ambiguas, huerfanas: filas.filter((f) => huerfanas.has(f.id)).length, sinEspecie: filas.filter((f) => f.tipo === 'canal' && !f.especie).length, sinFecha: filas.filter((f) => !f.fechaSacrificio).length },
      totales: { productos: productos.length, ordenes: detalle.length, unidades: piezasDe(filas), medias: mediasDe(filas), kg: r2(filas.reduce((s, f) => s + f.kg, 0)) },
    };
  }

  /** Filas por orden × tipo de pieza (informes y nivel 3), con especies, antigüedad, kg frío, FIFO y huérfanas. */
  private porOrden(filas: Canal[], hoy: string, curva: Curva, huerfanas: Map<string, string>) {
    const m = new Map<string, Canal[]>();
    for (const f of filas) {
      const k = `${f.producto.codigo}|${f.orden}`;
      (m.get(k) ?? m.set(k, []).get(k)!).push(f);
    }
    const filasOrden = [...m.values()].map((xs) => {
      const f = xs[0];
      const r = resumir(xs, hoy, curva);
      const especies = r.especies.map((e) => ({ especie: e.especie, unidades: e.piezas })).sort((a, b) => b.unidades - a.unidades || a.especie.localeCompare(b.especie, 'es'));
      const sinEspecie = piezasDe(xs.filter((x) => x.tipo === 'canal' && !x.especie));
      return {
        orden: f.orden, tipo: f.tipo, codigo: f.producto.codigo, producto: nombreDe(xs), ordenCliente: f.ordenCliente, obId: f.obId,
        otroCliente: xs.some((x) => x.ordenCliente !== x.cliente.concepto),
        bodegas: [...new Set(xs.map((x) => x.bodega.nombre))].sort(), porBodega: r.porBodega, cavas: r.cavas.map((c) => c.cava).sort(), porCava: r.cavas,
        especies, especiesTexto: especies.map((e) => `${e.unidades} ${e.especie}`).join(' · ') + (sinEspecie ? `${especies.length ? ' · ' : ''}${sinEspecie} sin especie` : ''),
        unidades: r.piezas, medias: mediasDe(xs), kg: r.kg, kgFrio: r.kgFrio, canalesEq: r.canalesEq,
        fechaSacrificio: r.sacrificioMasAntiguo, dias: r.sacrificioMasAntiguo ? diasEntre(r.sacrificioMasAntiguo, hoy) : null, tramo: tramoDe(r.sacrificioMasAntiguo ? diasEntre(r.sacrificioMasAntiguo, hoy) : null),
        destinos: r.destinos, comprometidas: r.comprometidas, conObservaciones: r.conObservaciones, huerfanas: xs.filter((x) => huerfanas.has(x.id)).length,
        entradaAt: xs.reduce<string | null>((a, x) => { const e = x.entradaAt?.toISOString() ?? null; return !a || (e && e < a) ? e : a; }, null),
        fifo: 0,
      };
    });
    // Orden FIFO: sacrificio más antiguo primero (luego la orden más baja).
    const fifo = [...filasOrden].sort((a, b) => (a.fechaSacrificio ?? '9999').localeCompare(b.fechaSacrificio ?? '9999') || orden(a.orden, b.orden));
    fifo.forEach((o, k) => (o.fifo = k + 1));
    return filasOrden.sort((a, b) => orden(a.codigo, b.codigo) || a.fifo - b.fifo);
  }

  /** Nivel 3: órdenes (OB/RC) de un tipo de pieza, en orden FIFO, con rotación del tipo. */
  async ordenes(ctx: AuthContext, modo: string, id: string, codigo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    const grupo = await this.grupo(modo as ModoCanales, id);
    const hoy = plantToday();
    const [{ filas, bodegas }, curva] = await Promise.all([this.existencias(ctx, this.filtroDe(modo, id)), this.curva(ctx.plantId)]);
    const del = filas.filter((f) => f.producto.codigo === codigo);
    const [huerfanas, rot] = await Promise.all([this.huerfanas(del), this.rotacion(ctx, modo as ModoCanales, grupo, bodegas.map((b) => b.id), hoy).catch(() => new Map() as Awaited<ReturnType<GeneralCanalesService['rotacion']>>)]);
    const ordenes = this.porOrden(del, hoy, curva, huerfanas);
    return {
      generadoAt: new Date().toISOString(), fecha: hoy, modo, grupo,
      producto: del[0] ? { ...del[0].producto, nombre: nombreDe(del) } : { codigo, nombre: Object.values(PRODUCTO_PIEZA).find((p) => p.codigo === codigo)?.nombre ?? (codigo === 'RC' ? 'CANAL RECIBIDA' : '') },
      ordenes,
      resumen: resumir(del, hoy, curva),
      rotacion: this.rotacionDe(rot, [codigo], piezasDe(del)),
      curva,
      totales: { ordenes: ordenes.length, unidades: piezasDe(del), medias: mediasDe(del), kg: r2(del.reduce((s, f) => s + f.kg, 0)) },
    };
  }

  /** Remisiones TBB por las que pasó cada pieza (propia o recibida). */
  private async recorridoTbb(del: Canal[]) {
    if (!del.length) return [];
    try {
      return await this.prisma.bodegaTransferItem.findMany({
        where: { OR: [{ canalPiezaId: { in: del.filter((f) => f.tipo === 'canal').map((f) => f.id) } }, { canalReceiptItemId: { in: del.filter((f) => f.tipo === 'recibida').map((f) => f.id) } }] },
        select: { canalPiezaId: true, canalReceiptItemId: true, bodegaTransfer: { select: { tbbNumber: true, createdAt: true, origenBodega: { select: { nombre: true } }, destinoBodega: { select: { nombre: true } } } } },
      });
    } catch {
      return [];
    }
  }

  /** Nivel 4: las piezas (precintos) de la orden, en orden FIFO, con destino, observaciones, huérfana, horas en cava y recorrido TBB. */
  async piezas(ctx: AuthContext, modo: string, id: string, codigo: string, orden_: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    const grupo = await this.grupo(modo as ModoCanales, id);
    const hoy = plantToday();
    const [{ filas }, curva] = await Promise.all([this.existencias(ctx, this.filtroDe(modo, id)), this.curva(ctx.plantId)]);
    const del = filas.filter((f) => f.producto.codigo === codigo && f.orden === orden_.toUpperCase());
    const huerfanas = await this.huerfanas(del);
    const tbb = await this.recorridoTbb(del);
    const ahora = Date.now();
    const piezas = del
      .map((f) => {
        const dias = diasDe(f, hoy);
        const recorrido = tbb.filter((t) => (t.canalPiezaId ?? t.canalReceiptItemId) === f.id).map((t) => ({ tbb: t.bodegaTransfer.tbbNumber, fecha: t.bodegaTransfer.createdAt.toISOString(), origen: t.bodegaTransfer.origenBodega.nombre, destino: t.bodegaTransfer.destinoBodega.nombre })).sort((a, b) => a.fecha.localeCompare(b.fecha));
        return { id: f.id, tipo: f.tipo, pieza: f.pieza, unidad: equivalente(f), codigo: f.codigo, turno: f.turno, especie: f.especie, bodega: f.bodega, cava: f.cava, kg: r2(f.kg), kgFrio: r2(kgFrioDe(f, curva, hoy)), fechaSacrificio: dia(f.fechaSacrificio), dias, tramo: tramoDe(dias), entradaAt: f.entradaAt?.toISOString() ?? null, horas: f.entradaAt ? Math.round((ahora - f.entradaAt.getTime()) / 3_600_000) : null, destino: f.destino, comprometida: comprometida(f), observaciones: f.observaciones, huerfana: huerfanas.get(f.id) ?? null, recorrido, fifo: 0 };
      })
      .sort((a, b) => orden(a.codigo, b.codigo));
    [...piezas].sort((a, b) => (a.fechaSacrificio ?? '9999').localeCompare(b.fechaSacrificio ?? '9999') || (a.entradaAt ?? '').localeCompare(b.entradaAt ?? '') || orden(a.codigo, b.codigo)).forEach((p, k) => (p.fifo = k + 1));
    return { generadoAt: new Date().toISOString(), fecha: hoy, modo, grupo, producto: del[0]?.producto ?? { codigo, nombre: '' }, orden: orden_.toUpperCase(), ordenCliente: del[0]?.ordenCliente ?? null, obId: del[0]?.obId ?? null, piezas, resumen: resumir(del, hoy, curva), cavas: CAVAS, totales: { piezas: piezasDe(del), kg: r2(piezas.reduce((s, p) => s + p.kg, 0)), kgFrio: r2(piezas.reduce((s, p) => s + p.kgFrio, 0)) } };
  }

  /** Kardex: movimientos de canales del cliente/bodega (o de un tipo de pieza) en los últimos N días, con saldo diario reconstruido hacia atrás desde la existencia actual. */
  async kardex(ctx: AuthContext, modo: string, id: string, codigo?: string, dias = 14) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    const grupo = await this.grupo(modo as ModoCanales, id);
    const hoy = plantToday();
    const n = Math.min(90, Math.max(7, dias));
    const desdeDia = new Date(Date.parse(hoy) - n * 86_400_000).toISOString().slice(0, 10);
    const desde = plantDateOnly(desdeDia);
    const cod = codigo?.trim() || null;
    const { filas, bodegas } = await this.existencias(ctx, this.filtroDe(modo, id));
    const { propias, recibidas } = this.sqlFiltro(modo as ModoCanales, grupo, bodegas.map((b) => b.id));
    const codigoDe = Prisma.sql`case p.pieza when 'canal' then '10001' when 'cizq' then '10002' else '10003' end`;
    const productoDe = Prisma.sql`case p.pieza when 'canal' then 'CANAL COMPLETA DE RES' when 'cizq' then 'MEDIA CANAL CON COLA DE RES' else 'MEDIA CANAL SR DE RES' end`;
    const movs = await this.prisma.$queryRaw<FilaKardex[]>`
      select * from (
        select p.weighed_at fecha, 'entrada'::text clase, ${codigoDe} codigo, ${productoDe} producto, ${SQL_UNIDAD_PROPIA} unidades, p.peso_kg::float kg, 'OB' || ob.reference referencia, ob.id::text ref_id, 'Turno ' || coalesce(p.turno, e.sequence) || coalesce(' · ' || p.cava, ' · sin cava') detalle
        from canal_pieza p join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where ob.plant_id = ${ctx.plantId}::uuid and ob.deleted_at is null and p.weighed_at >= ${desde}::timestamptz and ${propias}
        union all
        select coalesce(ro.cerrada_at, r.created_at), 'recibo', 'RC', coalesce(upper(r.producto_externo), 'CANAL RECIBIDA'), ${SQL_UNIDAD_RECIBIDA}, r.peso_kg::float, 'RC' || ro.receipt_number, ro.id::text, coalesce(r.barcode_externo, 'Ítem ' || r.codigo) || ' · CAVA ' || r.cava
        from canal_receipt_item r join canal_receipt_order ro on ro.id = r.receipt_order_id
        where ro.plant_id = ${ctx.plantId}::uuid and ro.deleted_at is null and ro.status::text = 'facturado' and coalesce(ro.cerrada_at, r.created_at) >= ${desde}::timestamptz and ${recibidas}
        union all
        select i.created_at, 'proceso', ${codigoDe}, ${productoDe}, ${SQL_UNIDAD_PROPIA}, i.peso_caliente_kg::float, 'OD' || od.od_number, od.id::text, 'Turno ' || coalesce(p.turno, e.sequence) || ' · desde ' || i.cava_origen || coalesce(' · frío ' || i.despacho_kg || ' kg', '')
        from dispatch_order_item i join dispatch_order od on od.id = i.dispatch_order_id join canal_pieza p on p.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where od.plant_id = ${ctx.plantId}::uuid and od.deleted_at is null and i.created_at >= ${desde}::timestamptz and ${propias}
        union all
        select i.created_at, 'despacho', ${codigoDe}, ${productoDe}, ${SQL_UNIDAD_PROPIA}, i.peso_caliente_kg::float, 'DC' || dc.dc_number, dc.id::text, 'Turno ' || coalesce(p.turno, e.sequence) || ' · desde ' || i.cava_origen || coalesce(' · frío ' || i.despacho_kg || ' kg', '')
        from canal_dispatch_order_item i join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id join canal_pieza p on p.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where dc.plant_id = ${ctx.plantId}::uuid and dc.deleted_at is null and dc.tipo = 'frio' and i.created_at >= ${desde}::timestamptz and ${propias}
        union all
        select coalesce(r.despachado_at, r.created_at), case when r.dispatch_order_id is not null then 'proceso' else 'despacho' end, 'RC', coalesce(upper(r.producto_externo), 'CANAL RECIBIDA'), ${SQL_UNIDAD_RECIBIDA}, r.peso_kg::float, coalesce('OD' || od.od_number, 'DC' || dc.dc_number), coalesce(od.id, dc.id)::text, coalesce(r.barcode_externo, 'Ítem ' || r.codigo) || coalesce(' · frío ' || r.despacho_kg || ' kg', '')
        from canal_receipt_item r join canal_receipt_order ro on ro.id = r.receipt_order_id left join dispatch_order od on od.id = r.dispatch_order_id left join canal_dispatch_order dc on dc.id = r.canal_dispatch_order_id
        where ro.plant_id = ${ctx.plantId}::uuid and coalesce(r.dispatch_order_id, r.canal_dispatch_order_id) is not null and coalesce(r.despachado_at, r.created_at) >= ${desde}::timestamptz and ${recibidas}
        union all
        select t.created_at, 'tbb', ti.product_codigo, ti.product_nombre, sum(case when ti.product_nombre ilike '%MEDIA%' then 0.5 else 1 end)::float, sum(ti.neto_kg)::float, 'TBB' || t.tbb_number, t.id::text, bo.nombre || ' → ' || bd.nombre
        from bodega_transfer t join bodega_transfer_item ti on ti.bodega_transfer_id = t.id join bodega bo on bo.id = t.origen_bodega_id join bodega bd on bd.id = t.destino_bodega_id
        where t.plant_id = ${ctx.plantId}::uuid and t.tipo = 'canales' and t.created_at >= ${desde}::timestamptz and (t.origen_bodega_id = any(${bodegas.map((b) => b.id)}::uuid[]) or t.destino_bodega_id = any(${bodegas.map((b) => b.id)}::uuid[]))
        group by t.id, t.created_at, t.tbb_number, ti.product_codigo, ti.product_nombre, bo.nombre, bd.nombre
        union all
        select ct.created_at, 'cava', ${codigoDe}, ${productoDe}, ${SQL_UNIDAD_PROPIA}, p.peso_kg::float, 'OB' || ob.reference, ob.id::text, coalesce(ct.cava_origen, '—') || ' → ' || ct.cava_destino || ' · ' || ct.motivo
        from canal_traslado ct join canal_pieza p on p.id = ct.canal_pieza_id join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where ct.plant_id = ${ctx.plantId}::uuid and ct.created_at >= ${desde}::timestamptz and ${propias}
      ) x where (${cod}::text is null or x.codigo = ${cod})
      order by x.fecha desc`;
    const actuales = cod ? filas.filter((f) => f.producto.codigo === cod) : filas;
    let saldoKg = r2(actuales.reduce((s, f) => s + f.kg, 0));
    let saldoPiezas = piezasDe(actuales);
    const porDia = new Map<string, { fecha: string; entradasKg: number; entradas: number; procesoKg: number; proceso: number; despachoKg: number; despacho: number; tbbKg: number; cava: number; movimientos: number; saldoKg: number; saldoPiezas: number }>();
    for (let k = 0; k <= n; k++) {
      const f = new Date(Date.parse(hoy) - k * 86_400_000).toISOString().slice(0, 10);
      porDia.set(f, { fecha: f, entradasKg: 0, entradas: 0, procesoKg: 0, proceso: 0, despachoKg: 0, despacho: 0, tbbKg: 0, cava: 0, movimientos: 0, saldoKg: 0, saldoPiezas: 0 });
    }
    const local = (d: Date) => new Date(d.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
    for (const mv of movs) {
      const d = porDia.get(local(mv.fecha));
      if (!d) continue;
      d.movimientos++;
      const kg = Number(mv.kg);
      const u = Number(mv.unidades);
      if (mv.clase === 'entrada' || mv.clase === 'recibo') { d.entradasKg = r2(d.entradasKg + kg); d.entradas += u; }
      else if (mv.clase === 'proceso') { d.procesoKg = r2(d.procesoKg + kg); d.proceso += u; }
      else if (mv.clase === 'despacho') { d.despachoKg = r2(d.despachoKg + kg); d.despacho += u; }
      else if (mv.clase === 'tbb') d.tbbKg = r2(d.tbbKg + kg);
      else d.cava += u;
    }
    const desc = [...porDia.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));
    for (const d of desc) {
      d.saldoKg = saldoKg;
      d.saldoPiezas = saldoPiezas;
      saldoKg = r2(saldoKg - d.entradasKg + d.procesoKg + d.despachoKg);
      saldoPiezas = saldoPiezas - d.entradas + d.proceso + d.despacho;
    }
    return {
      generadoAt: new Date().toISOString(), fecha: hoy, modo, grupo, codigo: cod, dias: n,
      porDia: desc.reverse(),
      movimientos: movs.slice(0, 400).map((mv) => ({ fecha: mv.fecha.toISOString(), clase: mv.clase, codigo: mv.codigo, producto: mv.producto, unidades: Number(mv.unidades), kg: r2(Number(mv.kg)), referencia: mv.referencia, refId: mv.ref_id, detalle: mv.detalle })),
      totales: { entradasKg: r2(desc.reduce((s, d) => s + d.entradasKg, 0)), entradas: desc.reduce((s, d) => s + d.entradas, 0), procesoKg: r2(desc.reduce((s, d) => s + d.procesoKg, 0)), proceso: desc.reduce((s, d) => s + d.proceso, 0), despachoKg: r2(desc.reduce((s, d) => s + d.despachoKg, 0)), despacho: desc.reduce((s, d) => s + d.despacho, 0), tbbKg: r2(desc.reduce((s, d) => s + d.tbbKg, 0)), cava: desc.reduce((s, d) => s + d.cava, 0), movimientos: movs.length },
    };
  }

  /** Existencia de canales al cierre de un día (23:59 Bogotá), por tipo de pieza, reconstruida con entradas y salidas. El dueño/bodega es el actual (aproximado). */
  async aFecha(ctx: AuthContext, modo: string, id: string, fecha: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    if (!esFecha(fecha)) throw new BadRequestException('La fecha debe tener el formato AAAA-MM-DD.');
    const grupo = await this.grupo(modo as ModoCanales, id);
    return { ...(await this.existenciaAl(ctx, modo as ModoCanales, grupo, fecha)), grupo };
  }
  private async existenciaAl(ctx: AuthContext, modo: ModoCanales, grupo: Awaited<ReturnType<GeneralCanalesService['grupo']>>, fecha: string) {
    const todas = await this.prisma.bodega.findMany({ select: { id: true, clienteId: true } });
    const bodegasIds = (modo === 'cliente' ? todas.filter((b) => b.clienteId === grupo.cliente.id) : todas.filter((b) => b.id === grupo.id)).map((b) => b.id);
    const { propias, recibidas } = this.sqlFiltro(modo, grupo, bodegasIds);
    const fin = new Date(`${fecha}T23:59:59.999-05:00`);
    const dfecha = plantDateOnly(fecha);
    const filas = await this.prisma.$queryRaw<{ codigo: string; producto: string; piezas: number; kg: number }[]>`
      select codigo, producto, sum(u)::float piezas, sum(kg)::float kg from (
        select case p.pieza when 'canal' then '10001' when 'cizq' then '10002' else '10003' end codigo, case p.pieza when 'canal' then 'CANAL COMPLETA DE RES' when 'cizq' then 'MEDIA CANAL CON COLA DE RES' else 'MEDIA CANAL SR DE RES' end producto, ${SQL_UNIDAD_PROPIA} u, p.peso_kg kg
        from canal_pieza p join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
        left join dispatch_order_item oi on oi.canal_pieza_id = p.id left join dispatch_order od on od.id = oi.dispatch_order_id and od.deleted_at is null
        left join canal_dispatch_order_item di on di.canal_pieza_id = p.id left join canal_dispatch_order dc on dc.id = di.canal_dispatch_order_id and dc.deleted_at is null
        where ob.plant_id = ${ctx.plantId}::uuid and ob.deleted_at is null and p.weighed_at <= ${fin} and (p.cava is not null or p.bodega is not null) and ${propias}
          and (od.id is null or od.process_date > ${dfecha}) and (dc.id is null or dc.process_date > ${dfecha})
        union all
        select 'RC', coalesce(upper(r.producto_externo), 'CANAL RECIBIDA'), ${SQL_UNIDAD_RECIBIDA}, r.peso_kg
        from canal_receipt_item r join canal_receipt_order ro on ro.id = r.receipt_order_id
        left join dispatch_order od on od.id = r.dispatch_order_id and od.deleted_at is null left join canal_dispatch_order dc on dc.id = r.canal_dispatch_order_id and dc.deleted_at is null
        where ro.plant_id = ${ctx.plantId}::uuid and ro.deleted_at is null and ro.status::text = 'facturado' and ro.process_date <= ${dfecha} and ${recibidas}
          and (od.id is null or od.process_date > ${dfecha}) and (dc.id is null or dc.process_date > ${dfecha})
      ) x group by codigo, producto order by codigo`;
    const productos = filas.map((f) => ({ codigo: f.codigo, producto: f.producto, piezas: Number(f.piezas), kg: r2(Number(f.kg)) }));
    return { fecha, productos, totales: { productos: productos.length, piezas: productos.reduce((s, p) => s + p.piezas, 0), kg: r2(productos.reduce((s, p) => s + p.kg, 0)) } };
  }

  /** Comparación de la existencia entre dos fechas (B − A). */
  async comparar(ctx: AuthContext, modo: string, id: string, a: string, b: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    if (!esFecha(a) || !esFecha(b)) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const grupo = await this.grupo(modo as ModoCanales, id);
    const [ia, ib] = await Promise.all([this.existenciaAl(ctx, modo as ModoCanales, grupo, a), this.existenciaAl(ctx, modo as ModoCanales, grupo, b)]);
    const codigos = [...new Set([...ia.productos, ...ib.productos].map((p) => p.codigo))].sort(orden);
    const filas = codigos.map((c) => {
      const pa = ia.productos.find((p) => p.codigo === c);
      const pb = ib.productos.find((p) => p.codigo === c);
      return { codigo: c, producto: (pa ?? pb)!.producto, a: { piezas: pa?.piezas ?? 0, kg: pa?.kg ?? 0 }, b: { piezas: pb?.piezas ?? 0, kg: pb?.kg ?? 0 }, difPiezas: (pb?.piezas ?? 0) - (pa?.piezas ?? 0), difKg: r2((pb?.kg ?? 0) - (pa?.kg ?? 0)) };
    });
    return { grupo, fechaA: a, fechaB: b, filas, totales: { a: ia.totales, b: ib.totales, difKg: r2(ib.totales.kg - ia.totales.kg), difPiezas: ib.totales.piezas - ia.totales.piezas } };
  }

  /** Cambia de cava piezas en existencia (propias y recibidas) y deja constancia en `canal_traslado` (propias) con el motivo. */
  async cambiarCava(ctx: AuthContext, dto: CambioCavaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    await asegurarAccion(this.prisma, ctx, MODULO_GENERAL_CANALES, 'editar');
    const ids = [...new Set(dto.piezas.map((p) => p.id))];
    const numeroCava = /^CAVA (\d+)$/.exec(dto.cava)?.[1];
    return this.prisma.$transaction(async (tx) => {
      const { filas } = await this.existencias(ctx, {}, tx, ids);
      if (filas.length !== ids.length) throw new ConflictException(`${ids.length - filas.length} pieza(s) ya no están en existencia. Actualiza la lista e intenta de nuevo.`);
      const yaEstan = filas.filter((f) => f.cava === dto.cava);
      if (yaEstan.length === filas.length) throw new BadRequestException(`Todas las piezas ya están en ${dto.cava}.`);
      const mover = filas.filter((f) => f.cava !== dto.cava);
      const recibidas = mover.filter((f) => f.tipo === 'recibida');
      if (recibidas.length && !numeroCava) throw new BadRequestException(`Las canales recibidas solo pueden ir a una cava numerada (no a ${dto.cava}).`);
      const propias = mover.filter((f) => f.tipo === 'canal');
      if (propias.length) {
        await tx.canalPieza.updateMany({ where: { id: { in: propias.map((f) => f.id) } }, data: { cava: dto.cava } });
        await tx.canalTraslado.createMany({ data: propias.map((f) => ({ plantId: ctx.plantId, piezaId: f.id, cavaOrigen: f.cava, cavaDestino: dto.cava, motivo: dto.motivo.trim(), operatorId: ctx.userId })) });
      }
      if (recibidas.length) await tx.canalReceiptItem.updateMany({ where: { id: { in: recibidas.map((f) => f.id) } }, data: { cava: Number(numeroCava) } });
      return { piezas: piezasDe(mover), yaEstaban: piezasDe(yaEstan), kg: r2(mover.reduce((s, f) => s + f.kg, 0)), cava: dto.cava, desde: [...new Set(mover.map((f) => f.cava ?? '—'))].sort() };
    });
  }

  /** Traslada piezas de canal a otra bodega (de cualquier cliente) y deja la remisión TBB tipo canales. */
  async trasladar(ctx: AuthContext, dto: TrasladoCanalesDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    await asegurarAccion(this.prisma, ctx, MODULO_GENERAL_CANALES, 'editar');
    if (dto.origenBodegaId === dto.destinoBodegaId) throw new BadRequestException('La bodega destino debe ser diferente a la de origen.');
    const ids = [...new Set(dto.piezas.map((p) => p.id))];
    for (let intento = 0; ; intento++) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            const [origen, destino] = await Promise.all([
              tx.bodega.findUnique({ where: { id: dto.origenBodegaId }, select: { id: true, code: true, nombre: true, clienteId: true, cliente: { select: { concepto: true } } } }),
              tx.bodega.findUnique({ where: { id: dto.destinoBodegaId }, select: { id: true, code: true, nombre: true, active: true, clienteId: true, cliente: { select: { concepto: true } } } }),
            ]);
            if (!origen || !destino) throw new NotFoundException('Bodega no encontrada.');
            if (!destino.active) throw new BadRequestException('La bodega destino está inactiva.');
            // Los despachos y la clasificación actualizan estas mismas filas: se bloquean y se relee el stock.
            await tx.$queryRaw`SELECT p.id FROM canal_pieza p JOIN orden_beneficio_evento e ON e.id = p.orden_beneficio_evento_id JOIN orden_beneficio o ON o.id = e.orden_beneficio_id WHERE p.id = ANY(${ids}::uuid[]) AND o.plant_id = ${ctx.plantId}::uuid ORDER BY p.id FOR UPDATE OF p`;
            await tx.$queryRaw`SELECT id FROM canal_receipt_item WHERE id = ANY(${ids}::uuid[]) AND plant_id = ${ctx.plantId}::uuid ORDER BY id FOR UPDATE`;
            const { filas } = await this.existencias(ctx, { bodegaId: origen.id }, tx, ids);
            if (filas.length !== ids.length) throw new ConflictException(`${ids.length - filas.length} pieza(s) ya no están disponibles en ${nombreBodega(origen)}. Actualiza la lista e intenta de nuevo.`);
            const agg = await tx.bodegaTransfer.aggregate({ where: { plantId: ctx.plantId }, _max: { tbbNumber: true } });
            const remision = await tx.bodegaTransfer.create({
              data: {
                plantId: ctx.plantId,
                tipo: 'canales',
                tbbNumber: (agg._max.tbbNumber ?? 0) + 1,
                clienteId: origen.clienteId,
                origenBodegaId: origen.id,
                destinoBodegaId: destino.id,
                observaciones: dto.observaciones?.trim() || null,
                createdById: ctx.userId,
                items: { create: filas.map((f) => ({ ...(f.tipo === 'canal' ? { canalPiezaId: f.id } : { canalReceiptItemId: f.id }), codigo: f.codigo, productCodigo: f.producto.codigo, productNombre: f.producto.nombre, pieza: f.turno ?? 0, netoKg: f.kg })) },
              },
              select: { id: true, tbbNumber: true, createdAt: true },
            });
            const propias = filas.filter((f) => f.tipo === 'canal').map((f) => f.id);
            const recibidas = filas.filter((f) => f.tipo === 'recibida').map((f) => f.id);
            const [a, b] = await Promise.all([
              propias.length ? tx.canalPieza.updateMany({ where: { id: { in: propias }, bodega: origen.nombre, despacho: { is: null }, despachoCanal: { is: null } }, data: { bodega: destino.nombre, cliente: destino.cliente.concepto } }) : { count: 0 },
              recibidas.length ? tx.canalReceiptItem.updateMany({ where: { id: { in: recibidas }, dispatchOrderId: null, canalDispatchOrderId: null, OR: [{ bodegaId: origen.id }, { bodegaId: null, receiptOrder: { bodegaId: origen.id } }] }, data: { bodegaId: destino.id } }) : { count: 0 },
            ]);
            if (a.count + b.count !== filas.length) throw new ConflictException('Otra operación modificó las canales. Actualiza el inventario antes de reintentar.');
            return { id: remision.id, tbb: remision.tbbNumber, creadaAt: remision.createdAt.toISOString(), piezas: piezasDe(filas), kg: r2(filas.reduce((s, f) => s + f.kg, 0)), origen: `${origen.cliente.concepto} · ${nombreBodega(origen)}`, destino: `${destino.cliente.concepto} · ${nombreBodega(destino)}`, cambiaDueno: origen.clienteId !== destino.clienteId };
          },
          { timeout: 30_000 },
        );
      } catch (err) {
        if (intento < 3 && err instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(err.code)) continue;
        throw err;
      }
    }
  }

  /**
   * Las canales de una orden de beneficio, de solo lectura, para verlas sin salir del inventario:
   * por turno, cada pieza con su peso, cava, bodega/dueño, destino y si sigue en existencia o ya
   * salió (OD a proceso / DC despacho). Las piezas cuentan como en el inventario (media = 0.5).
   */
  async ordenBeneficio(ctx: AuthContext, obId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    const o = await this.prisma.ordenBeneficio.findFirst({
      where: { id: obId, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, reference: true, date: true, cliente: true, canalCalienteCerradaAt: true,
        eventos: {
          orderBy: { sequence: 'asc' },
          select: {
            id: true, sequence: true, canalTipo: true, canalAnimalTipo: true, conCola: true, expendio: true,
            canalPiezas: {
              select: {
                id: true, pieza: true, pesoKg: true, turno: true, bodega: true, cliente: true, cava: true, destino: true, observaciones: true, weighedAt: true,
                despacho: { select: { despachoKg: true, createdAt: true, dispatchOrder: { select: { id: true, odNumber: true } } } },
                despachoCanal: { select: { despachoKg: true, createdAt: true, canalDispatchOrder: { select: { id: true, dcNumber: true } } } },
              },
            },
          },
        },
      },
    });
    if (!o) throw new NotFoundException('Orden de beneficio no encontrada.');
    const hoy = plantToday();
    const ordenPieza: Record<CanalPiezaTipo, number> = { canal: 0, cizq: 1, cder: 2 };
    const num = (d: Prisma.Decimal | null | undefined) => (d == null ? null : Number(d));
    const unidad = (p: { pieza: CanalPiezaTipo }) => (p.pieza === 'canal' ? 1 : 0.5);
    const animales = o.eventos
      .map((e) => {
        const piezas = [...e.canalPiezas].sort((a, b) => ordenPieza[a.pieza] - ordenPieza[b.pieza]);
        const turno = piezas.find((p) => p.turno != null)?.turno ?? e.sequence;
        return {
          eventoId: e.id,
          turno,
          especie: e.canalAnimalTipo?.toUpperCase() ?? null,
          canalTipo: e.canalTipo,
          conCola: e.conCola,
          expendio: e.expendio?.trim() || null,
          kg: r2(piezas.reduce((s, p) => s + Number(p.pesoKg), 0)),
          piezas: piezas.map((p) => {
            const salida = p.despacho
              ? { clase: 'proceso' as const, orden: `OD${p.despacho.dispatchOrder.odNumber}`, at: p.despacho.createdAt.toISOString(), frioKg: num(p.despacho.despachoKg) }
              : p.despachoCanal
                ? { clase: 'despacho' as const, orden: `DC${p.despachoCanal.canalDispatchOrder.dcNumber}`, at: p.despachoCanal.createdAt.toISOString(), frioKg: num(p.despachoCanal.despachoKg) }
                : null;
            return {
              id: p.id,
              pieza: p.pieza,
              producto: PRODUCTO_PIEZA[p.pieza],
              unidad: unidad(p),
              precinto: precintoDe(o.reference, p.turno ?? turno, e.canalTipo, p.pieza),
              kg: r2(Number(p.pesoKg)),
              pesadaAt: p.weighedAt.toISOString(),
              cava: p.cava,
              bodega: p.bodega,
              dueno: p.cliente ?? o.cliente,
              destino: (p.destino ?? e.expendio)?.trim() || null,
              observaciones: p.observaciones?.trim() || null,
              estado: salida ? salida.clase : p.cava ? ('existencia' as const) : ('sinCava' as const),
              salida,
            };
          }),
        };
      })
      .sort((a, b) => a.turno - b.turno);
    const todas = animales.flatMap((a) => a.piezas);
    const suma = (xs: typeof todas) => ({ piezas: r2(xs.reduce((s, p) => s + p.unidad, 0)), kg: r2(xs.reduce((s, p) => s + p.kg, 0)) });
    const dias = diasEntre(dia(o.date)!, hoy);
    return {
      id: o.id,
      orden: `OB${o.reference}`,
      reference: o.reference,
      fechaSacrificio: dia(o.date),
      dias,
      tramo: tramoDe(dias),
      cliente: o.cliente,
      cerradaCanal: !!o.canalCalienteCerradaAt,
      animales,
      totales: {
        animales: animales.length,
        ...suma(todas),
        existencia: suma(todas.filter((p) => p.estado === 'existencia')),
        proceso: suma(todas.filter((p) => p.estado === 'proceso')),
        despacho: suma(todas.filter((p) => p.estado === 'despacho')),
        sinCava: suma(todas.filter((p) => p.estado === 'sinCava')),
      },
    };
  }

  /** Resumen para el dashboard y las alertas: existencia, antiguas, sin cava, huérfanas, por cliente. */
  async resumenInventarioCanales(plantId: string) {
    const ctx = { plantId } as AuthContext;
    const hoy = plantToday();
    const [{ filas, ambiguas }, curva, sinCava] = await Promise.all([this.existencias(ctx), this.curva(plantId), this.sinCava(ctx, 'cliente', null, hoy)]);
    const huerfanas = await this.huerfanas(filas);
    const r = resumir(filas, hoy, curva);
    const m = new Map<string, Canal[]>();
    for (const f of filas) (m.get(f.cliente.concepto) ?? m.set(f.cliente.concepto, []).get(f.cliente.concepto)!).push(f);
    return {
      piezas: r.piezas,
      kg: r.kg,
      kgFrio: r.kgFrio,
      antiguas: r.antiguedad.antigua,
      revisar: r.antiguedad.revisar,
      edadMax: r.edadMax,
      sinCava: sinCava.length,
      sinCavaKg: r2(sinCava.reduce((s, p) => s + p.kg, 0)),
      sinCavaDias: sinCava.length ? Math.max(...sinCava.map((p) => p.dias)) : 0,
      huerfanas: huerfanas.size,
      ambiguas,
      comprometidas: r.comprometidas,
      porCliente: [...m.entries()].map(([cliente, xs]) => {
        const rc = resumir(xs, hoy, curva);
        return { cliente, piezas: rc.piezas, kg: rc.kg, antiguas: rc.antiguedad.antigua.piezas, edadMax: rc.edadMax, sinCava: sinCava.filter((p) => p.cliente === cliente).length };
      }).sort((a, b) => b.kg - a.kg),
    };
  }
}
