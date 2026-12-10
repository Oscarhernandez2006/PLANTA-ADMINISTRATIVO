import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { agruparCanales, piezaRecibida } from '../../common/canales-traslado';
import { AsignarTiendaDto } from './dto/produccion.dto';

/* Preparación de la OP (el "clip" de FrigoAPP): repartir las canales que entraron a sala entre
 * las tiendas del cliente para que Rotulado sepa cuántas piezas de cada producto le tocan a cada
 * tienda. Misma regla que PLANTA: la media izquierda y la derecha del mismo animal cuentan como
 * una canal, la suma por tienda no puede pasarse del total, y la distribución se bloquea por OP. */

export const MODULO_INFORME_DESPOSTE_PREP = '/orden-produccion/informe-desposte';

@Injectable()
export class PreparacionService {
  constructor(private readonly prisma: PrismaService) {}

  private async orden(ctx: AuthContext, id: string) {
    const op = await this.prisma.productionOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, opNumber: true, clienteId: true, cerradaAt: true, status: true,
        cliente: { select: { concepto: true } },
        dispatchOrder: {
          select: {
            odNumber: true,
            items: { select: { canalPieza: { select: { pieza: true, eventoId: true } } } },
            canalesRecibidas: { select: { id: true, identificacion: true, productoExterno: true } },
          },
        },
      },
    });
    if (!op) throw new NotFoundException('Orden de producción no encontrada.');
    const totalCanales = agruparCanales([
      ...op.dispatchOrder.items.map((i) => ({ ...i.canalPieza, kg: 0 })),
      ...op.dispatchOrder.canalesRecibidas.map((r) => ({ ...piezaRecibida(r), kg: 0 })),
    ]).total;
    return { ...op, totalCanales };
  }

  /** Total de canales de la OD, lo repartido por tienda y las tiendas del cliente disponibles. */
  async preparacion(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE_PREP);
    const op = await this.orden(ctx, id);
    const [filas, tiendasCliente, etiquetadas] = await Promise.all([
      this.prisma.productionOrderTienda.findMany({
        where: { productionOrderId: op.id },
        select: { id: true, cantidad: true, tienda: { select: { id: true, codigo: true, nombre: true, ciudad: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.clienteTienda.findMany({ where: { clienteId: op.clienteId, active: true }, orderBy: { codigo: 'asc' }, select: { id: true, codigo: true, nombre: true, ciudad: true } }),
      // Etiquetas ya impresas por tienda: una tienda con producto rotulado no se puede quitar.
      this.prisma.rotuladoEtiqueta.groupBy({ by: ['tiendaId'], where: { productionOrderId: op.id, deletedAt: null }, _count: { _all: true } }),
    ]);
    const asignadas = filas.reduce((a, f) => a + f.cantidad, 0);
    const conEtiquetas = new Map(etiquetadas.map((e) => [e.tiendaId, e._count._all]));
    return {
      op: op.opNumber,
      od: op.dispatchOrder.odNumber,
      cliente: op.cliente.concepto,
      cerrada: !!op.cerradaAt || op.status !== 'activo',
      totalCanales: op.totalCanales,
      asignadas,
      disponibles: Math.max(op.totalCanales - asignadas, 0),
      tiendas: filas
        .map((f) => ({ id: f.id, tiendaId: f.tienda.id, codigo: f.tienda.codigo, nombre: f.tienda.nombre, ciudad: f.tienda.ciudad, cantidad: f.cantidad, etiquetas: conEtiquetas.get(f.tienda.id) ?? 0 }))
        .sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true })),
      tiendasCliente,
    };
  }

  /** Asigna (o reemplaza) la cantidad de canales de una tienda sin pasarse del total. */
  async asignarTienda(ctx: AuthContext, id: string, dto: AsignarTiendaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE_PREP);
    const op = await this.orden(ctx, id);
    const tienda = await this.prisma.clienteTienda.findFirst({ where: { id: dto.tiendaId, clienteId: op.clienteId, active: true }, select: { id: true } });
    if (!tienda) throw new BadRequestException('La tienda no pertenece al cliente de la orden.');
    await this.prisma.$transaction(async (tx) => {
      // Misma llave de bloqueo que PLANTA para no repartir de más entre dos pantallas.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`prep:${op.id}`}))`;
      const agg = await tx.productionOrderTienda.aggregate({ _sum: { cantidad: true }, where: { productionOrderId: op.id, tiendaId: { not: dto.tiendaId } } });
      const otras = agg._sum.cantidad ?? 0;
      if (otras + dto.cantidad > op.totalCanales) {
        throw new BadRequestException(`Solo quedan ${Math.max(op.totalCanales - otras, 0)} canales por repartir (total ${op.totalCanales}).`);
      }
      await tx.productionOrderTienda.upsert({
        where: { productionOrderId_tiendaId: { productionOrderId: op.id, tiendaId: dto.tiendaId } },
        create: { productionOrderId: op.id, tiendaId: dto.tiendaId, cantidad: dto.cantidad, createdById: ctx.userId },
        update: { cantidad: dto.cantidad },
      });
    });
    return this.preparacion(ctx, id);
  }

  /**
   * Quita una tienda del reparto. Si ya tiene etiquetas impresas, estas (y sus canastillas) pasan a
   * otra tienda del reparto (`moverA`) siempre que ninguna haya salido ya en despacho o traslado;
   * las canales de la tienda quedan por repartir.
   */
  async quitarTienda(ctx: AuthContext, id: string, filaId: string, moverA?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE_PREP);
    const fila = await this.prisma.productionOrderTienda.findFirst({
      where: { id: filaId, productionOrderId: id, productionOrder: { plantId: ctx.plantId } },
      select: { id: true, tiendaId: true, tienda: { select: { nombre: true } } },
    });
    if (!fila) throw new NotFoundException('Distribución no encontrada.');
    const deTienda = { productionOrderId: id, tiendaId: fila.tiendaId };
    const etiquetas = await this.prisma.rotuladoEtiqueta.count({ where: { ...deTienda, deletedAt: null } });
    if (!etiquetas) {
      await this.prisma.productionOrderTienda.delete({ where: { id: fila.id } });
      return this.preparacion(ctx, id);
    }
    const texto = `${etiquetas} ${etiquetas === 1 ? 'etiqueta impresa' : 'etiquetas impresas'}`;
    if (!moverA) throw new BadRequestException(`${fila.tienda.nombre} ya tiene ${texto} en esta orden; elige a qué tienda del reparto pasan.`);
    const destino = await this.prisma.productionOrderTienda.findFirst({
      where: { productionOrderId: id, tiendaId: moverA, NOT: { tiendaId: fila.tiendaId } },
      select: { tienda: { select: { nombre: true } } },
    });
    if (!destino) throw new BadRequestException('La tienda a la que pasan las etiquetas debe estar en el reparto de la orden.');
    const salidas = await this.prisma.rotuladoEtiqueta.count({
      where: { ...deTienda, deletedAt: null, OR: [{ despacho: { isNot: null } }, { traslado: { isNot: null } }] },
    });
    if (salidas) throw new BadRequestException(`${salidas} de las etiquetas de ${fila.tienda.nombre} ya salieron en despacho o traslado; no se pueden pasar a otra tienda.`);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`prep:${id}`}))`;
      await tx.rotuladoEtiqueta.updateMany({ where: deTienda, data: { tiendaId: moverA } });
      await tx.rotuladoCanastilla.updateMany({ where: deTienda, data: { tiendaId: moverA } });
      await tx.productionOrderTienda.delete({ where: { id: fila.id } });
    });
    return this.preparacion(ctx, id);
  }
}
