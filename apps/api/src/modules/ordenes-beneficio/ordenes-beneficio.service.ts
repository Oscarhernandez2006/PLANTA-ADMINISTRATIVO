import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrdenBeneficioStatus, PesoCamionStatus, Prisma, SubproductoDestino } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { jornadaDe, plantDateOnly, plantToday } from '../../common/plant-date';
import { CrearOrdenBeneficioDto, EditarOrdenBeneficioDto } from './dto/orden-beneficio.dto';
import { MODULO_MOVER_ANIMALES } from './mover-animales.service';
import { MODULO_EDITAR_CANAL_CALIENTE } from '../edicion/canal-caliente-edicion.service';

export const MODULO_REGISTRAR_OB = '/recibo-materia-prima/registrar';
export const MODULO_EDITAR_OB = '/recibo-materia-prima/editar';

/* 02.1 Registrar / 02.2 Editar información: órdenes de beneficio (OB). Misma regla que PLANTA:
 * una OB nace de una guía de Peso en Camión cerrada en Peso en Pie, y los animales de esa guía
 * quedan amarrados a la orden (ordenBeneficioId + ordenSequence) en el orden en que se pesaron.
 * El consecutivo OB es global por planta y no se reutiliza aunque la orden se borre. */

export interface GuiaCandidata {
  guia: string;
  corrales: string[];
  animalesEnPie: number;
  asignados: number;
  disponibles: number;
  pcReference: number | null;
}

export interface ClienteCandidato {
  cliente: string;
  guias: GuiaCandidata[];
  totalDisponibles: number;
}

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');

@Injectable()
export class OrdenesBeneficioService {
  constructor(private readonly prisma: PrismaService) {}

  /** Clientes con guías cerradas que aún tienen animales sin orden de beneficio (de cualquier fecha). */
  async candidatos(ctx: AuthContext): Promise<ClienteCandidato[]> {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    return this.calcularCandidatos(ctx);
  }

  /**
   * Guías con animales disponibles agrupadas por cliente. Con `ordenLibreId`, los animales de esa
   * orden cuentan como disponibles (para editarla y poder conservar o cambiar su guía).
   */
  private async calcularCandidatos(ctx: AuthContext, ordenLibreId?: string): Promise<ClienteCandidato[]> {
    const libreDe = (id: string | null) => id == null || id === ordenLibreId;
    const sinOrden = await this.prisma.pesoEnPie.findMany({
      where: {
        plantId: ctx.plantId,
        deletedAt: null,
        guia: { not: null },
        OR: [{ ordenBeneficioId: null }, ...(ordenLibreId ? [{ ordenBeneficioId: ordenLibreId }] : [])],
      },
      select: { guia: true },
      distinct: ['guia'],
    });
    const guiasLibres = sinOrden.map((p) => p.guia!).filter((g) => g.trim());
    if (!guiasLibres.length) return [];

    const [camiones, pesosEnPie] = await Promise.all([
      this.prisma.pesoCamion.findMany({
        // La guía se cierra en Peso en Pie; solo las cerradas allí son candidatas.
        where: { plantId: ctx.plantId, guia: { in: guiasLibres }, deletedAt: null, pieStatus: PesoCamionStatus.cerrada },
        select: { cliente: true, guia: true, reference: true },
        orderBy: { date: 'desc' },
      }),
      this.prisma.pesoEnPie.findMany({
        where: { plantId: ctx.plantId, guia: { in: guiasLibres }, deletedAt: null },
        select: { guia: true, animalCount: true, corral: true, ordenBeneficioId: true },
      }),
    ]);

    const porGuia = new Map<string, { enPie: number; asignados: number; corrales: Set<string> }>();
    for (const p of pesosEnPie) {
      const g = p.guia?.trim();
      if (!g) continue;
      const acc = porGuia.get(g) ?? { enPie: 0, asignados: 0, corrales: new Set<string>() };
      acc.enPie += p.animalCount;
      if (!libreDe(p.ordenBeneficioId)) acc.asignados += p.animalCount;
      if (p.corral?.trim()) acc.corrales.add(p.corral.trim());
      porGuia.set(g, acc);
    }

    const porCliente = new Map<string, Map<string, number>>();
    for (const c of camiones) {
      const cliente = c.cliente?.trim();
      const g = c.guia?.trim();
      if (!cliente || !g) continue;
      const guias = porCliente.get(cliente) ?? new Map<string, number>();
      if (!guias.has(g)) guias.set(g, c.reference);
      porCliente.set(cliente, guias);
    }

    const lista: ClienteCandidato[] = [];
    for (const [cliente, guias] of porCliente) {
      const detalle: GuiaCandidata[] = [...guias.entries()]
        .filter(([g]) => porGuia.has(g))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([guia, pcReference]) => {
          const d = porGuia.get(guia)!;
          return { guia, corrales: [...d.corrales].sort(), animalesEnPie: d.enPie, asignados: d.asignados, disponibles: Math.max(0, d.enPie - d.asignados), pcReference };
        })
        .filter((g) => g.disponibles > 0);
      if (!detalle.length) continue;
      lista.push({ cliente, guias: detalle, totalDisponibles: detalle.reduce((s, g) => s + g.disponibles, 0) });
    }
    return lista.sort((a, b) => a.cliente.localeCompare(b.cliente));
  }

  /** Próximo consecutivo OB de la planta (global, no se reinicia por día; incluye borradas). */
  async siguiente(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    const agg = await this.prisma.ordenBeneficio.aggregate({ _max: { reference: true }, where: { plantId: ctx.plantId } });
    return { siguiente: (agg._max.reference ?? 0) + 1, fecha: jornadaDe() };
  }

  /** Abre una OB con una parte (o el total) de los animales disponibles de la guía. Fecha = jornada
   * de hoy (5:00 a. m. → 5:00 a. m.): de la fecha de la OB cuelga el turno de sus animales. */
  async crear(ctx: AuthContext, dto: CrearOrdenBeneficioDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    const cliente = dto.cliente.trim();
    const guia = dto.guia.trim();
    const fecha = jornadaDe();

    return this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, ctx);
      const camion = await this.camionDe(tx, ctx, cliente, guia);
      const { animalesPie, libres } = await this.animalesDeGuia(tx, ctx, guia);
      const cantidad = dto.animalCount ?? libres.length;
      if (cantidad > libres.length) throw new BadRequestException(`Solo quedan ${libres.length} animales disponibles en la guía ${guia}.`);
      const elegidos = libres.slice(0, cantidad);

      const agg = await tx.ordenBeneficio.aggregate({ _max: { reference: true }, where: { plantId: ctx.plantId } });
      const orden = await tx.ordenBeneficio.create({
        data: {
          plantId: ctx.plantId,
          reference: (agg._max.reference ?? 0) + 1,
          date: plantDateOnly(fecha),
          cliente,
          guias: [guia],
          animalCount: elegidos.length,
          status: dto.status ?? OrdenBeneficioStatus.activo,
          subproductoDestino: SubproductoDestino.empresa,
          cabezasPatas: false,
          createdById: ctx.userId,
          pcReference: camion.reference,
          bpReference: animalesPie[0]?.bpReference ?? null,
        },
      });
      await this.amarrar(tx, orden.id, elegidos);
      return { id: orden.id, reference: orden.reference, date: fecha, cliente, guias: [guia], animalCount: elegidos.length, status: orden.status, disponiblesRestantes: libres.length - elegidos.length };
    });
  }

  /** Órdenes de beneficio por rango de fecha de proceso (más recientes primero), para Editar o Mover animales. */
  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, para: 'editar' | 'mover' | 'canal' = 'editar') {
    await asegurarModulo(this.prisma, ctx, para === 'mover' ? MODULO_MOVER_ANIMALES : para === 'canal' ? MODULO_EDITAR_CANAL_CALIENTE : MODULO_EDITAR_OB);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filas = await this.prisma.ordenBeneficio.findMany({
      where: { plantId: ctx.plantId, deletedAt: null, date: { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) } },
      orderBy: [{ date: 'desc' }, { reference: 'desc' }],
      select: { id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true, _count: { select: { eventos: true } } },
      take: 1000,
    });
    return {
      desde,
      hasta,
      filas: filas.map((f) => ({ id: f.id, reference: f.reference, date: f.date.toISOString().slice(0, 10), cliente: f.cliente, guias: f.guias, animalCount: f.animalCount, status: f.status, insensibilizados: f._count.eventos })),
    };
  }

  /** Una orden con las opciones de cliente/guía que puede tomar (incluida la suya). */
  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_OB);
    const o = await this.prisma.ordenBeneficio.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: { id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true, _count: { select: { eventos: true } } },
    });
    if (!o) throw new NotFoundException('La orden de beneficio no existe.');
    const opciones = await this.calcularCandidatos(ctx, o.id);
    return {
      id: o.id,
      reference: o.reference,
      date: o.date.toISOString().slice(0, 10),
      cliente: o.cliente,
      guia: o.guias[0] ?? null,
      animalCount: o.animalCount,
      status: o.status,
      insensibilizados: o._count.eventos,
      // Con animales ya sacrificados solo se puede cambiar el estado.
      editableGuia: o._count.eventos === 0 && o.status !== OrdenBeneficioStatus.procesado,
      opciones,
    };
  }

  /**
   * Cambia cliente, estado o guía. Si cambia la guía (o el cliente), se liberan los animales de
   * la guía anterior y se amarran los disponibles de la nueva; solo se permite mientras la orden
   * no tenga animales sacrificados.
   */
  async editar(ctx: AuthContext, id: string, dto: EditarOrdenBeneficioDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_OB);
    return this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, ctx);
      const o = await tx.ordenBeneficio.findFirst({
        where: { id, plantId: ctx.plantId, deletedAt: null },
        select: { id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true, _count: { select: { eventos: true } } },
      });
      if (!o) throw new NotFoundException('La orden de beneficio no existe.');

      const cliente = dto.cliente?.trim() || o.cliente;
      const guia = dto.guia?.trim() || o.guias[0] || '';
      const status = dto.status ?? o.status;
      const cambiaGuia = guia !== (o.guias[0] ?? '') || cliente !== o.cliente;

      const data: Prisma.OrdenBeneficioUpdateInput = { status };
      let animalCount = o.animalCount;
      if (cambiaGuia) {
        if (o.status === OrdenBeneficioStatus.procesado) throw new BadRequestException('La orden ya está procesada; no se puede cambiar su guía ni su cliente.');
        if (o._count.eventos > 0) {
          throw new BadRequestException(`La orden ya tiene ${o._count.eventos} animales sacrificados; solo se puede cambiar el estado.`);
        }
        const camion = await this.camionDe(tx, ctx, cliente, guia);
        // Libera los animales de la guía anterior: vuelven a estar disponibles para otra orden.
        await tx.pesoEnPie.updateMany({ where: { ordenBeneficioId: o.id }, data: { ordenBeneficioId: null, ordenSequence: null } });
        const { animalesPie, libres } = await this.animalesDeGuia(tx, ctx, guia);
        await this.amarrar(tx, o.id, libres);
        animalCount = libres.length;
        Object.assign(data, { cliente, guias: [guia], animalCount, pcReference: camion.reference, bpReference: animalesPie[0]?.bpReference ?? null });
      }
      const act = await tx.ordenBeneficio.update({ where: { id: o.id }, data, select: { id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true } });
      return { id: act.id, reference: act.reference, date: act.date.toISOString().slice(0, 10), cliente: act.cliente, guia: act.guias[0] ?? null, animalCount: act.animalCount, status: act.status, guiaCambiada: cambiaGuia };
    });
  }

  /** Serializa la creación/edición de lotes por planta (consecutivo global y cupos); misma llave que PLANTA. */
  private bloquear(tx: Prisma.TransactionClient, ctx: AuthContext) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:ob`}))`;
  }

  /** La guía debe pertenecer al cliente en Peso en Camión. */
  private async camionDe(tx: Prisma.TransactionClient, ctx: AuthContext, cliente: string, guia: string) {
    const camion = await tx.pesoCamion.findFirst({
      where: { plantId: ctx.plantId, cliente, guia, deletedAt: null },
      select: { reference: true },
      orderBy: { date: 'desc' },
    });
    if (!camion) throw new BadRequestException('La guía no corresponde al cliente en Peso en Camión.');
    return camion;
  }

  /** Animales validados en Peso en Pie para la guía, en orden de pesaje, y los que aún no tienen orden. */
  private async animalesDeGuia(tx: Prisma.TransactionClient, ctx: AuthContext, guia: string) {
    const animalesPie = await tx.pesoEnPie.findMany({
      where: { plantId: ctx.plantId, guia, deletedAt: null },
      select: { id: true, reference: true, bpReference: true, ordenBeneficioId: true },
      orderBy: { reference: 'asc' },
    });
    if (!animalesPie.length) throw new BadRequestException('La guía no tiene animales validados en Peso en Pie.');
    const libres = animalesPie.filter((a) => !a.ordenBeneficioId);
    if (!libres.length) throw new BadRequestException('La guía ya tiene todos sus animales asignados a órdenes.');
    return { animalesPie, libres };
  }

  /** Numeración dentro de la orden (1, 2…) siguiendo el orden de pesaje. */
  private async amarrar(tx: Prisma.TransactionClient, ordenId: string, animales: { id: string }[]) {
    for (const [j, a] of animales.entries()) {
      await tx.pesoEnPie.update({ where: { id: a.id }, data: { ordenBeneficioId: ordenId, ordenSequence: j + 1 } });
    }
  }
}
