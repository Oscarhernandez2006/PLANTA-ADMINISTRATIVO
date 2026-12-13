import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrdenBeneficioStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { codigoAnimal, consecutivoBasesSemana } from '../../common/turno-semanal';
import { MoverAnimalesDto } from './dto/orden-beneficio.dto';
import { anotar } from './bitacora';

export const MODULO_MOVER_ANIMALES = '/recibo-materia-prima/mover-animales';
const DIA_MS = 86_400_000;

/* Mover animales: pasa animales de una OB a otra. En nuestra base el animal es la fila de Peso en
 * Pie amarrada a la orden (ordenBeneficioId + ordenSequence); solo se mueven los que aún no han
 * pasado por Sacrificio (sin evento con su secuencia). Al mover se actualizan animalCount y guías
 * de ambas órdenes, la numeración del origen queda contigua detrás de los ya sacrificados y los
 * movidos se agregan al final del destino. */

@Injectable()
export class MoverAnimalesService {
  constructor(private readonly prisma: PrismaService) {}

  /** La orden con sus animales (y si cada uno se puede mover) y las órdenes que pueden recibirlos. */
  async opciones(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_MOVER_ANIMALES);
    const o = await this.cargar(this.prisma, ctx, id);
    const [pies, bases, destinos] = await Promise.all([
      this.prisma.pesoEnPie.findMany({
        where: { ordenBeneficioId: o.id, deletedAt: null },
        orderBy: { ordenSequence: 'asc' },
        select: { id: true, ordenSequence: true, reference: true, guia: true, corral: true, tipoAnimal: true, pesoTotalKg: true },
      }),
      consecutivoBasesSemana(this.prisma, ctx.plantId, [o.date]),
      this.prisma.ordenBeneficio.findMany({
        // Destinos: órdenes abiertas de la misma semana de proceso (±7 días), sin contar la propia.
        where: { plantId: ctx.plantId, deletedAt: null, id: { not: o.id }, status: { not: OrdenBeneficioStatus.procesado }, date: { gte: new Date(o.date.getTime() - 7 * DIA_MS), lte: new Date(o.date.getTime() + 7 * DIA_MS) } },
        orderBy: [{ date: 'desc' }, { reference: 'desc' }],
        select: { id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true },
      }),
    ]);
    const sacrificadas = new Set(o.eventos.map((e) => e.sequence));
    const base = bases.get(o.id) ?? 0;
    return {
      orden: { id: o.id, reference: o.reference, date: o.date.toISOString().slice(0, 10), cliente: o.cliente, guias: o.guias, animalCount: o.animalCount, status: o.status, sacrificados: o.eventos.length },
      animales: pies.map((p) => ({
        pieId: p.id,
        sequence: p.ordenSequence,
        codigo: p.ordenSequence != null ? codigoAnimal(o.date, base + p.ordenSequence) : null,
        guia: p.guia,
        corral: p.corral,
        tipo: p.tipoAnimal,
        pesoKg: p.pesoTotalKg == null ? null : Number(p.pesoTotalKg),
        movible: p.ordenSequence != null && !sacrificadas.has(p.ordenSequence),
      })),
      destinos: destinos.map((d) => ({ id: d.id, reference: d.reference, date: d.date.toISOString().slice(0, 10), cliente: d.cliente, guias: d.guias, animalCount: d.animalCount, status: d.status })),
    };
  }

  async mover(ctx: AuthContext, id: string, dto: MoverAnimalesDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_MOVER_ANIMALES);
    if (!dto.todos && !dto.pieIds?.length) throw new BadRequestException('Elige el animal a mover o "Mover todos".');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.plantId}:ob`}))`;
      const origen = await this.cargar(tx, ctx, id);
      if (dto.destinoId === origen.id) throw new BadRequestException('La orden destino debe ser distinta a la de origen.');
      const destino = await this.cargar(tx, ctx, dto.destinoId);
      if (destino.status === OrdenBeneficioStatus.procesado) throw new BadRequestException(`La OB${destino.reference} ya está procesada; no puede recibir animales.`);

      const pies = await tx.pesoEnPie.findMany({ where: { ordenBeneficioId: origen.id, deletedAt: null }, orderBy: { ordenSequence: 'asc' }, select: { id: true, ordenSequence: true, guia: true } });
      const sacrificadas = new Set(origen.eventos.map((e) => e.sequence));
      const movibles = pies.filter((p) => p.ordenSequence != null && !sacrificadas.has(p.ordenSequence));
      const elegidos = dto.todos ? movibles : movibles.filter((p) => dto.pieIds!.includes(p.id));
      if (!elegidos.length) throw new BadRequestException('Ninguno de los animales elegidos se puede mover: ya pasaron por Sacrificio o no pertenecen a la orden.');
      if (!dto.todos && elegidos.length !== dto.pieIds!.length) throw new BadRequestException('Alguno de los animales ya fue sacrificado o no pertenece a esta orden.');

      // Destino: se agregan al final de su numeración.
      const ultimo = await tx.pesoEnPie.aggregate({ _max: { ordenSequence: true }, where: { ordenBeneficioId: destino.id, deletedAt: null } });
      let seq = Math.max(ultimo._max.ordenSequence ?? 0, destino.animalCount);
      for (const p of elegidos) await tx.pesoEnPie.update({ where: { id: p.id }, data: { ordenBeneficioId: destino.id, ordenSequence: ++seq } });

      // Origen: los que quedan sin sacrificar se renumeran contiguos detrás de los ya sacrificados.
      const idsMovidos = new Set(elegidos.map((p) => p.id));
      const restantes = pies.filter((p) => !idsMovidos.has(p.id));
      let siguiente = Math.max(0, ...sacrificadas);
      for (const p of restantes.filter((p) => !sacrificadas.has(p.ordenSequence!))) {
        await tx.pesoEnPie.update({ where: { id: p.id }, data: { ordenSequence: ++siguiente } });
      }

      // Guías: el destino suma las de los movidos; el origen conserva solo las que aún tiene.
      const guiasMovidas = [...new Set(elegidos.map((p) => p.guia?.trim()).filter((g): g is string => !!g))];
      const guiasOrigen = origen.guias.filter((g) => restantes.some((p) => p.guia?.trim() === g) || !guiasMovidas.includes(g));
      await tx.ordenBeneficio.update({ where: { id: origen.id }, data: { animalCount: restantes.length, guias: guiasOrigen } });
      await tx.ordenBeneficio.update({ where: { id: destino.id }, data: { animalCount: destino.animalCount + elegidos.length, guias: [...new Set([...destino.guias, ...guiasMovidas])] } });
      await anotar(tx, origen.id, ctx.userId, 'movidos', `${elegidos.length} animales movidos a la OB${destino.reference} (quedan ${restantes.length})`);
      await anotar(tx, destino.id, ctx.userId, 'recibidos', `${elegidos.length} animales recibidos de la OB${origen.reference} (ahora ${destino.animalCount + elegidos.length})`);

      return {
        movidos: elegidos.length,
        origen: { reference: origen.reference, animalCount: restantes.length },
        destino: { reference: destino.reference, animalCount: destino.animalCount + elegidos.length },
      };
    });
  }

  private async cargar(db: Prisma.TransactionClient | PrismaService, ctx: AuthContext, id: string) {
    const o = await db.ordenBeneficio.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: { id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true, eventos: { select: { sequence: true } } },
    });
    if (!o) throw new NotFoundException('La orden de beneficio no existe.');
    return o;
  }
}
