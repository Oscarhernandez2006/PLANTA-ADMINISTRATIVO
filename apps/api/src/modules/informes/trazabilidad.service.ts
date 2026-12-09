import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { CanalPiezaTipo, CanalTipo } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { InformesService, MODULO_CONSULTAR_ANIMAL } from './informes.service';

/* Trazabilidad del animal (Consultar por número de animal): a partir del código AASSTTTT arma la
 * historia completa —llegada en camión, báscula en pie, sacrificio (box), pieles, canal
 * caliente con sus precintos, traslados de cava, TBB y despacho/desposte— con hora y operario de
 * cada paso, más los tiempos y pesos comparados con el promedio de su orden. */

export interface Paso {
  etapa: string;
  /** Instante del paso; null si aún no ocurre. */
  at: string | null;
  operario: string | null;
  /** Líneas de detalle ya redactadas (etiqueta → valor). */
  datos: { etiqueta: string; valor: string }[];
  /** Posición de la etapa en el proceso, para saber si un paso sin fecha quedó atrás. */
  orden: number;
  estado: 'hecho' | 'pendiente' | 'sin_registro';
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const num = (v: unknown) => (v == null ? null : Number(v));
const kg = (v: unknown, dec = 1) => (v == null ? '—' : `${Number(v).toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`);
const NOMBRE_PIEZA: Record<CanalPiezaTipo, string> = { canal: 'Canal completa', cizq: 'Media canal izquierda (con cola)', cder: 'Media canal derecha (sin cola)' };

/** Código de barras del precinto: {lote}-{turno}{1 completa | 2 izq. | 3 der.}{I|D}. */
export function precintoDe(lote: number, turno: number, canalTipo: CanalTipo | null, pieza: CanalPiezaTipo) {
  const digito = canalTipo === 'canal_completa' ? 1 : pieza === 'cizq' ? 2 : 3;
  const lado = pieza === 'cizq' ? 'I' : pieza === 'cder' ? 'D' : '';
  return `${lote}-${turno}${digito}${lado}`;
}

const minutos = (a: Date | string | null | undefined, b: Date | string | null | undefined) => (a && b ? Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000) : null);

@Injectable()
export class TrazabilidadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly informes: InformesService,
  ) {}

  async animal(ctx: AuthContext, entrada: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ANIMAL);
    const texto = entrada.trim().toUpperCase();
    // El mismo buscador acepta el código del animal (AASSTTTT) o el precinto de la canal
    // ({lote}-{turno}{1|2|3}{I|D}), que es el "brazalete" que lleva pegada la pieza.
    const codigo = /^\d{8}$/.test(texto) ? texto : await this.codigoDesdePrecinto(ctx, texto);
    const ubic = await this.informes.ubicarAnimal(ctx, codigo);
    const detalle = await this.informes.detalleOrden(ctx, String(ubic.reference));
    const a = detalle.animales.find((x) => x.sequence === ubic.sequence) ?? null;
    const numero = Number(codigo.slice(4));
    const vecinos = {
      anterior: ubic.sequence > 1 ? `${codigo.slice(0, 4)}${String(numero - 1).padStart(4, '0')}` : null,
      siguiente: ubic.sequence < detalle.animalCount ? `${codigo.slice(0, 4)}${String(numero + 1).padStart(4, '0')}` : null,
    };
    const orden = { reference: detalle.reference, date: detalle.date, cliente: detalle.cliente, clienteNit: detalle.clienteNit, status: detalle.status, animalCount: detalle.animalCount, guias: detalle.guias, observaciones: detalle.observaciones };

    // Peso en Pie del animal: por asignación explícita; si la orden es antigua, el detalle ya lo resolvió por posición.
    const pieId = a?.pieId ?? (await this.prisma.pesoEnPie.findFirst({ where: { plantId: ctx.plantId, deletedAt: null, ordenBeneficioId: detalle.id, ordenSequence: ubic.sequence }, select: { id: true } }))?.id ?? null;
    const [pie, evento] = await Promise.all([
      pieId
        ? this.prisma.pesoEnPie.findUnique({
            where: { id: pieId },
            select: {
              reference: true, bpReference: true, guia: true, procedencia: true, proveedor: true, placa: true, conductor: true, corral: true, tipoAnimal: true, lote: true, animalNo: true, animalCount: true,
              tipoPesaje: true, pesoTotalKg: true, createdAt: true, createdById: true, observaciones: true,
              repesajes: { orderBy: { ronda: 'asc' }, select: { ronda: true, pesoAnteriorKg: true, pesoNuevoKg: true, mermaKg: true, operatorId: true, createdAt: true } },
            },
          })
        : null,
      a
        ? this.prisma.ordenBeneficioEvento.findUnique({
            where: { id: a.eventoId },
            select: {
              stunnedAt: true, operatorId: true, pesoPielKg: true, pieladoAt: true, pielOperatorId: true, canalAnimalTipo: true, canalTipo: true, conCola: true, expendio: true,
              pielEdiciones: { orderBy: { editedAt: 'asc' }, select: { pesoAnteriorKg: true, pesoNuevoKg: true, editedById: true, editedAt: true } },
              canalPiezas: {
                select: {
                  id: true, pieza: true, pesoKg: true, turno: true, weighedAt: true, operatorId: true, bodega: true, cliente: true, cava: true, destino: true, observaciones: true,
                  trasladosCava: { orderBy: { createdAt: 'asc' }, select: { cavaOrigen: true, cavaDestino: true, motivo: true, operatorId: true, createdAt: true } },
                  ediciones: { orderBy: { editedAt: 'asc' }, select: { pesoAnteriorKg: true, pesoNuevoKg: true, destinoAnterior: true, destinoNuevo: true, piezaAnterior: true, piezaNueva: true, tipoAnterior: true, tipoNuevo: true, observacionesAnterior: true, observacionesNueva: true, editedById: true, editedAt: true } },
                  despacho: { select: { despachoKg: true, cavaOrigen: true, createdAt: true, createdById: true, dispatchOrder: { select: { odNumber: true, processDate: true, status: true, cliente: { select: { concepto: true } }, productionOrders: { select: { opNumber: true, processDate: true, status: true, cerradaAt: true } } } } } },
                  despachoCanal: { select: { despachoKg: true, cavaOrigen: true, createdAt: true, createdById: true, canalDispatchOrder: { select: { dcNumber: true, tipo: true, processDate: true, status: true, cerradaAt: true, cliente: { select: { concepto: true } }, tienda: { select: { nombre: true } } } } } },
                  transfers: { orderBy: { createdAt: 'asc' }, select: { netoKg: true, bodegaTransfer: { select: { tbbNumber: true, createdAt: true, createdById: true, origenBodega: { select: { nombre: true } }, destinoBodega: { select: { nombre: true } }, cliente: { select: { concepto: true } } } } } },
                },
              },
            },
          })
        : null,
    ]);
    const camion = pie?.guia
      ? await this.prisma.pesoCamion.findFirst({
          where: { plantId: ctx.plantId, deletedAt: null, guia: pie.guia },
          orderBy: { date: 'desc' },
          select: { reference: true, referenciaLote: true, date: true, placa: true, conductor: true, procedencia: true, proveedor: true, cantidad: true, entrada: true, salida: true, netoKg: true, pesoPromedioKg: true, createdAt: true, createdById: true, observaciones: true },
        })
      : null;

    // Nombres de operarios de todos los pasos, en una sola consulta.
    const ids = new Set<string>();
    const add = (id?: string | null) => id && ids.add(id);
    add(camion?.createdById);
    add(pie?.createdById);
    pie?.repesajes.forEach((r) => add(r.operatorId));
    add(evento?.operatorId);
    add(evento?.pielOperatorId);
    evento?.pielEdiciones.forEach((e) => add(e.editedById));
    evento?.canalPiezas.forEach((p) => {
      add(p.operatorId);
      p.trasladosCava.forEach((t) => add(t.operatorId));
      p.ediciones.forEach((e) => add(e.editedById));
      add(p.despacho?.createdById);
      add(p.despachoCanal?.createdById);
      p.transfers.forEach((t) => add(t.bodegaTransfer.createdById));
    });
    const usuarios = ids.size ? await this.prisma.appUser.findMany({ where: { id: { in: [...ids] } }, select: { id: true, fullName: true } }) : [];
    const nombre = new Map(usuarios.map((u) => [u.id, u.fullName]));
    const quien = (id?: string | null) => (id ? (nombre.get(id) ?? null) : null);
    const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
    const fecha = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

    // ---- Línea de tiempo ----
    const pasos: Paso[] = [];
    const paso = (orden: number, etapa: string, at: Date | null | undefined, operario: string | null, datos: { etiqueta: string; valor: string | null | undefined }[]) =>
      pasos.push({ etapa, at: iso(at), operario, datos: datos.filter((d): d is { etiqueta: string; valor: string } => !!d.valor).map((d) => ({ etiqueta: d.etiqueta, valor: d.valor })), orden, estado: at ? 'hecho' : 'pendiente' });

    paso(0, 'Llegada en camión', camion?.createdAt, quien(camion?.createdById), [
      { etiqueta: 'Guía', valor: pie?.guia ?? a?.guia ?? null },
      { etiqueta: 'Referencia del lote', valor: camion?.referenciaLote },
      { etiqueta: 'Procedencia', valor: camion?.procedencia ?? pie?.procedencia },
      { etiqueta: 'Proveedor', valor: camion?.proveedor ?? pie?.proveedor },
      { etiqueta: 'Placa / conductor', valor: [camion?.placa ?? pie?.placa, camion?.conductor ?? pie?.conductor].filter(Boolean).join(' · ') || null },
      { etiqueta: 'Animales en la guía', valor: camion?.cantidad != null ? String(camion.cantidad) : null },
      { etiqueta: 'Neto del camión', valor: camion?.netoKg != null ? kg(camion.netoKg) : null },
      { etiqueta: 'Promedio en camión', valor: camion?.pesoPromedioKg != null ? kg(camion.pesoPromedioKg) : null },
      { etiqueta: 'Observaciones', valor: camion?.observaciones },
    ]);
    paso(1, 'Báscula en pie', pie?.createdAt, quien(pie?.createdById), [
      { etiqueta: 'Peso en pie', valor: pie?.pesoTotalKg != null ? kg(pie.pesoTotalKg, 2) : null },
      { etiqueta: 'Tipo de pesaje', valor: pie ? (pie.tipoPesaje === 'promediado' ? 'Promediado' : 'Individual') : null },
      { etiqueta: 'Corral', valor: pie?.corral },
      { etiqueta: 'Tipo', valor: pie?.tipoAnimal },
      { etiqueta: 'Lote / No. animal', valor: [pie?.lote, pie?.animalNo].filter(Boolean).join(' · ') || null },
      { etiqueta: 'Consecutivo BP', valor: pie ? `BP${pie.bpReference} · ${pie.reference}` : null },
      { etiqueta: 'Observaciones', valor: pie?.observaciones },
    ]);
    for (const r of pie?.repesajes ?? []) {
      paso(1, `Repesaje · ronda ${r.ronda}`, r.createdAt, quien(r.operatorId), [
        { etiqueta: 'Peso anterior → nuevo', valor: `${kg(r.pesoAnteriorKg, 2)} → ${kg(r.pesoNuevoKg, 2)}` },
        { etiqueta: 'Merma', valor: kg(r.mermaKg, 2) },
      ]);
    }
    // El box es Sacrificio: el evento de caída del animal.
    paso(3, 'Sacrificio (box)', evento?.stunnedAt, quien(evento?.operatorId), [
      { etiqueta: 'Turno del día', valor: a ? String(a.turno) : null },
      { etiqueta: 'Gancho', valor: a?.gancho },
      { etiqueta: 'Desde la báscula', valor: minutos(pie?.createdAt, evento?.stunnedAt) != null ? `${minutos(pie?.createdAt, evento?.stunnedAt)} min` : null },
    ]);
    paso(4, 'Pieles', evento?.pieladoAt, quien(evento?.pielOperatorId), [
      { etiqueta: 'Peso de la piel', valor: evento?.pesoPielKg != null ? kg(evento.pesoPielKg, 2) : null },
      { etiqueta: 'Desde el box', valor: minutos(evento?.stunnedAt, evento?.pieladoAt) != null ? `${minutos(evento?.stunnedAt, evento?.pieladoAt)} min` : null },
      ...(evento?.pielEdiciones ?? []).map((e) => ({ etiqueta: `Corregida ${e.editedAt.toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' })} por ${quien(e.editedById) ?? '—'}`, valor: `${kg(e.pesoAnteriorKg, 2)} → ${kg(e.pesoNuevoKg, 2)}` })),
    ]);
    const ordenPieza: Record<string, number> = { canal: 0, cizq: 1, cder: 2 };
    const piezasOrd = [...(evento?.canalPiezas ?? [])].sort((x, y) => ordenPieza[x.pieza] - ordenPieza[y.pieza]);
    const primeraPesada = piezasOrd.map((p) => p.weighedAt).sort((x, y) => x.getTime() - y.getTime())[0];
    paso(5, 'Canal caliente', primeraPesada, quien(piezasOrd[0]?.operatorId), [
      { etiqueta: 'Clasificación', valor: evento?.canalAnimalTipo?.toUpperCase() },
      { etiqueta: 'Pesaje', valor: evento?.canalTipo ? (evento.canalTipo === 'canal_completa' ? 'Canal completa' : `Media canal · ${evento.conCola ? 'con cola' : 'sin cola'}`) : null },
      { etiqueta: 'Peso en caliente', valor: a?.pecKg != null ? kg(a.pecKg) : null },
      { etiqueta: 'Expendio', valor: evento?.expendio },
      { etiqueta: 'Desde el box', valor: minutos(evento?.stunnedAt, primeraPesada) != null ? `${minutos(evento?.stunnedAt, primeraPesada)} min` : null },
      ...piezasOrd.map((p) => ({ etiqueta: `Precinto ${precintoDe(detalle.reference, p.turno ?? a?.turno ?? 0, evento?.canalTipo ?? null, p.pieza)}`, valor: `${NOMBRE_PIEZA[p.pieza]} · ${kg(p.pesoKg)}${p.cava ? ` · ${p.cava}` : ''}${p.destino ? ` · ${p.destino}` : ''}` })),
    ]);
    for (const p of piezasOrd) {
      for (const t of p.trasladosCava) {
        paso(6, `Traslado de cava · ${NOMBRE_PIEZA[p.pieza]}`, t.createdAt, quien(t.operatorId), [
          { etiqueta: 'De → a', valor: `${t.cavaOrigen ?? '—'} → ${t.cavaDestino}` },
          { etiqueta: 'Motivo', valor: t.motivo },
        ]);
      }
      for (const t of p.transfers) {
        paso(6, `Traslado entre bodegas TBB${t.bodegaTransfer.tbbNumber}`, t.bodegaTransfer.createdAt, quien(t.bodegaTransfer.createdById), [
          { etiqueta: 'Pieza', valor: NOMBRE_PIEZA[p.pieza] },
          { etiqueta: 'De → a', valor: `${t.bodegaTransfer.origenBodega.nombre} → ${t.bodegaTransfer.destinoBodega.nombre}` },
          { etiqueta: 'Nuevo dueño', valor: t.bodegaTransfer.cliente.concepto },
          { etiqueta: 'Peso', valor: kg(t.netoKg) },
        ]);
      }
      for (const e of p.ediciones) {
        const cambios = [
          Number(e.pesoAnteriorKg) !== Number(e.pesoNuevoKg) ? `peso ${kg(e.pesoAnteriorKg)} → ${kg(e.pesoNuevoKg)}` : null,
          e.destinoAnterior !== e.destinoNuevo ? `destino ${e.destinoAnterior ?? '—'} → ${e.destinoNuevo ?? '—'}` : null,
          e.piezaAnterior !== e.piezaNueva ? `pieza ${e.piezaAnterior ?? '—'} → ${e.piezaNueva ?? '—'}` : null,
          e.tipoAnterior !== e.tipoNuevo ? `tipo ${e.tipoAnterior ?? '—'} → ${e.tipoNuevo ?? '—'}` : null,
          e.observacionesAnterior !== e.observacionesNueva ? `observación "${e.observacionesAnterior ?? ''}" → "${e.observacionesNueva ?? ''}"` : null,
        ].filter(Boolean);
        paso(6, `Corrección · ${NOMBRE_PIEZA[p.pieza]}`, e.editedAt, quien(e.editedById), [{ etiqueta: 'Cambios', valor: cambios.join(' · ') || 'sin cambios' }]);
      }
      if (p.despacho) {
        const od = p.despacho.dispatchOrder;
        paso(7, `Despacho a proceso OD${od.odNumber} · ${NOMBRE_PIEZA[p.pieza]}`, p.despacho.createdAt, quien(p.despacho.createdById), [
          { etiqueta: 'Cliente', valor: od.cliente.concepto },
          { etiqueta: 'Fecha de proceso', valor: fecha(od.processDate) },
          { etiqueta: 'Salió de', valor: p.despacho.cavaOrigen },
          { etiqueta: 'Peso en frío', valor: p.despacho.despachoKg != null ? kg(p.despacho.despachoKg) : 'sin pesar' },
          { etiqueta: 'Merma en frío', valor: p.despacho.despachoKg != null ? kg(Number(p.pesoKg) - Number(p.despacho.despachoKg)) : null },
          ...od.productionOrders.map((op) => ({ etiqueta: `Desposte OP${op.opNumber}`, valor: `${fecha(op.processDate)} · ${op.cerradaAt ? 'cerrada' : op.status}` })),
        ]);
      }
      if (p.despachoCanal) {
        const dc = p.despachoCanal.canalDispatchOrder;
        paso(7, `Despacho de canal DC${dc.dcNumber} (${dc.tipo}) · ${NOMBRE_PIEZA[p.pieza]}`, p.despachoCanal.createdAt, quien(p.despachoCanal.createdById), [
          { etiqueta: 'Cliente', valor: dc.tienda ? `${dc.cliente.concepto} · ${dc.tienda.nombre}` : dc.cliente.concepto },
          { etiqueta: 'Fecha de proceso', valor: fecha(dc.processDate) },
          { etiqueta: 'Salió de', valor: p.despachoCanal.cavaOrigen },
          { etiqueta: 'Peso despachado', valor: p.despachoCanal.despachoKg != null ? kg(p.despachoCanal.despachoKg) : 'sin pesar' },
          { etiqueta: 'Merma en frío', valor: p.despachoCanal.despachoKg != null ? kg(Number(p.pesoKg) - Number(p.despachoCanal.despachoKg)) : null },
          { etiqueta: 'Orden cerrada', valor: dc.cerradaAt ? dc.cerradaAt.toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' }) : null },
        ]);
      }
    }
    if (!piezasOrd.some((p) => p.despacho || p.despachoCanal)) paso(7, 'Despacho', null, null, []);
    // Orden cronológico; los pendientes quedan al final en el orden del proceso.
    const hechos = pasos.filter((p) => p.at).sort((x, y) => new Date(x.at!).getTime() - new Date(y.at!).getTime());
    // Un paso sin fecha con etapas posteriores ya hechas no está pendiente: no se registró.
    const maxHecho = Math.max(-1, ...hechos.map((p) => p.orden));
    const pendientes = pasos.filter((p) => !p.at).map((p) => ({ ...p, estado: (p.orden < maxHecho ? 'sin_registro' : 'pendiente') as Paso['estado'] }));

    // ---- Piezas con precinto y situación actual ----
    const piezas = piezasOrd.map((p) => {
      const salida = p.despacho ? { tipo: 'OD', numero: `OD${p.despacho.dispatchOrder.odNumber}`, cliente: p.despacho.dispatchOrder.cliente.concepto, kg: num(p.despacho.despachoKg), at: iso(p.despacho.createdAt) } : p.despachoCanal ? { tipo: 'DC', numero: `DC${p.despachoCanal.canalDispatchOrder.dcNumber}`, cliente: p.despachoCanal.canalDispatchOrder.cliente.concepto, kg: num(p.despachoCanal.despachoKg), at: iso(p.despachoCanal.createdAt) } : null;
      return {
        pieza: p.pieza,
        nombre: NOMBRE_PIEZA[p.pieza],
        precinto: precintoDe(detalle.reference, p.turno ?? a?.turno ?? 0, evento?.canalTipo ?? null, p.pieza),
        pesoKg: Number(p.pesoKg),
        pesadaAt: iso(p.weighedAt),
        operario: quien(p.operatorId),
        cava: p.cava,
        bodega: p.bodega,
        dueno: p.cliente,
        destino: p.destino,
        observaciones: p.observaciones,
        salida,
        situacion: salida ? `Despachada en ${salida.numero} a ${salida.cliente}` : p.cava ? `En ${p.cava}${p.destino ? ` · destino ${p.destino}` : ''}` : 'Pesada, sin cava registrada',
      };
    });

    // ---- Resumen comparado con la orden ----
    const t = detalle.totales;
    const conPec = detalle.animales.filter((x) => x.pecKg != null);
    const prom = (vals: (number | null)[]) => {
      const v = vals.filter((x): x is number => x != null);
      return v.length ? r1(v.reduce((s, x) => s + x, 0) / v.length) : null;
    };
    const resumen = {
      pepKg: a?.pepKg ?? null,
      pecKg: a?.pecKg ?? null,
      pecfKg: a?.pecfKg ?? null,
      pielKg: a?.pielKg ?? null,
      rendimiento: a?.rendimiento ?? null,
      mermaFrioKg: a?.mermaFrioKg ?? null,
      orden: {
        pepProm: prom(detalle.animales.map((x) => x.pepKg)),
        pecProm: t.promedioKg,
        pielProm: prom(detalle.animales.map((x) => x.pielKg)),
        rendimiento: t.rendimiento,
        animalesPesados: conPec.length,
      },
      tiempos: {
        basculaABoxMin: minutos(pie?.createdAt, evento?.stunnedAt),
        boxAPielMin: minutos(evento?.stunnedAt, evento?.pieladoAt),
        boxACanalMin: minutos(evento?.stunnedAt, primeraPesada),
      },
    };

    const situacion = !a
      ? 'Asignado a la orden; todavía no ha pasado por Sacrificio.'
      : piezas.length === 0
        ? 'Sacrificado; la canal aún no se ha pesado en Canal Caliente.'
        : piezas.every((p) => p.salida)
          ? piezas.length === 1 ? piezas[0].situacion : `Ambas medias despachadas (${[...new Set(piezas.map((p) => p.salida!.numero))].join(', ')})`
          : piezas.some((p) => p.salida)
            ? 'Una media canal despachada y la otra en cava'
            : piezas.length === 1 ? piezas[0].situacion : `En cava (${[...new Set(piezas.map((p) => p.cava).filter(Boolean))].join(', ') || 'sin registrar'})`;

    if (!a && !pie) throw new NotFoundException(`El código ${codigo} corresponde al animal ${ubic.sequence} de la OB${detalle.reference}, pero no tiene registro en Peso en Pie ni en Sacrificio.`);

    return {
      codigo,
      precinto: texto !== codigo ? texto : null,
      orden,
      sequence: ubic.sequence,
      vecinos,
      identidad: {
        codigo,
        turno: a?.turno ?? null,
        gancho: a?.gancho ?? null,
        tipo: evento?.canalAnimalTipo?.toUpperCase() ?? pie?.tipoAnimal ?? null,
        canalTipo: evento?.canalTipo ?? null,
        conCola: evento?.conCola ?? null,
        guia: pie?.guia ?? a?.guia ?? null,
        procedencia: camion?.procedencia ?? pie?.procedencia ?? a?.procedencia ?? null,
        proveedor: camion?.proveedor ?? pie?.proveedor ?? a?.proveedor ?? null,
        corral: pie?.corral ?? null,
        expendio: evento?.expendio ?? null,
        situacion,
      },
      pasos: [...hechos, ...pendientes],
      piezas,
      resumen,
    };
  }

  /** Precinto {lote}-{turno}{1|2|3}{I|D} → código del animal que lo lleva. */
  private async codigoDesdePrecinto(ctx: AuthContext, texto: string) {
    const m = /^(\d{1,7})-(\d{1,5})([123])([ID]?)$/.exec(texto);
    if (!m) throw new BadRequestException('Escribe el código del animal (8 dígitos, ej. 26500029) o el precinto de la canal (ej. 21-291 o 21-292I).');
    const lote = Number(m[1]);
    const turno = Number(m[2]);
    const detalle = await this.informes.detalleOrden(ctx, String(lote));
    const animal = detalle.animales.find((a) => a.turno === turno);
    if (!animal) throw new NotFoundException(`En la OB${lote} no hay ningún animal con turno ${turno} (precinto ${texto}).`);
    return animal.codigo;
  }
}
