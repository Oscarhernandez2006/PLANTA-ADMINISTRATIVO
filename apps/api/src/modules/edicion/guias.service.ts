import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PesoCamionStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { EditarGuiaDto } from './dto/edicion.dto';

export const MODULO_EDITAR_GUIA = '/recibo-materia-prima/editar-guia';
const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');

/* Editar guía (absorbe "Editar nota guía" de FrigoAPP): la guía de movilización es la llave y no
 * cambia; se editan cliente, procedencia, proveedor, estado (activo = abierta en Peso en Pie,
 * inactivo = cerrada) y observaciones. Cliente/procedencia/proveedor se copian también a los
 * animales de Peso en Pie de esa guía, que los llevan desnormalizados. */

@Injectable()
export class GuiasService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filas = await this.prisma.pesoCamion.findMany({
      where: { plantId: ctx.plantId, deletedAt: null, date: { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) } },
      orderBy: [{ date: 'desc' }, { reference: 'desc' }],
      select: { id: true, reference: true, referenciaLote: true, date: true, guia: true, cliente: true, procedencia: true, proveedor: true, placa: true, cantidad: true, netoKg: true, pieStatus: true, observaciones: true },
      take: 1000,
    });
    return { desde, hasta, filas: filas.map((f) => this.fila(f)) };
  }

  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    const g = await this.prisma.pesoCamion.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: { id: true, reference: true, referenciaLote: true, date: true, guia: true, cliente: true, procedencia: true, proveedor: true, placa: true, conductor: true, cantidad: true, netoKg: true, pieStatus: true, observaciones: true },
    });
    if (!g) throw new NotFoundException('La guía no existe.');
    const [clientes, procedencias, proveedores, animales, ordenes] = await Promise.all([
      this.prisma.cliente.findMany({ where: { active: true }, orderBy: { concepto: 'asc' }, select: { concepto: true, nit: true } }),
      this.prisma.procedencia.findMany({ where: { active: true }, orderBy: { concepto: 'asc' }, select: { concepto: true, rspp: true, nit: true, code: true } }),
      this.prisma.proveedor.findMany({ where: { active: true }, orderBy: { concepto: 'asc' }, select: { concepto: true, nit: true, code: true } }),
      g.guia ? this.prisma.pesoEnPie.count({ where: { plantId: ctx.plantId, deletedAt: null, guia: g.guia } }) : 0,
      g.guia ? this.prisma.ordenBeneficio.findMany({ where: { plantId: ctx.plantId, deletedAt: null, guias: { has: g.guia } }, select: { reference: true, cliente: true }, orderBy: { reference: 'asc' } }) : [],
    ]);
    return {
      ...this.fila(g),
      conductor: g.conductor,
      animalesEnPie: animales,
      ordenes,
      opciones: {
        clientes: clientes.map((c) => ({ valor: c.concepto, etiqueta: c.nit ? `${c.nit} | ${c.concepto}` : c.concepto })),
        procedencias: procedencias.map((p) => ({ valor: p.concepto, etiqueta: `${p.rspp || p.nit || p.code} | ${p.concepto}` })),
        proveedores: proveedores.map((p) => ({ valor: p.concepto, etiqueta: `${p.nit || p.code} | ${p.concepto}` })),
      },
    };
  }

  async editar(ctx: AuthContext, id: string, dto: EditarGuiaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.pesoCamion.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, guia: true, cliente: true, procedencia: true, proveedor: true } });
      if (!g) throw new NotFoundException('La guía no existe.');
      const cliente = dto.cliente?.trim();
      const procedencia = dto.procedencia?.trim();
      const proveedor = dto.proveedor?.trim();
      if (cliente && !(await tx.cliente.findUnique({ where: { concepto: cliente }, select: { id: true } }))) throw new BadRequestException('El cliente no existe en el catálogo.');
      if (procedencia && !(await tx.procedencia.findUnique({ where: { concepto: procedencia }, select: { id: true } }))) throw new BadRequestException('La procedencia no existe en el catálogo.');
      if (proveedor && !(await tx.proveedor.findUnique({ where: { concepto: proveedor }, select: { id: true } }))) throw new BadRequestException('El proveedor no existe en el catálogo.');

      const act = await tx.pesoCamion.update({
        where: { id: g.id },
        data: {
          ...(cliente ? { cliente } : {}),
          ...(procedencia ? { procedencia } : {}),
          ...(proveedor ? { proveedor } : {}),
          ...(dto.estado ? { pieStatus: dto.estado === 'activo' ? PesoCamionStatus.abierta : PesoCamionStatus.cerrada } : {}),
          ...(dto.observaciones != null ? { observaciones: dto.observaciones.trim() || null } : {}),
        },
        select: { id: true, reference: true, referenciaLote: true, date: true, guia: true, cliente: true, procedencia: true, proveedor: true, placa: true, cantidad: true, netoKg: true, pieStatus: true, observaciones: true },
      });
      // Los animales de la guía llevan copia de estos datos.
      const copia = { ...(cliente ? { cliente } : {}), ...(procedencia ? { procedencia } : {}), ...(proveedor ? { proveedor } : {}) };
      let animalesActualizados = 0;
      if (g.guia && Object.keys(copia).length) {
        const r = await tx.pesoEnPie.updateMany({ where: { plantId: ctx.plantId, deletedAt: null, guia: g.guia }, data: copia });
        animalesActualizados = r.count;
      }
      return { ...this.fila(act), animalesActualizados };
    });
  }

  private fila(f: { id: string; reference: number; referenciaLote: string | null; date: Date; guia: string | null; cliente: string | null; procedencia: string | null; proveedor: string | null; placa: string | null; cantidad: number | null; netoKg: unknown; pieStatus: PesoCamionStatus; observaciones: string | null }) {
    return {
      id: f.id,
      reference: f.reference,
      referenciaLote: f.referenciaLote,
      date: f.date.toISOString().slice(0, 10),
      guia: f.guia,
      cliente: f.cliente,
      procedencia: f.procedencia,
      proveedor: f.proveedor,
      placa: f.placa,
      cantidad: f.cantidad,
      netoKg: f.netoKg == null ? null : Number(f.netoKg),
      estado: f.pieStatus === PesoCamionStatus.abierta ? ('activo' as const) : ('inactivo' as const),
      observaciones: f.observaciones,
    };
  }
}
