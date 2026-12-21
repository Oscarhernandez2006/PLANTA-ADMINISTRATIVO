import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, Prisma } from '@prisma/client';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { plantToday } from '../../common/plant-date';
import { acondLibre, dia, diasEntre, existenciasProductos, masAntigua, r2, rotuladoLibre, type Existencia } from './existencias';
import { MODULO_GENERAL_PRODUCTOS } from './general-productos.service';

/*
 * 08B Inventario → General productos → "B" (por bodega): las mismas existencias vistas por
 * bodega → producto → orden → canastilla, con los informes "Reporte de inventario por bodega" y
 * el traslado de canastillas entre bodegas (remisión TBB, misma regla que la estación: la
 * canastilla completa es la unidad mínima; la bodega destino puede ser de cualquier cliente y el
 * dueño pasa a ser el cliente de esa bodega).
 */

export class CanastillaTrasladoDto {
  @IsUUID()
  id!: string;

  /** posta = registro de un recibo en posta (p. ej. canastilla cargada de FrigoAPP). */
  @IsIn(['desposte', 'acondicionamiento', 'posta'])
  tipo!: 'desposte' | 'acondicionamiento' | 'posta';
}

export class TrasladoBodegaDto {
  @IsUUID('4', { message: 'Bodega de origen no válida.' })
  origenBodegaId!: string;

  @IsUUID('4', { message: 'Selecciona la bodega destino.' })
  destinoBodegaId!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos una canastilla.' })
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => CanastillaTrasladoDto)
  canastillas!: CanastillaTrasladoDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observaciones?: string;
}

const nombreBodega = (b: { code: number; nombre: string }) => `${b.code} - ${b.nombre}`;

interface FilaOrden {
  codigo: string;
  producto: string;
  orden: string;
  tipo: Existencia['tipo'];
  ref: string | null;
  ordenCliente: string;
  unidades: number;
  kg: number;
  fechaSacrificio: string | null;
  fechaProceso: string | null;
  fechaProduccion: string | null;
  fechaVencimiento: string | null;
  dias: number | null;
}

@Injectable()
export class GeneralBodegasService {
  constructor(private readonly prisma: PrismaService) {}

  private async bodega(id: string) {
    const b = await this.prisma.bodega.findUnique({ where: { id }, select: { id: true, code: true, nombre: true, active: true, cliente: { select: { id: true, nit: true, concepto: true } } } });
    if (!b) throw new NotFoundException('Bodega no encontrada.');
    return b;
  }

  /** Agrupa existencias por producto+orden (y opcionalmente canastilla) con la fecha más antigua. */
  private porOrden(filas: Existencia[], hoy: string, conCanastilla = false) {
    const m = new Map<string, FilaOrden & { canastillaId: string | null; canastilla: string | null; etiquetas: number }>();
    for (const f of filas) {
      const k = `${f.producto.codigo}|${f.orden}${conCanastilla ? `|${f.canastillaId ?? ''}` : ''}`;
      const o = m.get(k) ?? { codigo: f.producto.codigo, producto: f.producto.nombre, orden: f.orden, tipo: f.tipo, ref: f.ref, ordenCliente: f.ordenCliente, unidades: 0, kg: 0, fechaSacrificio: null, fechaProceso: null, fechaProduccion: null, fechaVencimiento: null, dias: null, canastillaId: f.canastillaId, canastilla: f.canastilla, etiquetas: 0 };
      o.unidades += f.unidades;
      o.kg += f.kg;
      o.etiquetas += 1;
      if (!o.ref && f.ref) o.ref = f.ref;
      o.fechaSacrificio = masAntigua(o.fechaSacrificio, dia(f.fechaSacrificio));
      o.fechaProceso = masAntigua(o.fechaProceso, dia(f.fechaProceso));
      o.fechaProduccion = masAntigua(o.fechaProduccion, dia(f.fechaProduccion));
      o.fechaVencimiento = masAntigua(o.fechaVencimiento, dia(f.fechaVencimiento));
      m.set(k, o);
    }
    return [...m.values()]
      .map((o) => ({ ...o, kg: r2(o.kg), dias: o.fechaVencimiento ? diasEntre(hoy, o.fechaVencimiento) : null }))
      .sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }) || a.orden.localeCompare(b.orden, 'es', { numeric: true }) || (a.canastilla ?? '').localeCompare(b.canastilla ?? '', 'es', { numeric: true }));
  }

  /** Nivel 1: existencias por bodega (código - nombre, cliente dueño). */
  async bodegas(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const filas = await existenciasProductos(this.prisma, ctx);
    const m = new Map<string, { bodegaId: string; code: number; bodega: string; cliente: string; productos: Set<string>; unidades: number; kg: number }>();
    for (const f of filas) {
      const b = m.get(f.bodega.id) ?? { bodegaId: f.bodega.id, code: f.bodega.code, bodega: f.bodega.nombre, cliente: f.cliente.concepto, productos: new Set<string>(), unidades: 0, kg: 0 };
      b.productos.add(f.producto.codigo);
      b.unidades += f.unidades;
      b.kg += f.kg;
      m.set(f.bodega.id, b);
    }
    const bodegas = [...m.values()].map((b) => ({ ...b, productos: b.productos.size, kg: r2(b.kg) })).sort((a, b) => a.bodega.localeCompare(b.bodega, 'es'));
    return { generadoAt: new Date().toISOString(), fecha: plantToday(), bodegas, totales: { bodegas: bodegas.length, unidades: bodegas.reduce((s, b) => s + b.unidades, 0), kg: r2(bodegas.reduce((s, b) => s + b.kg, 0)) } };
  }

  /** Nivel 2: productos de la bodega, más el detalle por orden y por canastilla para los informes. */
  async productos(ctx: AuthContext, bodegaId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const bodega = await this.bodega(bodegaId);
    const filas = await existenciasProductos(this.prisma, ctx, { bodegaId });
    const hoy = plantToday();
    const m = new Map<string, { codigo: string; producto: string; categoria: string | null; ordenes: Set<string>; unidades: number; kg: number; proximoVencimiento: string | null }>();
    for (const f of filas) {
      const p = m.get(f.producto.codigo) ?? { codigo: f.producto.codigo, producto: f.producto.nombre, categoria: f.producto.categoria, ordenes: new Set<string>(), unidades: 0, kg: 0, proximoVencimiento: null };
      p.ordenes.add(f.orden);
      p.unidades += f.unidades;
      p.kg += f.kg;
      p.proximoVencimiento = masAntigua(p.proximoVencimiento, dia(f.fechaVencimiento));
      m.set(f.producto.codigo, p);
    }
    const productos = [...m.values()].map((p) => ({ ...p, ordenes: p.ordenes.size, kg: r2(p.kg) })).sort((a, b) => a.producto.localeCompare(b.producto, 'es'));
    const detalle = this.porOrden(filas, hoy).map(({ canastillaId: _c, canastilla: _n, etiquetas: _e, ...o }) => o);
    const canastillas = this.porOrden(filas, hoy, true).map(({ canastillaId: _c, etiquetas: _e, ...o }) => o);
    return {
      generadoAt: new Date().toISOString(),
      fecha: hoy,
      bodega: { id: bodega.id, code: bodega.code, nombre: bodega.nombre, cliente: bodega.cliente },
      productos,
      detalle,
      canastillas,
      totales: { productos: productos.length, unidades: productos.reduce((s, p) => s + p.unidades, 0), kg: r2(productos.reduce((s, p) => s + p.kg, 0)), canastillas: canastillas.filter((c) => c.canastilla).length },
    };
  }

  /** Nivel 3: órdenes de un producto en la bodega. */
  async ordenes(ctx: AuthContext, bodegaId: string, codigo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const bodega = await this.bodega(bodegaId);
    const filas = (await existenciasProductos(this.prisma, ctx, { bodegaId })).filter((f) => f.producto.codigo === codigo);
    const producto = filas[0]?.producto ?? (await this.prisma.product.findFirst({ where: { plantId: ctx.plantId, codigo }, select: { codigo: true, nombre: true, categoria: true } }));
    if (!producto) throw new NotFoundException('Producto no encontrado.');
    const hoy = plantToday();
    const ordenes = this.porOrden(filas, hoy)
      .map(({ canastillaId: _c, canastilla: _n, etiquetas: _e, ...o }) => o)
      .sort((a, b) => (a.fechaVencimiento ?? '9999').localeCompare(b.fechaVencimiento ?? '9999') || a.orden.localeCompare(b.orden, 'es', { numeric: true }));
    return { generadoAt: new Date().toISOString(), fecha: hoy, bodega: { id: bodega.id, code: bodega.code, nombre: bodega.nombre, cliente: bodega.cliente }, producto, ordenes, totales: { ordenes: ordenes.length, unidades: ordenes.reduce((s, o) => s + o.unidades, 0), kg: r2(ordenes.reduce((s, o) => s + o.kg, 0)) } };
  }

  /** Nivel 4: canastillas (QR) de un producto de la orden en la bodega; las etiquetas sin canastilla van en una fila aparte. */
  async canastillas(ctx: AuthContext, bodegaId: string, codigo: string, orden: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const bodega = await this.bodega(bodegaId);
    const filas = (await existenciasProductos(this.prisma, ctx, { bodegaId })).filter((f) => f.producto.codigo === codigo && f.orden === orden.toUpperCase());
    const hoy = plantToday();
    const grupos = this.porOrden(filas, hoy, true);
    // Una canastilla puede llevar otros productos: se avisa porque se traslada completa.
    const ids = grupos.map((g) => g.canastillaId).filter((x): x is string => !!x);
    const [otrosDesposte, otrosAcond] = ids.length
      ? await Promise.all([
          this.prisma.rotuladoEtiqueta.groupBy({ by: ['canastillaId'], where: { canastillaId: { in: ids }, deletedAt: null, bodegaId, ...rotuladoLibre, product: { codigo: { not: codigo } } }, _count: { _all: true }, _sum: { netoKg: true } }),
          this.prisma.acondicionamientoEtiqueta.groupBy({ by: ['canastillaId'], where: { canastillaId: { in: ids }, deletedAt: null, bodegaId, ...acondLibre, product: { codigo: { not: codigo } } }, _count: { _all: true }, _sum: { netoKg: true } }),
        ])
      : [[], []];
    const otros = new Map<string, { etiquetas: number; kg: number }>();
    for (const g of [...otrosDesposte, ...otrosAcond]) if (g.canastillaId) otros.set(g.canastillaId, { etiquetas: g._count._all, kg: r2(Number(g._sum.netoKg ?? 0)) });
    const canastillas = grupos.map((g) => ({
      canastillaId: g.canastillaId,
      tipo: g.tipo,
      canastilla: g.canastilla,
      etiquetas: g.etiquetas,
      unidades: g.unidades,
      kg: g.kg,
      fechaVencimiento: g.fechaVencimiento,
      dias: g.dias,
      /** Otros productos que viajan en la misma canastilla si se traslada. */
      otrosProductos: g.canastillaId ? (otros.get(g.canastillaId) ?? null) : null,
      trasladable: !!g.canastillaId,
    }));
    return { generadoAt: new Date().toISOString(), fecha: hoy, bodega: { id: bodega.id, code: bodega.code, nombre: bodega.nombre, cliente: bodega.cliente }, producto: filas[0]?.producto ?? { codigo, nombre: '', categoria: null }, orden: orden.toUpperCase(), ordenCliente: filas[0]?.ordenCliente ?? null, canastillas, totales: { canastillas: canastillas.filter((c) => c.canastillaId).length, unidades: canastillas.reduce((s, c) => s + c.unidades, 0), kg: r2(canastillas.reduce((s, c) => s + c.kg, 0)) } };
  }

  /** Bodegas activas (cliente - bodega) a las que se puede trasladar. */
  async destinos(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    const bodegas = await this.prisma.bodega.findMany({ where: { active: true, cliente: { active: true } }, orderBy: [{ cliente: { concepto: 'asc' } }, { code: 'asc' }], select: { id: true, code: true, nombre: true, cliente: { select: { id: true, concepto: true } } } });
    return bodegas.map((b) => ({ id: b.id, code: b.code, nombre: b.nombre, clienteId: b.cliente.id, cliente: b.cliente.concepto }));
  }

  /**
   * Traslada canastillas completas (todas sus etiquetas disponibles en la bodega de origen) a la
   * bodega destino y deja la remisión TBB, como la estación. Acción `editar` del módulo.
   */
  async trasladar(ctx: AuthContext, dto: TrasladoBodegaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS);
    await asegurarAccion(this.prisma, ctx, MODULO_GENERAL_PRODUCTOS, 'editar');
    if (dto.origenBodegaId === dto.destinoBodegaId) throw new BadRequestException('La bodega destino debe ser diferente a la de origen.');
    const desposte = [...new Set(dto.canastillas.filter((c) => c.tipo === 'desposte').map((c) => c.id))];
    const acond = [...new Set(dto.canastillas.filter((c) => c.tipo === 'acondicionamiento').map((c) => c.id))];
    const posta = [...new Set(dto.canastillas.filter((c) => c.tipo === 'posta').map((c) => c.id))];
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
            const sel = { id: true, codigo: true, pieza: true, netoKg: true, canastillaId: true, product: { select: { codigo: true, nombre: true } }, tienda: { select: { codigo: true, nombre: true } } } as const;
            // Recibo en posta: en la bodega de origen (la suya o, si no tiene, la de su recibo) y sin despachar.
            const postaEnOrigen: Prisma.PostaReceiptItemWhereInput = {
              plantId: ctx.plantId,
              id: { in: posta },
              deletedAt: null,
              traslado: { is: null },
              despacho: { is: null },
              receiptOrder: { deletedAt: null, status: DispatchOrderStatus.facturado },
              OR: [{ bodegaId: origen.id }, { bodegaId: null, receiptOrder: { bodegaId: origen.id } }],
            };
            const [etDesposte, etAcond, recibidos] = await Promise.all([
              desposte.length ? tx.rotuladoEtiqueta.findMany({ where: { plantId: ctx.plantId, deletedAt: null, canastillaId: { in: desposte }, bodegaId: origen.id, ...rotuladoLibre }, select: sel }) : [],
              acond.length ? tx.acondicionamientoEtiqueta.findMany({ where: { plantId: ctx.plantId, deletedAt: null, canastillaId: { in: acond }, bodegaId: origen.id, ...acondLibre }, select: sel }) : [],
              posta.length
                ? tx.postaReceiptItem.findMany({ where: postaEnOrigen, select: { id: true, codigo: true, lote: true, piezas: true, netoKg: true, product: { select: { codigo: true, nombre: true } }, receiptOrder: { select: { receiptNumber: true } } } })
                : [],
            ]);
            const halladas = new Set([...etDesposte, ...etAcond].map((e) => e.canastillaId));
            for (const p of recibidos) halladas.add(p.id);
            const faltan = [...desposte, ...acond, ...posta].filter((id) => !halladas.has(id));
            if (faltan.length) throw new ConflictException(`${faltan.length} canastilla(s) ya no tienen producto disponible en ${nombreBodega(origen)}. Actualiza la lista e intenta de nuevo.`);
            const todas = [...etDesposte.map((e) => ({ ...e, acond: false })), ...etAcond.map((e) => ({ ...e, acond: true }))];
            const itemsPosta = recibidos.map((p) => ({
              postaReceiptItemId: p.id,
              codigo: p.lote || `RP${p.receiptOrder.receiptNumber}-${String(p.codigo).padStart(2, '0')}`,
              productCodigo: p.product.codigo,
              productNombre: p.product.nombre,
              tiendaCodigo: null,
              tienda: 'RECIBO EN POSTA',
              pieza: p.codigo,
              netoKg: p.netoKg,
            }));
            const agg = await tx.bodegaTransfer.aggregate({ where: { plantId: ctx.plantId }, _max: { tbbNumber: true } });
            const remision = await tx.bodegaTransfer.create({
              data: {
                plantId: ctx.plantId,
                tipo: 'posta',
                tbbNumber: (agg._max.tbbNumber ?? 0) + 1,
                clienteId: origen.clienteId,
                origenBodegaId: origen.id,
                destinoBodegaId: destino.id,
                observaciones: dto.observaciones?.trim() || null,
                createdById: ctx.userId,
                items: {
                  create: [
                    ...todas.map((e) => ({ ...(e.acond ? { acondEtiquetaId: e.id } : { etiquetaId: e.id }), codigo: e.codigo, productCodigo: e.product.codigo, productNombre: e.product.nombre, tiendaCodigo: e.tienda.codigo, tienda: e.tienda.nombre, pieza: e.pieza, netoKg: e.netoKg })),
                    ...itemsPosta,
                  ],
                },
              },
              select: { id: true, tbbNumber: true, createdAt: true },
            });
            const [u1, u2, u3] = await Promise.all([
              etDesposte.length ? tx.rotuladoEtiqueta.updateMany({ where: { id: { in: etDesposte.map((e) => e.id) }, bodegaId: origen.id }, data: { bodegaId: destino.id } }) : { count: 0 },
              etAcond.length ? tx.acondicionamientoEtiqueta.updateMany({ where: { id: { in: etAcond.map((e) => e.id) }, bodegaId: origen.id }, data: { bodegaId: destino.id } }) : { count: 0 },
              recibidos.length ? tx.postaReceiptItem.updateMany({ where: { ...postaEnOrigen, id: { in: recibidos.map((p) => p.id) } }, data: { bodegaId: destino.id } }) : { count: 0 },
            ]);
            if (u1.count + u2.count !== todas.length || u3.count !== recibidos.length) throw new ConflictException('Otro usuario movió estas etiquetas. Intenta de nuevo.');
            return {
              id: remision.id,
              tbb: remision.tbbNumber,
              creadaAt: remision.createdAt.toISOString(),
              canastillas: halladas.size,
              etiquetas: todas.length + recibidos.length,
              kg: r2(todas.reduce((s, e) => s + Number(e.netoKg), 0) + recibidos.reduce((s, p) => s + Number(p.netoKg), 0)),
              origen: `${origen.cliente.concepto} · ${nombreBodega(origen)}`,
              destino: `${destino.cliente.concepto} · ${nombreBodega(destino)}`,
              cambiaDueno: origen.clienteId !== destino.clienteId,
            };
          },
          { timeout: 30_000 },
        );
      } catch (err) {
        // Consecutivo TBB o conflicto concurrente: se reintenta.
        if (intento < 3 && err instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(err.code)) continue;
        throw err;
      }
    }
  }
}
