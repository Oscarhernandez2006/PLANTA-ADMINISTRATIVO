import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantToday } from '../../common/plant-date';
import { dia, diasEntre, existenciasProductos, masAntigua, r2, type Existencia } from './existencias';

export const MODULO_GENERAL_PRODUCTOS = '/inventario/general-productos';

/*
 * 08B Inventario → 01.8.1 General productos: las existencias de productos empacados que hay en
 * planta, por cliente → producto → orden (OP/OC/RP) → código de barras. Misma regla que la
 * estación (PLANTA `inventarios.generalProductos*`), ver `existencias.ts`.
 */

@Injectable()
export class GeneralProductosService {
  constructor(private readonly prisma: PrismaService) {}

  private async cliente(id: string) {
    const c = await this.prisma.cliente.findUnique({ where: { id }, select: { id: true, nit: true, concepto: true } });
    if (!c) throw new NotFoundException('Cliente no encontrado.');
    return c;
  }

  /** Nivel 1: existencias (unidades y kg) por cliente. */
  async clientes(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const filas = await existenciasProductos(this.prisma, ctx);
    const m = new Map<string, { clienteId: string; nit: string | null; cliente: string; productos: Set<string>; unidades: number; kg: number }>();
    for (const f of filas) {
      const c = m.get(f.cliente.id) ?? { clienteId: f.cliente.id, nit: f.cliente.nit, cliente: f.cliente.concepto, productos: new Set<string>(), unidades: 0, kg: 0 };
      c.productos.add(f.producto.codigo);
      c.unidades += f.unidades;
      c.kg += f.kg;
      m.set(f.cliente.id, c);
    }
    const clientes = [...m.values()].map((c) => ({ ...c, productos: c.productos.size, kg: r2(c.kg) })).sort((a, b) => a.cliente.localeCompare(b.cliente, 'es'));
    return { generadoAt: new Date().toISOString(), fecha: plantToday(), clientes, totales: { clientes: clientes.length, unidades: clientes.reduce((s, c) => s + c.unidades, 0), kg: r2(clientes.reduce((s, c) => s + c.kg, 0)) } };
  }

  /** Nivel 2: existencias de un cliente consolidadas por producto. */
  async productos(ctx: AuthContext, clienteId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const cliente = await this.cliente(clienteId);
    const filas = await existenciasProductos(this.prisma, ctx, { clienteId });
    const hoy = plantToday();
    const m = new Map<string, { codigo: string; producto: string; categoria: string | null; ordenes: Set<string>; bodegas: Set<string>; unidades: number; kg: number; vencidasKg: number; porVencerKg: number; proximoVencimiento: string | null }>();
    for (const f of filas) {
      const p = m.get(f.producto.codigo) ?? { codigo: f.producto.codigo, producto: f.producto.nombre, categoria: f.producto.categoria, ordenes: new Set<string>(), bodegas: new Set<string>(), unidades: 0, kg: 0, vencidasKg: 0, porVencerKg: 0, proximoVencimiento: null };
      p.ordenes.add(f.orden);
      p.bodegas.add(f.bodega.nombre);
      p.unidades += f.unidades;
      p.kg += f.kg;
      const v = dia(f.fechaVencimiento);
      if (v) {
        if (v < hoy) p.vencidasKg += f.kg;
        else if (diasEntre(hoy, v) <= 3) p.porVencerKg += f.kg;
        p.proximoVencimiento = masAntigua(p.proximoVencimiento, v);
      }
      m.set(f.producto.codigo, p);
    }
    const productos = [...m.values()].map((p) => ({ ...p, ordenes: p.ordenes.size, bodegas: [...p.bodegas].sort(), kg: r2(p.kg), vencidasKg: r2(p.vencidasKg), porVencerKg: r2(p.porVencerKg) })).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }));
    return { generadoAt: new Date().toISOString(), fecha: hoy, cliente, productos, totales: { productos: productos.length, unidades: productos.reduce((s, p) => s + p.unidades, 0), kg: r2(productos.reduce((s, p) => s + p.kg, 0)) } };
  }

  /** Nivel 3: existencias de un producto del cliente por orden (OP/OC/RP), con fechas y días para vencer. */
  async ordenes(ctx: AuthContext, clienteId: string, codigo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const cliente = await this.cliente(clienteId);
    const filas = (await existenciasProductos(this.prisma, ctx, { clienteId })).filter((f) => f.producto.codigo === codigo);
    const producto = filas[0]?.producto ?? (await this.prisma.product.findFirst({ where: { plantId: ctx.plantId, codigo }, select: { codigo: true, nombre: true, categoria: true } }));
    if (!producto) throw new NotFoundException('Producto no encontrado.');
    const hoy = plantToday();
    const m = new Map<string, { orden: string; tipo: Existencia['tipo']; bodegas: Set<string>; unidades: number; kg: number; fechaSacrificio: string | null; fechaProduccion: string | null; fechaVencimiento: string | null }>();
    for (const f of filas) {
      const o = m.get(f.orden) ?? { orden: f.orden, tipo: f.tipo, bodegas: new Set<string>(), unidades: 0, kg: 0, fechaSacrificio: null, fechaProduccion: null, fechaVencimiento: null };
      o.bodegas.add(f.bodega.nombre);
      o.unidades += f.unidades;
      o.kg += f.kg;
      o.fechaSacrificio = masAntigua(o.fechaSacrificio, dia(f.fechaSacrificio));
      o.fechaProduccion = masAntigua(o.fechaProduccion, dia(f.fechaProduccion));
      o.fechaVencimiento = masAntigua(o.fechaVencimiento, dia(f.fechaVencimiento));
      m.set(f.orden, o);
    }
    const ordenes = [...m.values()]
      .map((o) => ({ ...o, bodegas: [...o.bodegas].sort(), kg: r2(o.kg), dias: o.fechaVencimiento ? diasEntre(hoy, o.fechaVencimiento) : null }))
      .sort((a, b) => (a.fechaVencimiento ?? '9999').localeCompare(b.fechaVencimiento ?? '9999') || a.orden.localeCompare(b.orden, 'es', { numeric: true }));
    return { generadoAt: new Date().toISOString(), fecha: hoy, cliente, producto, ordenes, totales: { ordenes: ordenes.length, unidades: ordenes.reduce((s, o) => s + o.unidades, 0), kg: r2(ordenes.reduce((s, o) => s + o.kg, 0)) } };
  }

  /** Nivel 4: las canastillas cerradas (código QR) de un producto del cliente en una orden; en posta, cada ítem del recibo. */
  async empaques(ctx: AuthContext, clienteId: string, codigo: string, orden: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const cliente = await this.cliente(clienteId);
    const filas = (await existenciasProductos(this.prisma, ctx, { clienteId })).filter((f) => f.producto.codigo === codigo && f.orden === orden.toUpperCase());
    const hoy = plantToday();
    const m = new Map<string, { id: string; tipo: Existencia['tipo']; codigo: string | null; canastilla: string | null; bodega: string; unidades: number; kg: number; fechaSacrificio: string | null; fechaProduccion: string | null; fechaVencimiento: string | null }>();
    for (const f of filas) {
      const k = f.canastillaId ?? f.id;
      const e = m.get(k) ?? { id: k, tipo: f.tipo, codigo: f.canastillaId ? f.canastilla : f.codigo, canastilla: f.canastillaId ? f.canastilla : null, bodega: f.bodega.nombre, unidades: 0, kg: 0, fechaSacrificio: null, fechaProduccion: null, fechaVencimiento: null };
      e.unidades += f.unidades;
      e.kg += f.kg;
      e.fechaSacrificio = masAntigua(e.fechaSacrificio, dia(f.fechaSacrificio));
      e.fechaProduccion = masAntigua(e.fechaProduccion, dia(f.fechaProduccion));
      e.fechaVencimiento = masAntigua(e.fechaVencimiento, dia(f.fechaVencimiento));
      m.set(k, e);
    }
    const empaques = [...m.values()]
      .map((e) => ({ ...e, kg: r2(e.kg), dias: e.fechaVencimiento ? diasEntre(hoy, e.fechaVencimiento) : null }))
      .sort((a, b) => (a.codigo ?? '').localeCompare(b.codigo ?? '', 'es', { numeric: true }));
    return { generadoAt: new Date().toISOString(), fecha: hoy, cliente, producto: filas[0]?.producto ?? { codigo, nombre: '', categoria: null }, orden: orden.toUpperCase(), empaques, totales: { empaques: empaques.length, unidades: empaques.reduce((s, e) => s + e.unidades, 0), kg: r2(empaques.reduce((s, e) => s + e.kg, 0)) } };
  }
}
