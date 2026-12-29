import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CanalPiezaTipo } from '@/features/informes/api';

/* 08A Despacho → 01.7 Informes → Informe canales (canal caliente y canal fría en el mismo módulo):
 * órdenes de despacho de canales (DC) y su detalle pieza por pieza, de donde salen los reportes de
 * traslado y de despacho. */

export type TipoCanalDC = 'caliente' | 'frio';

/** Módulo (y clave de permiso) del informe de canales; cada tipo va en `${MODULO_INFORME_CANALES}/<tipo>`. */
export const MODULO_INFORME_CANALES = '/despacho/informe-canales';

export const TIPOS_DC: Record<TipoCanalDC, { ruta: string; titulo: string; nombre: string }> = {
  caliente: { ruta: `${MODULO_INFORME_CANALES}/caliente`, titulo: 'Informe canal caliente', nombre: 'Canal caliente' },
  frio: { ruta: `${MODULO_INFORME_CANALES}/frio`, titulo: 'Informe canal fría', nombre: 'Canal fría' },
};

export interface FilaDC {
  id: string;
  /** dc = orden de despacho de canales; od = traslado de canales a proceso (solo en canal fría). */
  clase: 'dc' | 'od';
  dc: number;
  /** DC36 / OD7 */
  orden: string;
  fecha: string;
  cliente: string;
  clienteNit: string | null;
  destino: string | null;
  estado: 'activo' | 'inactivo' | 'facturado';
  cerradaAt: string | null;
  guia: string | null;
  guiaId: string | null;
  /** OP a las que surte la OD (solo clase od). */
  ops: { id: string; op: number }[];
  piezas: number;
  /** Canales recibidas de terceros incluidas en `piezas`. */
  recibidas: number;
  operarios: number;
  /** Estado real deducido de cabecera + piezas (2.0). */
  estadoReal: EstadoRealDC;
  avisos: AvisoDC[];
  calienteKg: number;
  frioKg: number | null;
  mermaKg: number | null;
  mermaPct: number | null;
  /** Merma esperada según la curva histórica por días en frío. */
  mermaEsperada: number | null;
  diasFrioProm: number | null;
  diasFrioMax: number;
  sinPesoFrio: number;
  tiempos: TiemposDC;
}

export type EstadoRealDC = 'abierta_vacia' | 'en_pistoleo' | 'abierta' | 'cerrada_sin_guia' | 'cerrada' | 'inactiva';
export interface AvisoDC {
  texto: string;
  grave: boolean;
}
export interface TiemposDC {
  primera: string | null;
  ultima: string | null;
  minutos: number | null;
  piezasHora: number | null;
}
/** Tramo de la curva de merma esperada por días en frío (histórico de la planta). */
export interface TramoCurvaDC {
  clave: string;
  etiqueta: string;
  min: number;
  max: number;
  esperada: number;
  piezas: number;
}
export interface ResumenListaDC {
  ordenes: number;
  dc: number;
  od: number;
  piezas: number;
  calienteKg: number;
  frioKg: number;
  mermaPct: number | null;
  diasFrioProm: number | null;
  abiertas: number;
  avisos: number;
  graves: number;
}
/** Canales que siguen en cava (sin despachar) por cliente y cava, solo canal fría. */
export interface EnCavaDC {
  cliente: string;
  cava: string;
  piezas: number;
  kg: number;
  completas: number;
  sacrificioMin: string | null;
  sacrificioMax: string | null;
  diasMax: number;
  mas4Dias: number;
}

export interface ListaDC {
  tipo: TipoCanalDC;
  desde: string;
  hasta: string;
  cliente: string | null;
  clientes: string[];
  filas: FilaDC[];
  resumen: ResumenListaDC;
  curva: TramoCurvaDC[];
  /** Puntos porcentuales de diferencia frente a la esperada que se consideran normales. */
  tolerancia: number;
  enCava: EnCavaDC[];
}

export interface PiezaDC {
  no: number;
  id: string;
  /** OB para piezas propias; lote externo (FrigoAPP) para canales recibidas. */
  lote: number | string;
  fechaSacrificio: string;
  codigoAnimal: string | null;
  turno: number | null;
  sexo: string | null;
  tipoAnimal: string | null;
  genero: string | null;
  precinto: string | null;
  pieza: CanalPiezaTipo;
  productoCodigo: string;
  producto: string;
  calienteKg: number;
  frioKg: number | null;
  mermaKg: number | null;
  mermaPct: number | null;
  mermaEsperada: number | null;
  diasFrio: number;
  avisos: AvisoDC[];
  cava: string;
  operario: string;
  operarioId: string | null;
  canalPiezaId: string | null;
  at: string;
  /** Canal recibida de otra planta (cargue de existencias / FrigoAPP), no sacrificada aquí. */
  recibida?: boolean;
}

/** Agrupación de piezas del detalle (por lote OB, por cava o por tipo de pieza). */
export interface GrupoDC {
  clave: string;
  etiqueta: string;
  piezas: number;
  animales: number;
  calienteKg: number;
  frioKg: number | null;
  mermaPct: number | null;
  diasFrio: number;
  /** Solo en porLote: enlace a la OB y su origen. */
  obId?: string | null;
  fecha?: string | null;
  proveedorCliente?: string | null;
}
export interface PersonalDC {
  id: string;
  nombre: string;
  piezas: number;
  kg: number;
  primera: string;
  ultima: string;
}
export interface BitacoraDC {
  fecha: string;
  usuario: string;
  accion: 'creada' | 'pistoleo' | 'correccion' | 'cerrada' | 'guia' | string;
  detalle: string;
}

export interface DetalleDC {
  id: string;
  dc: number;
  /** Cuando la misma forma se usa para la OD (traslado de canales a sala) de una OP. */
  orden?: string;
  op?: number;
  ordenes?: { id: string; op: number }[];
  tipo: TipoCanalDC;
  fechaRegistro: string;
  fecha: string;
  estado: 'activo' | 'inactivo' | 'facturado';
  cerrada: boolean;
  cerradaAt: string | null;
  creadaPor: string;
  creadaAt: string;
  cliente: { nombre: string; nit: string | null };
  destino: { nombre: string; nit: string | null; direccion: string | null; ciudad: string | null; telefono: string | null; puntoEnvio: boolean };
  guia: { id: string; numero: number; codigo: string; fecha: string | null; placa: string | null; tipoVehiculo: string | null; conductor: string | null; cedula: string | null } | null;
  /** Remisiones (picking) hechas sobre esta DC. */
  remisiones: { id: string; numero: number | null; tienda: string | null; estado: string }[];
  lotes: number[];
  /** Lotes de las canales recibidas de otra planta (sin OB propia). */
  lotesExternos?: string[];
  fechasSacrificio: string[];
  piezas: PiezaDC[];
  totales: { piezas: number; animales: number; calienteKg: number; frioKg: number | null; promedioKg: number | null; mermaKg: number | null; mermaPct: number | null; mermaEsperada: number | null; diasFrioProm: number | null; sinPesoFrio: number };
  /* 2.0 */
  estadoReal: EstadoRealDC;
  avisos: AvisoDC[];
  tiempos: TiemposDC;
  mermaEsperada: number | null;
  diasFrioProm: number | null;
  curva: TramoCurvaDC[];
  tolerancia: number;
  porLote: GrupoDC[];
  porCava: GrupoDC[];
  porPieza: GrupoDC[];
  personal: PersonalDC[];
  bitacora: BitacoraDC[];
}

export interface FiltroDC {
  desde: string;
  hasta: string;
  cliente: string;
}

export function useListaDC(tipo: TipoCanalDC, f: FiltroDC) {
  return useQuery({
    queryKey: ['despacho', 'informes', 'canales', tipo, f],
    queryFn: async () => (await api.get<ListaDC>('/despacho/informes/canales', { params: { tipo, desde: f.desde, hasta: f.hasta, cliente: f.cliente || undefined } })).data,
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(f.desde) && /^\d{4}-\d{2}-\d{2}$/.test(f.hasta) && f.desde <= f.hasta,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/** La OD de una OP con la forma de una DC de canal fría (Informe desposte → orden de traslado). */
export function useTrasladoOD(opId: string | undefined) {
  return useQuery({
    queryKey: ['despacho', 'informes', 'canales', 'traslado-op', opId],
    queryFn: async () => (await api.get<DetalleDC>(`/despacho/informes/canales/traslado-op/${opId}`)).data,
    enabled: !!opId,
  });
}

export function useDetalleDC(id: string | undefined) {
  return useQuery({
    queryKey: ['despacho', 'informes', 'canales', 'detalle', id],
    queryFn: async () => (await api.get<DetalleDC>(`/despacho/informes/canales/${id}`)).data,
    enabled: !!id,
  });
}

/* ── Productos: DC de posta ── */

export interface FilaDCPosta {
  id: string;
  /** DC de posta u OT (traslado de materia prima a proceso / acondicionamiento). */
  tipo: 'DC' | 'OT';
  /** 'DC12' u 'OT5'. */
  orden: string;
  dc: number | null;
  ot: number | null;
  fecha: string;
  cliente: string;
  clienteNit: string | null;
  destino: string | null;
  referencias: string[];
  tiendas: string[];
  /** OP / OC / RC de donde salieron los empaques. */
  origenes: string[];
  ocs: { id: string; numero: number }[];
  estado: 'activo' | 'inactivo' | 'facturado';
  cerradaAt: string | null;
  creadaAt: string;
  guia: string | null;
  guiaId: string | null;
  empaques: number;
  unds: number;
  kg: number;
  productos: number;
  operarios: number;
  arrumes: number;
  arrumesFuera: number;
  arrumesDifKg: number;
  /* 2.0 */
  estadoReal: EstadoRealDC;
  avisos: AvisoDC[];
  tiempos: TiemposPosta;
  vencimiento: VencimientoPosta;
}

export interface TiemposPosta extends TiemposDC {
  /** Minutos entre registrar la orden y el primer empaque. */
  esperaMin: number | null;
  empaquesHora: number | null;
}
export interface VencimientoPosta {
  vencidos: number;
  justos: number;
  sinFecha: number;
  /** Días de vida del empaque más justo al despachar (negativo = vencido). */
  vidaMin: number | null;
  diasDesdeEmpaqueProm: number | null;
}
export interface ResumenListaPosta {
  ordenes: number;
  dc: number;
  ot: number;
  empaques: number;
  unds: number;
  kg: number;
  abiertas: number;
  sinGuia: number;
  avisos: number;
  graves: number;
  vencidos: number;
  justos: number;
  arrumes: number;
  arrumesFuera: number;
}

export interface ListaDCPosta {
  desde: string;
  hasta: string;
  cliente: string | null;
  clientes: string[];
  filas: FilaDCPosta[];
  resumen: ResumenListaPosta;
  /** Días de vida al despachar que se consideran "justos". */
  diasJustos: number;
}

export interface ItemDCPosta {
  no: number;
  id: string;
  codigo: string;
  tipo: 'pieza' | 'canastilla' | 'acondicionamiento' | 'posta';
  productoCodigo: string;
  producto: string;
  unds: number;
  brutoKg: number;
  taraKg: number;
  kg: number;
  etiquetaKg: number;
  lote: string | null;
  /** Orden de la que salió el empaque: OP (desposte), OC (acondicionamiento) o RC (recibo de posta). */
  origen: { clase: 'OP' | 'OC' | 'RC'; numero: number; id: string; clienteId: string | null } | null;
  fechaEmpaque: string | null;
  fechaVencimiento: string | null;
  /** Días de vida que le quedaban al despachar (negativo = vencido). */
  diasVida: number | null;
  diasDesdeEmpaque: number | null;
  estacion: string | null;
  arrume: number | null;
  arrumeId: string | null;
  ref: string | null;
  tienda: string | null;
  operario: string;
  operarioId: string;
  at: string;
  avisos: AvisoDC[];
}

/** Control de un arrume (estiba): báscula frente a la suma de netos + taras + tara de la estiba. */
export interface ArrumeDC {
  id: string;
  numero: number | null;
  empaques: number;
  unds: number;
  netoKg: number;
  tarasKg: number;
  taraEstibaKg: number;
  taraCanastillaKg: number;
  esperadoKg: number;
  brutoKg: number | null;
  difKg: number | null;
  difPct: number | null;
  fuera: boolean;
  grave: boolean;
  terminadoAt: string | null;
  creadoAt: string;
}
export interface GrupoPosta {
  clave: string;
  etiqueta: string;
  empaques: number;
  unds: number;
  kg: number;
  productos: number;
  vencidos: number;
  justos: number;
  vidaMin: number | null;
  origenId?: string | null;
  clase?: 'OP' | 'OC' | 'RC' | null;
}
export interface PersonalPosta {
  id: string;
  nombre: string;
  empaques: number;
  unds: number;
  kg: number;
  primera: string;
  ultima: string;
}

export interface ProductoDCPosta {
  no: number;
  productoCodigo: string;
  producto: string;
  empaques: number;
  unds: number;
  promedioKg: number | null;
  kg: number;
  porRef: { ref: string; empaques: number; unds: number; kg: number }[];
}

export interface DetalleDCPosta {
  id: string;
  tipo: 'DC' | 'OT';
  /** 'DC12' u 'OT5'. */
  orden: string;
  dc: number | null;
  ot: number | null;
  /** OC de acondicionamiento abiertas con esta OT (solo OT). */
  ocs: { id: string; numero: number }[];
  fechaRegistro: string;
  fecha: string;
  estado: 'activo' | 'inactivo' | 'facturado';
  cerrada: boolean;
  cerradaAt: string | null;
  creadaPor: string;
  creadaAt: string;
  /** Solo OT: porcionado / inyectado. */
  proceso?: string;
  cliente: { nombre: string; nit: string | null };
  destino: DetalleDC['destino'];
  guia: DetalleDC['guia'];
  remisiones: DetalleDC['remisiones'];
  referencias: string[];
  tiendas: string[];
  items: ItemDCPosta[];
  productos: ProductoDCPosta[];
  totales: { empaques: number; unds: number; kg: number; etiquetaKg: number; productos: number };
  /* 2.0 */
  arrumes: ArrumeDC[];
  estadoReal: EstadoRealDC;
  avisos: AvisoDC[];
  tiempos: TiemposPosta;
  vencimiento: VencimientoPosta;
  diasJustos: number;
  porTienda: GrupoPosta[];
  porOrigen: GrupoPosta[];
  porEstacion: GrupoPosta[];
  personal: PersonalPosta[];
  bitacora: BitacoraDC[];
}

export function useListaDCPosta(f: FiltroDC) {
  return useQuery({
    queryKey: ['despacho', 'informes', 'productos', f],
    queryFn: async () => (await api.get<ListaDCPosta>('/despacho/informes/productos', { params: { desde: f.desde, hasta: f.hasta, cliente: f.cliente || undefined } })).data,
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(f.desde) && /^\d{4}-\d{2}-\d{2}$/.test(f.hasta) && f.desde <= f.hasta,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

export function useDetalleDCPosta(id: string | undefined) {
  return useQuery({
    queryKey: ['despacho', 'informes', 'productos', 'detalle', id],
    queryFn: async () => (await api.get<DetalleDCPosta>(`/despacho/informes/productos/${id}`)).data,
    enabled: !!id,
  });
}

/* Consolidados de todas las órdenes del filtro (Excel por remisión / total). */

export interface PiezaConsolidado {
  /** Momento en que se pistoleó la pieza. */
  at: string;
  lote: string;
  fechaSacrificio: string;
  codigo: string | null;
  turno: number | null;
  barcode: string | null;
  productoCodigo: string | null;
  producto: string;
  calienteKg: number;
  frioKg: number | null;
  mermaKg: number | null;
  mermaPct: number | null;
  mermaEsperada: number | null;
  /** Días en frío (FrigoAPP: días entre beneficio y despacho menos uno). */
  dias: number;
}

export interface OrdenConsolidadoCanales {
  id: string;
  /** 'DC42' u 'OD12 (OP11)'. */
  orden: string;
  clase: 'dc' | 'od';
  fecha: string;
  cliente: string;
  clienteNit: string | null;
  destino: string;
  direccion: string | null;
  ciudad: string | null;
  piezas: PiezaConsolidado[];
}

export interface ConsolidadoCanales {
  tipo: TipoCanalDC;
  desde: string;
  hasta: string;
  cliente: string | null;
  ordenes: OrdenConsolidadoCanales[];
  porCliente: AgregadoConsolidado[];
  porDia: AgregadoConsolidado[];
  mermaVsDias: { dias: number; piezas: number; mermaPct: number | null; esperada: number | null }[];
  curva: TramoCurvaDC[];
}
export interface AgregadoConsolidado {
  clave: string;
  ordenes: number;
  piezas: number;
  calienteKg: number;
  frioKg: number | null;
  mermaKg: number | null;
  mermaPct: number | null;
  diasFrioProm: number | null;
}

export function useConsolidadoCanales(tipo: TipoCanalDC, f: FiltroDC, habilitado: boolean) {
  return useQuery({
    queryKey: ['despacho', 'informes', 'canales', 'consolidado', tipo, f],
    queryFn: () => obtenerConsolidadoCanales(tipo, f),
    enabled: habilitado && /^\d{4}-\d{2}-\d{2}$/.test(f.desde) && /^\d{4}-\d{2}-\d{2}$/.test(f.hasta) && f.desde <= f.hasta,
    placeholderData: keepPreviousData,
  });
}

export async function obtenerConsolidadoCanales(tipo: TipoCanalDC, f: FiltroDC) {
  return (await api.get<ConsolidadoCanales>('/despacho/informes/canales/consolidado', { params: { tipo, desde: f.desde, hasta: f.hasta, cliente: f.cliente || undefined } })).data;
}

export interface AgregadoPosta {
  clave: string;
  ordenes: number;
  empaques: number;
  unds: number;
  kg: number;
  promedioKg: number | null;
  productos: number;
  vencidos: number;
  justos: number;
}
/** Producido vs despachado/trasladado de una OP u OC: lo que queda en inventario. */
export interface SaldoOrigen {
  clase: 'OP' | 'OC';
  id: string;
  numero: number;
  cliente: string;
  fecha: string;
  producidoKg: number;
  producidoEmp: number;
  despachadoKg: number;
  despachadoEmp: number;
  trasladadoKg: number;
  trasladadoEmp: number;
  saldoKg: number;
  saldoEmp: number;
  despachadoPct: number | null;
}
export interface ConsolidadoProductos {
  desde: string;
  hasta: string;
  cliente: string | null;
  /** Solo con `detalle=1` (Excel por remisión / total). */
  ordenes: DetalleDCPosta[];
  porCliente: AgregadoPosta[];
  porProducto: AgregadoPosta[];
  porTienda: AgregadoPosta[];
  porDia: AgregadoPosta[];
  saldoOP: SaldoOrigen[];
}

export async function obtenerConsolidadoProductos(f: FiltroDC, conDetalle = true) {
  return (await api.get<ConsolidadoProductos>('/despacho/informes/productos/consolidado', { params: { desde: f.desde, hasta: f.hasta, cliente: f.cliente || undefined, detalle: conDetalle ? '1' : undefined } })).data;
}

export function useConsolidadoProductos(f: FiltroDC, habilitado: boolean) {
  return useQuery({
    queryKey: ['despacho', 'informes', 'productos', 'consolidado', f],
    queryFn: () => obtenerConsolidadoProductos(f, false),
    enabled: habilitado && /^\d{4}-\d{2}-\d{2}$/.test(f.desde) && /^\d{4}-\d{2}-\d{2}$/.test(f.hasta) && f.desde <= f.hasta,
    placeholderData: keepPreviousData,
  });
}
