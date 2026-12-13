import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrdenBeneficioStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarAccion } from '../../common/auth/acciones';
import { asegurarModulo } from '../../common/auth/modulos';
import { jornadaDe, plantDateOnly } from '../../common/plant-date';
import { CrearLoteDto, EliminarOrdenDto, PlanearDto } from './dto/registrar-ob.dto';
import { anotar } from './bitacora';
import { MODULO_REGISTRAR_OB, OrdenesBeneficioService } from './ordenes-beneficio.service';

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Registrar OB 2.0: órdenes del día con su avance por estación, apertura en tanda, eliminación de
 * órdenes sin sacrificar, planeación del día (posición y corral de salida que ve el Box) y
 * bitácora de cada orden.
 */
@Injectable()
export class RegistrarObService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordenes: OrdenesBeneficioService,
  ) {}

  /** Órdenes de la jornada (más las abiertas de días anteriores) con el avance en Box, Pieles y Canal Caliente. */
  async dia(ctx: AuthContext, fechaParam?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    if (fechaParam != null && !esFecha(fechaParam)) throw new BadRequestException('La fecha debe tener el formato AAAA-MM-DD.');
    const jornada = fechaParam ?? jornadaDe();
    const dia = plantDateOnly(jornada);
    const hace7 = new Date(dia.getTime() - 7 * 86_400_000);
    const filas = await this.prisma.ordenBeneficio.findMany({
      where: {
        plantId: ctx.plantId,
        deletedAt: null,
        OR: [{ date: dia }, { date: { lt: dia, gte: hace7 }, status: OrdenBeneficioStatus.activo, canalCalienteCerradaAt: null }],
      },
      orderBy: [{ date: 'asc' }, { ordenDia: { sort: 'asc', nulls: 'last' } }, { reference: 'asc' }],
      select: {
        id: true,
        reference: true,
        date: true,
        cliente: true,
        guias: true,
        animalCount: true,
        status: true,
        ordenDia: true,
        corralSalida: true,
        createdAt: true,
        createdById: true,
        pielesCerradaAt: true,
        canalCalienteCerradaAt: true,
        animales: { where: { deletedAt: null }, select: { proveedor: true, procedencia: true, corral: true, pesoTotalKg: true, tipoAnimal: true } },
        eventos: { select: { stunnedAt: true, pesoPielKg: true, canalPiezas: { select: { pesoKg: true } } } },
        _count: { select: { bitacora: true } },
      },
      take: 500,
    });
    const ids = [...new Set(filas.map((f) => f.createdById))];
    const usuarios = ids.length ? await this.prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const nombre = new Map(usuarios.map((u) => [u.id, u.fullName]));
    const unicos = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))];

    const ordenes = filas.map((f) => {
      const tumbados = f.eventos.map((e) => e.stunnedAt.getTime());
      const conCanal = f.eventos.filter((e) => e.canalPiezas.length > 0);
      const kgCanal = f.eventos.reduce((s, e) => s + e.canalPiezas.reduce((t, p) => t + Number(p.pesoKg), 0), 0);
      const kgPie = f.animales.reduce((s, a) => s + Number(a.pesoTotalKg ?? 0), 0);
      const tipos = new Map<string, number>();
      for (const a of f.animales) {
        const t = a.tipoAnimal?.trim().toUpperCase() || 'SIN TIPO';
        tipos.set(t, (tipos.get(t) ?? 0) + 1);
      }
      return {
        id: f.id,
        reference: f.reference,
        date: iso(f.date),
        deOtroDia: iso(f.date) !== jornada,
        cliente: f.cliente,
        guias: f.guias,
        animalCount: f.animalCount,
        status: f.status,
        ordenDia: f.ordenDia,
        corralSalida: f.corralSalida,
        creadaAt: f.createdAt.toISOString(),
        creadaPor: nombre.get(f.createdById) ?? '—',
        proveedor: unicos(f.animales.map((a) => a.proveedor)).join(' / ') || null,
        procedencia: unicos(f.animales.map((a) => a.procedencia)).join(' / ') || null,
        corrales: unicos(f.animales.map((a) => a.corral)),
        tipos: [...tipos].map(([tipo, cantidad]) => ({ tipo, cantidad })).sort((a, b) => b.cantidad - a.cantidad),
        kgPie: r1(kgPie),
        box: { n: f.eventos.length, primera: tumbados.length ? new Date(Math.min(...tumbados)).toISOString() : null, ultima: tumbados.length ? new Date(Math.max(...tumbados)).toISOString() : null },
        pieles: { n: f.eventos.filter((e) => e.pesoPielKg != null).length, cerradaAt: f.pielesCerradaAt?.toISOString() ?? null },
        canal: { n: conCanal.length, kg: r1(kgCanal), cerradaAt: f.canalCalienteCerradaAt?.toISOString() ?? null },
        rendimiento: kgPie > 0 && conCanal.length === f.eventos.length && f.eventos.length > 0 && f.eventos.length === f.animalCount ? r1((kgCanal / kgPie) * 100) : null,
        bitacora: f._count.bitacora,
        eliminable: f.eventos.length === 0,
      };
    });
    const sum = (fn: (o: (typeof ordenes)[number]) => number) => ordenes.reduce((s, o) => s + fn(o), 0);
    return {
      jornada,
      ordenes,
      resumen: {
        ordenes: ordenes.length,
        programadas: sum((o) => o.animalCount),
        sacrificadas: sum((o) => o.box.n),
        pieles: sum((o) => o.pieles.n),
        canales: sum((o) => o.canal.n),
        kgPie: r1(sum((o) => o.kgPie)),
        kgCanal: r1(sum((o) => o.canal.kg)),
        cerradas: ordenes.filter((o) => o.canal.cerradaAt).length,
      },
    };
  }

  /** Abre una orden por cada ítem, en el orden recibido (consecutivos seguidos). Si una falla, se informa y se sigue con las demás. */
  async crearLote(ctx: AuthContext, dto: CrearLoteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    const creadas: Awaited<ReturnType<OrdenesBeneficioService['crear']>>[] = [];
    const errores: { guia: string; mensaje: string }[] = [];
    for (const item of dto.ordenes) {
      try {
        creadas.push(await this.ordenes.crear(ctx, item));
      } catch (e) {
        const r = (e as { response?: { message?: string | string[] }; message?: string }).response?.message ?? (e as Error).message;
        errores.push({ guia: item.guia, mensaje: Array.isArray(r) ? r.join(' ') : String(r) });
      }
    }
    return { creadas, errores };
  }

  /** Elimina (lógicamente) una orden sin animales sacrificados: libera sus animales para otra orden. El consecutivo no se reutiliza. */
  async eliminar(ctx: AuthContext, id: string, dto: EliminarOrdenDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    await asegurarAccion(this.prisma, ctx, MODULO_REGISTRAR_OB, 'eliminar');
    return this.prisma.$transaction(async (tx) => {
      const o = await tx.ordenBeneficio.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, reference: true, cliente: true, guias: true, animalCount: true, _count: { select: { eventos: true } } } });
      if (!o) throw new NotFoundException('La orden de beneficio no existe.');
      if (o._count.eventos > 0) throw new BadRequestException(`La OB${o.reference} ya tiene ${o._count.eventos} animales sacrificados; no se puede eliminar.`);
      const liberados = await tx.pesoEnPie.updateMany({ where: { ordenBeneficioId: o.id }, data: { ordenBeneficioId: null, ordenSequence: null } });
      await tx.historicoBeneficio.deleteMany({ where: { ordenBeneficioId: o.id } });
      await anotar(tx, o.id, ctx.userId, 'eliminada', `Eliminada: ${o.animalCount} animales de la guía ${o.guias.join(' / ')} vuelven a quedar disponibles`, dto.motivo);
      await tx.ordenBeneficio.update({ where: { id: o.id }, data: { deletedAt: new Date(), status: OrdenBeneficioStatus.inactivo } });
      return { reference: o.reference, liberados: liberados.count };
    });
  }

  /** Planeación del día: posición prevista de sacrificio y corral de salida de cada orden (lo ve el Box). */
  async planear(ctx: AuthContext, dto: PlanearDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    const ids = dto.ordenes.map((o) => o.id);
    return this.prisma.$transaction(async (tx) => {
      const actuales = await tx.ordenBeneficio.findMany({ where: { id: { in: ids }, plantId: ctx.plantId, deletedAt: null }, select: { id: true, reference: true, ordenDia: true, corralSalida: true } });
      const porId = new Map(actuales.map((a) => [a.id, a]));
      let cambiadas = 0;
      for (const item of dto.ordenes) {
        const a = porId.get(item.id);
        if (!a) continue;
        const ordenDia = item.ordenDia === undefined ? a.ordenDia : item.ordenDia;
        const corralSalida = item.corralSalida === undefined ? a.corralSalida : item.corralSalida?.trim().toUpperCase() || null;
        if (ordenDia === a.ordenDia && corralSalida === a.corralSalida) continue;
        await tx.ordenBeneficio.update({ where: { id: a.id }, data: { ordenDia, corralSalida } });
        const partes = [ordenDia !== a.ordenDia ? `posición ${a.ordenDia ?? '—'} → ${ordenDia ?? '—'}` : null, corralSalida !== a.corralSalida ? `corral de salida ${a.corralSalida ?? '—'} → ${corralSalida ?? '—'}` : null].filter(Boolean);
        await anotar(tx, a.id, ctx.userId, 'planeada', partes.join(' · '));
        cambiadas++;
      }
      return { cambiadas };
    });
  }

  /** Bitácora de una orden: quién la abrió, editó, planeó, movió animales o la eliminó. */
  async bitacora(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    const o = await this.prisma.ordenBeneficio.findFirst({ where: { id, plantId: ctx.plantId }, select: { id: true } });
    if (!o) throw new NotFoundException('La orden de beneficio no existe.');
    const lista = await this.prisma.ordenBeneficioBitacora.findMany({ where: { ordenBeneficioId: id }, orderBy: { createdAt: 'desc' } });
    const ids = [...new Set(lista.map((e) => e.userId))];
    const usuarios = ids.length ? await this.prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const nombre = new Map(usuarios.map((u) => [u.id, u.fullName]));
    return lista.map((e) => ({ id: e.id, accion: e.accion, detalle: e.detalle, motivo: e.motivo, usuario: nombre.get(e.userId) ?? '—', fecha: e.createdAt.toISOString() }));
  }
}
