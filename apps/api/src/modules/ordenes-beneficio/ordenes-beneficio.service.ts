import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrdenBeneficioStatus, PesoCamionStatus, Prisma, SubproductoDestino } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarAccion } from '../../common/auth/acciones';
import { asegurarModulo } from '../../common/auth/modulos';
import { jornadaDe, plantDateOnly, plantToday } from '../../common/plant-date';
import { CrearOrdenBeneficioDto, EditarOrdenBeneficioDto } from './dto/orden-beneficio.dto';
import type { RepartirGuiaDto } from './dto/registrar-ob.dto';
import { anotar } from './bitacora';
import { resumirOrdenes } from './resumen-ob';
import { codigoAnimal, consecutivoBasesDia, consecutivoBasesSemana, semanaIso, turnoDiario } from '../../common/turno-semanal';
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

/** [1,2,3,5,7,8] → "1–3, 5, 7–8" (números de pesaje en la bitácora). */
export function resumirNumeros(ns: number[]) {
  const xs = [...new Set(ns)].sort((a, b) => a - b);
  const tramos: string[] = [];
  for (let i = 0; i < xs.length; i++) {
    let j = i;
    while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
    tramos.push(j > i ? `${xs[i]}–${xs[j]}` : String(xs[i]));
    i = j;
  }
  return tramos.join(', ');
}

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
      return this.abrir(tx, ctx, { cliente, guia, status: dto.status, fecha, pcReference: camion.reference, bpReference: animalesPie[0]?.bpReference ?? null, elegidos, restantes: libres.length - elegidos.length });
    });
  }

  /**
   * Animales de la guía que aún no tienen orden, en orden de pesaje (para repartirlos a mano), con
   * lo necesario para calcular su código semanal (AASSTTTT): el prefijo de la semana de hoy y cuántos
   * animales llevan las órdenes de la semana hasta hoy (las nuevas van después de ellas).
   */
  async animalesLibres(ctx: AuthContext, guia: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    const g = guia?.trim();
    if (!g) throw new BadRequestException('Indica la guía.');
    const hoy = plantDateOnly(jornadaDe());
    const { lunes } = semanaIso(hoy);
    const [rows, semana] = await Promise.all([
      this.prisma.pesoEnPie.findMany({
        where: { plantId: ctx.plantId, guia: g, deletedAt: null, ordenBeneficioId: null },
        select: { id: true, reference: true, bpReference: true, animalNo: true, tipoAnimal: true, corral: true, pesoTotalKg: true },
        orderBy: { reference: 'asc' },
      }),
      this.prisma.ordenBeneficio.aggregate({ where: { plantId: ctx.plantId, deletedAt: null, date: { gte: lunes, lte: hoy } }, _sum: { animalCount: true } }),
    ]);
    return {
      prefijo: codigoAnimal(hoy, 0).slice(0, 4),
      base: semana._sum.animalCount ?? 0,
      animales: rows.map((r) => ({
        pieId: r.id,
        pesaje: r.reference,
        bpReference: r.bpReference,
        animalNo: r.animalNo?.trim() || null,
        tipo: r.tipoAnimal?.trim().toUpperCase() || null,
        corral: r.corral?.trim() || null,
        pesoKg: r.pesoTotalKg == null ? null : Number(r.pesoTotalKg),
      })),
    };
  }

  /**
   * Reparte animales escogidos de una guía en varias órdenes (p. ej. 21 → 7 + 7 + 7 por número de
   * pesaje). Todo o nada: si un animal ya no está libre o se repite, no se crea ninguna. Los que no
   * se asignan quedan libres en la guía. Consecutivos seguidos, en el orden de las partes.
   */
  async repartir(ctx: AuthContext, dto: RepartirGuiaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_REGISTRAR_OB);
    const cliente = dto.cliente.trim();
    const guia = dto.guia.trim();
    const fecha = jornadaDe();
    const vistos = new Set<string>();
    for (const parte of dto.ordenes) {
      for (const id of parte.pieIds) {
        if (vistos.has(id)) throw new BadRequestException('Un animal quedó en dos órdenes: cada animal va en una sola.');
        vistos.add(id);
      }
    }
    return this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, ctx);
      const camion = await this.camionDe(tx, ctx, cliente, guia);
      const { animalesPie, libres } = await this.animalesDeGuia(tx, ctx, guia);
      const libresIds = new Set(libres.map((a) => a.id));
      const ajenos = [...vistos].filter((id) => !libresIds.has(id));
      if (ajenos.length) throw new BadRequestException(`${ajenos.length === 1 ? 'Uno de los animales escogidos ya no está libre' : `${ajenos.length} de los animales escogidos ya no están libres`} en la guía ${guia} (otra persona los asignó o no son de esta guía). Recarga y vuelve a repartir.`);
      let restantes = libres.length;
      const creadas = [];
      for (const parte of dto.ordenes) {
        const ids = new Set(parte.pieIds);
        // Dentro de la orden se numeran en el orden de pesaje.
        const elegidos = libres.filter((a) => ids.has(a.id));
        restantes -= elegidos.length;
        creadas.push(
          await this.abrir(tx, ctx, {
            cliente,
            guia,
            status: dto.status,
            fecha,
            pcReference: camion.reference,
            bpReference: animalesPie[0]?.bpReference ?? null,
            elegidos,
            restantes,
            detalle: `pesajes ${resumirNumeros(elegidos.map((a) => a.reference))}`,
          }),
        );
      }
      return { creadas, restantes };
    }, { timeout: 60000 });
  }

  /** Crea la orden con el siguiente consecutivo, amarra sus animales y deja la bitácora. */
  private async abrir(
    tx: Prisma.TransactionClient,
    ctx: AuthContext,
    p: { cliente: string; guia: string; status?: OrdenBeneficioStatus; fecha: string; pcReference: number; bpReference: number | null; elegidos: { id: string }[]; restantes: number; detalle?: string },
  ) {
    const agg = await tx.ordenBeneficio.aggregate({ _max: { reference: true }, where: { plantId: ctx.plantId } });
    const orden = await tx.ordenBeneficio.create({
      data: {
        plantId: ctx.plantId,
        reference: (agg._max.reference ?? 0) + 1,
        date: plantDateOnly(p.fecha),
        cliente: p.cliente,
        guias: [p.guia],
        animalCount: p.elegidos.length,
        status: p.status ?? OrdenBeneficioStatus.activo,
        subproductoDestino: SubproductoDestino.empresa,
        cabezasPatas: false,
        createdById: ctx.userId,
        pcReference: p.pcReference,
        bpReference: p.bpReference,
      },
    });
    await this.amarrar(tx, orden.id, p.elegidos);
    await anotar(tx, orden.id, ctx.userId, 'creada', `Abierta para ${p.cliente} con ${p.elegidos.length} ${p.elegidos.length === 1 ? 'animal' : 'animales'} de la guía ${p.guia}${p.detalle ? ` (${p.detalle})` : ''}${p.restantes > 0 ? ` (quedan ${p.restantes} en la guía)` : ''}`);
    return { id: orden.id, reference: orden.reference, date: p.fecha, cliente: p.cliente, guias: [p.guia], animalCount: p.elegidos.length, status: orden.status, disponiblesRestantes: p.restantes };
  }

  /** Órdenes de beneficio por rango de fecha de proceso (más recientes primero) con su avance por estación, para Editar, Mover animales o Editar canal caliente. */
  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string, para: 'editar' | 'mover' | 'canal' = 'editar') {
    await asegurarModulo(this.prisma, ctx, para === 'mover' ? MODULO_MOVER_ANIMALES : para === 'canal' ? MODULO_EDITAR_CANAL_CALIENTE : MODULO_EDITAR_OB);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filas = await resumirOrdenes(this.prisma, { plantId: ctx.plantId, deletedAt: null, date: { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) } }, [{ date: 'desc' }, { reference: 'desc' }], 1000);
    return { desde, hasta, filas: filas.map((f) => ({ ...f, insensibilizados: f.box.n })) };
  }

  /** Busca una orden por su número (para abrir /editar?ob=27). */
  async porReferencia(ctx: AuthContext, reference: number) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_OB);
    const o = await this.prisma.ordenBeneficio.findFirst({ where: { plantId: ctx.plantId, reference, deletedAt: null }, select: { id: true } });
    if (!o) throw new NotFoundException(`No existe la OB${reference}.`);
    return { id: o.id };
  }

  /**
   * Ficha completa de una orden para Editar 2.0: datos editables, resumen por estación, los
   * animales (con su turno, piel y canal), animales libres de su misma guía para ampliarla,
   * la OB anterior y la siguiente, y las opciones de cliente/guía que puede tomar.
   */
  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_OB);
    const [resumen] = await resumirOrdenes(this.prisma, { id, plantId: ctx.plantId, deletedAt: null }, [], 1);
    if (!resumen) throw new NotFoundException('La orden de beneficio no existe.');
    const fecha = plantDateOnly(resumen.date);
    const [opciones, pies, eventos, bases, vecinos, libresGuia] = await Promise.all([
      this.calcularCandidatos(ctx, id),
      this.prisma.pesoEnPie.findMany({ where: { ordenBeneficioId: id, deletedAt: null }, orderBy: { ordenSequence: 'asc' }, select: { id: true, ordenSequence: true, reference: true, guia: true, corral: true, tipoAnimal: true, pesoTotalKg: true, tipoPesaje: true } }),
      this.prisma.ordenBeneficioEvento.findMany({ where: { ordenBeneficioId: id }, select: { sequence: true, turnoDia: true, stunnedAt: true, pesoPielKg: true, canalAnimalTipo: true, canalPiezas: { select: { pieza: true, pesoKg: true } } } }),
      consecutivoBasesSemana(this.prisma, ctx.plantId, [fecha]),
      this.prisma.ordenBeneficio.findMany({ where: { plantId: ctx.plantId, deletedAt: null, reference: { in: [resumen.reference - 1, resumen.reference + 1] } }, select: { id: true, reference: true } }),
      resumen.guias.length === 1 ? this.prisma.pesoEnPie.count({ where: { plantId: ctx.plantId, deletedAt: null, guia: resumen.guias[0], ordenBeneficioId: null } }) : Promise.resolve(0),
    ]);
    const basesDia = await consecutivoBasesDia(this.prisma, ctx.plantId, [fecha]);
    const baseSemana = bases.get(id) ?? 0;
    const baseDia = basesDia.get(id) ?? 0;
    const porSeq = new Map(eventos.map((e) => [e.sequence, e]));
    const animales = pies.map((p) => {
      const e = p.ordenSequence != null ? porSeq.get(p.ordenSequence) : undefined;
      const kgCanal = e ? e.canalPiezas.reduce((s, x) => s + Number(x.pesoKg), 0) : 0;
      return {
        pieId: p.id,
        sequence: p.ordenSequence,
        codigo: p.ordenSequence != null ? codigoAnimal(fecha, baseSemana + p.ordenSequence) : null,
        referencia: p.reference,
        guia: p.guia,
        corral: p.corral,
        tipo: p.tipoAnimal,
        pesoKg: p.pesoTotalKg == null ? null : Number(p.pesoTotalKg),
        promediado: p.tipoPesaje === 'promediado',
        turno: e ? turnoDiario({ turnoDia: e.turnoDia, sequence: e.sequence }, baseDia) : null,
        stunnedAt: e?.stunnedAt.toISOString() ?? null,
        pielKg: e?.pesoPielKg == null ? null : Number(e.pesoPielKg),
        canalTipo: e?.canalAnimalTipo ?? null,
        piezas: e?.canalPiezas.length ?? 0,
        canalKg: kgCanal || null,
        movible: p.ordenSequence != null && !e,
      };
    });
    const insensibilizados = eventos.length;
    return {
      ...resumen,
      guia: resumen.guias[0] ?? null,
      insensibilizados,
      // Con animales ya sacrificados o la orden procesada solo se cambian estado, observaciones y planeación.
      editableGuia: insensibilizados === 0 && resumen.status !== OrdenBeneficioStatus.procesado,
      editableFecha: insensibilizados === 0,
      libresGuia,
      devolvibles: animales.filter((a) => a.movible).length,
      anterior: vecinos.find((v) => v.reference === resumen.reference - 1) ?? null,
      siguiente: vecinos.find((v) => v.reference === resumen.reference + 1) ?? null,
      animales,
      opciones,
    };
  }

  /**
   * Edita una orden: cliente/guía (solo sin sacrificados: libera los animales de la guía anterior y
   * amarra los de la nueva), estado (reabrir una procesada exige la acción "reabrir"), fecha (solo
   * sin sacrificados), cantidad dentro de la misma guía (suma libres o devuelve los últimos no
   * sacrificados), observaciones, destino de subproductos, cabeza y patas, posición y corral de
   * salida. Cada cambio queda en la bitácora.
   */
  async editar(ctx: AuthContext, id: string, dto: EditarOrdenBeneficioDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_OB);
    return this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, ctx);
      const o = await tx.ordenBeneficio.findFirst({
        where: { id, plantId: ctx.plantId, deletedAt: null },
        select: { id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true, observaciones: true, subproductoDestino: true, cabezasPatas: true, ordenDia: true, corralSalida: true, _count: { select: { eventos: true } } },
      });
      if (!o) throw new NotFoundException('La orden de beneficio no existe.');
      const sacrificados = o._count.eventos;

      const cliente = dto.cliente?.trim() || o.cliente;
      const guia = dto.guia?.trim() || o.guias[0] || '';
      const status = dto.status ?? o.status;
      const cambiaGuia = guia !== (o.guias[0] ?? '') || cliente !== o.cliente;
      const cambios: string[] = [];
      const data: Prisma.OrdenBeneficioUpdateInput = {};

      if (status !== o.status) {
        if (o.status === OrdenBeneficioStatus.procesado && status === OrdenBeneficioStatus.activo) await asegurarAccion(this.prisma, ctx, MODULO_EDITAR_OB, 'reabrir');
        if (status === OrdenBeneficioStatus.procesado && sacrificados < o.animalCount) throw new BadRequestException(`Faltan ${o.animalCount - sacrificados} animales por sacrificar; no se puede cerrar en Box.`);
        data.status = status;
        cambios.push(`estado ${o.status} → ${status}`);
      }

      let animalCount = o.animalCount;
      if (cambiaGuia) {
        if (o.status === OrdenBeneficioStatus.procesado) throw new BadRequestException('La orden ya está procesada; no se puede cambiar su guía ni su cliente.');
        if (sacrificados > 0) throw new BadRequestException(`La orden ya tiene ${sacrificados} animales sacrificados; la guía y el cliente no se cambian.`);
        const camion = await this.camionDe(tx, ctx, cliente, guia);
        // Libera los animales de la guía anterior: vuelven a estar disponibles para otra orden.
        await tx.pesoEnPie.updateMany({ where: { ordenBeneficioId: o.id }, data: { ordenBeneficioId: null, ordenSequence: null } });
        const { animalesPie, libres } = await this.animalesDeGuia(tx, ctx, guia);
        const cantidad = dto.animalCount && dto.animalCount <= libres.length ? dto.animalCount : libres.length;
        await this.amarrar(tx, o.id, libres.slice(0, cantidad));
        animalCount = cantidad;
        Object.assign(data, { cliente, guias: [guia], animalCount, pcReference: camion.reference, bpReference: animalesPie[0]?.bpReference ?? null });
        if (cliente !== o.cliente) cambios.push(`cliente ${o.cliente} → ${cliente}`);
        cambios.push(`guía ${o.guias[0] ?? '—'} → ${guia} (${animalCount} animales)`);
      } else if (dto.animalCount != null && dto.animalCount !== o.animalCount) {
        // Misma guía: sumar los libres de la guía o devolver los últimos que no se han sacrificado.
        if (o.guias.length !== 1) throw new BadRequestException('La orden tiene varias guías; ajusta la cantidad desde Mover animales.');
        if (dto.animalCount > o.animalCount) {
          const faltan = dto.animalCount - o.animalCount;
          const libres = await tx.pesoEnPie.findMany({ where: { plantId: ctx.plantId, deletedAt: null, guia: o.guias[0], ordenBeneficioId: null }, orderBy: { reference: 'asc' }, select: { id: true }, take: faltan });
          if (libres.length < faltan) throw new BadRequestException(`La guía ${o.guias[0]} solo tiene ${libres.length} animales libres.`);
          for (const [j, a] of libres.entries()) await tx.pesoEnPie.update({ where: { id: a.id }, data: { ordenBeneficioId: o.id, ordenSequence: o.animalCount + j + 1 } });
          cambios.push(`animales ${o.animalCount} → ${dto.animalCount} (se sumaron ${faltan} libres de la guía)`);
        } else {
          const sobran = o.animalCount - dto.animalCount;
          const eventos = await tx.ordenBeneficioEvento.findMany({ where: { ordenBeneficioId: o.id }, select: { sequence: true } });
          const sacrificadas = new Set(eventos.map((e) => e.sequence));
          const ultimos = await tx.pesoEnPie.findMany({ where: { ordenBeneficioId: o.id, deletedAt: null }, orderBy: { ordenSequence: 'desc' }, select: { id: true, ordenSequence: true } });
          const devolver = ultimos.filter((a) => a.ordenSequence != null && !sacrificadas.has(a.ordenSequence)).slice(0, sobran);
          if (devolver.length < sobran) throw new BadRequestException(`Solo se pueden devolver ${devolver.length} animales (los demás ya están sacrificados).`);
          // Los últimos de la numeración quedan libres; si quedaran huecos, se renumeran los no sacrificados.
          await tx.pesoEnPie.updateMany({ where: { id: { in: devolver.map((a) => a.id) } }, data: { ordenBeneficioId: null, ordenSequence: null } });
          const restantes = await tx.pesoEnPie.findMany({ where: { ordenBeneficioId: o.id, deletedAt: null }, orderBy: { ordenSequence: 'asc' }, select: { id: true, ordenSequence: true } });
          const maxSacrificada = Math.max(0, ...sacrificadas);
          let seq = maxSacrificada;
          for (const a of restantes) {
            if (a.ordenSequence != null && sacrificadas.has(a.ordenSequence)) continue;
            seq += 1;
            if (a.ordenSequence !== seq) await tx.pesoEnPie.update({ where: { id: a.id }, data: { ordenSequence: seq } });
          }
          cambios.push(`animales ${o.animalCount} → ${dto.animalCount} (se devolvieron ${sobran} a la guía)`);
        }
        animalCount = dto.animalCount;
        data.animalCount = animalCount;
      }

      if (dto.date !== undefined && dto.date !== o.date.toISOString().slice(0, 10)) {
        if (sacrificados > 0) throw new BadRequestException('La orden ya tiene animales sacrificados; la fecha no se cambia (de ella cuelga el turno).');
        data.date = plantDateOnly(dto.date);
        cambios.push(`fecha ${o.date.toISOString().slice(0, 10)} → ${dto.date}`);
      }
      if (dto.observaciones !== undefined && (dto.observaciones?.trim() || null) !== o.observaciones) {
        data.observaciones = dto.observaciones?.trim() || null;
        cambios.push(`observaciones: ${o.observaciones ?? '—'} → ${data.observaciones ?? '—'}`);
      }
      if (dto.subproductoDestino !== undefined && dto.subproductoDestino !== o.subproductoDestino) {
        data.subproductoDestino = dto.subproductoDestino;
        cambios.push(`subproductos ${o.subproductoDestino} → ${dto.subproductoDestino}`);
      }
      if (dto.cabezasPatas !== undefined && dto.cabezasPatas !== o.cabezasPatas) {
        data.cabezasPatas = dto.cabezasPatas;
        cambios.push(`cabeza y patas ${o.cabezasPatas ? 'sí' : 'no'} → ${dto.cabezasPatas ? 'sí' : 'no'}`);
      }
      if (dto.ordenDia !== undefined && dto.ordenDia !== o.ordenDia) {
        data.ordenDia = dto.ordenDia;
        cambios.push(`posición ${o.ordenDia ?? '—'} → ${dto.ordenDia ?? '—'}`);
      }
      if (dto.corralSalida !== undefined) {
        const v = dto.corralSalida?.trim().toUpperCase() || null;
        if (v !== o.corralSalida) {
          data.corralSalida = v;
          cambios.push(`corral de salida ${o.corralSalida ?? '—'} → ${v ?? '—'}`);
        }
      }

      if (!cambios.length) return { id: o.id, reference: o.reference, date: o.date.toISOString().slice(0, 10), cliente: o.cliente, guia: o.guias[0] ?? null, animalCount: o.animalCount, status: o.status, guiaCambiada: false, cambios: [] as string[] };
      const act = await tx.ordenBeneficio.update({ where: { id: o.id }, data, select: { id: true, reference: true, date: true, cliente: true, guias: true, animalCount: true, status: true } });
      await anotar(tx, o.id, ctx.userId, 'editada', cambios.join(' · '), dto.motivo);
      return { id: act.id, reference: act.reference, date: act.date.toISOString().slice(0, 10), cliente: act.cliente, guia: act.guias[0] ?? null, animalCount: act.animalCount, status: act.status, guiaCambiada: cambiaGuia, cambios };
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
