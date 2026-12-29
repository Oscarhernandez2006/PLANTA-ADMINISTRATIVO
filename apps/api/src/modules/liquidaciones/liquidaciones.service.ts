import { BadGatewayException, BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LiquidacionGanadoEstado, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion, type Accion } from '../../common/auth/acciones';
import { idsFantasma, nombreVisible } from '../../common/fantasma';
import { codigoAnimal, consecutivoBasesDia, consecutivoBasesSemana, turnoDiario } from '../../common/turno-semanal';
import { BASES, calcularLote, calcularTotales, type AnimalLiq, type BaseCompra, type LoteCalculado, type Tarifas, type TotalesLiquidacion } from './calculo';
import { filasHojaCanal } from './hoja-canal';
import { canalesSiesa, cuerposSiesa, enviarSiesa, SIESA_DESTINO_DEFECTO, SIESA_URL_DEFECTO, type RespuestaSiesa } from './siesa-inventario';
import type { AgregarOrdenesDto, ConfigDto, ConfigProveedorDto, CrearLiquidacionDto, EditarLiquidacionDto, MotivoDto, SiesaDto } from './dto';

export const MODULO_LIQUIDACIONES = '/liquidaciones';

/*
 * 08C. Liquidaciones: liquida la compra del ganado propio a partir de las órdenes de
 * beneficio (OB) ya cerradas en Canal Caliente. Una liquidación agrupa varias OB (lotes) del mismo
 * proveedor; cada lote lleva su base de compra, peso en finca y precio por kg. Estados:
 *   pendiente → liquidado (se congela el resumen) → siesa (cargado al ERP, final).
 * El peso frío sale del despacho de cada media canal; si aún no se despacha se estima con la merma
 * de la configuración y hay que aceptarlo para liquidar.
 */

const TARIFAS = ['sacrificioAnimal', 'retomaAnimal', 'pielKg', 'grasaKgAnimal', 'grasaPrecioKg', 'viscerasAnimal'] as const;
const DEFECTO = { clientesPropios: ['AGROPECUARIA SANTACRUZ', 'CARNES SANTACRUZ'], baseDefecto: 'finca' as BaseCompra, sacrificioAnimal: 70679, retomaAnimal: 30000, pielKg: 500, grasaKgAnimal: 7, grasaPrecioKg: 500, viscerasAnimal: 180000, mermaFrioPct: 2 };

/** Para comparar nombres de cliente/proveedor sin importar tildes, mayúsculas ni espacios. */
export const normalizar = (s: string | null | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

const unicos = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))];
const proveedorDe = (animales: { proveedor: string | null }[]) => unicos(animales.map((a) => a.proveedor)).join(' / ') || 'SIN PROVEEDOR';
const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? null : Number(d));
const iso = (d: Date) => d.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Consecutivo de la liquidación: LI- y los números de sus órdenes de beneficio (lotes), ej. LI-724-725-726. */
export const codigoLiquidacion = (refs: number[]) => `LI-${[...refs].sort((a, b) => a - b).join('-')}`;
const codigoDe = (l: { lotes: { ordenBeneficio: { reference: number } }[] }) => codigoLiquidacion(l.lotes.map((x) => x.ordenBeneficio.reference));
const fmtNum = (n: number) => n.toLocaleString('es-CO', { maximumFractionDigits: 2 });
const CAMPO_LOTE: Record<string, string> = { base: 'base de compra', pesoFincaKg: 'peso finca', precioKg: 'precio/kg', flete: 'flete', comision: 'comisión', otros: 'otros' };
const NOMBRE_TARIFA: Record<string, string> = { sacrificioAnimal: 'sacrificio', retomaAnimal: 'retoma', pielKg: 'piel', grasaKgAnimal: 'kg de grasa', grasaPrecioKg: 'precio grasa', viscerasAnimal: 'vísceras' };
/** Ediciones seguidas del mismo usuario (autoguardado) se juntan en una sola línea de bitácora. */
const VENTANA_EDICION_MS = 15 * 60_000;
const DATOS_SIESA = ['facturaProveedor', 'nitProveedor', 'nitFlete', 'nitComisionista'] as const;
const NOMBRE_DATO: Record<(typeof DATOS_SIESA)[number], string> = { facturaProveedor: 'factura del proveedor', nitProveedor: 'NIT del proveedor', nitFlete: 'NIT del flete', nitComisionista: 'NIT del comisionista' };

const SELECT_OB_LOTE = {
  id: true,
  reference: true,
  date: true,
  cliente: true,
  guias: true,
  animalCount: true,
  deletedAt: true,
  canalCalienteCerradaAt: true,
  animales: { where: { deletedAt: null }, select: { id: true, ordenSequence: true, tipoAnimal: true, pesoTotalKg: true, proveedor: true, procedencia: true } },
  eventos: {
    orderBy: { sequence: 'asc' },
    select: {
      id: true,
      sequence: true,
      turnoDia: true,
      pesoPielKg: true,
      canalAnimalTipo: true,
      canalPiezas: { select: { pesoKg: true, despacho: { select: { despachoKg: true } }, despachoCanal: { select: { despachoKg: true } } } },
    },
  },
} satisfies Prisma.OrdenBeneficioSelect;
type ObLote = Prisma.OrdenBeneficioGetPayload<{ select: typeof SELECT_OB_LOTE }>;

const SELECT_LIQ = {
  id: true,
  numero: true,
  proveedor: true,
  estado: true,
  sacrificioAnimal: true,
  retomaAnimal: true,
  pielKg: true,
  grasaKgAnimal: true,
  grasaPrecioKg: true,
  viscerasAnimal: true,
  aceptaFrioEstimado: true,
  observaciones: true,
  facturaProveedor: true,
  nitProveedor: true,
  nitFlete: true,
  nitComisionista: true,
  resumen: true,
  liquidadaAt: true,
  liquidadaById: true,
  siesaDocumento: true,
  siesaError: true,
  siesaIntentoAt: true,
  siesaAt: true,
  siesaById: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  lotes: { select: { id: true, base: true, pesoFincaKg: true, precioKg: true, flete: true, comision: true, otros: true, ordenBeneficio: { select: SELECT_OB_LOTE } } },
  bitacora: { orderBy: { createdAt: 'desc' }, select: { id: true, accion: true, detalle: true, motivo: true, userId: true, createdAt: true } },
} satisfies Prisma.LiquidacionGanadoSelect;
type Liq = Prisma.LiquidacionGanadoGetPayload<{ select: typeof SELECT_LIQ }>;

/** Lote tal como se muestra (y se congela al liquidar). */
export interface LoteVista {
  id: string;
  ordenBeneficioId: string;
  reference: number;
  date: string;
  cliente: string;
  guias: string[];
  procedencia: string | null;
  base: BaseCompra;
  flete: number;
  comision: number;
  otros: number;
  calculo: LoteCalculado;
}
interface Resumen {
  mermaFrioPct: number;
  lotes: LoteVista[];
  totales: TotalesLiquidacion;
}

/** Destino de una media canal (o canal entera). */
export interface Destino {
  pieza: string;
  tipo: 'desposte' | 'frio' | 'caliente' | 'posta' | 'inventario';
  documento: string | null;
  cliente: string | null;
  tienda: string | null;
  ops: string[];
  bodega?: string | null;
}

const tarifasDe = (l: Pick<Liq, (typeof TARIFAS)[number]>): Tarifas => ({
  sacrificioAnimal: Number(l.sacrificioAnimal),
  retomaAnimal: Number(l.retomaAnimal),
  pielKg: Number(l.pielKg),
  grasaKgAnimal: Number(l.grasaKgAnimal),
  grasaPrecioKg: Number(l.grasaPrecioKg),
  viscerasAnimal: Number(l.viscerasAnimal),
});

@Injectable()
export class LiquidacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private async permiso(ctx: AuthContext, accion?: Accion) {
    await asegurarModulo(this.prisma, ctx, MODULO_LIQUIDACIONES);
    if (accion) await asegurarAccion(this.prisma, ctx, MODULO_LIQUIDACIONES, accion);
  }

  private siesaToken() {
    return this.config.get<string>('SIESA_INVENTARIO_TOKEN')?.trim() || null;
  }

  private async leerConfig(plantId: string) {
    const c = await this.prisma.liquidacionGanadoConfig.findUnique({ where: { plantId } });
    if (!c) return { ...DEFECTO, actualizadaAt: null as string | null };
    return {
      clientesPropios: c.clientesPropios,
      baseDefecto: (BASES as readonly string[]).includes(c.baseDefecto) ? (c.baseDefecto as BaseCompra) : 'finca',
      ...tarifasDe(c),
      mermaFrioPct: Number(c.mermaFrioPct),
      actualizadaAt: c.updatedAt.toISOString(),
    };
  }

  private async nombres(ids: (string | null | undefined)[]) {
    const unicosIds = [...new Set(ids.filter((x): x is string => !!x))];
    const usuarios = unicosIds.length ? await this.prisma.appUser.findMany({ where: { id: { in: unicosIds } }, select: { id: true, fullName: true, role: true } }) : [];
    return { nombre: new Map(usuarios.map((u) => [u.id, nombreVisible(u)])), ocultos: idsFantasma(usuarios) };
  }

  /** Animales de cada OB con sus pesos (pie, caliente, frío real o estimado, piel), turno y código semanal. */
  private async animalesDe(plantId: string, obs: ObLote[], mermaFrioPct: number) {
    const fechas = obs.map((o) => o.date);
    const [baseSemana, baseDia] = await Promise.all([consecutivoBasesSemana(this.prisma, plantId, fechas), consecutivoBasesDia(this.prisma, plantId, fechas)]);
    const factor = 1 - mermaFrioPct / 100;
    const res = new Map<string, AnimalLiq[]>();
    for (const o of obs) {
      const pie = new Map(o.animales.filter((a) => a.ordenSequence != null).map((a) => [a.ordenSequence as number, a]));
      const animales = o.eventos.map((e): AnimalLiq => {
        const p = pie.get(e.sequence);
        let frio = 0;
        let estimado = false;
        for (const pz of e.canalPiezas) {
          const real = num(pz.despacho?.despachoKg ?? pz.despachoCanal?.despachoKg);
          if (real != null && real > 0) frio += real;
          else {
            frio += Number(pz.pesoKg) * factor;
            estimado = true;
          }
        }
        return {
          id: e.id,
          turno: turnoDiario(e, baseDia.get(o.id)),
          codigo: codigoAnimal(o.date, (baseSemana.get(o.id) ?? 0) + e.sequence),
          tipo: p?.tipoAnimal?.trim().toUpperCase() || e.canalAnimalTipo?.toUpperCase() || 'SIN TIPO',
          pesoPieKg: Number(p?.pesoTotalKg ?? 0),
          calienteKg: r2(e.canalPiezas.reduce((s, pz) => s + Number(pz.pesoKg), 0)),
          frioKg: r2(frio),
          frioEstimado: estimado || e.canalPiezas.length === 0,
          pielKg: Number(e.pesoPielKg ?? 0),
        };
      });
      res.set(o.id, animales.sort((a, b) => (a.turno ?? 0) - (b.turno ?? 0)));
    }
    return res;
  }

  /**
   * A dónde fue cada media canal, siempre con lo actual (una canal se puede despachar después de
   * liquidar): desposte (OD a proceso → OP), despacho en frío / caliente / posta a un cliente (DC),
   * o sigue en inventario (bodega / cava). Por evento (animal), una entrada por pieza.
   */
  private async destinosDe(obIds: string[]) {
    const piezas = obIds.length
      ? await this.prisma.canalPieza.findMany({
          where: { evento: { ordenBeneficioId: { in: obIds } } },
          select: {
            eventoId: true,
            pieza: true,
            bodega: true,
            cava: true,
            cliente: true,
            despacho: { select: { dispatchOrder: { select: { odNumber: true, deletedAt: true, cliente: { select: { concepto: true } }, productionOrders: { where: { deletedAt: null }, select: { opNumber: true }, orderBy: { opNumber: 'asc' } } } } } },
            despachoCanal: { select: { canalDispatchOrder: { select: { dcNumber: true, tipo: true, deletedAt: true, cliente: { select: { concepto: true } }, tienda: { select: { nombre: true } } } } } },
          },
        })
      : [];
    const res: Record<string, Destino[]> = {};
    for (const p of piezas) {
      const od = p.despacho?.dispatchOrder;
      const dc = p.despachoCanal?.canalDispatchOrder;
      const d: Destino =
        od && !od.deletedAt
          ? { pieza: p.pieza, tipo: 'desposte', documento: `OD${od.odNumber}`, cliente: od.cliente.concepto, tienda: null, ops: od.productionOrders.map((o) => `OP${o.opNumber}`) }
          : dc && !dc.deletedAt
            ? { pieza: p.pieza, tipo: dc.tipo, documento: `DC${dc.dcNumber}`, cliente: dc.cliente.concepto, tienda: dc.tienda?.nombre ?? null, ops: [] }
            : { pieza: p.pieza, tipo: 'inventario', documento: null, cliente: p.cliente, tienda: null, ops: [], bodega: [p.bodega, p.cava].filter(Boolean).join(' · ') || null };
      (res[p.eventoId] ??= []).push(d);
    }
    for (const k of Object.keys(res)) res[k].sort((a, b) => a.pieza.localeCompare(b.pieza));
    return res;
  }

  /** Cálculo en vivo de una liquidación (lotes + totales). */
  private async calcular(plantId: string, l: Liq, mermaFrioPct: number, precargados?: Map<string, AnimalLiq[]>): Promise<Resumen> {
    const obs = l.lotes.map((x) => x.ordenBeneficio);
    const animales = precargados ?? (await this.animalesDe(plantId, obs, mermaFrioPct));
    const tarifas = tarifasDe(l);
    const lotes = l.lotes
      .map((x): LoteVista => {
        const o = x.ordenBeneficio;
        const base = (BASES as readonly string[]).includes(x.base) ? (x.base as BaseCompra) : 'finca';
        const [flete, comision, otros] = [Number(x.flete), Number(x.comision), Number(x.otros)];
        return {
          id: x.id,
          ordenBeneficioId: o.id,
          reference: o.reference,
          date: iso(o.date),
          cliente: o.cliente,
          guias: o.guias,
          procedencia: unicos(o.animales.map((a) => a.procedencia)).join(' / ') || null,
          base,
          flete,
          comision,
          otros,
          calculo: calcularLote({ base, pesoFincaKg: num(x.pesoFincaKg), precioKg: num(x.precioKg), flete, comision, otros, animales: animales.get(o.id) ?? [] }, tarifas),
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.reference - b.reference);
    return { mermaFrioPct, lotes, totales: calcularTotales(lotes.map((x) => x.calculo), l.aceptaFrioEstimado) };
  }

  private async cargar(ctx: AuthContext, id: string) {
    const l = await this.prisma.liquidacionGanado.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: SELECT_LIQ });
    if (!l) throw new NotFoundException('Liquidación no encontrada.');
    return l;
  }

  private pendiente(l: Liq) {
    if (l.estado !== LiquidacionGanadoEstado.pendiente) throw new ConflictException(`La liquidación ${codigoDe(l)} ya está ${l.estado === 'siesa' ? 'cargada a SIESA' : 'liquidada'}; reábrela para cambiarla.`);
  }

  private bitacora(tx: Prisma.TransactionClient, liquidacionId: string, userId: string, accion: string, detalle: string, motivo?: string | null) {
    return tx.liquidacionGanadoBitacora.create({ data: { liquidacionId, userId, accion, detalle, motivo: motivo ?? null } });
  }

  /** OB que se pueden liquidar: propias, cerradas en Canal Caliente, sin liquidación. */
  private async elegibles(plantId: string, where: Prisma.OrdenBeneficioWhereInput) {
    const cfg = await this.leerConfig(plantId);
    const propios = new Set(cfg.clientesPropios.map(normalizar));
    const obs = await this.prisma.ordenBeneficio.findMany({
      where: { ...where, plantId, deletedAt: null, canalCalienteCerradaAt: { not: null }, liquidacion: { is: null } },
      orderBy: [{ date: 'desc' }, { reference: 'desc' }],
      select: { ...SELECT_OB_LOTE, eventos: { select: { canalPiezas: { select: { pesoKg: true } } } } },
    });
    return { cfg, obs: obs.filter((o) => propios.has(normalizar(o.cliente))) };
  }

  // ───────────────────────── Consultas ─────────────────────────

  /** Bandeja: OB propias cerradas en Canal Caliente que aún no están en una liquidación. */
  async bandeja(ctx: AuthContext, desde?: string, hasta?: string) {
    await this.permiso(ctx);
    const rango = desde || hasta ? { date: { ...(desde ? { gte: new Date(desde) } : {}), ...(hasta ? { lte: new Date(hasta) } : {}) } } : {};
    const { cfg, obs } = await this.elegibles(ctx.plantId, rango);
    return {
      clientesPropios: cfg.clientesPropios,
      ordenes: obs.map((o) => {
        const tipos = new Map<string, number>();
        for (const a of o.animales) {
          const t = a.tipoAnimal?.trim().toUpperCase() || 'SIN TIPO';
          tipos.set(t, (tipos.get(t) ?? 0) + 1);
        }
        const kgPie = o.animales.reduce((s, a) => s + Number(a.pesoTotalKg ?? 0), 0);
        const kgCanal = o.eventos.reduce((s, e) => s + e.canalPiezas.reduce((t, p) => t + Number(p.pesoKg), 0), 0);
        return {
          id: o.id,
          reference: o.reference,
          date: iso(o.date),
          cliente: o.cliente,
          guias: o.guias,
          proveedor: proveedorDe(o.animales),
          procedencia: unicos(o.animales.map((a) => a.procedencia)).join(' / ') || null,
          animales: o.eventos.length,
          tipos: [...tipos].map(([tipo, cantidad]) => ({ tipo, cantidad })).sort((a, b) => b.cantidad - a.cantidad),
          kgPie: r2(kgPie),
          kgCanal: r2(kgCanal),
          rendimiento: kgPie > 0 ? r2((kgCanal / kgPie) * 100) : null,
          cerradaAt: o.canalCalienteCerradaAt?.toISOString() ?? null,
        };
      }),
    };
  }

  async listar(ctx: AuthContext, estado?: string) {
    await this.permiso(ctx);
    const filtro = estado && (Object.values(LiquidacionGanadoEstado) as string[]).includes(estado) ? { estado: estado as LiquidacionGanadoEstado } : {};
    const filas = await this.prisma.liquidacionGanado.findMany({
      where: { plantId: ctx.plantId, deletedAt: null, ...filtro },
      orderBy: { numero: 'desc' },
      take: 300,
      select: {
        id: true,
        numero: true,
        proveedor: true,
        estado: true,
        resumen: true,
        createdAt: true,
        createdById: true,
        liquidadaAt: true,
        siesaDocumento: true,
        siesaError: true,
        siesaAt: true,
        lotes: { select: { ordenBeneficio: { select: { reference: true, date: true, eventos: { select: { id: true } } } } } },
      },
    });
    const { nombre } = await this.nombres(filas.map((f) => f.createdById));
    // Las pendientes no tienen resultado congelado: se muestra el costo con lo digitado hasta ahora.
    const pendientes = filas.filter((f) => f.estado === LiquidacionGanadoEstado.pendiente);
    const enVivo = new Map<string, Resumen>();
    if (pendientes.length) {
      const cfg = await this.leerConfig(ctx.plantId);
      const completas = await this.prisma.liquidacionGanado.findMany({ where: { id: { in: pendientes.map((f) => f.id) } }, select: SELECT_LIQ });
      const animales = await this.animalesDe(ctx.plantId, completas.flatMap((l) => l.lotes.map((x) => x.ordenBeneficio)), cfg.mermaFrioPct);
      for (const l of completas) enVivo.set(l.id, await this.calcular(ctx.plantId, l, cfg.mermaFrioPct, animales));
    }
    const conteo = await this.prisma.liquidacionGanado.groupBy({ by: ['estado'], where: { plantId: ctx.plantId, deletedAt: null }, _count: { _all: true } });
    return {
      conteo: Object.fromEntries(Object.values(LiquidacionGanadoEstado).map((e) => [e, conteo.find((c) => c.estado === e)?._count._all ?? 0])),
      liquidaciones: filas.map((f) => {
        const r = enVivo.get(f.id) ?? (f.resumen as unknown as Resumen | null);
        const obs = f.lotes.map((x) => x.ordenBeneficio).sort((a, b) => a.reference - b.reference);
        const fechas = obs.map((o) => iso(o.date)).sort();
        return {
          id: f.id,
          numero: f.numero,
          codigo: codigoLiquidacion(f.lotes.map((x) => x.ordenBeneficio.reference)),
          proveedor: f.proveedor,
          estado: f.estado,
          ordenes: obs.map((o) => o.reference),
          desde: fechas[0] ?? null,
          hasta: fechas[fechas.length - 1] ?? null,
          animales: obs.reduce((s, o) => s + o.eventos.length, 0),
          costo: r?.totales.costo ?? null,
          costoKgCaliente: r?.totales.costoKgCaliente ?? null,
          creadaAt: f.createdAt.toISOString(),
          creadaPor: nombre.get(f.createdById) ?? '—',
          liquidadaAt: f.liquidadaAt?.toISOString() ?? null,
          siesaDocumento: f.siesaDocumento,
          siesaError: f.siesaError,
          siesaAt: f.siesaAt?.toISOString() ?? null,
        };
      }),
    };
  }

  async detalle(ctx: AuthContext, id: string) {
    await this.permiso(ctx);
    const l = await this.cargar(ctx, id);
    const cfg = await this.leerConfig(ctx.plantId);
    // Liquidada o en SIESA: se muestra el resultado congelado, no el recalculado.
    const resumen = l.estado !== LiquidacionGanadoEstado.pendiente && l.resumen ? (l.resumen as unknown as Resumen) : await this.calcular(ctx.plantId, l, cfg.mermaFrioPct);
    const { nombre, ocultos } = await this.nombres([l.createdById, l.liquidadaById, l.siesaById, ...l.bitacora.map((b) => b.userId)]);
    return {
      id: l.id,
      numero: l.numero,
      codigo: codigoDe(l),
      proveedor: l.proveedor,
      estado: l.estado,
      tarifas: tarifasDe(l),
      aceptaFrioEstimado: l.aceptaFrioEstimado,
      observaciones: l.observaciones,
      creadaAt: l.createdAt.toISOString(),
      creadaPor: nombre.get(l.createdById) ?? '—',
      liquidadaAt: l.liquidadaAt?.toISOString() ?? null,
      liquidadaPor: l.liquidadaById ? (nombre.get(l.liquidadaById) ?? '—') : null,
      siesa: {
        configurado: !!this.siesaToken(),
        documento: l.siesaDocumento,
        error: l.siesaError,
        intentoAt: l.siesaIntentoAt?.toISOString() ?? null,
        at: l.siesaAt?.toISOString() ?? null,
        por: l.siesaById ? (nombre.get(l.siesaById) ?? '—') : null,
      },
      mermaFrioPct: resumen.mermaFrioPct,
      ultimoPrecio: l.estado === LiquidacionGanadoEstado.pendiente ? await this.ultimoPrecio(ctx.plantId, l.proveedor, l.id) : null,
      lotes: resumen.lotes,
      totales: resumen.totales,
      destinos: await this.destinosDe(l.lotes.map((x) => x.ordenBeneficio.id)),
      datosSiesa: { facturaProveedor: l.facturaProveedor, nitProveedor: l.nitProveedor, nitFlete: l.nitFlete, nitComisionista: l.nitComisionista, nitProveedorMaestro: (await this.maestros()).proveedor(l.proveedor)?.nit ?? null },
      bitacora: l.bitacora.filter((b) => !ocultos.has(b.userId)).map((b) => ({ id: b.id, accion: b.accion, detalle: b.detalle, motivo: b.motivo, usuario: nombre.get(b.userId) ?? '—', fecha: b.createdAt.toISOString() })),
    };
  }

  // ───────────────────────── Crear y editar ─────────────────────────

  /** Valida que las OB se puedan liquidar y que todas sean del mismo proveedor (y del de la liquidación, si ya existe). */
  private async validarOrdenes(plantId: string, ordenIds: string[], proveedor?: string) {
    const ids = [...new Set(ordenIds)];
    const { cfg, obs } = await this.elegibles(plantId, { id: { in: ids } });
    if (obs.length !== ids.length) {
      const encontradas = await this.prisma.ordenBeneficio.findMany({ where: { id: { in: ids.filter((x) => !obs.some((o) => o.id === x)) } }, select: { reference: true, liquidacion: { select: { liquidacion: { select: { lotes: { select: { ordenBeneficio: { select: { reference: true } } } } } } } } } });
      const refs = encontradas.map((o) => (o.liquidacion ? `OB${o.reference} (ya está en ${codigoDe(o.liquidacion.liquidacion)})` : `OB${o.reference}`)).join(', ');
      throw new ConflictException(`No se pueden liquidar: ${refs || 'órdenes no encontradas'}. Solo entran órdenes propias, cerradas en Canal Caliente y sin liquidación.`);
    }
    const proveedores = unicos(obs.map((o) => proveedorDe(o.animales)));
    const norm = new Set(proveedores.map(normalizar));
    if (norm.size > 1) throw new BadRequestException(`Las órdenes son de proveedores distintos (${proveedores.join(', ')}). Una liquidación es de un solo proveedor.`);
    if (proveedor && normalizar(proveedor) !== [...norm][0]) throw new BadRequestException(`Esta liquidación es de ${proveedor}; las órdenes elegidas son de ${proveedores[0]}.`);
    return { cfg, obs, proveedor: proveedores[0] };
  }

  /** Último precio por kg pagado al proveedor (en una liquidación ya liquidada): se sugiere en las órdenes nuevas. */
  private async ultimoPrecio(plantId: string, proveedor: string, excluir?: string) {
    const lote = await this.prisma.liquidacionGanadoLote.findFirst({
      where: {
        precioKg: { not: null },
        liquidacion: { plantId, deletedAt: null, proveedor: { equals: proveedor, mode: 'insensitive' }, estado: { in: [LiquidacionGanadoEstado.liquidado, LiquidacionGanadoEstado.siesa] }, ...(excluir ? { id: { not: excluir } } : {}) },
      },
      orderBy: { liquidacion: { liquidadaAt: 'desc' } },
      select: { precioKg: true, base: true, liquidacion: { select: { liquidadaAt: true, lotes: { select: { ordenBeneficio: { select: { reference: true } } } } } } },
    });
    return lote ? { precioKg: Number(lote.precioKg), base: lote.base, codigo: codigoDe(lote.liquidacion), fecha: lote.liquidacion.liquidadaAt?.toISOString() ?? null } : null;
  }

  private yaLiquidada(err: unknown) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return new ConflictException('Otra persona acaba de liquidar alguna de estas órdenes; actualiza la bandeja.');
    return null;
  }

  async crear(ctx: AuthContext, dto: CrearLiquidacionDto) {
    await this.permiso(ctx, 'editar');
    const { obs, proveedor } = await this.validarOrdenes(ctx.plantId, dto.ordenIds);
    const cfg = await this.configProveedor(ctx.plantId, proveedor);
    const sugerido = await this.ultimoPrecio(ctx.plantId, proveedor);
    try {
      const l = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'liquidacion_ganado:' + ctx.plantId}))`;
        const numero = ((await tx.liquidacionGanado.aggregate({ where: { plantId: ctx.plantId }, _max: { numero: true } }))._max.numero ?? 0) + 1;
        const creada = await tx.liquidacionGanado.create({
          data: {
            plantId: ctx.plantId,
            numero,
            proveedor,
            sacrificioAnimal: cfg.sacrificioAnimal,
            retomaAnimal: cfg.retomaAnimal,
            pielKg: cfg.pielKg,
            grasaKgAnimal: cfg.grasaKgAnimal,
            grasaPrecioKg: cfg.grasaPrecioKg,
            viscerasAnimal: cfg.viscerasAnimal,
            observaciones: dto.observaciones?.trim() || null,
            createdById: ctx.userId,
            lotes: { create: obs.map((o) => ({ ordenBeneficioId: o.id, base: cfg.baseDefecto, precioKg: sugerido?.precioKg ?? null })) },
          },
          select: { id: true, numero: true },
        });
        await this.bitacora(tx, creada.id, ctx.userId, 'crear', `Creó la liquidación ${codigoLiquidacion(obs.map((o) => o.reference))} con ${obs.length} orden(es)${sugerido ? `; precio sugerido $${fmtNum(sugerido.precioKg)}/kg (último pagado, ${sugerido.codigo})` : ''}.`);
        return { ...creada, codigo: codigoLiquidacion(obs.map((o) => o.reference)) };
      });
      return l;
    } catch (err) {
      throw this.yaLiquidada(err) ?? err;
    }
  }

  async agregarOrdenes(ctx: AuthContext, id: string, dto: AgregarOrdenesDto) {
    await this.permiso(ctx, 'editar');
    const l = await this.cargar(ctx, id);
    this.pendiente(l);
    const { obs } = await this.validarOrdenes(ctx.plantId, dto.ordenIds, l.proveedor);
    const cfg = await this.configProveedor(ctx.plantId, l.proveedor);
    // Las órdenes que llegan toman el precio que ya se está usando en la liquidación, o el último pagado.
    const precio = l.lotes.map((x) => num(x.precioKg)).find((p) => p != null) ?? (await this.ultimoPrecio(ctx.plantId, l.proveedor, l.id))?.precioKg ?? null;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.liquidacionGanadoLote.createMany({ data: obs.map((o) => ({ liquidacionId: l.id, ordenBeneficioId: o.id, base: cfg.baseDefecto, precioKg: precio })) });
        await this.bitacora(tx, l.id, ctx.userId, 'agregar', `Agregó ${obs.map((o) => `OB${o.reference}`).join(', ')}; queda ${codigoLiquidacion([...l.lotes.map((x) => x.ordenBeneficio.reference), ...obs.map((o) => o.reference)])}.`);
      });
    } catch (err) {
      throw this.yaLiquidada(err) ?? err;
    }
    return this.detalle(ctx, id);
  }

  async quitarOrden(ctx: AuthContext, id: string, loteId: string) {
    await this.permiso(ctx, 'editar');
    const l = await this.cargar(ctx, id);
    this.pendiente(l);
    const lote = l.lotes.find((x) => x.id === loteId);
    if (!lote) throw new NotFoundException('La orden no está en esta liquidación.');
    if (l.lotes.length === 1) throw new BadRequestException('Es la única orden de la liquidación: elimina la liquidación si ya no la necesitas.');
    await this.prisma.$transaction(async (tx) => {
      await tx.liquidacionGanadoLote.delete({ where: { id: loteId } });
      await this.bitacora(tx, l.id, ctx.userId, 'quitar', `Quitó OB${lote.ordenBeneficio.reference} (vuelve a la bandeja); queda ${codigoLiquidacion(l.lotes.filter((x) => x.id !== loteId).map((x) => x.ordenBeneficio.reference))}.`);
    });
    return this.detalle(ctx, id);
  }

  async editar(ctx: AuthContext, id: string, dto: EditarLiquidacionDto) {
    await this.permiso(ctx, 'editar');
    const l = await this.cargar(ctx, id);
    // Los datos para SIESA (factura, NITs) se pueden completar ya liquidada; lo que cambia el costo no.
    const soloDatos = dto.tarifas == null && !dto.lotes?.length && dto.aceptaFrioEstimado === undefined && dto.observaciones === undefined;
    if (l.estado === LiquidacionGanadoEstado.siesa) throw new ConflictException(` ya está cargada a SIESA; no se puede cambiar.`);
    if (!soloDatos) this.pendiente(l);
    const cambios: string[] = [];
    const datos: Partial<Record<(typeof DATOS_SIESA)[number], string | null>> = {};
    for (const k of DATOS_SIESA) {
      const v = dto[k] === undefined ? undefined : dto[k]?.trim() || null;
      if (v !== undefined && v !== l[k]) {
        datos[k] = v;
        cambios.push(NOMBRE_DATO[k]);
      }
    }
    const tarifas: Partial<Record<(typeof TARIFAS)[number], number>> = {};
    for (const k of TARIFAS) {
      const v = dto.tarifas?.[k];
      if (v != null && v !== Number(l[k])) tarifas[k] = v;
    }
    for (const k of Object.keys(tarifas)) cambios.push(`tarifa ${NOMBRE_TARIFA[k] ?? k}`);
    const lotes = (dto.lotes ?? []).map((d) => {
      const x = l.lotes.find((y) => y.id === d.id);
      if (!x) throw new BadRequestException('Una de las órdenes ya no está en la liquidación; actualiza la pantalla.');
      const data: Prisma.LiquidacionGanadoLoteUpdateInput = {};
      if (d.base !== undefined && d.base !== x.base) data.base = d.base;
      if (d.pesoFincaKg !== undefined && d.pesoFincaKg !== num(x.pesoFincaKg)) data.pesoFincaKg = d.pesoFincaKg || null;
      if (d.precioKg !== undefined && d.precioKg !== num(x.precioKg)) data.precioKg = d.precioKg || null;
      for (const k of ['flete', 'comision', 'otros'] as const) if (d[k] !== undefined && d[k] !== Number(x[k])) data[k] = d[k] ?? 0;
      for (const k of Object.keys(data)) cambios.push(`${CAMPO_LOTE[k] ?? k} OB${x.ordenBeneficio.reference}`);
      return { id: x.id, data };
    });
    const frio = dto.aceptaFrioEstimado !== undefined && dto.aceptaFrioEstimado !== l.aceptaFrioEstimado;
    if (frio) cambios.push(dto.aceptaFrioEstimado ? 'usar frío estimado: sí' : 'usar frío estimado: no');
    const obs = dto.observaciones !== undefined && (dto.observaciones?.trim() || null) !== l.observaciones;
    if (obs) cambios.push('observaciones');
    if (cambios.length) {
      await this.prisma.$transaction(async (tx) => {
        await tx.liquidacionGanado.update({ where: { id }, data: { ...tarifas, ...datos, ...(frio ? { aceptaFrioEstimado: dto.aceptaFrioEstimado } : {}), ...(obs ? { observaciones: dto.observaciones?.trim() || null } : {}) } });
        for (const x of lotes) if (Object.keys(x.data).length) await tx.liquidacionGanadoLote.update({ where: { id: x.id }, data: x.data });
        // Autoguardado: si la última línea es una edición del mismo usuario hace poco, se completa esa.
        const previa = await tx.liquidacionGanadoBitacora.findFirst({ where: { liquidacionId: id }, orderBy: { createdAt: 'desc' } });
        if (previa?.accion === 'editar' && previa.userId === ctx.userId && Date.now() - previa.createdAt.getTime() < VENTANA_EDICION_MS) {
          const nuevos = new Set(cambios.map((c) => c.split(':')[0]));
          const antes = previa.detalle.replace(/^Cambió /, '').replace(/\.$/, '').split(', ').filter((c) => !nuevos.has(c.split(':')[0]));
          await tx.liquidacionGanadoBitacora.update({ where: { id: previa.id }, data: { detalle: `Cambió ${[...new Set([...antes, ...cambios])].join(', ')}.`, createdAt: new Date() } });
        } else await this.bitacora(tx, id, ctx.userId, 'editar', `Cambió ${cambios.join(', ')}.`);
      });
    }
    return this.detalle(ctx, id);
  }

  /** Maestros de proveedores (NIT) y procedencias (código RSPP), buscados por nombre sin tildes ni mayúsculas. */
  private async maestros() {
    const [provs, procs] = await Promise.all([this.prisma.proveedor.findMany({ select: { nit: true, concepto: true } }), this.prisma.procedencia.findMany({ select: { rspp: true, concepto: true } })]);
    const p = new Map(provs.map((x) => [normalizar(x.concepto), x]));
    const f = new Map(procs.map((x) => [normalizar(x.concepto), x]));
    return { proveedor: (nombre: string) => p.get(normalizar(nombre)), procedencia: (nombre: string) => f.get(normalizar(nombre)) };
  }

  /** Filas de la hoja CANAL (Excel de costos que lee el software que sube a SIESA). Solo liquidadas. */
  async hojaCanal(ctx: AuthContext, id: string) {
    await this.permiso(ctx);
    const l = await this.cargar(ctx, id);
    if (l.estado === LiquidacionGanadoEstado.pendiente || !l.resumen) throw new ConflictException('Primero liquida la orden; el Excel CANAL se descarga de liquidaciones liquidadas.');
    const codigo = codigoDe(l);
    const tarifas = tarifasDe(l);
    return {
      archivo: `CANAL ${codigo}.xlsx`,
      parametros: { AQ6: tarifas.sacrificioAnimal, AW6: tarifas.retomaAnimal, AY6: tarifas.pielKg, BA6: tarifas.grasaPrecioKg },
      filas: await this.filasCanal(l),
    };
  }

  /** Una fila por animal con los valores de la hoja CANAL, a partir del resumen congelado al liquidar. */
  private async filasCanal(l: Liq) {
    const r = l.resumen as unknown as Resumen;
    const [m, destinos] = await Promise.all([this.maestros(), this.destinosDe(l.lotes.map((x) => x.ordenBeneficio.id))]);
    const prov = m.proveedor(l.proveedor);
    const animal: Record<string, { finca: string | null; tipo: string }> = {};
    for (const x of l.lotes) {
      const pie = new Map(x.ordenBeneficio.animales.filter((a) => a.ordenSequence != null).map((a) => [a.ordenSequence as number, a]));
      for (const e of x.ordenBeneficio.eventos) {
        const p = pie.get(e.sequence);
        const finca = p?.procedencia?.trim() || null;
        const maestra = finca ? m.procedencia(finca) : undefined;
        animal[e.id] = { finca: finca && maestra?.rspp ? `${maestra.rspp} - ${maestra.concepto}` : finca, tipo: (e.canalAnimalTipo ?? p?.tipoAnimal ?? 'SIN TIPO').toUpperCase() };
      }
    }
    return filasHojaCanal({
      lote: codigoDe(l).replace(/^LI-/, ''),
      proveedor: prov?.nit ? `${prov.nit} - ${prov.concepto}` : l.proveedor,
      nitProveedor: l.nitProveedor ?? prov?.nit ?? null,
      facturaProveedor: l.facturaProveedor,
      nitFlete: l.nitFlete,
      nitComisionista: l.nitComisionista,
      tarifas: tarifasDe(l),
      lotes: r.lotes,
      animal,
      destinos,
    });
  }

  // ───────────────────────── Estados ─────────────────────────

  async liquidar(ctx: AuthContext, id: string) {
    await this.permiso(ctx, 'cerrar');
    const l = await this.cargar(ctx, id);
    this.pendiente(l);
    const cfg = await this.leerConfig(ctx.plantId);
    const resumen = await this.calcular(ctx.plantId, l, cfg.mermaFrioPct);
    if (!resumen.totales.listo) {
      const faltan = [...resumen.totales.errores, ...resumen.lotes.flatMap((x) => x.calculo.errores.map((e) => `OB${x.reference}: ${e}`))];
      throw new BadRequestException({ statusCode: 400, message: `Falta información para liquidar: ${faltan.join(' ')}`, faltan });
    }
    const costo = resumen.totales.costo ?? 0;
    await this.prisma.$transaction(async (tx) => {
      const upd = await tx.liquidacionGanado.updateMany({ where: { id, estado: LiquidacionGanadoEstado.pendiente }, data: { estado: LiquidacionGanadoEstado.liquidado, resumen: resumen as unknown as Prisma.InputJsonValue, liquidadaAt: new Date(), liquidadaById: ctx.userId } });
      if (!upd.count) throw new ConflictException('Otra persona cambió la liquidación al mismo tiempo; actualiza la pantalla.');
      await this.bitacora(tx, id, ctx.userId, 'liquidar', `Liquidó ${resumen.totales.n} animales de ${resumen.lotes.length} orden(es) por $${fmtNum(Math.round(costo))}.`);
    });
    return this.detalle(ctx, id);
  }

  async reabrir(ctx: AuthContext, id: string, dto: MotivoDto) {
    await this.permiso(ctx, 'reabrir');
    const l = await this.cargar(ctx, id);
    if (l.estado === LiquidacionGanadoEstado.siesa) throw new ConflictException(`${codigoDe(l)} ya está cargada a SIESA; no se puede reabrir.`);
    if (l.estado !== LiquidacionGanadoEstado.liquidado) throw new ConflictException(`${codigoDe(l)} ya está pendiente.`);
    await this.prisma.$transaction(async (tx) => {
      await tx.liquidacionGanado.update({ where: { id }, data: { estado: LiquidacionGanadoEstado.pendiente, resumen: Prisma.DbNull, liquidadaAt: null, liquidadaById: null, siesaError: null } });
      await this.bitacora(tx, id, ctx.userId, 'reabrir', 'Reabrió la liquidación (vuelve a pendiente).', dto.motivo);
    });
    return this.detalle(ctx, id);
  }

  /** Líneas para SIESA: las de la hoja CANAL con el lote = gancho del animal (OB-turno del día, p. ej. 41-91). */
  private async canalesParaSiesa(l: Liq) {
    const r = l.resumen as unknown as Resumen;
    // Se cruza por OB y código del animal (columnas C y G de la hoja CANAL).
    const gancho = new Map<string, string>();
    for (const x of r.lotes) for (const a of x.calculo.animales) if (a.codigo && a.turno != null) gancho.set(`${x.reference}|${Number(a.codigo)}`, `${x.reference}-${a.turno}`);
    return canalesSiesa(await this.filasCanal(l), (f) => gancho.get(`${f.C}|${f.G}`) ?? null);
  }

  /** Lo que se le envía a SIESA de una liquidación: una línea por canal y el destino propuesto. */
  async previaSiesa(ctx: AuthContext, id: string) {
    await this.permiso(ctx);
    const l = await this.cargar(ctx, id);
    if (l.estado === LiquidacionGanadoEstado.pendiente || !l.resumen) throw new ConflictException('Primero liquida la orden.');
    const canales = await this.canalesParaSiesa(l);
    return {
      configurado: !!this.siesaToken(),
      destino: { ...SIESA_DESTINO_DEFECTO, fecha: iso(l.liquidadaAt ?? new Date()) },
      canales,
      totales: { canales: canales.length, pesoKg: r2(canales.reduce((s, c) => s + c.pesoKg, 0)), costoTotal: r2(canales.reduce((s, c) => s + c.costoTotal, 0)) },
      sinReferencia: canales.filter((c) => !c.referencia).map((c) => `${c.lote} (${c.tipo || 'sin tipo'})`),
    };
  }

  /**
   * Cargar a SIESA. Con `documento` se registra una carga hecha a mano en SIESA. Sin él se envía al
   * inventario de SIESA (SIESA_INVENTARIO_URL / SIESA_INVENTARIO_TOKEN): primero los lotes (uno por
   * canal) y después las canales con su peso en frío y costo total. Con `soloValidar` SIESA solo
   * revisa los datos y la liquidación no cambia.
   */
  async siesa(ctx: AuthContext, id: string, dto: SiesaDto) {
    await this.permiso(ctx, 'siesa');
    const l = await this.cargar(ctx, id);
    if (l.estado === LiquidacionGanadoEstado.siesa) throw new ConflictException(`${codigoDe(l)} ya está cargada a SIESA (documento ${l.siesaDocumento ?? '—'}).`);
    if (l.estado !== LiquidacionGanadoEstado.liquidado || !l.resumen) throw new ConflictException('Primero liquida la orden; solo se cargan a SIESA liquidaciones liquidadas.');
    const marcar = async (documento: string, detalle: string) => {
      await this.prisma.$transaction(async (tx) => {
        const upd = await tx.liquidacionGanado.updateMany({ where: { id, estado: LiquidacionGanadoEstado.liquidado }, data: { estado: LiquidacionGanadoEstado.siesa, siesaDocumento: documento, siesaError: null, siesaIntentoAt: new Date(), siesaAt: new Date(), siesaById: ctx.userId } });
        if (!upd.count) throw new ConflictException('Otra persona cambió la liquidación al mismo tiempo; actualiza la pantalla.');
        await this.bitacora(tx, id, ctx.userId, 'siesa', detalle);
      });
      return this.detalle(ctx, id);
    };
    if (dto.documento) return marcar(dto.documento.trim(), `Registró la carga manual a SIESA con el documento ${dto.documento.trim()}.`);

    const token = this.siesaToken();
    if (!token) throw new ServiceUnavailableException('La conexión con SIESA aún no está configurada. Puedes registrar a mano el número de documento de SIESA.');
    const url = this.config.get<string>('SIESA_INVENTARIO_URL')?.trim() || SIESA_URL_DEFECTO;
    const destino = {
      empresa: dto.empresa ?? SIESA_DESTINO_DEFECTO.empresa,
      co: dto.co?.trim() || SIESA_DESTINO_DEFECTO.co,
      bodega: dto.bodega?.trim() || SIESA_DESTINO_DEFECTO.bodega,
      fecha: dto.fecha ?? iso(l.liquidadaAt ?? new Date()),
    };
    const canales = await this.canalesParaSiesa(l);
    if (!canales.length) throw new BadRequestException('La liquidación no tiene canales para cargar.');
    const sinRef = canales.filter((c) => !c.referencia);
    if (sinRef.length) throw new BadRequestException(`No hay referencia de SIESA para ${sinRef.map((c) => `${c.lote} (${c.tipo || 'sin tipo'})`).join(', ')}. Referencias: novilla, novillo, toro y vaca.`);
    const soloValidar = !!dto.soloValidar;
    const cuerpos = cuerposSiesa(canales, destino, soloValidar);
    const codigo = codigoDe(l);
    const clave = `${soloValidar ? 'validar' : 'sigpro'}-${codigo}`;
    const destinoTexto = `empresa ${destino.empresa} · CO ${destino.co} · bodega ${destino.bodega} · fecha ${destino.fecha}`;

    const fallo = async (paso: string, mensaje: string) => {
      if (!soloValidar) {
        await this.prisma.$transaction(async (tx) => {
          await tx.liquidacionGanado.update({ where: { id }, data: { siesaError: `${paso}: ${mensaje}`.slice(0, 500), siesaIntentoAt: new Date() } });
          await this.bitacora(tx, id, ctx.userId, 'siesa_error', `SIESA rechazó ${paso.toLowerCase()} (${destinoTexto}): ${mensaje.slice(0, 300)}`);
        });
      }
      return new BadGatewayException(`SIESA rechazó ${paso.toLowerCase()}: ${mensaje}`);
    };
    const enviar = async (paso: string, servicio: 'cargue-lotes' | 'canal-vacuno', cuerpo: object) => {
      let r: RespuestaSiesa;
      try {
        r = await enviarSiesa(url, token, servicio, `${clave}-${servicio}`, cuerpo);
      } catch (err) {
        throw await fallo(paso, err instanceof Error ? err.message : 'sin respuesta');
      }
      if (!r.ok) throw await fallo(paso, r.mensaje);
      return r;
    };
    const lotes = await enviar('Los lotes', 'cargue-lotes', cuerpos.lotes);
    const movimientos = await enviar('Las canales', 'canal-vacuno', cuerpos.canales);
    if (soloValidar) return { validado: true, canales: canales.length, lotes: lotes.mensaje, movimientos: movimientos.mensaje };

    const doc = movimientos.cuerpo.documento ?? movimientos.cuerpo.consecutivo ?? movimientos.cuerpo.numero ?? lotes.cuerpo.documento;
    const documento = doc != null && String(doc).trim() ? String(doc).trim() : `${codigo} · ${canales.length} canales`;
    return marcar(documento, `Cargó a SIESA ${canales.length} lotes y canales (${destinoTexto}): ${movimientos.mensaje}`.slice(0, 1000));
  }
  async eliminar(ctx: AuthContext, id: string, dto: MotivoDto) {
    await this.permiso(ctx, 'eliminar');
    const l = await this.cargar(ctx, id);
    this.pendiente(l);
    const refs = l.lotes.map((x) => `OB${x.ordenBeneficio.reference}`).join(', ');
    await this.prisma.$transaction(async (tx) => {
      // Las OB vuelven a la bandeja; la liquidación queda borrada con su bitácora.
      await tx.liquidacionGanadoLote.deleteMany({ where: { liquidacionId: id } });
      await tx.liquidacionGanado.update({ where: { id }, data: { deletedAt: new Date(), deletedById: ctx.userId, motivoEliminacion: dto.motivo } });
      await this.bitacora(tx, id, ctx.userId, 'eliminar', `Eliminó la liquidación; ${refs || 'sus órdenes'} vuelven a la bandeja.`, dto.motivo);
    });
    return { ok: true };
  }

  // ───────────────────────── Configuración ─────────────────────────

  async verConfig(ctx: AuthContext) {
    await this.permiso(ctx);
    return { ...(await this.leerConfig(ctx.plantId)), siesaConfigurado: !!this.siesaToken() };
  }

  async guardarConfig(ctx: AuthContext, dto: ConfigDto) {
    await this.permiso(ctx, 'editar');
    const clientes = dto.clientesPropios ? unicos(dto.clientesPropios.map((c) => c.toUpperCase())) : undefined;
    if (clientes && !clientes.length) throw new BadRequestException('Deja al menos un cliente propio.');
    const data = {
      ...(clientes ? { clientesPropios: clientes } : {}),
      ...(dto.baseDefecto ? { baseDefecto: dto.baseDefecto } : {}),
      ...Object.fromEntries(TARIFAS.filter((k) => dto[k] != null).map((k) => [k, dto[k]])),
      ...(dto.mermaFrioPct != null ? { mermaFrioPct: dto.mermaFrioPct } : {}),
      updatedById: ctx.userId,
    };
    await this.prisma.liquidacionGanadoConfig.upsert({ where: { plantId: ctx.plantId }, create: { plantId: ctx.plantId, ...data }, update: data });
    return this.verConfig(ctx);
  }

  // ─────────────── Configuración por proveedor (sobre el estándar) ───────────────

  /** Lo que un proveedor tiene distinto del estándar (null = usa el estándar). */
  private propiosDe(p: Prisma.LiquidacionGanadoProveedorGetPayload<object> | null) {
    return {
      baseDefecto: p?.baseDefecto && (BASES as readonly string[]).includes(p.baseDefecto) ? (p.baseDefecto as BaseCompra) : null,
      ...(Object.fromEntries(TARIFAS.map((k) => [k, num(p?.[k])])) as Record<(typeof TARIFAS)[number], number | null>),
    };
  }

  /** Configuración con la que se liquida a un proveedor: el estándar con lo que se le cambió a él. */
  private async configProveedor(plantId: string, proveedor: string) {
    const [cfg, fila] = await Promise.all([this.leerConfig(plantId), this.prisma.liquidacionGanadoProveedor.findUnique({ where: { plantId_clave: { plantId, clave: normalizar(proveedor) } } })]);
    const propios = this.propiosDe(fila);
    return {
      ...cfg,
      baseDefecto: propios.baseDefecto ?? cfg.baseDefecto,
      ...(Object.fromEntries(TARIFAS.map((k) => [k, propios[k] ?? cfg[k]])) as Record<(typeof TARIFAS)[number], number>),
    };
  }

  /** Proveedores con configuración propia (para marcar sus tarjetas). */
  async configProveedores(ctx: AuthContext) {
    await this.permiso(ctx);
    const filas = await this.prisma.liquidacionGanadoProveedor.findMany({ where: { plantId: ctx.plantId }, orderBy: { nombre: 'asc' } });
    return filas.map((f) => ({ clave: f.clave, nombre: f.nombre, ...this.propiosDe(f), actualizadaAt: f.updatedAt.toISOString() }));
  }

  async verConfigProveedor(ctx: AuthContext, proveedor: string) {
    await this.permiso(ctx);
    if (!proveedor?.trim()) throw new BadRequestException('Indica el proveedor.');
    const [estandar, fila] = await Promise.all([this.leerConfig(ctx.plantId), this.prisma.liquidacionGanadoProveedor.findUnique({ where: { plantId_clave: { plantId: ctx.plantId, clave: normalizar(proveedor) } } })]);
    const efectivo = await this.configProveedor(ctx.plantId, proveedor);
    return {
      proveedor: fila?.nombre ?? proveedor.trim(),
      estandar: { baseDefecto: estandar.baseDefecto, ...tarifasEstandar(estandar) },
      propios: this.propiosDe(fila),
      efectivo: { baseDefecto: efectivo.baseDefecto, ...tarifasEstandar(efectivo) },
      actualizadaAt: fila?.updatedAt.toISOString() ?? null,
    };
  }

  /** Guarda lo propio del proveedor; lo que llegue en null vuelve al estándar. Sin nada propio, se borra. */
  async guardarConfigProveedor(ctx: AuthContext, dto: ConfigProveedorDto) {
    await this.permiso(ctx, 'editar');
    const clave = normalizar(dto.proveedor);
    if (!clave) throw new BadRequestException('Indica el proveedor.');
    const data = {
      nombre: dto.proveedor.trim().replace(/\s+/g, ' '),
      baseDefecto: dto.baseDefecto ?? null,
      ...Object.fromEntries(TARIFAS.map((k) => [k, dto[k] ?? null])),
      updatedById: ctx.userId,
    };
    const vacio = data.baseDefecto == null && TARIFAS.every((k) => dto[k] == null);
    if (vacio) await this.prisma.liquidacionGanadoProveedor.deleteMany({ where: { plantId: ctx.plantId, clave } });
    else await this.prisma.liquidacionGanadoProveedor.upsert({ where: { plantId_clave: { plantId: ctx.plantId, clave } }, create: { plantId: ctx.plantId, clave, ...data }, update: data });
    return this.verConfigProveedor(ctx, dto.proveedor);
  }
}

const tarifasEstandar = (c: Record<(typeof TARIFAS)[number], number>) => Object.fromEntries(TARIFAS.map((k) => [k, c[k]])) as Record<(typeof TARIFAS)[number], number>;
