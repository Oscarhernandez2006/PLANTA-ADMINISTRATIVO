import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CanalAnimalTipo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { codigoAnimal, consecutivoBasesDia, consecutivoBasesSemana, turnoDiario } from '../../common/turno-semanal';
import { EditarCanalCalienteDto } from './dto/edicion.dto';

export const MODULO_EDITAR_CANAL_CALIENTE = '/recibo-materia-prima/editar-canal-caliente';

/* Editar información canal caliente (absorbe de FrigoAPP: cambiar PEP, piel, PEC, PEF, destino,
 * especies, bodega y observación): por cada animal de la OB se corrigen el peso en pie, la piel y
 * la especie, y por cada pieza el peso en caliente, el peso en frío (si ya se despachó), destino,
 * bodega, cava y observación. Las correcciones de piel y de pieza dejan rastro (PielEdicion /
 * CanalPiezaEdicion) igual que cuando se corrigen desde PLANTA. */

const ORDEN_PIEZA: Record<string, number> = { canal: 0, cizq: 1, cder: 2 };
const dec = (v: unknown) => (v == null ? null : Number(v));

@Injectable()
export class CanalCalienteEdicionService {
  constructor(private readonly prisma: PrismaService) {}

  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_CANAL_CALIENTE);
    const o = await this.prisma.ordenBeneficio.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true,
        eventos: {
          orderBy: { sequence: 'asc' },
          select: {
            id: true, sequence: true, turnoDia: true, stunnedAt: true, pesoPielKg: true, canalAnimalTipo: true, canalTipo: true, conCola: true,
            canalPiezas: {
              select: {
                id: true, pieza: true, pesoKg: true, turno: true, bodega: true, cava: true, destino: true, observaciones: true,
                despacho: { select: { despachoKg: true, dispatchOrder: { select: { odNumber: true } } } },
                despachoCanal: { select: { despachoKg: true, canalDispatchOrder: { select: { dcNumber: true } } } },
              },
            },
          },
        },
      },
    });
    if (!o) throw new NotFoundException('La orden de beneficio no existe.');
    const [pies, baseDia, baseSemana, bodegas, catalogoCanal] = await Promise.all([
      this.prisma.pesoEnPie.findMany({ where: { ordenBeneficioId: o.id, deletedAt: null }, select: { id: true, ordenSequence: true, pesoTotalKg: true, animalCount: true, tipoAnimal: true, corral: true } }),
      consecutivoBasesDia(this.prisma, ctx.plantId, [o.date]),
      consecutivoBasesSemana(this.prisma, ctx.plantId, [o.date]),
      this.prisma.bodega.findMany({ where: { active: true }, orderBy: { nombre: 'asc' }, select: { nombre: true } }),
      // Valores ya usados en Canal Caliente, para sugerirlos al editar.
      this.prisma.$queryRaw<{ campo: string; valor: string }[]>`
        select distinct 'destino' campo, destino valor from canal_pieza where destino is not null and destino <> ''
        union select distinct 'cava', cava from canal_pieza where cava is not null and cava <> ''
        union select distinct 'bodega', bodega from canal_pieza where bodega is not null and bodega <> ''
        order by 1, 2`,
    ]);
    const piePorSeq = new Map(pies.map((p) => [p.ordenSequence, p]));
    const turnoBase = baseDia.get(o.id) ?? 0;
    const semanaBase = baseSemana.get(o.id) ?? 0;
    const sugerencias = (campo: string) => catalogoCanal.filter((c) => c.campo === campo).map((c) => c.valor);
    return {
      orden: { id: o.id, reference: o.reference, date: o.date.toISOString().slice(0, 10), cliente: o.cliente, guias: o.guias, animalCount: o.animalCount, status: o.status },
      animales: o.eventos.map((e) => {
        const pie = piePorSeq.get(e.sequence);
        const piezas = [...e.canalPiezas].sort((a, b) => ORDEN_PIEZA[a.pieza] - ORDEN_PIEZA[b.pieza]);
        return {
          eventoId: e.id,
          sequence: e.sequence,
          codigo: codigoAnimal(o.date, semanaBase + e.sequence),
          turno: piezas.find((p) => p.turno != null)?.turno ?? turnoDiario(e, turnoBase),
          pieId: pie?.id ?? null,
          pepKg: dec(pie?.pesoTotalKg),
          corral: pie?.corral ?? null,
          pielKg: dec(e.pesoPielKg),
          canalAnimalTipo: e.canalAnimalTipo,
          canalTipo: e.canalTipo,
          conCola: e.conCola,
          piezas: piezas.map((p) => ({
            id: p.id,
            pieza: p.pieza,
            pesoKg: Number(p.pesoKg),
            pecfKg: dec(p.despacho?.despachoKg ?? p.despachoCanal?.despachoKg),
            despachada: !!(p.despacho || p.despachoCanal),
            ordenDespacho: p.despacho ? `OD${p.despacho.dispatchOrder.odNumber}` : p.despachoCanal ? `DC${p.despachoCanal.canalDispatchOrder.dcNumber}` : null,
            bodega: p.bodega,
            cava: p.cava,
            destino: p.destino,
            observaciones: p.observaciones,
          })),
        };
      }),
      opciones: {
        especies: Object.values(CanalAnimalTipo),
        bodegas: [...new Set([...bodegas.map((b) => b.nombre), ...sugerencias('bodega')])].sort(),
        cavas: sugerencias('cava'),
        destinos: sugerencias('destino'),
      },
    };
  }

  async editar(ctx: AuthContext, id: string, dto: EditarCanalCalienteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_CANAL_CALIENTE);
    return this.prisma.$transaction(async (tx) => {
      const o = await tx.ordenBeneficio.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, reference: true } });
      if (!o) throw new NotFoundException('La orden de beneficio no existe.');
      let cambios = 0;
      for (const a of dto.animales) {
        const e = await tx.ordenBeneficioEvento.findFirst({
          where: { id: a.eventoId, ordenBeneficioId: o.id },
          select: { id: true, sequence: true, pesoPielKg: true, canalAnimalTipo: true, canalPiezas: { select: { id: true, pieza: true, pesoKg: true, destino: true, observaciones: true, despacho: { select: { id: true } }, despachoCanal: { select: { id: true } } } } },
        });
        if (!e) throw new BadRequestException('Uno de los animales no pertenece a esta orden.');

        if (a.pepKg != null) {
          const pie = await tx.pesoEnPie.findFirst({ where: { ordenBeneficioId: o.id, ordenSequence: e.sequence, deletedAt: null }, select: { id: true, animalCount: true } });
          if (!pie) throw new BadRequestException(`El animal ${e.sequence} no tiene registro en Peso en Pie para cambiar el PEP.`);
          await tx.pesoEnPie.update({ where: { id: pie.id }, data: { pesoTotalKg: a.pepKg, pesoPromedioKg: pie.animalCount ? a.pepKg / pie.animalCount : a.pepKg } });
          cambios++;
        }
        if (a.pielKg != null && Number(e.pesoPielKg ?? -1) !== a.pielKg) {
          await tx.ordenBeneficioEvento.update({ where: { id: e.id }, data: { pesoPielKg: a.pielKg, ...(e.pesoPielKg == null ? { pieladoAt: new Date(), pielOperatorId: ctx.userId } : {}) } });
          if (e.pesoPielKg != null) await tx.pielEdicion.create({ data: { eventoId: e.id, pesoAnteriorKg: e.pesoPielKg, pesoNuevoKg: a.pielKg, editedById: ctx.userId } });
          cambios++;
        }
        const tipoNuevo = a.canalAnimalTipo as CanalAnimalTipo | undefined;
        if (tipoNuevo && tipoNuevo !== e.canalAnimalTipo) {
          await tx.ordenBeneficioEvento.update({ where: { id: e.id }, data: { canalAnimalTipo: tipoNuevo } });
          cambios++;
        }
        for (const pz of a.piezas ?? []) {
          const p = e.canalPiezas.find((x) => x.id === pz.id);
          if (!p) throw new BadRequestException(`La pieza no pertenece al animal ${e.sequence}.`);
          const data: Prisma.CanalPiezaUpdateInput = {};
          if (pz.pesoKg != null && Number(p.pesoKg) !== pz.pesoKg) data.pesoKg = pz.pesoKg;
          if (pz.destino != null && (p.destino ?? '') !== pz.destino.trim()) data.destino = pz.destino.trim() || null;
          if (pz.bodega != null) data.bodega = pz.bodega.trim() || null;
          if (pz.cava != null) data.cava = pz.cava.trim() || null;
          if (pz.observaciones != null && (p.observaciones ?? '') !== pz.observaciones.trim()) data.observaciones = pz.observaciones.trim() || null;
          if (Object.keys(data).length) {
            await tx.canalPieza.update({ where: { id: p.id }, data });
            // Rastro de la corrección (peso/destino/tipo/observación), como en PLANTA.
            if (data.pesoKg != null || data.destino !== undefined || data.observaciones !== undefined || tipoNuevo) {
              await tx.canalPiezaEdicion.create({
                data: {
                  piezaId: p.id,
                  pesoAnteriorKg: p.pesoKg,
                  pesoNuevoKg: pz.pesoKg ?? p.pesoKg,
                  destinoAnterior: p.destino,
                  destinoNuevo: pz.destino != null ? pz.destino.trim() || null : p.destino,
                  piezaAnterior: p.pieza,
                  piezaNueva: p.pieza,
                  tipoAnterior: e.canalAnimalTipo,
                  tipoNuevo: tipoNuevo ?? e.canalAnimalTipo,
                  observacionesAnterior: p.observaciones,
                  observacionesNueva: pz.observaciones != null ? pz.observaciones.trim() || null : p.observaciones,
                  editedById: ctx.userId,
                },
              });
            }
            cambios++;
          }
          if (pz.pecfKg != null) {
            if (p.despacho) await tx.dispatchOrderItem.update({ where: { id: p.despacho.id }, data: { despachoKg: pz.pecfKg } });
            else if (p.despachoCanal) await tx.canalDispatchOrderItem.update({ where: { id: p.despachoCanal.id }, data: { despachoKg: pz.pecfKg } });
            else throw new BadRequestException(`La pieza del animal ${e.sequence} aún no se ha despachado; el peso en frío se toma al despacharla.`);
            cambios++;
          }
        }
      }
      return { reference: o.reference, cambios };
    });
  }
}
