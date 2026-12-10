import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/* 08B Inventario → 01.8.1 General canales: canales propias (beneficio) y recibidas que están en
 * las cavas/bodegas, por cliente o por bodega → tipo de pieza → orden (OB/RC) → piezas. */

export type ModoCanales = 'cliente' | 'bodega';
export const RUTA_GENERAL_CANALES = '/inventario/general-canales';
const BASE = '/inventario/general-canales';

export interface GrupoCanales {
  id: string;
  nombre: string;
  nit: string | null;
  cliente: string;
  code: number | null;
  productos: number;
  unidades: number;
  kg: number;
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
  /** Canales propias cuya bodega no se pudo ubicar (nombre de bodega repetido entre clientes). */
  ambiguas: number;
  totales: { grupos: number; unidades: number; kg: number };
}

export interface FilaOrdenCanales {
  orden: string;
  tipo: 'canal' | 'recibida';
  codigo: string;
  producto: string;
  ordenCliente: string;
  bodegas: string[];
  cavas: string[];
  /** Unidades de la fila por especie del animal (NOVILLO, VACA, TORO…). */
  especies: { especie: string; unidades: number }[];
  /** "3 NOVILLO · 3 VACA · 2 TORO" (vacío en canales recibidas). */
  especiesTexto: string;
  unidades: number;
  kg: number;
  fechaSacrificio: string | null;
  /** Días desde el sacrificio. */
  dias: number | null;
}

export interface NivelProductosCanales {
  generadoAt: string;
  fecha: string;
  modo: ModoCanales;
  grupo: GrupoRef;
  productos: { codigo: string; producto: string; ordenes: number; bodegas: string[]; unidades: number; kg: number; sacrificioMasAntiguo: string | null; diasMasAntigua: number | null }[];
  detalle: FilaOrdenCanales[];
  totales: { productos: number; ordenes: number; unidades: number; kg: number };
}

export interface NivelOrdenesCanales {
  generadoAt: string;
  fecha: string;
  modo: ModoCanales;
  grupo: GrupoRef;
  producto: { codigo: string; nombre: string };
  ordenes: FilaOrdenCanales[];
  totales: { ordenes: number; unidades: number; kg: number };
}

export interface PiezaCanal {
  id: string;
  tipo: 'canal' | 'recibida';
  codigo: string;
  turno: number | null;
  especie: string | null;
  bodega: { id: string; code: number; nombre: string };
  cava: string | null;
  kg: number;
  fechaSacrificio: string | null;
  dias: number | null;
}

export interface NivelPiezasCanales {
  generadoAt: string;
  fecha: string;
  modo: ModoCanales;
  grupo: GrupoRef;
  producto: { codigo: string; nombre: string };
  orden: string;
  ordenCliente: string | null;
  piezas: PiezaCanal[];
  totales: { piezas: number; kg: number };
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
export function estadoAntiguedad(dias: number | null): { label: string; clase: string } {
  if (dias == null) return { label: 'Sin fecha', clase: 'bg-muted text-muted-foreground' };
  if (dias <= 3) return { label: 'Fresca', clase: 'bg-emerald-100 text-emerald-800' };
  if (dias <= 7) return { label: 'Revisar', clase: 'bg-amber-100 text-amber-900' };
  return { label: 'Antigua', clase: 'bg-red-100 text-red-800' };
}
