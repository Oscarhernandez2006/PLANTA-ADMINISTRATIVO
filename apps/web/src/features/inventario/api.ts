import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/* 08B Inventario → 01.8.1 General productos: existencias por cliente → producto → orden →
 * empaques (códigos de barras). Misma regla que la estación. */

export const RUTA_GENERAL_PRODUCTOS = '/inventario/general-productos';
const BASE = '/inventario/general-productos';

export interface ClienteInv {
  id: string;
  nit: string | null;
  concepto: string;
}

export interface ProductoInv {
  codigo: string;
  nombre: string;
  categoria: string | null;
}

export type TipoExistencia = 'desposte' | 'acondicionamiento' | 'posta';
export type KgUnds = { unidades: number; kg: number };
export interface TramoEdad {
  clave: string;
  etiqueta: string;
  unidades: number;
  kg: number;
}
/** Resumen de un conjunto de existencias (cualquier nivel). */
export interface ResumenInv {
  unidades: number;
  kg: number;
  canastillas: number;
  bodegas: number;
  productos: number;
  tipos: Record<TipoExistencia, KgUnds>;
  vencidas: KgUnds;
  porVencer: KgUnds;
  sinFecha: KgUnds;
  /** Edad (días desde el empaque) promedio ponderada por kg y máxima. */
  edadProm: number | null;
  edadMax: number | null;
  viejas: KgUnds;
  tramosEdad: TramoEdad[];
  proximoVencimiento: string | null;
}
export interface BodegaKg {
  bodegaId: string;
  bodega: string;
  code?: number;
  unidades: number;
  kg: number;
}
export interface AvisoInv {
  texto: string;
  grave: boolean;
}

export interface ClienteFilaInv {
  clienteId: string;
  nit: string | null;
  cliente: string;
  productos: number;
  unidades: number;
  kg: number;
  canastillas: number;
  bodegas: BodegaKg[];
  tipos: Record<TipoExistencia, KgUnds>;
  vencidas: KgUnds;
  porVencer: KgUnds;
  sinFecha: KgUnds;
  viejas: KgUnds;
  edadProm: number | null;
  edadMax: number | null;
  proximoVencimiento: string | null;
}
export interface NivelClientes {
  generadoAt: string;
  fecha: string;
  diasPorVencer: number;
  diasViejo: number;
  clientes: ClienteFilaInv[];
  resumen: ResumenInv;
  totales: { clientes: number; unidades: number; kg: number };
}

export interface ProductoFilaInv {
  codigo: string;
  producto: string;
  categoria: string | null;
  ordenes: number;
  bodegas: string[];
  porBodega: BodegaKg[];
  unidades: number;
  kg: number;
  canastillas: number;
  tipos: Record<TipoExistencia, KgUnds>;
  vencidasKg: number;
  vencidasUnds: number;
  porVencerKg: number;
  porVencerUnds: number;
  sinFechaKg: number;
  proximoVencimiento: string | null;
  edadProm: number | null;
  edadMax: number | null;
  tramosEdad: TramoEdad[];
  viejasKg: number;
  ultimaEntrada: string | null;
  ultimaSalida: string | null;
  salida7Kg: number;
  salida7Unds: number;
  /** Días que alcanza el inventario al ritmo de salida de 7 días (null = sin salidas). */
  cobertura: number | null;
  sinSalida7: boolean;
  fefoRoto: number;
  abiertas: number;
  avisos: AvisoInv[];
}
export interface NivelProductos {
  generadoAt: string;
  fecha: string;
  diasPorVencer: number;
  diasViejo: number;
  cliente: ClienteInv;
  productos: ProductoFilaInv[];
  resumen: ResumenInv;
  totales: { productos: number; unidades: number; kg: number };
}

export interface OrdenInv {
  orden: string;
  tipo: TipoExistencia;
  ordenCliente: string;
  bodegas: string[];
  porBodega: BodegaKg[];
  unidades: number;
  kg: number;
  canastillas: number;
  fechaSacrificio: string | null;
  fechaProceso: string | null;
  fechaProduccion: string | null;
  fechaVencimiento: string | null;
  dias: number | null;
  edadProm: number | null;
  edadMax: number | null;
  vencidasKg: number;
  porVencerKg: number;
  otroCliente: boolean;
  /** Posición en el orden de salida sugerido (vence primero). */
  fefo: number;
}
export interface RotacionInv {
  ultimaEntrada: string | null;
  ultimaSalida: string | null;
  salida7Kg: number;
  salida7Unds: number;
  cobertura: number | null;
  abiertas: number;
  fefoRoto: number;
}
export interface NivelOrdenes {
  generadoAt: string;
  fecha: string;
  diasPorVencer: number;
  diasViejo: number;
  cliente: ClienteInv;
  producto: ProductoInv;
  ordenes: OrdenInv[];
  resumen: ResumenInv;
  rotacion: RotacionInv;
  totales: { ordenes: number; unidades: number; kg: number };
}

export interface EmpaqueInv {
  id: string;
  tipo: TipoExistencia;
  codigo: string | null;
  canastilla: string | null;
  canastillaId: string | null;
  bodegaId: string;
  bodega: string;
  unidades: number;
  kg: number;
  fechaSacrificio: string | null;
  fechaProceso: string | null;
  fechaProduccion: string | null;
  fechaVencimiento: string | null;
  dias: number | null;
  entradaAt: string | null;
  edad: number | null;
  recorrido: { tbb: number; fecha: string; origen: string; destino: string }[];
  fefo: number;
}
export interface NivelEmpaques {
  generadoAt: string;
  fecha: string;
  diasPorVencer: number;
  cliente: ClienteInv;
  producto: ProductoInv;
  orden: string;
  empaques: EmpaqueInv[];
  resumen: ResumenInv;
  totales: { empaques: number; unidades: number; kg: number };
}

/* ── 2.0: kardex, inventario a una fecha, comparación ── */

export type ClaseMovimiento = 'entrada' | 'despacho' | 'proceso' | 'eliminacion' | 'tbb';
export interface KardexInv {
  generadoAt: string;
  fecha: string;
  cliente: ClienteInv;
  codigo: string | null;
  dias: number;
  /** Saldo al final de cada día, reconstruido hacia atrás desde la existencia actual (estimado). */
  porDia: { fecha: string; entradasKg: number; despachoKg: number; procesoKg: number; eliminadoKg: number; tbbKg: number; movimientos: number; saldoKg: number }[];
  movimientos: { fecha: string; clase: ClaseMovimiento; productoCodigo: string; producto: string; unidades: number; kg: number; referencia: string | null; refId: string | null; detalle: string | null }[];
  totales: { entradasKg: number; despachoKg: number; procesoKg: number; eliminadoKg: number; tbbKg: number; movimientos: number };
}
export interface InventarioAFecha {
  cliente: ClienteInv;
  fecha: string;
  productos: { codigo: string; producto: string; unidades: number; kg: number }[];
  totales: { productos: number; unidades: number; kg: number };
}
export interface ComparacionInv {
  cliente: ClienteInv;
  fechaA: string;
  fechaB: string;
  filas: { codigo: string; producto: string; a: KgUnds; b: KgUnds; difUnidades: number; difKg: number }[];
  totales: { a: InventarioAFecha['totales']; b: InventarioAFecha['totales']; difKg: number; difUnidades: number };
}
export function useInvKardex(clienteId: string | undefined, codigo: string | undefined, dias: number, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-productos', 'kardex', clienteId, codigo ?? '', dias], queryFn: async () => (await api.get<KardexInv>(`${BASE}/${clienteId}/kardex`, { params: { codigo: codigo || undefined, dias } })).data, enabled: activo && !!clienteId, staleTime: 30_000 });
}
export function useInvAFecha(clienteId: string | undefined, fecha: string, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-productos', 'a-fecha', clienteId, fecha], queryFn: async () => (await api.get<InventarioAFecha>(`${BASE}/${clienteId}/a-fecha`, { params: { fecha } })).data, enabled: activo && !!clienteId && /^\d{4}-\d{2}-\d{2}$/.test(fecha), staleTime: 60_000 });
}
export function useInvComparar(clienteId: string | undefined, a: string, b: string, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-productos', 'comparar', clienteId, a, b], queryFn: async () => (await api.get<ComparacionInv>(`${BASE}/${clienteId}/comparar`, { params: { a, b } })).data, enabled: activo && !!clienteId && /^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b), staleTime: 60_000 });
}
const opciones = { staleTime: 15_000, refetchInterval: 30_000 } as const;

export function useInvClientes(activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-productos'], queryFn: async () => (await api.get<NivelClientes>(BASE)).data, enabled: activo, ...opciones });
}

export function useInvProductos(clienteId: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-productos', clienteId], queryFn: async () => (await api.get<NivelProductos>(`${BASE}/${clienteId}`)).data, enabled: activo && !!clienteId, ...opciones });
}

export function useInvOrdenes(clienteId: string | undefined, codigo: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-productos', clienteId, codigo], queryFn: async () => (await api.get<NivelOrdenes>(`${BASE}/${clienteId}/${encodeURIComponent(codigo!)}`)).data, enabled: activo && !!clienteId && !!codigo, ...opciones });
}

export function useInvEmpaques(clienteId: string | undefined, codigo: string | undefined, orden: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-productos', clienteId, codigo, orden], queryFn: async () => (await api.get<NivelEmpaques>(`${BASE}/${clienteId}/${encodeURIComponent(codigo!)}/${encodeURIComponent(orden!)}`)).data, enabled: activo && !!clienteId && !!codigo && !!orden, ...opciones });
}

export const TIPO_EXISTENCIA: Record<TipoExistencia, string> = { desposte: 'Desposte', acondicionamiento: 'Acondicionamiento', posta: 'Recibo posta' };

/* ── Por bodega ("B") ── */

export const RUTA_GENERAL_BODEGAS = `${RUTA_GENERAL_PRODUCTOS}/bodegas`;
const BODEGAS = '/inventario/general-bodegas';

export interface BodegaInv {
  id: string;
  code: number;
  nombre: string;
  cliente: ClienteInv;
}

export interface FilaOrdenBodega {
  codigo: string;
  producto: string;
  orden: string;
  tipo: TipoExistencia;
  ref: string | null;
  /** Cliente para el que se hizo la orden (columna "Desposte" de FrigoAPP). */
  ordenCliente: string;
  unidades: number;
  kg: number;
  fechaSacrificio: string | null;
  fechaProceso: string | null;
  fechaProduccion: string | null;
  fechaVencimiento: string | null;
  dias: number | null;
}

export interface NivelBodegas {
  generadoAt: string;
  fecha: string;
  bodegas: { bodegaId: string; code: number; bodega: string; cliente: string; productos: number; unidades: number; kg: number }[];
  totales: { bodegas: number; unidades: number; kg: number };
}

export interface NivelProductosBodega {
  generadoAt: string;
  fecha: string;
  bodega: BodegaInv;
  productos: { codigo: string; producto: string; categoria: string | null; ordenes: number; unidades: number; kg: number; proximoVencimiento: string | null }[];
  /** Una fila por producto y orden (informe por orden). */
  detalle: FilaOrdenBodega[];
  /** Una fila por producto, orden y canastilla (informe por canastilla). */
  canastillas: (FilaOrdenBodega & { canastilla: string | null })[];
  totales: { productos: number; unidades: number; kg: number; canastillas: number };
}

export interface NivelOrdenesBodega {
  generadoAt: string;
  fecha: string;
  bodega: BodegaInv;
  producto: ProductoInv;
  ordenes: FilaOrdenBodega[];
  totales: { ordenes: number; unidades: number; kg: number };
}

export interface CanastillaBodega {
  canastillaId: string | null;
  tipo: TipoExistencia;
  canastilla: string | null;
  etiquetas: number;
  unidades: number;
  kg: number;
  fechaVencimiento: string | null;
  dias: number | null;
  otrosProductos: { etiquetas: number; kg: number } | null;
  trasladable: boolean;
}

export interface NivelCanastillasBodega {
  generadoAt: string;
  fecha: string;
  bodega: BodegaInv;
  producto: ProductoInv;
  orden: string;
  ordenCliente: string | null;
  canastillas: CanastillaBodega[];
  totales: { canastillas: number; unidades: number; kg: number };
}

export function useInvBodegas(activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-bodegas'], queryFn: async () => (await api.get<NivelBodegas>(BODEGAS)).data, enabled: activo, ...opciones });
}
export function useInvProductosBodega(bodegaId: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-bodegas', bodegaId], queryFn: async () => (await api.get<NivelProductosBodega>(`${BODEGAS}/${bodegaId}`)).data, enabled: activo && !!bodegaId, ...opciones });
}
export function useInvOrdenesBodega(bodegaId: string | undefined, codigo: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-bodegas', bodegaId, codigo], queryFn: async () => (await api.get<NivelOrdenesBodega>(`${BODEGAS}/${bodegaId}/${encodeURIComponent(codigo!)}`)).data, enabled: activo && !!bodegaId && !!codigo, ...opciones });
}
export function useInvCanastillasBodega(bodegaId: string | undefined, codigo: string | undefined, orden: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-bodegas', bodegaId, codigo, orden], queryFn: async () => (await api.get<NivelCanastillasBodega>(`${BODEGAS}/${bodegaId}/${encodeURIComponent(codigo!)}/${encodeURIComponent(orden!)}`)).data, enabled: activo && !!bodegaId && !!codigo && !!orden, ...opciones });
}

export interface BodegaDestino {
  id: string;
  code: number;
  nombre: string;
  clienteId: string;
  cliente: string;
}

export function useBodegasDestino(activo: boolean) {
  return useQuery({ queryKey: ['inventario', 'general-bodegas', 'destinos'], queryFn: async () => (await api.get<BodegaDestino[]>(`${BODEGAS}/destinos`)).data, enabled: activo, staleTime: 60_000 });
}

export interface TrasladoInput {
  origenBodegaId: string;
  destinoBodegaId: string;
  canastillas: { id: string; tipo: TipoExistencia }[];
  observaciones?: string;
}

export interface TrasladoHecho {
  id: string;
  tbb: number;
  creadaAt: string;
  canastillas: number;
  etiquetas: number;
  kg: number;
  origen: string;
  destino: string;
  cambiaDueno: boolean;
}

export function useTrasladarCanastillas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: TrasladoInput) => (await api.post<TrasladoHecho>(`${BODEGAS}/traslado`, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['inventario'] }),
  });
}

/** Semáforo de vencimiento: vencida (rojo), por vencer en 3 días (ámbar), vigente (verde). */
export function estadoVencimiento(dias: number | null): { label: string; clase: string } {
  if (dias == null) return { label: 'Sin fecha', clase: 'bg-muted text-muted-foreground' };
  if (dias < 0) return { label: `Vencida hace ${-dias} d`, clase: 'bg-red-100 text-red-800' };
  if (dias <= 3) return { label: dias === 0 ? 'Vence hoy' : `Vence en ${dias} d`, clase: 'bg-amber-100 text-amber-900' };
  return { label: 'Vigente', clase: 'bg-emerald-100 text-emerald-800' };
}
