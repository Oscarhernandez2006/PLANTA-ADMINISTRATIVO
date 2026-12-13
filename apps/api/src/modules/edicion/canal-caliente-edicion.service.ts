import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CanalAnimalTipo, CanalPiezaTipo, CanalTipo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { idsFantasma, nombreVisible } from '../../common/fantasma';
import { piezasEsperadas, sincronizarHistoricoOrden } from '../../common/historico-beneficio';
import { precintoDe } from '../../common/precinto';
import { codigoAnimal, consecutivoBasesDia, consecutivoBasesSemana, turnoDiario } from '../../common/turno-semanal';
import { anotar } from '../ordenes-beneficio/bitacora';
import { resumirOrdenes } from '../ordenes-beneficio/resumen-ob';
import { EditarCanalCalienteDto } from './dto/edicion.dto';

export const MODULO_EDITAR_CANAL_CALIENTE = '/recibo-materia-prima/editar-canal-caliente';

/* Editar información canal caliente 2.0: por cada animal de la OB se corrigen el peso en pie, la
 * piel, la especie, el tipo de canal (completa / media), con o sin cola y el expendio; por cada
 * pieza el peso en caliente, la pieza (CIZQ ↔ CDER), el peso en frío (si ya se despachó, con la
 * acción `editar`), destino, bodega, cava y observación. Todo deja rastro (peso_en_pie_edicion,
 * piel_edicion, canal_pieza_edicion, canal_traslado, remisión TBB), queda en la bitácora de la OB
 * y rehace la fila de la orden en el Histórico, igual que cuando se corrige desde PLANTA. */

const ORDEN_PIEZA: Record<string, number> = { canal: 0, cizq: 1, cder: 2 };
const NOMBRE_PIEZA: Record<CanalPiezaTipo, string> = { canal: 'canal completa', cizq: 'media izq.', cder: 'media der.' };
const PRODUCTO_PIEZA: Record<CanalPiezaTipo, { codigo: string; nombre: string }> = {
  canal: { codigo: '10001', nombre: 'CANAL COMPLETA DE RES' },
  cizq: { codigo: '10002', nombre: 'MEDIA CANAL CON COLA DE RES' },
  cder: { codigo: '10003', nombre: 'MEDIA CANAL SR DE RES' },
};
const dec = (v: unknown) => (v == null ? null : Number(v));
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const kg = (n: number | null | undefined) => (n == null ? '—' : `${r2(n).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg`);

/** Rangos normales para los avisos (los mismos que replica la página al digitar). */
export const RANGOS = {
  rendimiento: { min: 45, max: 62 },
  pielPct: { min: 5, max: 12 },
  pepKg: { min: 200, max: 900 },
  canalKg: { min: 100, max: 450 },
  cambioGrandePct: 10,
};

export interface AvisoCanal {
  texto: string;
  grave: boolean;
}

/** Avisos de un animal a partir de sus valores (lo usa el detalle; la página repite la regla al digitar). */
export function avisosAnimal(a: { pepKg: number | null; pielKg: number | null; canalTipo: CanalTipo | null; canalAnimalTipo: CanalAnimalTipo | null; piezas: { pieza: CanalPiezaTipo; pesoKg: number }[] }): AvisoCanal[] {
  const avisos: AvisoCanal[] = [];
  const canalKg = a.piezas.reduce((s, p) => s + p.pesoKg, 0);
  const esperadas = piezasEsperadas(a.canalTipo);
  const faltan = esperadas.filter((pz) => !a.piezas.some((p) => p.pieza === pz));
  if (a.piezas.length && !a.canalTipo) avisos.push({ texto: 'Tiene piezas pesadas pero no tiene tipo de canal.', grave: true });
  if (faltan.length) avisos.push({ texto: `Falta pesar ${faltan.map((f) => NOMBRE_PIEZA[f]).join(' y ')}.`, grave: true });
  if (a.piezas.length && !a.canalAnimalTipo) avisos.push({ texto: 'Sin especie (vaca, novillo…).', grave: false });
  if (a.pepKg != null && (a.pepKg < RANGOS.pepKg.min || a.pepKg > RANGOS.pepKg.max)) avisos.push({ texto: `PEP ${kg(a.pepKg)} fuera de lo normal (${RANGOS.pepKg.min}–${RANGOS.pepKg.max}).`, grave: false });
  if (a.piezas.length && !faltan.length && (canalKg < RANGOS.canalKg.min || canalKg > RANGOS.canalKg.max)) avisos.push({ texto: `Canal ${kg(canalKg)} fuera de lo normal (${RANGOS.canalKg.min}–${RANGOS.canalKg.max}).`, grave: false });
  if (a.pepKg && a.piezas.length && !faltan.length) {
    const rend = (canalKg / a.pepKg) * 100;
    if (rend < RANGOS.rendimiento.min || rend > RANGOS.rendimiento.max) avisos.push({ texto: `Rendimiento ${r1(rend)} % fuera de lo normal (${RANGOS.rendimiento.min}–${RANGOS.rendimiento.max} %).`, grave: rend < 35 || rend > 70 });
  }
  if (a.pepKg && a.pielKg != null && a.pielKg > 0) {
    const pct = (a.pielKg / a.pepKg) * 100;
    if (pct < RANGOS.pielPct.min || pct > RANGOS.pielPct.max) avisos.push({ texto: `Piel ${r1(pct)} % del PEP fuera de lo normal (${RANGOS.pielPct.min}–${RANGOS.pielPct.max} %).`, grave: false });
  }
  return avisos;
}

@Injectable()
export class CanalCalienteEdicionService {
  constructor(private readonly prisma: PrismaService) {}

  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_CANAL_CALIENTE);
    const [resumen] = await resumirOrdenes(this.prisma, { id, plantId: ctx.plantId, deletedAt: null }, [], 1);
    if (!resumen) throw new NotFoundException('La orden de beneficio no existe.');
    const o = await this.prisma.ordenBeneficio.findFirstOrThrow({
      where: { id },
      select: {
        id: true, reference: true, date: true, cliente: true, canalCalienteCerradaAt: true,
        eventos: {
          orderBy: { sequence: 'asc' },
          select: {
            id: true, sequence: true, turnoDia: true, stunnedAt: true, pesoPielKg: true, canalAnimalTipo: true, canalTipo: true, conCola: true, expendio: true,
            pielEdiciones: { select: { pesoAnteriorKg: true, pesoNuevoKg: true, editedById: true, editedAt: true } },
            canalPiezas: {
              select: {
                id: true, pieza: true, pesoKg: true, turno: true, bodega: true, cliente: true, cava: true, destino: true, observaciones: true, weighedAt: true,
                despacho: { select: { despachoKg: true, dispatchOrder: { select: { odNumber: true } } } },
                despachoCanal: { select: { despachoKg: true, canalDispatchOrder: { select: { dcNumber: true } } } },
                ediciones: { select: { pesoAnteriorKg: true, pesoNuevoKg: true, destinoAnterior: true, destinoNuevo: true, piezaAnterior: true, piezaNueva: true, tipoAnterior: true, tipoNuevo: true, observacionesAnterior: true, observacionesNueva: true, editedById: true, editedAt: true } },
                trasladosCava: { select: { cavaOrigen: true, cavaDestino: true, motivo: true, operatorId: true, createdAt: true } },
              },
            },
          },
        },
        bitacora: { orderBy: { createdAt: 'desc' } },
      },
    });
    const [pies, baseDia, baseSemana, bodegas, catalogoCanal, vecinos] = await Promise.all([
      this.prisma.pesoEnPie.findMany({ where: { ordenBeneficioId: o.id, deletedAt: null }, select: { id: true, ordenSequence: true, pesoTotalKg: true, animalCount: true, tipoAnimal: true, tipoPesaje: true, corral: true, ediciones: { select: { pesoAnteriorKg: true, pesoNuevoKg: true, motivo: true, editedById: true, editedAt: true } } } }),
      consecutivoBasesDia(this.prisma, ctx.plantId, [o.date]),
      consecutivoBasesSemana(this.prisma, ctx.plantId, [o.date]),
      this.prisma.bodega.findMany({ where: { active: true }, orderBy: [{ cliente: { concepto: 'asc' } }, { code: 'asc' }], select: { id: true, code: true, nombre: true, cliente: { select: { concepto: true } } } }),
      this.prisma.$queryRaw<{ campo: string; valor: string }[]>`
        select distinct 'destino' campo, destino valor from canal_pieza where destino is not null and destino <> ''
        union select distinct 'cava', cava from canal_pieza where cava is not null and cava <> ''
        union select distinct 'expendio', expendio from orden_beneficio_evento where expendio is not null and expendio <> ''
        order by 1, 2`,
      this.prisma.ordenBeneficio.findMany({ where: { plantId: ctx.plantId, deletedAt: null, reference: { in: [o.reference - 1, o.reference + 1] } }, select: { id: true, reference: true } }),
    ]);
    const idsUsuarios = new Set<string>();
    for (const b of o.bitacora) idsUsuarios.add(b.userId);
    for (const e of o.eventos) {
      e.pielEdiciones.forEach((x) => idsUsuarios.add(x.editedById));
      for (const p of e.canalPiezas) {
        p.ediciones.forEach((x) => idsUsuarios.add(x.editedById));
        p.trasladosCava.forEach((x) => idsUsuarios.add(x.operatorId));
      }
    }
    for (const p of pies) p.ediciones.forEach((x) => idsUsuarios.add(x.editedById));
    const usuarios = idsUsuarios.size ? await this.prisma.appUser.findMany({ where: { id: { in: [...idsUsuarios] } }, select: { id: true, fullName: true, role: true } }) : [];
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);

    const piePorSeq = new Map(pies.map((p) => [p.ordenSequence, p]));
    const turnoBase = baseDia.get(o.id) ?? 0;
    const semanaBase = baseSemana.get(o.id) ?? 0;
    const sugerencias = (campo: string) => catalogoCanal.filter((c) => c.campo === campo).map((c) => c.valor);
    const bodegaDe = (nombreBodega: string | null, dueno: string) => {
      if (!nombreBodega) return null;
      const c = bodegas.filter((b) => b.nombre === nombreBodega && b.cliente.concepto === dueno);
      return c.length === 1 ? c[0].id : null;
    };

    const correcciones: { fecha: string; usuario: string; animal: number; que: string; antes: string | null; despues: string | null; motivo: string | null }[] = [];
    const animales = o.eventos.map((e) => {
      const pie = piePorSeq.get(e.sequence);
      const piezas = [...e.canalPiezas].sort((a, b) => ORDEN_PIEZA[a.pieza] - ORDEN_PIEZA[b.pieza]);
      const turno = piezas.find((p) => p.turno != null)?.turno ?? turnoDiario(e, turnoBase);
      const pepKg = dec(pie?.pesoTotalKg);
      const canalKg = piezas.reduce((s, p) => s + Number(p.pesoKg), 0);
      const base = { pepKg, pielKg: dec(e.pesoPielKg), canalTipo: e.canalTipo, canalAnimalTipo: e.canalAnimalTipo, piezas: piezas.map((p) => ({ pieza: p.pieza, pesoKg: Number(p.pesoKg) })) };
      for (const x of pie?.ediciones ?? []) if (!ocultos.has(x.editedById)) correcciones.push({ fecha: x.editedAt.toISOString(), usuario: nombre.get(x.editedById) ?? '—', animal: e.sequence, que: 'PEP', antes: kg(dec(x.pesoAnteriorKg)), despues: kg(Number(x.pesoNuevoKg)), motivo: x.motivo });
      for (const x of e.pielEdiciones) if (!ocultos.has(x.editedById)) correcciones.push({ fecha: x.editedAt.toISOString(), usuario: nombre.get(x.editedById) ?? '—', animal: e.sequence, que: 'Piel', antes: kg(Number(x.pesoAnteriorKg)), despues: kg(Number(x.pesoNuevoKg)), motivo: null });
      for (const p of piezas) {
        for (const x of p.ediciones) {
          if (ocultos.has(x.editedById)) continue;
          const f = { fecha: x.editedAt.toISOString(), usuario: nombre.get(x.editedById) ?? '—', animal: e.sequence, motivo: null as string | null };
          if (Number(x.pesoAnteriorKg) !== Number(x.pesoNuevoKg)) correcciones.push({ ...f, que: `PEC ${NOMBRE_PIEZA[p.pieza]}`, antes: kg(Number(x.pesoAnteriorKg)), despues: kg(Number(x.pesoNuevoKg)) });
          if ((x.destinoAnterior ?? '') !== (x.destinoNuevo ?? '')) correcciones.push({ ...f, que: 'Destino', antes: x.destinoAnterior, despues: x.destinoNuevo });
          if (x.piezaAnterior && x.piezaNueva && x.piezaAnterior !== x.piezaNueva) correcciones.push({ ...f, que: 'Pieza', antes: x.piezaAnterior.toUpperCase(), despues: x.piezaNueva.toUpperCase() });
          if (x.tipoAnterior !== x.tipoNuevo && (x.tipoAnterior || x.tipoNuevo)) correcciones.push({ ...f, que: 'Especie', antes: x.tipoAnterior, despues: x.tipoNuevo });
          if ((x.observacionesAnterior ?? '') !== (x.observacionesNueva ?? '')) correcciones.push({ ...f, que: 'Observación', antes: x.observacionesAnterior, despues: x.observacionesNueva });
        }
        for (const t of p.trasladosCava) if (!ocultos.has(t.operatorId)) correcciones.push({ fecha: t.createdAt.toISOString(), usuario: nombre.get(t.operatorId) ?? '—', animal: e.sequence, que: `Cava ${NOMBRE_PIEZA[p.pieza]}`, antes: t.cavaOrigen, despues: t.cavaDestino, motivo: t.motivo });
      }
      return {
        eventoId: e.id,
        sequence: e.sequence,
        codigo: codigoAnimal(o.date, semanaBase + e.sequence),
        turno,
        stunnedAt: e.stunnedAt.toISOString(),
        pieId: pie?.id ?? null,
        pepKg,
        promediado: pie?.tipoPesaje === 'promediado',
        corral: pie?.corral ?? null,
        tipoPie: pie?.tipoAnimal ?? null,
        pielKg: dec(e.pesoPielKg),
        canalAnimalTipo: e.canalAnimalTipo,
        canalTipo: e.canalTipo,
        conCola: e.conCola,
        expendio: e.expendio,
        canalKg: piezas.length ? r2(canalKg) : null,
        rendimiento: pepKg && piezas.length ? r1((canalKg / pepKg) * 100) : null,
        faltantes: piezasEsperadas(e.canalTipo).filter((pz) => !piezas.some((p) => p.pieza === pz)),
        avisos: avisosAnimal(base),
        piezas: piezas.map((p) => ({
          id: p.id,
          pieza: p.pieza,
          pesoKg: Number(p.pesoKg),
          turno: p.turno,
          pesadaAt: p.weighedAt.toISOString(),
          precinto: precintoDe(o.reference, p.turno ?? turno, e.canalTipo, p.pieza),
          pecfKg: dec(p.despacho?.despachoKg ?? p.despachoCanal?.despachoKg),
          despachada: !!(p.despacho || p.despachoCanal),
          ordenDespacho: p.despacho ? `OD${p.despacho.dispatchOrder.odNumber}` : p.despachoCanal ? `DC${p.despachoCanal.canalDispatchOrder.dcNumber}` : null,
          bodega: p.bodega,
          bodegaId: bodegaDe(p.bodega, p.cliente ?? o.cliente),
          cliente: p.cliente,
          cava: p.cava,
          destino: p.destino,
          observaciones: p.observaciones,
        })),
      };
    });
    correcciones.sort((a, b) => b.fecha.localeCompare(a.fecha));
    const despachadas = animales.reduce((s, a) => s + a.piezas.filter((p) => p.despachada).length, 0);
    const totalPiezas = animales.reduce((s, a) => s + a.piezas.length, 0);
    return {
      ...resumen,
      cerradaCanal: !!o.canalCalienteCerradaAt,
      anterior: vecinos.find((v) => v.reference === o.reference - 1) ?? null,
      siguiente: vecinos.find((v) => v.reference === o.reference + 1) ?? null,
      kgPiel: r1(o.eventos.reduce((s, e) => s + Number(e.pesoPielKg ?? 0), 0)),
      piezas: { total: totalPiezas, despachadas },
      avisos: animales.reduce((s, a) => s + a.avisos.length, 0),
      animales,
      correcciones,
      bitacora: o.bitacora.filter((b) => !ocultos.has(b.userId)).map((b) => ({ id: b.id, accion: b.accion, detalle: b.detalle, motivo: b.motivo, usuario: nombre.get(b.userId) ?? '—', fecha: b.createdAt.toISOString() })),
      opciones: {
        especies: Object.values(CanalAnimalTipo),
        canalTipos: Object.values(CanalTipo),
        bodegas: bodegas.map((b) => ({ id: b.id, code: b.code, nombre: b.nombre, cliente: b.cliente.concepto })),
        cavas: [...new Set(['CAVA 1', 'CAVA 2', 'CAVA 3', 'CAVA 4', 'CAVA 5', 'SALA DE OREO', 'CAVA DESPACHO', ...sugerencias('cava')])],
        destinos: sugerencias('destino'),
        expendios: sugerencias('expendio'),
      },
      rangos: RANGOS,
    };
  }

  async editar(ctx: AuthContext, id: string, dto: EditarCanalCalienteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_CANAL_CALIENTE);
    const motivo = dto.motivo?.trim() || null;
    return this.prisma.$transaction(
      async (tx) => {
        const o = await tx.ordenBeneficio.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, reference: true, date: true, cliente: true, canalCalienteCerradaAt: true } });
        if (!o) throw new NotFoundException('La orden de beneficio no existe.');
        await tx.$queryRaw`SELECT id FROM orden_beneficio WHERE id = ${o.id}::uuid FOR UPDATE`;
        if (o.canalCalienteCerradaAt && !dto.confirmado) throw new BadRequestException({ statusCode: 400, message: `La OB${o.reference} ya está cerrada en Canal Caliente. Confirma que quieres corregirla.`, confirmar: true });

        const bodegas = await tx.bodega.findMany({ select: { id: true, code: true, nombre: true, active: true, clienteId: true, cliente: { select: { concepto: true } } } });
        type BodegaFila = (typeof bodegas)[number];
        const bodegaPorId = new Map(bodegas.map((b) => [b.id, b]));
        const bodegaDe = (nombreBodega: string | null, dueno: string) => {
          if (!nombreBodega) return null;
          const c = bodegas.filter((b) => b.nombre === nombreBodega && b.cliente.concepto === dueno);
          return c.length === 1 ? c[0] : null;
        };
        const traslados = new Map<string, { origen: BodegaFila; destino: BodegaFila; items: { piezaId: string; codigo: string; pieza: CanalPiezaTipo; turno: number; kg: number }[] }>();
        const baseDia = (await consecutivoBasesDia(tx, ctx.plantId, [o.date])).get(o.id) ?? 0;

        let cambios = 0;
        let tocaHistorico = false;
        let pecfEditado = false;
        const detalle: string[] = [];
        const grandes: string[] = [];
        const pct = (antes: number, despues: number) => (antes > 0 ? Math.abs((despues - antes) / antes) * 100 : 0);

        for (const a of dto.animales) {
          const e = await tx.ordenBeneficioEvento.findFirst({
            where: { id: a.eventoId, ordenBeneficioId: o.id },
            select: { id: true, sequence: true, turnoDia: true, pesoPielKg: true, canalAnimalTipo: true, canalTipo: true, conCola: true, expendio: true, canalPiezas: { select: { id: true, pieza: true, pesoKg: true, turno: true, destino: true, bodega: true, cliente: true, cava: true, observaciones: true, despacho: { select: { id: true } }, despachoCanal: { select: { id: true } } } } },
          });
          if (!e) throw new BadRequestException('Uno de los animales no pertenece a esta orden.');
          const n = e.sequence;
          const linea = (t: string) => detalle.push(`Animal ${n}: ${t}`);
          const turnoAnimal = e.canalPiezas.find((p) => p.turno != null)?.turno ?? turnoDiario({ turnoDia: e.turnoDia, sequence: e.sequence }, baseDia);

          // ---- Peso en pie ----
          if (a.pepKg != null) {
            const pie = await tx.pesoEnPie.findFirst({ where: { ordenBeneficioId: o.id, ordenSequence: n, deletedAt: null }, select: { id: true, animalCount: true, pesoTotalKg: true } });
            if (!pie) throw new BadRequestException(`El animal ${n} no tiene registro en Peso en Pie para cambiar el PEP.`);
            const antes = dec(pie.pesoTotalKg);
            if (antes !== a.pepKg) {
              if (antes != null && pct(antes, a.pepKg) > RANGOS.cambioGrandePct) grandes.push(`PEP animal ${n} ${kg(antes)} → ${kg(a.pepKg)}`);
              await tx.pesoEnPie.update({ where: { id: pie.id }, data: { pesoTotalKg: a.pepKg, pesoPromedioKg: pie.animalCount ? r2(a.pepKg / pie.animalCount) : a.pepKg } });
              await tx.pesoEnPieEdicion.create({ data: { pesoEnPieId: pie.id, pesoAnteriorKg: pie.pesoTotalKg, pesoNuevoKg: a.pepKg, motivo, editedById: ctx.userId } });
              linea(`PEP ${kg(antes)} → ${kg(a.pepKg)}`);
              cambios++;
              tocaHistorico = true;
            }
          }
          // ---- Piel ----
          if (a.pielKg != null && dec(e.pesoPielKg) !== a.pielKg) {
            const antes = dec(e.pesoPielKg);
            if (antes != null && pct(antes, a.pielKg) > RANGOS.cambioGrandePct) grandes.push(`Piel animal ${n} ${kg(antes)} → ${kg(a.pielKg)}`);
            await tx.ordenBeneficioEvento.update({ where: { id: e.id }, data: { pesoPielKg: a.pielKg, ...(e.pesoPielKg == null ? { pieladoAt: new Date(), pielOperatorId: ctx.userId } : {}) } });
            if (e.pesoPielKg != null) await tx.pielEdicion.create({ data: { eventoId: e.id, pesoAnteriorKg: e.pesoPielKg, pesoNuevoKg: a.pielKg, editedById: ctx.userId } });
            linea(`piel ${kg(antes)} → ${kg(a.pielKg)}`);
            cambios++;
            tocaHistorico = true;
          }
          // ---- Especie ----
          const tipoNuevo = a.canalAnimalTipo as CanalAnimalTipo | undefined;
          if (tipoNuevo && tipoNuevo !== e.canalAnimalTipo) {
            await tx.ordenBeneficioEvento.update({ where: { id: e.id }, data: { canalAnimalTipo: tipoNuevo } });
            const primera = e.canalPiezas[0];
            if (primera) await tx.canalPiezaEdicion.create({ data: { piezaId: primera.id, pesoAnteriorKg: primera.pesoKg, pesoNuevoKg: primera.pesoKg, tipoAnterior: e.canalAnimalTipo, tipoNuevo, editedById: ctx.userId } });
            linea(`especie ${e.canalAnimalTipo ?? '—'} → ${tipoNuevo}`);
            cambios++;
            tocaHistorico = true;
          }
          // ---- Tipo de canal (completa / media) ----
          let canalTipoActual = e.canalTipo;
          const piezasActuales = e.canalPiezas.map((p) => ({ ...p }));
          if (a.canalTipo && a.canalTipo !== e.canalTipo) {
            const nuevo = a.canalTipo as CanalTipo;
            const esperadas = piezasEsperadas(nuevo);
            if (piezasActuales.some((p) => p.despacho || p.despachoCanal)) throw new BadRequestException(`Animal ${n}: tiene piezas despachadas; no se puede cambiar el tipo de canal.`);
            if (piezasActuales.length > 1 && esperadas.length === 1) throw new BadRequestException(`Animal ${n}: tiene dos medias canales pesadas; no se puede volver canal completa.`);
            if (piezasActuales.length === 1 && !esperadas.includes(piezasActuales[0].pieza)) {
              // Completa → media: la pieza pesada pasa a ser la izquierda (se puede cambiar luego). Media → completa: pasa a 'canal'.
              const p = piezasActuales[0];
              const piezaNueva = esperadas[0];
              await tx.canalPieza.update({ where: { id: p.id }, data: { pieza: piezaNueva } });
              await tx.canalPiezaEdicion.create({ data: { piezaId: p.id, pesoAnteriorKg: p.pesoKg, pesoNuevoKg: p.pesoKg, piezaAnterior: p.pieza, piezaNueva, editedById: ctx.userId } });
              p.pieza = piezaNueva;
            }
            await tx.ordenBeneficioEvento.update({ where: { id: e.id }, data: { canalTipo: nuevo } });
            linea(`tipo de canal ${e.canalTipo ?? '—'} → ${nuevo}`);
            canalTipoActual = nuevo;
            cambios++;
            tocaHistorico = true;
          }
          if (a.conCola != null && a.conCola !== e.conCola) {
            await tx.ordenBeneficioEvento.update({ where: { id: e.id }, data: { conCola: a.conCola } });
            linea(a.conCola ? 'con cola' : 'sin cola');
            cambios++;
          }
          if (a.expendio != null && (e.expendio ?? '') !== a.expendio.trim()) {
            await tx.ordenBeneficioEvento.update({ where: { id: e.id }, data: { expendio: a.expendio.trim() || null } });
            linea(`expendio ${e.expendio ?? '—'} → ${a.expendio.trim() || '—'}`);
            cambios++;
          }

          // ---- Piezas ----
          for (const pz of a.piezas ?? []) {
            const p = piezasActuales.find((x) => x.id === pz.id);
            if (!p) throw new BadRequestException(`La pieza no pertenece al animal ${n}.`);
            const despachada = !!(p.despacho || p.despachoCanal);
            const nombreP = NOMBRE_PIEZA[p.pieza];
            const data: Prisma.CanalPiezaUpdateInput = {};
            const rastro: Prisma.CanalPiezaEdicionUncheckedCreateInput = { piezaId: p.id, pesoAnteriorKg: p.pesoKg, pesoNuevoKg: p.pesoKg, editedById: ctx.userId };
            let conRastro = false;

            if (pz.pesoKg != null && Number(p.pesoKg) !== pz.pesoKg) {
              if (despachada) throw new BadRequestException(`Animal ${n}: la ${nombreP} ya salió en ${p.despacho ? 'una OD' : 'una DC'}; el peso en caliente no se puede cambiar.`);
              if (pct(Number(p.pesoKg), pz.pesoKg) > RANGOS.cambioGrandePct) grandes.push(`PEC ${nombreP} animal ${n} ${kg(Number(p.pesoKg))} → ${kg(pz.pesoKg)}`);
              data.pesoKg = pz.pesoKg;
              rastro.pesoNuevoKg = pz.pesoKg;
              conRastro = true;
              linea(`PEC ${nombreP} ${kg(Number(p.pesoKg))} → ${kg(pz.pesoKg)}`);
              tocaHistorico = true;
            }
            if (pz.pieza && pz.pieza !== p.pieza) {
              if (despachada) throw new BadRequestException(`Animal ${n}: la ${nombreP} ya fue despachada; no se puede cambiar de pieza.`);
              const esperadas = piezasEsperadas(canalTipoActual);
              if (!esperadas.includes(pz.pieza as CanalPiezaTipo)) throw new BadRequestException(`Animal ${n}: la pieza ${pz.pieza.toUpperCase()} no corresponde al tipo de canal.`);
              const otra = piezasActuales.find((x) => x.id !== p.id && x.pieza === pz.pieza);
              if (otra && (otra.despacho || otra.despachoCanal)) throw new BadRequestException(`Animal ${n}: la ${NOMBRE_PIEZA[otra.pieza]} ya fue despachada; no se pueden intercambiar.`);
              if (otra) {
                // Pasa por 'canal' para no chocar con el índice único (evento, pieza).
                await tx.canalPieza.update({ where: { id: p.id }, data: { pieza: CanalPiezaTipo.canal } });
                await tx.canalPieza.update({ where: { id: otra.id }, data: { pieza: p.pieza } });
                await tx.canalPiezaEdicion.create({ data: { piezaId: otra.id, pesoAnteriorKg: otra.pesoKg, pesoNuevoKg: otra.pesoKg, piezaAnterior: otra.pieza, piezaNueva: p.pieza, editedById: ctx.userId } });
                otra.pieza = p.pieza;
              }
              data.pieza = pz.pieza as CanalPiezaTipo;
              rastro.piezaAnterior = p.pieza;
              rastro.piezaNueva = pz.pieza;
              conRastro = true;
              linea(`pieza ${p.pieza.toUpperCase()} → ${pz.pieza.toUpperCase()}${otra ? ' (intercambiadas)' : ''}`);
            }
            if (pz.destino != null && (p.destino ?? '') !== pz.destino.trim()) {
              data.destino = pz.destino.trim() || null;
              rastro.destinoAnterior = p.destino;
              rastro.destinoNuevo = data.destino;
              conRastro = true;
              linea(`destino ${nombreP} ${p.destino ?? '—'} → ${data.destino ?? '—'}`);
            }
            if (pz.observaciones != null && (p.observaciones ?? '') !== pz.observaciones.trim()) {
              data.observaciones = pz.observaciones.trim() || null;
              rastro.observacionesAnterior = p.observaciones;
              rastro.observacionesNueva = data.observaciones;
              conRastro = true;
              linea(`observación ${nombreP} ${p.observaciones ?? '—'} → ${data.observaciones ?? '—'}`);
            }
            if (pz.cava != null && (p.cava ?? '') !== pz.cava.trim()) {
              if (despachada) throw new BadRequestException(`Animal ${n}: la ${nombreP} ya fue despachada; ya no está en cava.`);
              const cavaNueva = pz.cava.trim() || null;
              data.cava = cavaNueva;
              if (cavaNueva) await tx.canalTraslado.create({ data: { plantId: ctx.plantId, piezaId: p.id, cavaOrigen: p.cava, cavaDestino: cavaNueva, motivo: motivo ?? 'Corrección desde Editar canal caliente', operatorId: ctx.userId } });
              linea(`cava ${nombreP} ${p.cava ?? '—'} → ${cavaNueva ?? '—'}`);
            }
            if (pz.bodegaId != null) {
              if (despachada) throw new BadRequestException(`Animal ${n}: la ${nombreP} ya fue despachada; ya no está en bodega.`);
              const dueno = p.cliente ?? o.cliente;
              const origen = bodegaDe(p.bodega, dueno);
              const destino = pz.bodegaId ? bodegaPorId.get(pz.bodegaId) : null;
              if (pz.bodegaId && !destino) throw new BadRequestException(`Animal ${n}: la bodega elegida no existe.`);
              if (destino && !destino.active) throw new BadRequestException(`Animal ${n}: la bodega ${destino.nombre} está inactiva.`);
              if ((destino?.id ?? null) !== (origen?.id ?? null) && (destino?.nombre ?? '') !== (p.bodega ?? '')) {
                data.bodega = destino?.nombre ?? null;
                data.cliente = destino ? (destino.cliente.concepto === o.cliente ? null : destino.cliente.concepto) : null;
                if (origen && destino) {
                  const k = `${origen.id}|${destino.id}`;
                  const g = traslados.get(k) ?? { origen, destino, items: [] };
                  g.items.push({ piezaId: p.id, codigo: precintoDe(o.reference, p.turno ?? turnoAnimal, canalTipoActual, p.pieza), pieza: p.pieza, turno: p.turno ?? turnoAnimal, kg: Number(p.pesoKg) });
                  traslados.set(k, g);
                }
                linea(`bodega ${nombreP} ${p.bodega ?? '—'} → ${destino ? `${destino.nombre} (${destino.cliente.concepto})` : '—'}${origen && destino ? ' · remisión TBB' : ''}`);
              }
            }
            if (Object.keys(data).length) {
              await tx.canalPieza.update({ where: { id: p.id }, data });
              if (conRastro) await tx.canalPiezaEdicion.create({ data: rastro });
              cambios++;
            }
            if (pz.pecfKg != null) {
              if (!despachada) throw new BadRequestException(`Animal ${n}: la ${nombreP} aún no se ha despachado; el peso en frío se toma al despacharla.`);
              if (!pecfEditado) {
                await asegurarAccion(this.prisma, ctx, MODULO_EDITAR_CANAL_CALIENTE, 'editar');
                pecfEditado = true;
              }
              if (!motivo) throw new BadRequestException('Para corregir el peso en frío de una pieza ya despachada escribe el motivo.');
              const antes = p.despacho ? (await tx.dispatchOrderItem.findUnique({ where: { id: p.despacho.id }, select: { despachoKg: true } }))?.despachoKg : (await tx.canalDispatchOrderItem.findUnique({ where: { id: p.despachoCanal!.id }, select: { despachoKg: true } }))?.despachoKg;
              if (dec(antes) !== pz.pecfKg) {
                if (p.despacho) await tx.dispatchOrderItem.update({ where: { id: p.despacho.id }, data: { despachoKg: pz.pecfKg } });
                else await tx.canalDispatchOrderItem.update({ where: { id: p.despachoCanal!.id }, data: { despachoKg: pz.pecfKg } });
                linea(`PEF ${nombreP} ${kg(dec(antes))} → ${kg(pz.pecfKg)} (pieza despachada)`);
                cambios++;
              }
            }
          }

          // ---- Piezas que faltaron pesar ----
          for (const nueva of a.piezasNuevas ?? []) {
            const esperadas = piezasEsperadas(canalTipoActual);
            if (!esperadas.includes(nueva.pieza as CanalPiezaTipo)) throw new BadRequestException(`Animal ${n}: la pieza ${nueva.pieza.toUpperCase()} no corresponde al tipo de canal.`);
            if (piezasActuales.some((p) => p.pieza === nueva.pieza)) throw new BadRequestException(`Animal ${n}: la ${NOMBRE_PIEZA[nueva.pieza as CanalPiezaTipo]} ya está pesada.`);
            const hermana = piezasActuales[0];
            const creada = await tx.canalPieza.create({
              data: { eventoId: e.id, pieza: nueva.pieza as CanalPiezaTipo, pesoKg: nueva.pesoKg, turno: hermana?.turno ?? turnoAnimal, operatorId: ctx.userId, bodega: hermana?.bodega ?? null, cliente: hermana?.cliente ?? null, cava: hermana?.cava ?? null, destino: hermana?.destino ?? null },
              select: { id: true, pieza: true, pesoKg: true, turno: true, destino: true, bodega: true, cliente: true, cava: true, observaciones: true },
            });
            piezasActuales.push({ ...creada, despacho: null, despachoCanal: null });
            linea(`se agregó la ${NOMBRE_PIEZA[nueva.pieza as CanalPiezaTipo]} con ${kg(nueva.pesoKg)} (no se pesó en planta)`);
            cambios++;
            tocaHistorico = true;
          }
        }

        if (grandes.length && !dto.confirmado) throw new BadRequestException({ statusCode: 400, message: `Hay cambios mayores al ${RANGOS.cambioGrandePct} %: ${grandes.join('; ')}. Confirma para guardarlos.`, confirmar: true });
        if (grandes.length && !motivo) throw new BadRequestException(`Los cambios mayores al ${RANGOS.cambioGrandePct} % necesitan motivo.`);

        // ---- Remisiones TBB por cada par origen → destino ----
        const tbbs: number[] = [];
        for (const g of traslados.values()) {
          const agg = await tx.bodegaTransfer.aggregate({ where: { plantId: ctx.plantId }, _max: { tbbNumber: true } });
          const rem = await tx.bodegaTransfer.create({
            data: {
              plantId: ctx.plantId,
              tipo: 'canales',
              tbbNumber: (agg._max.tbbNumber ?? 0) + 1,
              clienteId: g.origen.clienteId,
              origenBodegaId: g.origen.id,
              destinoBodegaId: g.destino.id,
              observaciones: motivo ?? `Corrección desde Editar canal caliente · OB${o.reference}`,
              createdById: ctx.userId,
              items: { create: g.items.map((i) => ({ canalPiezaId: i.piezaId, codigo: i.codigo, productCodigo: PRODUCTO_PIEZA[i.pieza].codigo, productNombre: PRODUCTO_PIEZA[i.pieza].nombre, pieza: i.turno, netoKg: i.kg })) },
            },
            select: { tbbNumber: true },
          });
          tbbs.push(rem.tbbNumber);
        }

        if (!cambios) return { reference: o.reference, cambios: 0, historico: [] as string[], tbbs };
        const texto = detalle.join(' · ');
        await anotar(tx, o.id, ctx.userId, 'canal_caliente', texto.length > 1800 ? `${texto.slice(0, 1790)}…` : texto, motivo);
        const historico = tocaHistorico ? await sincronizarHistoricoOrden(tx, ctx.plantId, o.id, ctx.userId, motivo) : [];
        return { reference: o.reference, cambios, historico, tbbs };
      },
      { timeout: 60_000 },
    );
  }
}
