import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, Prisma, type CanalPiezaTipo } from '@prisma/client';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { plantToday } from '../../common/plant-date';
import { precintoDe } from '../informes/trazabilidad.service';
import { dia, diasEntre, masAntigua, r2 } from './existencias';

export const MODULO_GENERAL_CANALES = '/inventario/general-canales';

/*
 * 08B Inventario → 01.8.1 General canales: las canales (propias del beneficio y recibidas de
 * terceros) que están en las cavas/bodegas, por cliente o por bodega → tipo de pieza → orden
 * (OB/RC) → pieza (precinto). Misma regla que la estación (PLANTA `canales-bodega.service`):
 * la canal propia está en la bodega de su nombre y su dueño es el cliente de su último traslado
 * o, si no, el de su orden de beneficio; la canal recibida está en `bodegaId` (si la trasladaron)
 * o en la bodega de su recibo cerrado. Ninguna cuenta si ya salió a proceso o a despacho.
 * Traslado entre bodegas: pieza por pieza (remisión TBB tipo canales).
 */

export type ModoCanales = 'cliente' | 'bodega';
export const MODOS: ModoCanales[] = ['cliente', 'bodega'];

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
}

const nombreBodega = (b: { code: number; nombre: string }) => `${b.code} - ${b.nombre}`;

@Injectable()
export class GeneralCanalesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Canales en inventario; `ambiguas` = canales propias cuya bodega no se pudo resolver (nombre repetido entre clientes). */
  private async existencias(ctx: AuthContext, filtro: { clienteId?: string; bodegaId?: string } = {}, db: Prisma.TransactionClient | PrismaService = this.prisma, ids?: string[]) {
    const todas = await db.bodega.findMany({ select: { id: true, code: true, nombre: true, clienteId: true, cliente: { select: { id: true, nit: true, concepto: true } } } });
    const bodegas = todas.filter((b) => (!filtro.clienteId || b.clienteId === filtro.clienteId) && (!filtro.bodegaId || b.id === filtro.bodegaId));
    if (!bodegas.length) return { filas: [] as Canal[], ambiguas: 0 };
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
          id: true, pieza: true, pesoKg: true, turno: true, bodega: true, cliente: true, cava: true,
          evento: { select: { sequence: true, canalTipo: true, canalAnimalTipo: true, ordenBeneficio: { select: { reference: true, date: true, cliente: true } } } },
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
        select: { id: true, codigo: true, pesoKg: true, cava: true, bodegaId: true, barcodeExterno: true, productoExterno: true, fechaBeneficio: true, receiptOrder: { select: { receiptNumber: true, processDate: true, bodegaId: true, cliente: { select: { concepto: true } } } } },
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
      filas.push({ id: p.id, tipo: 'canal', codigo: precintoDe(o.reference, turno, p.evento.canalTipo, p.pieza), cliente: b.cliente, bodega: b, producto: PRODUCTO_PIEZA[p.pieza], orden: `OB${o.reference}`, ordenCliente: o.cliente, cava: p.cava, turno, especie: p.evento.canalAnimalTipo?.toUpperCase() ?? null, fechaSacrificio: o.date, kg: Number(p.pesoKg) });
    }
    for (const r of recibidas) {
      const b = bodegas.find((x) => x.id === (r.bodegaId ?? r.receiptOrder.bodegaId));
      if (!b) continue;
      filas.push({ id: r.id, tipo: 'recibida', codigo: r.barcodeExterno ?? `RC${r.receiptOrder.receiptNumber}-${String(r.codigo).padStart(2, '0')}`, cliente: b.cliente, bodega: b, producto: { codigo: 'RC', nombre: r.productoExterno?.toUpperCase() ?? 'CANAL RECIBIDA' }, orden: `RC${r.receiptOrder.receiptNumber}`, ordenCliente: r.receiptOrder.cliente.concepto, cava: r.cava == null ? null : `CAVA ${r.cava}`, turno: null, especie: null, fechaSacrificio: r.fechaBeneficio ?? r.receiptOrder.processDate, kg: Number(r.pesoKg) });
    }
    return { filas, ambiguas };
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

  /** Filas por orden × tipo de pieza (informes y nivel 3), con el desglose por especie del animal. */
  private porOrden(filas: Canal[], hoy: string) {
    const m = new Map<string, { orden: string; tipo: Canal['tipo']; codigo: string; producto: string; ordenCliente: string; bodegas: Set<string>; cavas: Set<string>; especies: Map<string, number>; unidades: number; kg: number; fechaSacrificio: string | null }>();
    for (const f of filas) {
      const k = `${f.producto.codigo}|${f.orden}`;
      const o = m.get(k) ?? { orden: f.orden, tipo: f.tipo, codigo: f.producto.codigo, producto: f.producto.nombre, ordenCliente: f.ordenCliente, bodegas: new Set<string>(), cavas: new Set<string>(), especies: new Map<string, number>(), unidades: 0, kg: 0, fechaSacrificio: null };
      o.bodegas.add(f.bodega.nombre);
      if (f.cava) o.cavas.add(f.cava);
      if (f.especie) o.especies.set(f.especie, (o.especies.get(f.especie) ?? 0) + 1);
      o.unidades += 1;
      o.kg += f.kg;
      o.fechaSacrificio = masAntigua(o.fechaSacrificio, dia(f.fechaSacrificio));
      m.set(k, o);
    }
    return [...m.values()]
      .map((o) => {
        // Unidades de la fila por especie (NOVILLO, VACA, TORO…), de mayor a menor: "3 NOVILLO · 3 VACA · 2 TORO".
        const especies = [...o.especies].map(([especie, unidades]) => ({ especie, unidades })).sort((a, b) => b.unidades - a.unidades || a.especie.localeCompare(b.especie, 'es'));
        return { ...o, bodegas: [...o.bodegas].sort(), cavas: [...o.cavas].sort(), especies, especiesTexto: especies.map((e) => `${e.unidades} ${e.especie}`).join(' · '), kg: r2(o.kg), dias: o.fechaSacrificio ? diasEntre(o.fechaSacrificio, hoy) : null };
      })
      .sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }) || (b.fechaSacrificio ?? '').localeCompare(a.fechaSacrificio ?? '') || b.orden.localeCompare(a.orden, 'es', { numeric: true }));
  }

  /** Nivel 1: por cliente o por bodega. */
  async grupos(ctx: AuthContext, modo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    this.filtroDe(modo);
    const { filas, ambiguas } = await this.existencias(ctx);
    const m = new Map<string, { id: string; nombre: string; nit: string | null; cliente: string; code: number | null; piezas: Set<string>; unidades: number; kg: number }>();
    for (const f of filas) {
      const g = modo === 'cliente' ? { id: f.cliente.id, nombre: f.cliente.concepto, nit: f.cliente.nit, cliente: f.cliente.concepto, code: null } : { id: f.bodega.id, nombre: f.bodega.nombre, nit: null, cliente: f.cliente.concepto, code: f.bodega.code };
      const x = m.get(g.id) ?? { ...g, piezas: new Set<string>(), unidades: 0, kg: 0 };
      x.piezas.add(f.producto.codigo);
      x.unidades += 1;
      x.kg += f.kg;
      m.set(g.id, x);
    }
    const grupos = [...m.values()].map((g) => ({ ...g, productos: g.piezas.size, piezas: undefined, kg: r2(g.kg) })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return { generadoAt: new Date().toISOString(), fecha: plantToday(), modo, grupos, ambiguas, totales: { grupos: grupos.length, unidades: grupos.reduce((s, g) => s + g.unidades, 0), kg: r2(grupos.reduce((s, g) => s + g.kg, 0)) } };
  }

  /** Nivel 2: tipos de pieza del cliente/bodega, más el detalle por orden para los informes. */
  async productos(ctx: AuthContext, modo: string, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    const grupo = await this.grupo(modo as ModoCanales, id);
    const { filas } = await this.existencias(ctx, this.filtroDe(modo, id));
    const hoy = plantToday();
    const m = new Map<string, { codigo: string; producto: string; ordenes: Set<string>; bodegas: Set<string>; unidades: number; kg: number; sacrificioMasAntiguo: string | null }>();
    for (const f of filas) {
      const p = m.get(f.producto.codigo) ?? { codigo: f.producto.codigo, producto: f.producto.nombre, ordenes: new Set<string>(), bodegas: new Set<string>(), unidades: 0, kg: 0, sacrificioMasAntiguo: null };
      p.ordenes.add(f.orden);
      p.bodegas.add(f.bodega.nombre);
      p.unidades += 1;
      p.kg += f.kg;
      p.sacrificioMasAntiguo = masAntigua(p.sacrificioMasAntiguo, dia(f.fechaSacrificio));
      m.set(f.producto.codigo, p);
    }
    const productos = [...m.values()].map((p) => ({ ...p, ordenes: p.ordenes.size, bodegas: [...p.bodegas].sort(), kg: r2(p.kg), diasMasAntigua: p.sacrificioMasAntiguo ? diasEntre(p.sacrificioMasAntiguo, hoy) : null })).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }));
    const detalle = this.porOrden(filas, hoy);
    return { generadoAt: new Date().toISOString(), fecha: hoy, modo, grupo, productos, detalle, totales: { productos: productos.length, ordenes: detalle.length, unidades: filas.length, kg: r2(filas.reduce((s, f) => s + f.kg, 0)) } };
  }

  /** Nivel 3: órdenes (OB/RC) de un tipo de pieza. */
  async ordenes(ctx: AuthContext, modo: string, id: string, codigo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    const grupo = await this.grupo(modo as ModoCanales, id);
    const { filas } = await this.existencias(ctx, this.filtroDe(modo, id));
    const del = filas.filter((f) => f.producto.codigo === codigo);
    const hoy = plantToday();
    const ordenes = this.porOrden(del, hoy);
    return { generadoAt: new Date().toISOString(), fecha: hoy, modo, grupo, producto: del[0]?.producto ?? { codigo, nombre: Object.values(PRODUCTO_PIEZA).find((p) => p.codigo === codigo)?.nombre ?? (codigo === 'RC' ? 'CANAL RECIBIDA' : '') }, ordenes, totales: { ordenes: ordenes.length, unidades: del.length, kg: r2(del.reduce((s, f) => s + f.kg, 0)) } };
  }

  /** Nivel 4: las piezas (precintos) de la orden. */
  async piezas(ctx: AuthContext, modo: string, id: string, codigo: string, orden: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_CANALES);
    const grupo = await this.grupo(modo as ModoCanales, id);
    const { filas } = await this.existencias(ctx, this.filtroDe(modo, id));
    const del = filas.filter((f) => f.producto.codigo === codigo && f.orden === orden.toUpperCase());
    const hoy = plantToday();
    const piezas = del
      .map((f) => ({ id: f.id, tipo: f.tipo, codigo: f.codigo, turno: f.turno, especie: f.especie, bodega: f.bodega, cava: f.cava, kg: r2(f.kg), fechaSacrificio: dia(f.fechaSacrificio), dias: f.fechaSacrificio ? diasEntre(dia(f.fechaSacrificio)!, hoy) : null }))
      .sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }));
    return { generadoAt: new Date().toISOString(), fecha: hoy, modo, grupo, producto: del[0]?.producto ?? { codigo, nombre: '' }, orden: orden.toUpperCase(), ordenCliente: del[0]?.ordenCliente ?? null, piezas, totales: { piezas: piezas.length, kg: r2(piezas.reduce((s, p) => s + p.kg, 0)) } };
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
            return { id: remision.id, tbb: remision.tbbNumber, creadaAt: remision.createdAt.toISOString(), piezas: filas.length, kg: r2(filas.reduce((s, f) => s + f.kg, 0)), origen: `${origen.cliente.concepto} · ${nombreBodega(origen)}`, destino: `${destino.cliente.concepto} · ${nombreBodega(destino)}`, cambiaDueno: origen.clienteId !== destino.clienteId };
          },
          { timeout: 30_000 },
        );
      } catch (err) {
        if (intento < 3 && err instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(err.code)) continue;
        throw err;
      }
    }
  }
}
