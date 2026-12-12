import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { vistaProductosCliente } from '../../common/producto-cliente';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { MODULO_INFORME_PRODUCTOS } from './informes-canales.service';

/* 08A Despacho → 01.7 Informes → Productos: las órdenes de despacho de posta (DC de productos
 * rotulados) y, por orden, cada empaque pistoleado (barcode, producto, unidades, kg, referencia
 * de la pre-orden y tienda) más el consolidado por producto y por referencia, de donde salen los
 * reportes "Despacho de posta (cortes) a cliente" (consolidado, por referencia y detallado). */

const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const d = (x: Date) => x.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class InformesProductosService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_PRODUCTOS);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filtroCliente = cliente?.trim() || null;
    const rango = { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) };
    const [ordenes, traslados, clientes, clientesOT] = await Promise.all([
      this.prisma.canalDispatchOrder.findMany({
        where: { plantId: ctx.plantId, tipo: 'posta', deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
        orderBy: { dcNumber: 'desc' },
        select: {
          id: true, dcNumber: true, processDate: true, status: true, cerradaAt: true,
          cliente: { select: { concepto: true, nit: true } },
          puntoEnvio: { select: { razonSocial: true } },
          tienda: { select: { codigo: true, nombre: true } },
          guiaTransporte: { select: { numero: true, codigo: true } },
          pickings: { select: { ocNumero: true, tiendaCodigo: true, tiendaNombre: true } },
          productos: { select: { unds: true, netoKg: true } },
        },
      }),
      // Órdenes de traslado (OT): despacho de materia prima a proceso (acondicionamiento), con su OC.
      this.prisma.transferOrder.findMany({
        where: { plantId: ctx.plantId, deletedAt: null, processDate: rango, ...(filtroCliente ? { cliente: { concepto: filtroCliente } } : {}) },
        orderBy: { otNumber: 'desc' },
        select: {
          id: true, otNumber: true, processDate: true, status: true, closedAt: true,
          cliente: { select: { concepto: true, nit: true } },
          conditioningOrders: { where: { deletedAt: null }, orderBy: { ocNumber: 'asc' }, select: { ocNumber: true } },
          items: { select: { unds: true, netoKg: true } },
        },
      }),
      this.prisma.cliente.findMany({ where: { ordenesDespachoCanales: { some: { plantId: ctx.plantId, tipo: 'posta', deletedAt: null } } }, select: { concepto: true } }),
      this.prisma.cliente.findMany({ where: { ordenesTraslado: { some: { plantId: ctx.plantId, deletedAt: null } } }, select: { concepto: true } }),
    ]);
    const nombreTienda = (t: { tiendaCodigo: string | null; tiendaNombre: string | null }) => [t.tiendaCodigo, t.tiendaNombre].filter(Boolean).join(' - ') || null;
    const filasDC = ordenes.map((o) => {
      const tiendas = [...new Set(o.pickings.map(nombreTienda).filter((x): x is string => !!x))];
      return {
        id: o.id,
        tipo: 'DC' as const,
        orden: `DC${o.dcNumber}`,
        numero: o.dcNumber,
        dc: o.dcNumber,
        ot: null as number | null,
        fecha: d(o.processDate),
        cliente: o.cliente.concepto,
        clienteNit: o.cliente.nit,
        destino: o.puntoEnvio?.razonSocial ?? (o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : tiendas.length === 1 ? tiendas[0] : tiendas.length > 1 ? `${tiendas.length} tiendas` : null),
        referencias: [...new Set(o.pickings.map((p) => p.ocNumero).filter((x): x is string => !!x))],
        estado: o.status,
        cerradaAt: o.cerradaAt?.toISOString() ?? null,
        guia: o.guiaTransporte ? (o.guiaTransporte.codigo ?? `GM${o.guiaTransporte.numero}`) : null,
        empaques: o.productos.length,
        unds: o.productos.reduce((s, p) => s + p.unds, 0),
        kg: r2(o.productos.reduce((s, p) => s + Number(p.netoKg), 0)),
      };
    });
    const filasOT = traslados.map((o) => ({
      id: o.id,
      tipo: 'OT' as const,
      orden: `OT${o.otNumber}`,
      numero: o.otNumber,
      dc: null as number | null,
      ot: o.otNumber,
      fecha: d(o.processDate),
      cliente: o.cliente.concepto,
      clienteNit: o.cliente.nit,
      destino: `ACONDICIONAMIENTO${o.conditioningOrders.length ? ` · ${o.conditioningOrders.map((c) => `OC${c.ocNumber}`).join(', ')}` : ''}`,
      referencias: o.conditioningOrders.map((c) => `OC${c.ocNumber}`),
      estado: o.status,
      cerradaAt: o.closedAt?.toISOString() ?? null,
      guia: null as string | null,
      empaques: o.items.length,
      unds: o.items.reduce((s, p) => s + p.unds, 0),
      kg: r2(o.items.reduce((s, p) => s + Number(p.netoKg), 0)),
    }));
    return {
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: [...new Set([...clientes, ...clientesOT].map((c) => c.concepto))].sort((a, b) => a.localeCompare(b, 'es')),
      // DC y OT mezcladas por fecha de proceso (más reciente primero) y número.
      filas: [...filasDC, ...filasOT].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero - a.numero),
    };
  }

  /**
   * Consolidado de todas las órdenes del filtro (DC de posta y OT a proceso) con su detalle
   * empaque por empaque, para el Excel por remisión / total de Despacho → Informes → Productos.
   */
  async consolidado(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    const lista = await this.listar(ctx, desdeParam, hastaParam, cliente);
    const ordenes = [];
    // De a 5 en paralelo: cada detalle es una consulta grande.
    for (let k = 0; k < lista.filas.length; k += 5) {
      ordenes.push(...(await Promise.all(lista.filas.slice(k, k + 5).map((f) => this.detalle(ctx, f.id)))));
    }
    return { desde: lista.desde, hasta: lista.hasta, cliente: lista.cliente, ordenes };
  }

  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_PRODUCTOS);
    const o = await this.prisma.canalDispatchOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null, tipo: 'posta' },
      select: {
        id: true, dcNumber: true, registrationDate: true, processDate: true, status: true, cerradaAt: true, createdAt: true,
        clienteId: true,
        cliente: { select: { concepto: true, nit: true, direccion: true, ciudad: true, telefono: true, celular: true } },
        puntoEnvio: { select: { razonSocial: true, nit: true, direccion: true, municipio: true, departamento: true, telefono: true } },
        tienda: { select: { codigo: true, nombre: true } },
        guiaTransporte: { select: { numero: true, codigo: true, fecha: true, placa: true, tipoVehiculo: true, conductor: true, cedula: true } },
        createdBy: { select: { fullName: true } },
        pickings: { select: { id: true, ocNumero: true, tiendaCodigo: true, tiendaNombre: true, remisionNumero: true } },
        productos: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true, codigo: true, unds: true, pesoKg: true, taraKg: true, netoKg: true, netoEtiquetaKg: true, lote: true, createdAt: true,
            etiquetaId: true, canastillaId: true, acondEtiquetaId: true, acondCanastillaId: true, postaItemId: true,
            product: { select: { id: true, codigo: true, nombre: true } },
            picking: { select: { ocNumero: true, tiendaCodigo: true, tiendaNombre: true } },
            createdBy: { select: { fullName: true } },
          },
        },
      },
    });
    if (!o) return this.detalleOT(ctx, id);
    const nombreTienda = (t: { tiendaCodigo: string | null; tiendaNombre: string | null } | null | undefined) => (t ? [t.tiendaCodigo, t.tiendaNombre].filter(Boolean).join(' - ') || null : null);
    const tiendaDC = o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : null;
    const ver = await vistaProductosCliente(this.prisma, o.clienteId, o.productos.map((p) => p.product.id));

    const items = o.productos.map((p, k) => ({
      no: k + 1,
      id: p.id,
      codigo: p.codigo,
      tipo: p.canastillaId || p.acondCanastillaId ? ('canastilla' as const) : p.postaItemId ? ('posta' as const) : p.acondEtiquetaId ? ('acondicionamiento' as const) : ('pieza' as const),
      productoCodigo: ver(p.product).codigo,
      producto: ver(p.product).nombre,
      unds: p.unds,
      brutoKg: Number(p.pesoKg),
      taraKg: Number(p.taraKg),
      kg: Number(p.netoKg),
      etiquetaKg: Number(p.netoEtiquetaKg),
      lote: p.lote,
      ref: p.picking?.ocNumero ?? null,
      tienda: nombreTienda(p.picking) ?? tiendaDC,
      operario: p.createdBy.fullName,
      at: p.createdAt.toISOString(),
    }));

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
      fecha: d(o.processDate),
      estado: o.status,
      cerrada: o.status === 'facturado',
      cerradaAt: o.cerradaAt?.toISOString() ?? null,
      creadaPor: o.createdBy.fullName,
      creadaAt: o.createdAt.toISOString(),
      cliente: { nombre: c.concepto, nit: c.nit },
      destino: p
        ? { nombre: p.razonSocial, nit: p.nit, direccion: p.direccion, ciudad: [p.municipio, p.departamento].filter(Boolean).join(' - ') || null, telefono: p.telefono, puntoEnvio: true }
        : { nombre: tiendaDC ?? (tiendas.length === 1 ? tiendas[0] : c.concepto), nit: c.nit, direccion: c.direccion, ciudad: c.ciudad, telefono: c.telefono ?? c.celular, puntoEnvio: false },
      guia: o.guiaTransporte
        ? { numero: o.guiaTransporte.numero, codigo: o.guiaTransporte.codigo ?? `GM${o.guiaTransporte.numero}`, fecha: o.guiaTransporte.fecha ? d(o.guiaTransporte.fecha) : null, placa: o.guiaTransporte.placa, tipoVehiculo: o.guiaTransporte.tipoVehiculo, conductor: o.guiaTransporte.conductor, cedula: o.guiaTransporte.cedula }
        : null,
      referencias: [...new Set(items.map((i) => i.ref).filter((x): x is string => !!x))].sort(),
      tiendas,
      items,
      productos,
      totales: this.totales(items, productos.length),
    };
  }

  /**
   * Orden de traslado (OT): despacho de materia prima a proceso (acondicionamiento). Misma forma
   * que el detalle de una DC para compartir la pantalla y los reportes; la referencia es su OC.
   */
  private async detalleOT(ctx: AuthContext, id: string) {
    const o = await this.prisma.transferOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, otNumber: true, registrationDate: true, processDate: true, status: true, closedAt: true, createdAt: true,
        clienteId: true,
        cliente: { select: { concepto: true, nit: true, direccion: true, ciudad: true, telefono: true, celular: true } },
        createdBy: { select: { fullName: true } },
        conditioningOrders: { where: { deletedAt: null }, orderBy: { ocNumber: 'asc' }, select: { id: true, ocNumber: true } },
        items: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true, codigo: true, unds: true, pesoKg: true, taraKg: true, netoKg: true, netoEtiquetaKg: true, createdAt: true,
            etiquetaId: true, canastillaId: true, acondEtiquetaId: true, acondCanastillaId: true,
            // Orden de la que salió el empaque: OP de desposte u OC de acondicionamiento (re-proceso).
            etiqueta: { select: { productionOrder: { select: { opNumber: true } } } },
            canastilla: { select: { productionOrder: { select: { opNumber: true } } } },
            acondEtiqueta: { select: { conditioningOrder: { select: { ocNumber: true } } } },
            acondCanastilla: { select: { conditioningOrder: { select: { ocNumber: true } } } },
            product: { select: { id: true, codigo: true, nombre: true } },
            createdBy: { select: { fullName: true } },
          },
        },
      },
    });
    if (!o) throw new NotFoundException('La orden de despacho no existe.');
    const ver = await vistaProductosCliente(this.prisma, o.clienteId, o.items.map((p) => p.product.id));
    const ocs = o.conditioningOrders.map((c) => ({ id: c.id, numero: c.ocNumber }));
    const ref = ocs.length ? ocs.map((c) => `OC${c.numero}`).join(', ') : null;
    const items = o.items.map((p, k) => ({
      no: k + 1,
      id: p.id,
      codigo: p.codigo,
      tipo: p.canastillaId || p.acondCanastillaId ? ('canastilla' as const) : p.acondEtiquetaId ? ('acondicionamiento' as const) : ('pieza' as const),
      productoCodigo: ver(p.product).codigo,
      producto: ver(p.product).nombre,
      unds: p.unds,
      brutoKg: Number(p.pesoKg),
      taraKg: Number(p.taraKg),
      kg: Number(p.netoKg),
      etiquetaKg: Number(p.netoEtiquetaKg),
      // Lote = orden de origen: OPn (desposte) u OCn (producto acondicionado que vuelve a proceso).
      lote: (p.canastilla?.productionOrder.opNumber ?? p.etiqueta?.productionOrder.opNumber) != null
        ? `OP${p.canastilla?.productionOrder.opNumber ?? p.etiqueta?.productionOrder.opNumber}`
        : (p.acondCanastilla?.conditioningOrder.ocNumber ?? p.acondEtiqueta?.conditioningOrder.ocNumber) != null
          ? `OC${p.acondCanastilla?.conditioningOrder.ocNumber ?? p.acondEtiqueta?.conditioningOrder.ocNumber}`
          : (null as string | null),
      ref,
      tienda: null as string | null,
      operario: p.createdBy.fullName,
      at: p.createdAt.toISOString(),
    }));
    const productos = this.consolidar(items);
    const c = o.cliente;
    return {
      id: o.id,
      tipo: 'OT' as const,
      orden: `OT${o.otNumber}`,
      dc: null as number | null,
      ot: o.otNumber as number | null,
      ocs,
      fechaRegistro: d(o.registrationDate),
      fecha: d(o.processDate),
      estado: o.status,
      cerrada: o.status === 'facturado',
      cerradaAt: o.closedAt?.toISOString() ?? null,
      creadaPor: o.createdBy.fullName,
      creadaAt: o.createdAt.toISOString(),
      cliente: { nombre: c.concepto, nit: c.nit },
      destino: { nombre: `ACONDICIONAMIENTO${ref ? ` · ${ref}` : ''}`, nit: c.nit, direccion: null as string | null, ciudad: null as string | null, telefono: null as string | null, puntoEnvio: false },
      guia: null,
      referencias: ref ? [ref] : [],
      tiendas: [] as string[],
      items,
      productos,
      totales: this.totales(items, productos.length),
    };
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
}
