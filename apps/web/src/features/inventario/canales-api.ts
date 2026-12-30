import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/* 08B Inventario → 01.8.1 General canales: canales propias (beneficio) y recibidas que están en
 * las cavas/bodegas, por cliente o por bodega → tipo de pieza → orden (OB/RC) → piezas. */

export type ModoCanales = 'cliente' | 'bodega';
export const RUTA_GENERAL_CANALES = '/inventario/general-canales';
const BASE = '/inventario/general-canales';

export type OrigenCanal = 'canal' | 'recibida';
export type PiezaTipo = 'canal' | 'cizq' | 'cder';
export type TramoCanal = 'fresca' | 'revisar' | 'antigua' | 'sinFecha';
export type Cuenta = { piezas: number; kg: number };
export type AvisoCanal = { texto: string; grave: boolean };
export interface CavaKg {
  cava: string;
  piezas: number;
  kg: number;
}
export interface BodegaCanalKg {
  bodegaId: string;
  bodega: string;
  code: number;
  piezas: number;
  kg: number;
}
/** Tramo de la curva de merma esperada por días en frío. */
export interface TramoCurva {
  clave: string;
  etiqueta: string;
  min: number;
  max: number;
  esperada: number;
  piezas: number;
}
/** Resumen de un conjunto de piezas (cualquier nivel). */
export interface ResumenCanales {
  piezas: number;
  kg: number;
  /** Kg en frío estimados con la curva de merma de la planta. */
  kgFrio: number;
  /** Canales equivalentes (media canal = 0.5). */
  canalesEq: number;
  bodegas: number;
  tipos: { codigo: string; producto: string; piezas: number; kg: number }[];
  origen: Record<OrigenCanal, Cuenta>;
  antiguedad: Record<TramoCanal, Cuenta>;
  edadProm: number | null;
  edadMax: number | null;
  sacrificioMasAntiguo: string | null;
  cavas: CavaKg[];
  especies: { especie: string; piezas: number; kg: number }[];
  conObservaciones: Cuenta;
  destinos: { destino: string; piezas: number; kg: number }[];
  /** Marcadas en Canal caliente para un expendio distinto del dueño actual. */
  comprometidas: Cuenta;
  porBodega: BodegaCanalKg[];
  diasFresca: number;
  diasAntigua: number;
}
export interface RotacionCanales {
  entrada7: Cuenta;
  proceso7: Cuenta;
  despacho7: Cuenta;
  ultimaEntrada: string | null;
  ultimaSalida: string | null;
  cobertura: number | null;
  sinSalida7: boolean;
  fifoRoto: number;
}
export interface PiezaSinCava {
  id: string;
  codigo: string;
  orden: string;
  obId: string;
  cliente: string;
  turno: number;
  producto: { codigo: string; nombre: string };
  especie: string | null;
  kg: number;
  destino: string | null;
  observaciones: string | null;
  fechaSacrificio: string | null;
  dias: number;
  pesadaAt: string;
  horas: number;
}
export interface IncidenciasCanales {
  sinCava: PiezaSinCava[];
  ambiguas: number;
  huerfanas: number;
  sinEspecie: number;
  sinFecha: number;
}

export interface GrupoCanales {
  id: string;
  nombre: string;
  nit: string | null;
  cliente: string;
  clienteId: string;
  code: number | null;
  productos: number;
  unidades: number;
  kg: number;
  kgFrio: number;
  canalesEq: number;
  antiguedad: Record<TramoCanal, Cuenta>;
  edadProm: number | null;
  edadMax: number | null;
  cavas: CavaKg[];
  porBodega: BodegaCanalKg[];
  origen: Record<OrigenCanal, Cuenta>;
  comprometidas: Cuenta;
  conObservaciones: Cuenta;
  sinCava: number;
  huerfanas: number;
  avisos: AvisoCanal[];
}

export interface GrupoRef {
  id: string;
  nombre: string;
  nit: string | null;
  cliente: { id: string; nit: string | null; concepto: string };
  code?: number;
}

export interface NivelGruposCanales {
  generadoAt: string;
  fecha: string;
  modo: ModoCanales;
  grupos: GrupoCanales[];
  resumen: ResumenCanales;
  curva: TramoCurva[];
  incidencias: IncidenciasCanales;
  /** Canales propias cuya bodega no se pudo ubicar (nombre de bodega repetido entre clientes). */
  ambiguas: number;
  totales: { grupos: number; unidades: number; kg: number };
}

export interface FilaOrdenCanales {
  orden: string;
  tipo: OrigenCanal;
  codigo: string;
  producto: string;
  ordenCliente: string;
  obId: string | null;
  /** La orden se hizo para otro cliente (llegó por traslado TBB). */
  otroCliente: boolean;
  bodegas: string[];
  porBodega: BodegaCanalKg[];
  cavas: string[];
  porCava: CavaKg[];
  /** Unidades de la fila por especie del animal (NOVILLO, VACA, TORO…). */
  especies: { especie: string; unidades: number }[];
  /** "3 NOVILLO · 3 VACA · 2 TORO" (vacío en canales recibidas). */
  especiesTexto: string;
  unidades: number;
  /** Medias canales físicas (en `unidades` cada par cuenta 1). */
  medias: number;
  kg: number;
  kgFrio: number;
  canalesEq: number;
  fechaSacrificio: string | null;
  /** Días desde el sacrificio. */
  dias: number | null;
  tramo: TramoCanal;
  destinos: { destino: string; piezas: number; kg: number }[];
  comprometidas: Cuenta;
  conObservaciones: Cuenta;
  huerfanas: number;
  entradaAt: string | null;
  /** Posición en el orden de salida sugerido (sacrificio más antiguo primero). */
  fifo: number;
}

export interface ProductoCanales {
  codigo: string;
  producto: string;
  ordenes: number;
  bodegas: string[];
  porBodega: BodegaCanalKg[];
  unidades: number;
  /** Medias canales físicas (en `unidades` cada par cuenta 1). */
  medias: number;
  kg: number;
  kgFrio: number;
  canalesEq: number;
  sacrificioMasAntiguo: string | null;
  diasMasAntigua: number | null;
  edadProm: number | null;
  antiguedad: Record<TramoCanal, Cuenta>;
  cavas: CavaKg[];
  especies: { especie: string; piezas: number; kg: number }[];
  origen: Record<OrigenCanal, Cuenta>;
  comprometidas: Cuenta;
  conObservaciones: Cuenta;
  huerfanas: number;
  rotacion: RotacionCanales;
  avisos: AvisoCanal[];
}
export interface NivelProductosCanales {
  generadoAt: string;
  fecha: string;
  modo: ModoCanales;
  grupo: GrupoRef;
  productos: ProductoCanales[];
  detalle: FilaOrdenCanales[];
  resumen: ResumenCanales;
  rotacion: RotacionCanales;
  curva: TramoCurva[];
  incidencias: IncidenciasCanales;
  totales: { productos: number; ordenes: number; unidades: number; kg: number };
}

export interface NivelOrdenesCanales {
  generadoAt: string;
  fecha: string;
  modo: ModoCanales;
  grupo: GrupoRef;
  producto: { codigo: string; nombre: string };
  ordenes: FilaOrdenCanales[];
  resumen: ResumenCanales;
  rotacion: RotacionCanales;
  curva: TramoCurva[];
  totales: { ordenes: number; unidades: number; kg: number };
}

export interface PiezaCanal {
  id: string;
  tipo: OrigenCanal;
  pieza: PiezaTipo | null;
  /** Cuánto suma a la existencia: canal completa 1, media canal 0.5. */
  unidad: number;
  codigo: string;
  turno: number | null;
  especie: string | null;
  bodega: { id: string; code: number; nombre: string };
  cava: string | null;
  kg: number;
  kgFrio: number;
  fechaSacrificio: string | null;
  dias: number | null;
  tramo: TramoCanal;
  entradaAt: string | null;
  /** Horas desde que entró a existencia (pesaje o cierre del recibo). */
  horas: number | null;
  destino: string | null;
  comprometida: boolean;
  observaciones: string | null;
  /** Por qué es huérfana (la otra media salió, está en otra bodega…), o null. */
  huerfana: string | null;
  recorrido: { tbb: number; fecha: string; origen: string; destino: string }[];
  fifo: number;
}

export interface NivelPiezasCanales {
  generadoAt: string;
  fecha: string;
  modo: ModoCanales;
  grupo: GrupoRef;
  producto: { codigo: string; nombre: string };
  orden: string;
  ordenCliente: string | null;
  obId: string | null;
  piezas: PiezaCanal[];
  resumen: ResumenCanales;
  /** Cavas de la planta (para el cambio de cava). */
  cavas: string[];
  totales: { piezas: number; kg: number; kgFrio: number };
}

/* ── 2.0: kardex, existencia a una fecha, comparación ── */

export type ClaseMovCanal = 'entrada' | 'recibo' | 'proceso' | 'despacho' | 'tbb' | 'cava';
export interface KardexCanales {
  generadoAt: string;
  fecha: string;
  modo: ModoCanales;
  grupo: GrupoRef;
  codigo: string | null;
  dias: number;
  /** Saldo al final de cada día, reconstruido hacia atrás desde la existencia actual (estimado). */
  porDia: { fecha: string; entradasKg: number; entradas: number; procesoKg: number; proceso: number; despachoKg: number; despacho: number; tbbKg: number; cava: number; movimientos: number; saldoKg: number; saldoPiezas: number }[];
  movimientos: { fecha: string; clase: ClaseMovCanal; codigo: string; producto: string; unidades: number; kg: number; referencia: string | null; refId: string | null; detalle: string | null }[];
  totales: { entradasKg: number; entradas: number; procesoKg: number; proceso: number; despachoKg: number; despacho: number; tbbKg: number; cava: number; movimientos: number };
}
export interface CanalesAFecha {
  grupo: GrupoRef;
  fecha: string;
  productos: { codigo: string; producto: string; piezas: number; kg: number }[];
  totales: { productos: number; piezas: number; kg: number };
}
export interface ComparacionCanales {
  grupo: GrupoRef;
  fechaA: string;
  fechaB: string;
  filas: { codigo: string; producto: string; a: Cuenta; b: Cuenta; difPiezas: number; difKg: number }[];
  totales: { a: CanalesAFecha['totales']; b: CanalesAFecha['totales']; difKg: number; difPiezas: number };
}
export function useCanKardex(modo: ModoCanales, id: string | undefined, codigo: string | undefined, dias: number, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-canales', 'kardex', modo, id, codigo ?? '', dias], queryFn: async () => (await api.get<KardexCanales>(`${BASE}/${modo}/${id}/kardex`, { params: { codigo: codigo || undefined, dias } })).data, enabled: activo && !!id, staleTime: 30_000 });
}
export function useCanAFecha(modo: ModoCanales, id: string | undefined, fecha: string, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-canales', 'a-fecha', modo, id, fecha], queryFn: async () => (await api.get<CanalesAFecha>(`${BASE}/${modo}/${id}/a-fecha`, { params: { fecha } })).data, enabled: activo && !!id && /^\d{4}-\d{2}-\d{2}$/.test(fecha), staleTime: 60_000 });
}
export function useCanComparar(modo: ModoCanales, id: string | undefined, a: string, b: string, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-canales', 'comparar', modo, id, a, b], queryFn: async () => (await api.get<ComparacionCanales>(`${BASE}/${modo}/${id}/comparar`, { params: { a, b } })).data, enabled: activo && !!id && /^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b), staleTime: 60_000 });
}

export interface CambioCavaInput {
  piezas: { id: string; tipo: OrigenCanal }[];
  cava: string;
  motivo: string;
}
export interface CambioCavaHecho {
  piezas: number;
  yaEstaban: number;
  kg: number;
  cava: string;
  desde: string[];
}
export function useCambiarCava() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CambioCavaInput) => (await api.post<CambioCavaHecho>(`${BASE}/cambio-cava`, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['inventario'] }),
  });
}
const opciones = { staleTime: 15_000, refetchInterval: 30_000 } as const;

export function useCanGrupos(modo: ModoCanales, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-canales', modo], queryFn: async () => (await api.get<NivelGruposCanales>(`${BASE}/${modo}`)).data, enabled: activo, ...opciones });
}
export function useCanProductos(modo: ModoCanales, id: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-canales', modo, id], queryFn: async () => (await api.get<NivelProductosCanales>(`${BASE}/${modo}/${id}`)).data, enabled: activo && !!id, ...opciones });
}
export function useCanOrdenes(modo: ModoCanales, id: string | undefined, codigo: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-canales', modo, id, codigo], queryFn: async () => (await api.get<NivelOrdenesCanales>(`${BASE}/${modo}/${id}/${encodeURIComponent(codigo!)}`)).data, enabled: activo && !!id && !!codigo, ...opciones });
}
export function useCanPiezas(modo: ModoCanales, id: string | undefined, codigo: string | undefined, orden: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-canales', modo, id, codigo, orden], queryFn: async () => (await api.get<NivelPiezasCanales>(`${BASE}/${modo}/${id}/${encodeURIComponent(codigo!)}/${encodeURIComponent(orden!)}`)).data, enabled: activo && !!id && !!codigo && !!orden, ...opciones });
}

export type EstadoPiezaOB = 'existencia' | 'sinCava' | 'proceso' | 'despacho';
export interface PiezaOB {
  id: string;
  pieza: PiezaTipo;
  producto: { codigo: string; nombre: string };
  /** Canal completa 1, media canal 0.5. */
  unidad: number;
  precinto: string;
  kg: number;
  pesadaAt: string;
  cava: string | null;
  bodega: string | null;
  dueno: string;
  destino: string | null;
  observaciones: string | null;
  estado: EstadoPiezaOB;
  salida: { clase: 'proceso' | 'despacho'; orden: string; at: string; frioKg: number | null } | null;
}
export interface AnimalOB {
  eventoId: string;
  turno: number;
  especie: string | null;
  canalTipo: string | null;
  conCola: boolean | null;
  expendio: string | null;
  kg: number;
  piezas: PiezaOB[];
}
/** Canales de una orden de beneficio vistas desde el inventario (solo lectura). */
export interface OrdenBeneficioCanales {
  id: string;
  orden: string;
  reference: number;
  fechaSacrificio: string | null;
  dias: number | null;
  tramo: TramoCanal;
  cliente: string;
  cerradaCanal: boolean;
  animales: AnimalOB[];
  totales: { animales: number; piezas: number; kg: number; existencia: Cuenta; proceso: Cuenta; despacho: Cuenta; sinCava: Cuenta };
}
export function useCanOrdenBeneficio(obId: string | null) {
  return useQuery({ queryKey: ['inventario', 'general-canales', 'orden', obId], queryFn: async () => (await api.get<OrdenBeneficioCanales>(`${BASE}/orden/${obId}`)).data, enabled: !!obId, ...opciones });
}

export interface TrasladoCanalesInput {
  origenBodegaId: string;
  destinoBodegaId: string;
  piezas: { id: string; tipo: 'canal' | 'recibida' }[];
  observaciones?: string;
}

export interface TrasladoCanalesHecho {
  id: string;
  tbb: number;
  creadaAt: string;
  piezas: number;
  kg: number;
  origen: string;
  destino: string;
  cambiaDueno: boolean;
}

export function useTrasladarCanales() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: TrasladoCanalesInput) => (await api.post<TrasladoCanalesHecho>(`${BASE}/traslado`, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['inventario'] }),
  });
}

/** Semáforo por días desde el sacrificio: hasta 3 días fresca, hasta 7 revisar, más antigua. */
export const NOMBRE_TRAMO: Record<TramoCanal, string> = { fresca: 'Fresca', revisar: 'Revisar', antigua: 'Antigua', sinFecha: 'Sin fecha' };
export function estadoAntiguedad(dias: number | null): { label: string; clase: string } {
  if (dias == null) return { label: 'Sin fecha', clase: 'bg-muted text-muted-foreground' };
  if (dias <= 3) return { label: 'Fresca', clase: 'bg-emerald-100 text-emerald-800' };
  if (dias <= 7) return { label: 'Revisar', clase: 'bg-amber-100 text-amber-900' };
  return { label: 'Antigua', clase: 'bg-red-100 text-red-800' };
}
