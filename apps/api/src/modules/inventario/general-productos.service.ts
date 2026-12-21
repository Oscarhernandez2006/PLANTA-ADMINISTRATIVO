import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { dia, diasEntre, existenciasProductos, masAntigua, r2, type Existencia } from './existencias';

export const MODULO_GENERAL_PRODUCTOS = '/inventario/general-productos';

/*
 * 08B Inventario → 01.8.1 General productos · 2.0: las existencias de productos empacados que hay
 * en planta, por cliente → producto → orden (OP/OC/RP) → código de barras (misma regla que la
 * estación, ver `existencias.ts`), con resumen y avisos en cada nivel (vencidas, por vencer, edad),
 * rotación por producto (última entrada / salida, salida 7 días, cobertura), desglose por bodega,
 * FEFO, kardex de movimientos (entradas, despacho, proceso, eliminaciones, TBB), inventario a una
 * fecha y comparación entre fechas, y resumen para el inicio.
 */

const DIAS_POR_VENCER = 3;
const DIAS_VIEJO = 15;
const TRAMOS_EDAD = [
  { clave: 'd0_3', etiqueta: '0–3 días', min: 0, max: 3 },
  { clave: 'd4_7', etiqueta: '4–7 días', min: 4, max: 7 },
  { clave: 'd8_15', etiqueta: '8–15 días', min: 8, max: 15 },
  { clave: 'mas15', etiqueta: '> 15 días', min: 16, max: 99_999 },
] as const;
const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const r1 = (n: number) => Math.round(n * 10) / 10;
const edadDe = (f: Existencia, hoy: string) => {
  const base = dia(f.fechaProduccion) ?? dia(f.entradaAt);
  return base ? Math.max(0, diasEntre(base, hoy)) : null;
};

/** Resumen de un conjunto de existencias (cualquier nivel). */
function resumir(filas: Existencia[], hoy: string) {
  const kg = (xs: Existencia[]) => r2(xs.reduce((s, f) => s + f.kg, 0));
  const unds = (xs: Existencia[]) => xs.reduce((s, f) => s + f.unidades, 0);
  const venc = (f: Existencia) => dia(f.fechaVencimiento);
  const vencidas = filas.filter((f) => venc(f) && venc(f)! < hoy);
  const porVencer = filas.filter((f) => venc(f) && venc(f)! >= hoy && diasEntre(hoy, venc(f)!) <= DIAS_POR_VENCER);
  const sinFecha = filas.filter((f) => !venc(f));
  const edades = filas.map((f) => ({ f, e: edadDe(f, hoy) })).filter((x): x is { f: Existencia; e: number } => x.e != null);
  const tipos: Record<Existencia['tipo'], { unidades: number; kg: number }> = { desposte: { unidades: 0, kg: 0 }, acondicionamiento: { unidades: 0, kg: 0 }, posta: { unidades: 0, kg: 0 } };
  for (const f of filas) {
    tipos[f.tipo].unidades += f.unidades;
    tipos[f.tipo].kg = r2(tipos[f.tipo].kg + f.kg);
  }
  const viejas = edades.filter((x) => x.e > DIAS_VIEJO).map((x) => x.f);
  return {
    unidades: unds(filas),
    kg: kg(filas),
    canastillas: new Set(filas.map((f) => f.canastillaId ?? f.id)).size,
    bodegas: new Set(filas.map((f) => f.bodega.id)).size,
    productos: new Set(filas.map((f) => `${f.cliente.id}|${f.producto.codigo}`)).size,
    tipos,
    vencidas: { unidades: unds(vencidas), kg: kg(vencidas) },
    porVencer: { unidades: unds(porVencer), kg: kg(porVencer) },
    sinFecha: { unidades: unds(sinFecha), kg: kg(sinFecha) },
    edadProm: edades.length ? r1(edades.reduce((s, x) => s + x.e * x.f.kg, 0) / Math.max(1, edades.reduce((s, x) => s + x.f.kg, 0))) : null,
    edadMax: edades.length ? Math.max(...edades.map((x) => x.e)) : null,
    viejas: { unidades: unds(viejas), kg: kg(viejas) },
    tramosEdad: TRAMOS_EDAD.map((t) => {
      const xs = edades.filter((x) => x.e >= t.min && x.e <= t.max).map((x) => x.f);
      return { clave: t.clave, etiqueta: t.etiqueta, unidades: unds(xs), kg: kg(xs) };
    }),
    proximoVencimiento: filas.reduce<string | null>((m, f) => masAntigua(m, venc(f)), null),
  };
}

type Movimiento = { fecha: Date; clase: 'entrada' | 'despacho' | 'proceso' | 'eliminacion' | 'tbb'; producto_codigo: string; producto: string; unidades: number; kg: number; referencia: string | null; ref_id: string | null; detalle: string | null };

@Injectable()
export class GeneralProductosService {
  constructor(private readonly prisma: PrismaService) {}

  private async cliente(id: string) {
    const c = await this.prisma.cliente.findUnique({ where: { id }, select: { id: true, nit: true, concepto: true } });
    if (!c) throw new NotFoundException('Cliente no encontrado.');
    return c;
  }

  private porBodegaDe(filas: Existencia[]) {
    const m = new Map<string, { bodegaId: string; bodega: string; code: number; unidades: number; kg: number }>();
    for (const f of filas) {
      const b = m.get(f.bodega.id) ?? { bodegaId: f.bodega.id, bodega: f.bodega.nombre, code: f.bodega.code, unidades: 0, kg: 0 };
      b.unidades += f.unidades;
      b.kg = r2(b.kg + f.kg);
      m.set(f.bodega.id, b);
    }
    return [...m.values()].sort((a, b) => b.kg - a.kg);
  }

  /** Salidas (despacho + proceso) de los últimos N días, última salida/entrada y canastillas abiertas por producto del cliente. */
  private async rotacion(ctx: AuthContext, clienteId: string, dias = 7) {
    const desde = new Date(Date.now() - dias * 86_400_000);
    const filas = await this.prisma.$queryRaw<{ product_id: string; salida_kg: number; salida_unds: number; ultima_salida: Date | null; ultima_entrada: Date | null; abiertas: number }[]>`
      with sal as (
        select c.product_id, i.neto_kg kg, i.unds, i.created_at at from dispatch_product_item i join rotulado_canastilla c on c.id = i.canastilla_id join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where dc.cliente_id = ${clienteId}::uuid
        union all select c.product_id, i.neto_kg, i.unds, i.created_at from dispatch_product_item i join acondicionamiento_canastilla c on c.id = i.acond_canastilla_id join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where dc.cliente_id = ${clienteId}::uuid
        union all select p.product_id, i.neto_kg, i.unds, i.created_at from dispatch_product_item i join posta_receipt_item p on p.id = i.posta_item_id join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where dc.cliente_id = ${clienteId}::uuid
        union all select c.product_id, i.neto_kg, i.unds, i.created_at from transfer_order_item i join rotulado_canastilla c on c.id = i.canastilla_id join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where ot.cliente_id = ${clienteId}::uuid
        union all select c.product_id, i.neto_kg, i.unds, i.created_at from transfer_order_item i join acondicionamiento_canastilla c on c.id = i.acond_canastilla_id join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where ot.cliente_id = ${clienteId}::uuid
        union all select p.product_id, i.neto_kg, i.unds, i.created_at from transfer_order_item i join posta_receipt_item p on p.id = i.posta_item_id join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where ot.cliente_id = ${clienteId}::uuid
      ), ent as (
        select c.product_id, c.cerrada_at at from rotulado_canastilla c join production_order op on op.id = c.production_order_id where op.cliente_id = ${clienteId}::uuid and c.cerrada_at is not null
        union all select c.product_id, c.cerrada_at from acondicionamiento_canastilla c join conditioning_order oc on oc.id = c.conditioning_order_id where oc.cliente_id = ${clienteId}::uuid and c.cerrada_at is not null
      ), ab as (
        select c.product_id, count(*)::int n from rotulado_canastilla c join production_order op on op.id = c.production_order_id where op.cliente_id = ${clienteId}::uuid and c.cerrada_at is null and exists (select 1 from rotulado_etiqueta e where e.canastilla_id = c.id and e.deleted_at is null) group by c.product_id
      )
      select p.id product_id,
             coalesce((select sum(kg) from sal where sal.product_id = p.id and sal.at >= ${desde}), 0)::float salida_kg,
             coalesce((select sum(unds) from sal where sal.product_id = p.id and sal.at >= ${desde}), 0)::int salida_unds,
             (select max(at) from sal where sal.product_id = p.id) ultima_salida,
             (select max(at) from ent where ent.product_id = p.id) ultima_entrada,
             coalesce((select n from ab where ab.product_id = p.id), 0)::int abiertas
      from product p where p.plant_id = ${ctx.plantId}::uuid`;
    return new Map(filas.map((f) => [f.product_id, { salidaKg: r2(Number(f.salida_kg)), salidaUnds: Number(f.salida_unds), ultimaSalida: f.ultima_salida?.toISOString() ?? null, ultimaEntrada: f.ultima_entrada?.toISOString() ?? null, abiertas: Number(f.abiertas) }]));
  }

  /** FEFO roto por producto: en los últimos 7 días salieron canastillas con vencimiento posterior al más antiguo que sigue en inventario. */
  private async fefo(clienteId: string, productos: { productId: string; vencMin: string | null }[]) {
    const con = productos.filter((p) => p.vencMin);
    if (!con.length) return new Map<string, number>();
    const desde = new Date(Date.now() - 7 * 86_400_000);
    const filas = await this.prisma.$queryRaw<{ product_id: string; canastilla_id: string; venc: Date }[]>`
      select c.product_id, c.id canastilla_id, min(e.fecha_vencimiento) venc
      from dispatch_product_item i join rotulado_canastilla c on c.id = i.canastilla_id join rotulado_etiqueta e on e.canastilla_id = c.id and e.deleted_at is null
        join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null
      where dc.cliente_id = ${clienteId}::uuid and i.created_at >= ${desde} and c.product_id = any(${con.map((p) => p.productId)}::uuid[])
      group by c.product_id, c.id`;
    const roto = new Map<string, number>();
    for (const f of filas) {
      const p = con.find((x) => x.productId === f.product_id);
      if (p?.vencMin && f.venc && dia(f.venc)! > p.vencMin) roto.set(f.product_id, (roto.get(f.product_id) ?? 0) + 1);
    }
    return roto;
  }

  /** Nivel 1: existencias (unidades y kg) por cliente, con resumen y avisos. */
  async clientes(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const hoy = plantToday();
    const filas = await existenciasProductos(this.prisma, ctx);
    const m = new Map<string, { clienteId: string; nit: string | null; cliente: string; filas: Existencia[] }>();
    for (const f of filas) (m.get(f.cliente.id) ?? m.set(f.cliente.id, { clienteId: f.cliente.id, nit: f.cliente.nit, cliente: f.cliente.concepto, filas: [] }).get(f.cliente.id)!).filas.push(f);
    const clientes = [...m.values()]
      .map((c) => {
        const r = resumir(c.filas, hoy);
        return { clienteId: c.clienteId, nit: c.nit, cliente: c.cliente, productos: r.productos, unidades: r.unidades, kg: r.kg, canastillas: r.canastillas, bodegas: this.porBodegaDe(c.filas), tipos: r.tipos, vencidas: r.vencidas, porVencer: r.porVencer, sinFecha: r.sinFecha, viejas: r.viejas, edadProm: r.edadProm, edadMax: r.edadMax, proximoVencimiento: r.proximoVencimiento };
      })
      .sort((a, b) => a.cliente.localeCompare(b.cliente, 'es'));
    return { generadoAt: new Date().toISOString(), fecha: hoy, diasPorVencer: DIAS_POR_VENCER, diasViejo: DIAS_VIEJO, clientes, resumen: resumir(filas, hoy), totales: { clientes: clientes.length, unidades: clientes.reduce((s, c) => s + c.unidades, 0), kg: r2(clientes.reduce((s, c) => s + c.kg, 0)) } };
  }

  /** Nivel 2: existencias de un cliente consolidadas por producto, con edad, rotación, bodegas y FEFO. */
  async productos(ctx: AuthContext, clienteId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const cliente = await this.cliente(clienteId);
    const hoy = plantToday();
    const [filas, rot] = await Promise.all([existenciasProductos(this.prisma, ctx, { clienteId }), this.rotacion(ctx, clienteId)]);
    const m = new Map<string, { productId: string; codigo: string; producto: string; categoria: string | null; filas: Existencia[] }>();
    for (const f of filas) (m.get(f.producto.codigo) ?? m.set(f.producto.codigo, { productId: f.producto.id, codigo: f.producto.codigo, producto: f.producto.nombre, categoria: f.producto.categoria, filas: [] }).get(f.producto.codigo)!).filas.push(f);
    const base = [...m.values()].map((p) => ({ ...p, r: resumir(p.filas, hoy) }));
    const roto = await this.fefo(clienteId, base.map((p) => ({ productId: p.productId, vencMin: p.r.proximoVencimiento })));
    const productos = base
      .map((p) => {
        const r = p.r;
        const x = rot.get(p.productId);
        const salidaDia = x ? x.salidaKg / 7 : 0;
        const diasSinSalida = x?.ultimaSalida ? diasEntre(x.ultimaSalida.slice(0, 10), hoy) : null;
        const avisos: { texto: string; grave: boolean }[] = [];
        if (r.vencidas.kg) avisos.push({ texto: `${r.vencidas.unidades} ${r.vencidas.unidades === 1 ? 'pieza vencida' : 'piezas vencidas'} (${r.vencidas.kg} kg).`, grave: true });
        if (r.porVencer.kg) avisos.push({ texto: `${r.porVencer.unidades} ${r.porVencer.unidades === 1 ? 'pieza vence' : 'piezas vencen'} en ${DIAS_POR_VENCER} días o menos (${r.porVencer.kg} kg).`, grave: false });
        if (r.viejas.kg) avisos.push({ texto: `${r.viejas.kg} kg con más de ${DIAS_VIEJO} días en inventario.`, grave: false });
        if (diasSinSalida == null && r.edadMax != null && r.edadMax > 7) avisos.push({ texto: 'Nunca ha salido producto de este código.', grave: false });
        else if (diasSinSalida != null && diasSinSalida > 7) avisos.push({ texto: `Sin salida hace ${diasSinSalida} días.`, grave: false });
        const fr = roto.get(p.productId) ?? 0;
        if (fr) avisos.push({ texto: `FEFO roto: ${fr} ${fr === 1 ? 'canastilla salió' : 'canastillas salieron'} con vencimiento posterior al más antiguo que queda.`, grave: false });
        if (x?.abiertas) avisos.push({ texto: `${x.abiertas} ${x.abiertas === 1 ? 'canastilla abierta' : 'canastillas abiertas'} con piezas (pendientes, no cuentan aquí).`, grave: false });
        return {
          codigo: p.codigo,
          producto: p.producto,
          categoria: p.categoria,
          ordenes: new Set(p.filas.map((f) => f.orden)).size,
          bodegas: [...new Set(p.filas.map((f) => f.bodega.nombre))].sort(),
          porBodega: this.porBodegaDe(p.filas),
          unidades: r.unidades,
          kg: r.kg,
          canastillas: r.canastillas,
          tipos: r.tipos,
          vencidasKg: r.vencidas.kg,
          vencidasUnds: r.vencidas.unidades,
          porVencerKg: r.porVencer.kg,
          porVencerUnds: r.porVencer.unidades,
          sinFechaKg: r.sinFecha.kg,
          proximoVencimiento: r.proximoVencimiento,
          edadProm: r.edadProm,
          edadMax: r.edadMax,
          tramosEdad: r.tramosEdad,
          viejasKg: r.viejas.kg,
          ultimaEntrada: x?.ultimaEntrada ?? null,
          ultimaSalida: x?.ultimaSalida ?? null,
          salida7Kg: x?.salidaKg ?? 0,
          salida7Unds: x?.salidaUnds ?? 0,
          /** Días que alcanza el inventario al ritmo de salida de los últimos 7 días (null = sin salidas). */
          cobertura: salidaDia > 0 ? r1(r.kg / salidaDia) : null,
          sinSalida7: diasSinSalida == null || diasSinSalida > 7,
          fefoRoto: fr,
          abiertas: x?.abiertas ?? 0,
          avisos,
        };
      })
      .sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }));
    return { generadoAt: new Date().toISOString(), fecha: hoy, diasPorVencer: DIAS_POR_VENCER, diasViejo: DIAS_VIEJO, cliente, productos, resumen: resumir(filas, hoy), totales: { productos: productos.length, unidades: productos.reduce((s, p) => s + p.unidades, 0), kg: r2(productos.reduce((s, p) => s + p.kg, 0)) } };
  }

  /** Nivel 3: existencias de un producto del cliente por orden (OP/OC/RP), con fechas, días para vencer, edad, bodegas y orden FEFO. */
  async ordenes(ctx: AuthContext, clienteId: string, codigo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const cliente = await this.cliente(clienteId);
    const filas = (await existenciasProductos(this.prisma, ctx, { clienteId })).filter((f) => f.producto.codigo === codigo);
    const producto = filas[0]?.producto ?? (await this.prisma.product.findFirst({ where: { plantId: ctx.plantId, codigo }, select: { id: true, codigo: true, nombre: true, categoria: true } }));
    if (!producto) throw new NotFoundException('Producto no encontrado.');
    const hoy = plantToday();
    const vencMin = filas.reduce<string | null>((m, f) => masAntigua(m, dia(f.fechaVencimiento)), null);
    const [rot, roto] = await Promise.all([this.rotacion(ctx, clienteId), this.fefo(clienteId, [{ productId: producto.id, vencMin }])]);
    const m = new Map<string, { orden: string; tipo: Existencia['tipo']; ordenCliente: string; filas: Existencia[] }>();
    for (const f of filas) (m.get(f.orden) ?? m.set(f.orden, { orden: f.orden, tipo: f.tipo, ordenCliente: f.ordenCliente, filas: [] }).get(f.orden)!).filas.push(f);
    const ordenes = [...m.values()]
      .map((o) => {
        const r = resumir(o.filas, hoy);
        const fechaVencimiento = r.proximoVencimiento;
        return {
          orden: o.orden,
          tipo: o.tipo,
          ordenCliente: o.ordenCliente,
          bodegas: [...new Set(o.filas.map((f) => f.bodega.nombre))].sort(),
          porBodega: this.porBodegaDe(o.filas),
          unidades: r.unidades,
          kg: r.kg,
          canastillas: r.canastillas,
          fechaSacrificio: o.filas.reduce<string | null>((x, f) => masAntigua(x, dia(f.fechaSacrificio)), null),
          fechaProceso: o.filas.reduce<string | null>((x, f) => masAntigua(x, dia(f.fechaProceso)), null),
          fechaProduccion: o.filas.reduce<string | null>((x, f) => masAntigua(x, dia(f.fechaProduccion)), null),
          fechaVencimiento,
          dias: fechaVencimiento ? diasEntre(hoy, fechaVencimiento) : null,
          edadProm: r.edadProm,
          edadMax: r.edadMax,
          vencidasKg: r.vencidas.kg,
          porVencerKg: r.porVencer.kg,
          /** La orden se produjo para otro cliente distinto del dueño del inventario. */
          otroCliente: o.ordenCliente !== cliente.concepto,
        };
      })
      .sort((a, b) => (a.fechaVencimiento ?? '9999').localeCompare(b.fechaVencimiento ?? '9999') || a.orden.localeCompare(b.orden, 'es', { numeric: true }))
      .map((o, k) => ({ ...o, fefo: k + 1 }));
    const x = rot.get(producto.id);
    const r = resumir(filas, hoy);
    return {
      generadoAt: new Date().toISOString(),
      fecha: hoy,
      diasPorVencer: DIAS_POR_VENCER,
      diasViejo: DIAS_VIEJO,
      cliente,
      producto: { codigo: producto.codigo, nombre: producto.nombre, categoria: producto.categoria },
      ordenes,
      resumen: r,
      rotacion: { ultimaEntrada: x?.ultimaEntrada ?? null, ultimaSalida: x?.ultimaSalida ?? null, salida7Kg: x?.salidaKg ?? 0, salida7Unds: x?.salidaUnds ?? 0, cobertura: x && x.salidaKg > 0 ? r1(r.kg / (x.salidaKg / 7)) : null, abiertas: x?.abiertas ?? 0, fefoRoto: roto.get(producto.id) ?? 0 },
      totales: { ordenes: ordenes.length, unidades: ordenes.reduce((s, o) => s + o.unidades, 0), kg: r2(ordenes.reduce((s, o) => s + o.kg, 0)) },
    };
  }

  /** Nivel 4: las canastillas cerradas (código QR) de un producto del cliente en una orden; en posta, cada ítem del recibo. Con edad, bodega, orden FEFO y recorrido TBB. */
  async empaques(ctx: AuthContext, clienteId: string, codigo: string, orden: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const cliente = await this.cliente(clienteId);
    const filas = (await existenciasProductos(this.prisma, ctx, { clienteId })).filter((f) => f.producto.codigo === codigo && f.orden === orden.toUpperCase());
    const hoy = plantToday();
    const m = new Map<string, { id: string; tipo: Existencia['tipo']; codigo: string | null; canastilla: string | null; bodegaId: string; bodega: string; filas: Existencia[]; etiquetaIds: string[] }>();
    for (const f of filas) {
      const k = f.canastillaId ?? f.id;
      const e = m.get(k) ?? { id: k, tipo: f.tipo, codigo: f.canastillaId ? f.canastilla : f.codigo, canastilla: f.canastillaId ? f.canastilla : null, bodegaId: f.bodega.id, bodega: f.bodega.nombre, filas: [], etiquetaIds: [] };
      e.filas.push(f);
      if (f.tipo !== 'posta') e.etiquetaIds.push(f.id);
      m.set(k, e);
    }
    // Recorrido TBB de cada canastilla (por sus etiquetas o, en posta, por el ítem del recibo).
    const etiquetaIds = [...m.values()].flatMap((e) => e.etiquetaIds);
    const postaIds = [...m.values()].filter((e) => e.tipo === 'posta').map((e) => e.id);
    const tbb = etiquetaIds.length || postaIds.length
      ? await this.prisma.bodegaTransferItem.findMany({
          where: { OR: [...(etiquetaIds.length ? [{ etiquetaId: { in: etiquetaIds } }, { acondEtiquetaId: { in: etiquetaIds } }] : []), ...(postaIds.length ? [{ postaReceiptItemId: { in: postaIds } }] : [])] },
          select: { etiquetaId: true, acondEtiquetaId: true, postaReceiptItemId: true, bodegaTransfer: { select: { id: true, tbbNumber: true, createdAt: true, origenBodega: { select: { nombre: true } }, destinoBodega: { select: { nombre: true } } } } },
        })
      : [];
    const etiquetaACanastilla = new Map<string, string>();
    for (const e of m.values()) for (const id of e.etiquetaIds) etiquetaACanastilla.set(id, e.id);
    const recorrido = new Map<string, Map<string, { tbb: number; fecha: string; origen: string; destino: string }>>();
    for (const t of tbb) {
      const k = t.postaReceiptItemId ?? etiquetaACanastilla.get(t.etiquetaId ?? t.acondEtiquetaId ?? '');
      if (!k) continue;
      const r = recorrido.get(k) ?? recorrido.set(k, new Map()).get(k)!;
      r.set(t.bodegaTransfer.id, { tbb: t.bodegaTransfer.tbbNumber, fecha: t.bodegaTransfer.createdAt.toISOString(), origen: t.bodegaTransfer.origenBodega.nombre, destino: t.bodegaTransfer.destinoBodega.nombre });
    }
    const empaques = [...m.values()]
      .map((e) => {
        const r = resumir(e.filas, hoy);
        const fechaVencimiento = r.proximoVencimiento;
        return {
          id: e.id,
          tipo: e.tipo,
          codigo: e.codigo,
          canastilla: e.canastilla,
          canastillaId: e.tipo === 'posta' ? e.id : (e.filas[0].canastillaId ?? null),
          bodegaId: e.bodegaId,
          bodega: e.bodega,
          unidades: r.unidades,
          kg: r.kg,
          fechaSacrificio: e.filas.reduce<string | null>((x, f) => masAntigua(x, dia(f.fechaSacrificio)), null),
          fechaProceso: e.filas.reduce<string | null>((x, f) => masAntigua(x, dia(f.fechaProceso)), null),
          fechaProduccion: e.filas.reduce<string | null>((x, f) => masAntigua(x, dia(f.fechaProduccion)), null),
          fechaVencimiento,
          dias: fechaVencimiento ? diasEntre(hoy, fechaVencimiento) : null,
          entradaAt: e.filas[0].entradaAt?.toISOString() ?? null,
          edad: r.edadMax,
          recorrido: [...(recorrido.get(e.id)?.values() ?? [])].sort((a, b) => a.fecha.localeCompare(b.fecha)),
        };
      })
      .sort((a, b) => (a.fechaVencimiento ?? '9999').localeCompare(b.fechaVencimiento ?? '9999') || (a.codigo ?? '').localeCompare(b.codigo ?? '', 'es', { numeric: true }))
      .map((e, k) => ({ ...e, fefo: k + 1 }));
    return { generadoAt: new Date().toISOString(), fecha: hoy, diasPorVencer: DIAS_POR_VENCER, cliente, producto: filas[0]?.producto ?? { codigo, nombre: '', categoria: null }, orden: orden.toUpperCase(), empaques, resumen: resumir(filas, hoy), totales: { empaques: empaques.length, unidades: empaques.reduce((s, e) => s + e.unidades, 0), kg: r2(empaques.reduce((s, e) => s + e.kg, 0)) } };
  }

  /** Kardex: movimientos del inventario del cliente (o de un producto) en los últimos N días, con saldo diario reconstruido hacia atrás desde la existencia actual. */
  async kardex(ctx: AuthContext, clienteId: string, codigo?: string, dias = 30) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const cliente = await this.cliente(clienteId);
    const hoy = plantToday();
    const n = Math.min(90, Math.max(7, dias));
    const desde = new Date(Date.parse(hoy) - n * 86_400_000);
    const cod = codigo?.trim() || null;
    const movs = await this.prisma.$queryRaw<Movimiento[]>`
      with ent as (
        select c.cerrada_at fecha, 'entrada'::text clase, pr.codigo producto_codigo, pr.nombre producto, coalesce(c.unds, (select count(*) from rotulado_etiqueta e where e.canastilla_id = c.id and e.deleted_at is null))::int unidades, coalesce(c.neto_kg, (select sum(e.neto_kg) from rotulado_etiqueta e where e.canastilla_id = c.id and e.deleted_at is null), 0)::float kg, 'OP' || op.op_number referencia, op.id::text ref_id, 'Canastilla ' || c.numero detalle
        from rotulado_canastilla c join production_order op on op.id = c.production_order_id join product pr on pr.id = c.product_id where op.cliente_id = ${clienteId}::uuid and c.cerrada_at >= ${desde}
        union all
        select c.cerrada_at, 'entrada', pr.codigo, pr.nombre, coalesce(c.unds, (select count(*) from acondicionamiento_etiqueta e where e.canastilla_id = c.id and e.deleted_at is null))::int, coalesce(c.neto_kg, (select sum(e.neto_kg) from acondicionamiento_etiqueta e where e.canastilla_id = c.id and e.deleted_at is null), 0)::float, 'OC' || oc.oc_number, oc.id::text, 'Canastilla ' || c.numero
        from acondicionamiento_canastilla c join conditioning_order oc on oc.id = c.conditioning_order_id join product pr on pr.id = c.product_id where oc.cliente_id = ${clienteId}::uuid and c.cerrada_at >= ${desde}
      ), sal as (
        select i.created_at fecha, 'despacho'::text clase, pr.codigo, pr.nombre, i.unds::int, i.neto_kg::float, 'DC' || dc.dc_number, dc.id::text, i.codigo
        from dispatch_product_item i join product pr on pr.id = i.product_id join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id and dc.deleted_at is null where dc.cliente_id = ${clienteId}::uuid and i.created_at >= ${desde}
        union all
        select i.created_at, 'proceso', pr.codigo, pr.nombre, i.unds::int, i.neto_kg::float, 'OT' || ot.ot_number, ot.id::text, i.codigo
        from transfer_order_item i join product pr on pr.id = i.product_id join transfer_order ot on ot.id = i.transfer_order_id and ot.deleted_at is null where ot.cliente_id = ${clienteId}::uuid and i.created_at >= ${desde}
      ), eli as (
        select el.created_at fecha, 'eliminacion'::text clase, pr.codigo, pr.nombre, 1::int, e.neto_kg::float, 'eliminación'::text, el.id::text, coalesce(el.motivo, el.impacto)
        from etiqueta_eliminacion el join rotulado_etiqueta e on e.id = el.etiqueta_id join product pr on pr.id = e.product_id join production_order op on op.id = e.production_order_id
        where op.cliente_id = ${clienteId}::uuid and el.restaurada_at is null and el.created_at >= ${desde}
      ), tbb as (
        select t.created_at fecha, 'tbb'::text clase, ti.product_codigo, ti.product_nombre, count(*)::int, sum(ti.neto_kg)::float, 'TBB' || t.tbb_number, t.id::text, bo.nombre || ' → ' || bd.nombre
        from bodega_transfer t join bodega_transfer_item ti on ti.bodega_transfer_id = t.id join bodega bo on bo.id = t.origen_bodega_id join bodega bd on bd.id = t.destino_bodega_id
        where t.cliente_id = ${clienteId}::uuid and t.created_at >= ${desde} group by t.id, t.created_at, t.tbb_number, ti.product_codigo, ti.product_nombre, bo.nombre, bd.nombre
      )
      select * from (select * from ent union all select * from sal union all select * from eli union all select * from tbb) x
      where (${cod}::text is null or x.producto_codigo = ${cod})
      order by x.fecha desc`;
    const filas = await existenciasProductos(this.prisma, ctx, { clienteId });
    const actuales = cod ? filas.filter((f) => f.producto.codigo === cod) : filas;
    let saldo = r2(actuales.reduce((s, f) => s + f.kg, 0));
    const porDia = new Map<string, { fecha: string; entradasKg: number; despachoKg: number; procesoKg: number; eliminadoKg: number; tbbKg: number; movimientos: number; saldoKg: number }>();
    for (let k = 0; k <= n; k++) {
      const f = new Date(Date.parse(hoy) - k * 86_400_000).toISOString().slice(0, 10);
      porDia.set(f, { fecha: f, entradasKg: 0, despachoKg: 0, procesoKg: 0, eliminadoKg: 0, tbbKg: 0, movimientos: 0, saldoKg: 0 });
    }
    const local = (d: Date) => new Date(d.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
    for (const mv of movs) {
      const d = porDia.get(local(mv.fecha));
      if (!d) continue;
      d.movimientos++;
      const kg = Number(mv.kg);
      if (mv.clase === 'entrada') d.entradasKg = r2(d.entradasKg + kg);
      else if (mv.clase === 'despacho') d.despachoKg = r2(d.despachoKg + kg);
      else if (mv.clase === 'proceso') d.procesoKg = r2(d.procesoKg + kg);
      else if (mv.clase === 'eliminacion') d.eliminadoKg = r2(d.eliminadoKg + kg);
      else d.tbbKg = r2(d.tbbKg + kg);
    }
    // Saldo al final de cada día, de hoy hacia atrás: ayer = hoy − entradas de hoy + salidas de hoy.
    const desc = [...porDia.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));
    for (const d of desc) {
      d.saldoKg = saldo;
      saldo = r2(saldo - d.entradasKg + d.despachoKg + d.procesoKg + d.eliminadoKg);
    }
    return {
      generadoAt: new Date().toISOString(),
      fecha: hoy,
      cliente,
      codigo: cod,
      dias: n,
      porDia: desc.reverse(),
      movimientos: movs.slice(0, 300).map((mv) => ({ fecha: mv.fecha.toISOString(), clase: mv.clase, productoCodigo: mv.producto_codigo, producto: mv.producto, unidades: Number(mv.unidades), kg: r2(Number(mv.kg)), referencia: mv.referencia, refId: mv.ref_id, detalle: mv.detalle })),
      totales: { entradasKg: r2(desc.reduce((s, d) => s + d.entradasKg, 0)), despachoKg: r2(desc.reduce((s, d) => s + d.despachoKg, 0)), procesoKg: r2(desc.reduce((s, d) => s + d.procesoKg, 0)), eliminadoKg: r2(desc.reduce((s, d) => s + d.eliminadoKg, 0)), tbbKg: r2(desc.reduce((s, d) => s + d.tbbKg, 0)), movimientos: movs.length },
    };
  }

  /** Inventario del cliente al final de un día, reconstruido de los tiempos de entrada y salida; por producto. */
  async aFecha(ctx: AuthContext, clienteId: string, fecha: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    if (!esFecha(fecha)) throw new BadRequestException('La fecha debe tener el formato AAAA-MM-DD.');
    const cliente = await this.cliente(clienteId);
    const hoy = plantToday();
    if (fecha >= hoy) {
      const filas = await existenciasProductos(this.prisma, ctx, { clienteId });
      return this.porProductoDe(cliente, fecha, filas.map((f) => ({ codigo: f.producto.codigo, nombre: f.producto.nombre, unidades: f.unidades, kg: f.kg })));
    }
    // Fin del día en hora de la planta (UTC−5).
    const corte = new Date(Date.parse(fecha) + 29 * 3_600_000 - 1);
    const filas = await this.prisma.$queryRaw<{ codigo: string; nombre: string; unidades: number; kg: number }[]>`
      select pr.codigo, pr.nombre, count(*)::int unidades, coalesce(sum(e.neto_kg), 0)::float kg
      from rotulado_etiqueta e join rotulado_canastilla c on c.id = e.canastilla_id join production_order op on op.id = e.production_order_id join product pr on pr.id = e.product_id
      where op.cliente_id = ${clienteId}::uuid and e.plant_id = ${ctx.plantId}::uuid and c.cerrada_at is not null and c.cerrada_at <= ${corte}
        and (e.deleted_at is null or e.deleted_at > ${corte})
        and not exists (select 1 from dispatch_product_item d where (d.etiqueta_id = e.id or d.canastilla_id = c.id) and d.created_at <= ${corte})
        and not exists (select 1 from transfer_order_item t where (t.etiqueta_id = e.id or t.canastilla_id = c.id) and t.created_at <= ${corte})
      group by pr.codigo, pr.nombre
      union all
      select pr.codigo, pr.nombre, count(*)::int, coalesce(sum(e.neto_kg), 0)::float
      from acondicionamiento_etiqueta e join acondicionamiento_canastilla c on c.id = e.canastilla_id join conditioning_order oc on oc.id = e.conditioning_order_id join product pr on pr.id = e.product_id
      where oc.cliente_id = ${clienteId}::uuid and e.plant_id = ${ctx.plantId}::uuid and c.cerrada_at is not null and c.cerrada_at <= ${corte}
        and (e.deleted_at is null or e.deleted_at > ${corte})
        and not exists (select 1 from dispatch_product_item d where (d.acond_etiqueta_id = e.id or d.acond_canastilla_id = c.id) and d.created_at <= ${corte})
        and not exists (select 1 from transfer_order_item t where (t.acond_etiqueta_id = e.id or t.acond_canastilla_id = c.id) and t.created_at <= ${corte})
      group by pr.codigo, pr.nombre
      union all
      select pr.codigo, pr.nombre, coalesce(sum(p.piezas), 0)::int, coalesce(sum(p.neto_kg), 0)::float
      from posta_receipt_item p join posta_receipt_order ro on ro.id = p.receipt_order_id join product pr on pr.id = p.product_id
      where ro.cliente_id = ${clienteId}::uuid and p.plant_id = ${ctx.plantId}::uuid and ro.deleted_at is null and ro.status = 'facturado' and ro.process_date <= ${plantDateOnly(fecha)}
        and (p.deleted_at is null or p.deleted_at > ${corte})
        and not exists (select 1 from dispatch_product_item d where d.posta_item_id = p.id and d.created_at <= ${corte})
        and not exists (select 1 from transfer_order_item t where t.posta_item_id = p.id and t.created_at <= ${corte})
      group by pr.codigo, pr.nombre`;
    return this.porProductoDe(cliente, fecha, filas.map((f) => ({ codigo: f.codigo, nombre: f.nombre, unidades: Number(f.unidades), kg: Number(f.kg) })));
  }

  private porProductoDe(cliente: { id: string; nit: string | null; concepto: string }, fecha: string, xs: { codigo: string; nombre: string; unidades: number; kg: number }[]) {
    const m = new Map<string, { codigo: string; producto: string; unidades: number; kg: number }>();
    for (const x of xs) {
      const p = m.get(x.codigo) ?? { codigo: x.codigo, producto: x.nombre, unidades: 0, kg: 0 };
      p.unidades += x.unidades;
      p.kg = r2(p.kg + x.kg);
      m.set(x.codigo, p);
    }
    const productos = [...m.values()].sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }));
    return { cliente, fecha, productos, totales: { productos: productos.length, unidades: productos.reduce((s, p) => s + p.unidades, 0), kg: r2(productos.reduce((s, p) => s + p.kg, 0)) } };
  }

  /** Compara el inventario del cliente entre dos fechas, por producto. */
  async comparar(ctx: AuthContext, clienteId: string, fechaA: string, fechaB: string) {
    const [a, b] = await Promise.all([this.aFecha(ctx, clienteId, fechaA), this.aFecha(ctx, clienteId, fechaB)]);
    const codigos = new Set([...a.productos.map((p) => p.codigo), ...b.productos.map((p) => p.codigo)]);
    const filas = [...codigos]
      .map((c) => {
        const pa = a.productos.find((p) => p.codigo === c);
        const pb = b.productos.find((p) => p.codigo === c);
        return { codigo: c, producto: pa?.producto ?? pb?.producto ?? c, a: { unidades: pa?.unidades ?? 0, kg: pa?.kg ?? 0 }, b: { unidades: pb?.unidades ?? 0, kg: pb?.kg ?? 0 }, difUnidades: (pb?.unidades ?? 0) - (pa?.unidades ?? 0), difKg: r2((pb?.kg ?? 0) - (pa?.kg ?? 0)) };
      })
      .sort((x, y) => Math.abs(y.difKg) - Math.abs(x.difKg));
    return { cliente: a.cliente, fechaA, fechaB, filas, totales: { a: a.totales, b: b.totales, difKg: r2(b.totales.kg - a.totales.kg), difUnidades: b.totales.unidades - a.totales.unidades } };
  }

  /** Resumen para el inicio (sin permiso de módulo): kg por cliente, vencidas, por vencer, viejas y edad máxima. */
  async resumenInventarioProductos(plantId: string) {
    const hoy = plantToday();
    const filas = await existenciasProductos(this.prisma, { plantId } as AuthContext);
    const r = resumir(filas, hoy);
    const m = new Map<string, Existencia[]>();
    for (const f of filas) (m.get(f.cliente.concepto) ?? m.set(f.cliente.concepto, []).get(f.cliente.concepto)!).push(f);
    return {
      kg: r.kg,
      unidades: r.unidades,
      vencidasKg: r.vencidas.kg,
      vencidasUnds: r.vencidas.unidades,
      porVencerKg: r.porVencer.kg,
      viejasKg: r.viejas.kg,
      edadMax: r.edadMax,
      porCliente: [...m.entries()]
        .map(([cliente, xs]) => {
          const rc = resumir(xs, hoy);
          return { cliente, kg: rc.kg, unidades: rc.unidades, vencidasKg: rc.vencidas.kg, porVencerKg: rc.porVencer.kg, viejasKg: rc.viejas.kg, edadMax: rc.edadMax };
        })
        .sort((a, b) => b.kg - a.kg),
    };
  }
}
