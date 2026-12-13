import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrdenBeneficioStatus, PesoCamionStatus, Prisma, SubproductoDestino } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { jornadaDe, plantDateOnly, plantToday } from '../../common/plant-date';
import { CrearOrdenBeneficioDto, EditarOrdenBeneficioDto } from './dto/orden-beneficio.dto';
import { anotar } from './bitacora';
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
  /** Datos de la guía para la bandeja (Registrar OB 2.0). */
  proveedor: string | null;
  procedencia: string | null;
  placa: string | null;
  fechaCamion: string | null;
  /** Primer y último pesaje en pie de los animales libres (ISO). */
  pesadoDesde: string | null;
  pesadoHasta: string | null;
  kgLibres: number;
  pesoPromedioKg: number | null;
  /** 'promediado' si los animales libres se pesaron por lote. */
  tipoPesaje: 'individual' | 'promediado' | 'mixto';
  tipos: { tipo: string; cantidad: number }[];
  sinCorral: number;
  /** Rendimiento histórico del proveedor (últimos 120 días del histórico) y sus reses. */
  rendimientoProveedor: number | null;
  resesProveedor: number;
}

export interface ClienteCandidato {
  cliente: string;
  guias: GuiaCandidata[];
  totalDisponibles: number;
  /** Tarifa de sacrificio del firmador (hoja TARIFAS); null si no tiene. */
  tarifa: number | null;
}

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');

/** Mismo normalizado que el sync del histórico: la tarifa de "AGROPECUARIA SANTACRUZ SAS" sirve para "AGROPECUARIA SANTACRUZ". */
export function nombreTarifa(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[.,]/g, ' ')
    .replace(/\bS\s*A\s*S\b|\bSAS\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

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

    const [camiones, pesosEnPie, tarifas] = await Promise.all([
      this.prisma.pesoCamion.findMany({
        // La guía se cierra en Peso en Pie; solo las cerradas allí son candidatas.
        where: { plantId: ctx.plantId, guia: { in: guiasLibres }, deletedAt: null, pieStatus: PesoCamionStatus.cerrada },
        select: { cliente: true, guia: true, reference: true, proveedor: true, procedencia: true, placa: true, date: true },
        orderBy: { date: 'desc' },
      }),
      this.prisma.pesoEnPie.findMany({
        where: { plantId: ctx.plantId, guia: { in: guiasLibres }, deletedAt: null },
        select: { guia: true, animalCount: true, corral: true, ordenBeneficioId: true, tipoAnimal: true, tipoPesaje: true, pesoTotalKg: true, createdAt: true },
      }),
      this.prisma.historicoTarifa.findMany({ where: { plantId: ctx.plantId }, select: { cliente: true, valorBase: true } }),
    ]);

    type Acc = { enPie: number; asignados: number; corrales: Set<string>; kgLibres: number; libres: number; desde: Date | null; hasta: Date | null; promediado: number; individual: number; tipos: Map<string, number>; sinCorral: number };
    const porGuia = new Map<string, Acc>();
    for (const p of pesosEnPie) {
      const g = p.guia?.trim();
      if (!g) continue;
      const acc = porGuia.get(g) ?? { enPie: 0, asignados: 0, corrales: new Set<string>(), kgLibres: 0, libres: 0, desde: null, hasta: null, promediado: 0, individual: 0, tipos: new Map(), sinCorral: 0 };
      acc.enPie += p.animalCount;
      if (p.corral?.trim()) acc.corrales.add(p.corral.trim());
      if (!libreDe(p.ordenBeneficioId)) acc.asignados += p.animalCount;
      else {
        acc.libres += p.animalCount;
        acc.kgLibres += Number(p.pesoTotalKg ?? 0);
        if (!acc.desde || p.createdAt < acc.desde) acc.desde = p.createdAt;
        if (!acc.hasta || p.createdAt > acc.hasta) acc.hasta = p.createdAt;
        if (p.tipoPesaje === 'promediado') acc.promediado += p.animalCount;
        else acc.individual += p.animalCount;
        const tipo = p.tipoAnimal?.trim().toUpperCase() || 'SIN TIPO';
        acc.tipos.set(tipo, (acc.tipos.get(tipo) ?? 0) + p.animalCount);
        if (!p.corral?.trim()) acc.sinCorral += p.animalCount;
      }
      porGuia.set(g, acc);
    }

    type Camion = { reference: number; proveedor: string | null; procedencia: string | null; placa: string | null; date: Date };
    const porCliente = new Map<string, Map<string, Camion>>();
    for (const c of camiones) {
      const cliente = c.cliente?.trim();
      const g = c.guia?.trim();
      if (!cliente || !g) continue;
      const guias = porCliente.get(cliente) ?? new Map<string, Camion>();
      if (!guias.has(g)) guias.set(g, { reference: c.reference, proveedor: c.proveedor?.trim() || null, procedencia: c.procedencia?.trim() || null, placa: c.placa?.trim() || null, date: c.date });
      porCliente.set(cliente, guias);
    }

    // Rendimiento histórico por proveedor (últimos 120 días) para el aviso de rendimiento esperado.
    const proveedores = [...new Set([...porCliente.values()].flatMap((m) => [...m.values()].map((c) => c.proveedor)).filter((x): x is string => !!x))];
    const historico = proveedores.length
      ? await this.prisma.$queryRaw<{ proveedor: string; rnd: number; reses: number }[]>`
          select h.proveedor, (sum(h.peso_caliente_kg) / nullif(sum(h.peso_pie_kg), 0) * 100)::float rnd, sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo)::int reses
          from historico_beneficio h
          where h.plant_id = ${ctx.plantId}::uuid and h.deleted_at is null and h.proveedor in (${Prisma.join(proveedores)})
            and h.fecha >= current_date - 120 and h.peso_pie_kg > 0 and h.peso_caliente_kg > 0
          group by 1`
      : [];
    const rndProveedor = new Map(historico.map((h) => [h.proveedor, { rnd: Math.round(h.rnd * 10) / 10, reses: h.reses }]));
    const tarifaDe = (cliente: string) => {
      const n = nombreTarifa(cliente);
      const t = tarifas.find((x) => nombreTarifa(x.cliente) === n);
      return t ? Number(t.valorBase) : null;
    };

    const lista: ClienteCandidato[] = [];
    for (const [cliente, guias] of porCliente) {
      const detalle: GuiaCandidata[] = [...guias.entries()]
        .filter(([g]) => porGuia.has(g))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([guia, c]) => {
          const d = porGuia.get(guia)!;
          const h = c.proveedor ? rndProveedor.get(c.proveedor) : undefined;
          return {
            guia,
            corrales: [...d.corrales].sort(),
            animalesEnPie: d.enPie,
            asignados: d.asignados,
            disponibles: Math.max(0, d.enPie - d.asignados),
            pcReference: c.reference,
            proveedor: c.proveedor,
            procedencia: c.procedencia,
            placa: c.placa,
            fechaCamion: c.date.toISOString().slice(0, 10),
            pesadoDesde: d.desde?.toISOString() ?? null,
            pesadoHasta: d.hasta?.toISOString() ?? null,
            kgLibres: Math.round(d.kgLibres * 100) / 100,
            pesoPromedioKg: d.libres ? Math.round((d.kgLibres / d.libres) * 10) / 10 : null,
            tipoPesaje: d.promediado && d.individual ? ('mixto' as const) : d.promediado ? ('promediado' as const) : ('individual' as const),
            tipos: [...d.tipos].map(([tipo, cantidad]) => ({ tipo, cantidad })).sort((a, b) => b.cantidad - a.cantidad),
            sinCorral: d.sinCorral,
            rendimientoProveedor: h?.rnd ?? null,
            resesProveedor: h?.reses ?? 0,
          };
        })
        .filter((g) => g.disponibles > 0);
      if (!detalle.length) continue;
      lista.push({ cliente, guias: detalle, totalDisponibles: detalle.reduce((s, g) => s + g.disponibles, 0), tarifa: tarifaDe(cliente) });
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
      await anotar(tx, orden.id, ctx.userId, 'creada', `Abierta para ${cliente} con ${elegidos.length} animales de la guía ${guia}${libres.length > elegidos.length ? ` (quedan ${libres.length - elegidos.length} en la guía)` : ''}`);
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
      const cambios = [cambiaGuia && cliente !== o.cliente ? `cliente ${o.cliente} → ${cliente}` : null, cambiaGuia ? `guía ${o.guias[0] ?? '—'} → ${guia} (${animalCount} animales)` : null, status !== o.status ? `estado ${o.status} → ${status}` : null].filter(Boolean);
      if (cambios.length) await anotar(tx, o.id, ctx.userId, 'editada', cambios.join(' · '));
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
