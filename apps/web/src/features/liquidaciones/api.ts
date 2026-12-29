import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { BaseCompra, LoteCalculado, Tarifas, TotalesLiquidacion } from './calculo';

export const RUTA_LIQUIDACIONES = '/liquidaciones';
const BASE = '/liquidaciones';

export type EstadoLiquidacion = 'pendiente' | 'liquidado' | 'siesa';

export const ESTADOS: Record<EstadoLiquidacion, { label: string; clase: string; punto: string; banda: string; suave: string }> = {
  pendiente: { label: 'Pendiente', clase: 'bg-amber-100 text-amber-800', punto: 'bg-amber-500', banda: 'bg-amber-400', suave: 'bg-amber-50/70' },
  liquidado: { label: 'Liquidado', clase: 'bg-emerald-100 text-emerald-800', punto: 'bg-emerald-500', banda: 'bg-emerald-500', suave: 'bg-emerald-50/70' },
  siesa: { label: 'Cargado a SIESA', clase: 'bg-sky-100 text-sky-800', punto: 'bg-sky-500', banda: 'bg-sky-500', suave: 'bg-sky-50/70' },
};

export interface OrdenBandeja {
  id: string;
  reference: number;
  date: string;
  cliente: string;
  guias: string[];
  proveedor: string;
  procedencia: string | null;
  animales: number;
  tipos: { tipo: string; cantidad: number }[];
  kgPie: number;
  kgCanal: number;
  rendimiento: number | null;
  cerradaAt: string | null;
}

export interface FilaLiquidacion {
  id: string;
  numero: number;
  /** Consecutivo: LI- y los números de sus órdenes de beneficio, ej. LI-724-725-726. */
  codigo: string;
  proveedor: string;
  estado: EstadoLiquidacion;
  ordenes: number[];
  desde: string | null;
  hasta: string | null;
  animales: number;
  costo: number | null;
  costoKgCaliente: number | null;
  creadaAt: string;
  creadaPor: string;
  liquidadaAt: string | null;
  siesaDocumento: string | null;
  siesaError: string | null;
  siesaAt: string | null;
}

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

export interface Liquidacion {
  id: string;
  numero: number;
  /** Consecutivo: LI- y los números de sus órdenes de beneficio, ej. LI-724-725-726. */
  codigo: string;
  proveedor: string;
  estado: EstadoLiquidacion;
  tarifas: Tarifas;
  aceptaFrioEstimado: boolean;
  observaciones: string | null;
  creadaAt: string;
  creadaPor: string;
  liquidadaAt: string | null;
  liquidadaPor: string | null;
  siesa: { configurado: boolean; documento: string | null; error: string | null; intentoAt: string | null; at: string | null; por: string | null };
  mermaFrioPct: number;
  /** Último precio por kg pagado a este proveedor (se sugiere al crear); solo mientras está pendiente. */
  ultimoPrecio: { precioKg: number; base: string; codigo: string; fecha: string | null } | null;
  lotes: LoteVista[];
  totales: TotalesLiquidacion;
  /** A dónde fue cada media canal (por evento/animal), siempre con lo actual. */
  destinos: Record<string, Destino[]>;
  /** Datos para SIESA de la hoja CANAL; nitProveedorMaestro es el del maestro de proveedores. */
  datosSiesa: { facturaProveedor: string | null; nitProveedor: string | null; nitFlete: string | null; nitComisionista: string | null; nitProveedorMaestro: string | null };
  bitacora: { id: string; accion: string; detalle: string; motivo: string | null; usuario: string; fecha: string }[];
}

/** Destino de una media canal (o canal entera): desposte (OD → OP), despacho a cliente (DC) o en inventario. */
export interface Destino {
  pieza: string;
  tipo: 'desposte' | 'frio' | 'caliente' | 'posta' | 'inventario';
  documento: string | null;
  cliente: string | null;
  tienda: string | null;
  ops: string[];
  bodega?: string | null;
}

export interface ConfigLiquidacion extends Tarifas {
  clientesPropios: string[];
  baseDefecto: BaseCompra;
  mermaFrioPct: number;
  actualizadaAt: string | null;
  siesaConfigurado: boolean;
}

export interface CambiosLiquidacion {
  tarifas?: Partial<Tarifas>;
  lotes?: { id: string; base?: BaseCompra; pesoFincaKg?: number | null; precioKg?: number | null; flete?: number; comision?: number; otros?: number }[];
  aceptaFrioEstimado?: boolean;
  observaciones?: string | null;
  facturaProveedor?: string | null;
  nitProveedor?: string | null;
  nitFlete?: string | null;
  nitComisionista?: string | null;
}

export const useBandeja = (desde: string, hasta: string) =>
  useQuery({ queryKey: ['liquidaciones', 'bandeja', desde, hasta], queryFn: async () => (await api.get<{ clientesPropios: string[]; ordenes: OrdenBandeja[] }>(`${BASE}/bandeja`, { params: { desde: desde || undefined, hasta: hasta || undefined } })).data, staleTime: 15_000 });

export const useLiquidaciones = (estado: string) =>
  useQuery({ queryKey: ['liquidaciones', 'lista', estado], queryFn: async () => (await api.get<{ conteo: Record<EstadoLiquidacion, number>; liquidaciones: FilaLiquidacion[] }>(BASE, { params: { estado: estado || undefined } })).data, staleTime: 15_000 });

export const useLiquidacion = (id: string) => useQuery({ queryKey: ['liquidaciones', 'detalle', id], queryFn: async () => (await api.get<Liquidacion>(`${BASE}/${id}`)).data });

export const useConfigLiquidacion = () => useQuery({ queryKey: ['liquidaciones', 'config'], queryFn: async () => (await api.get<ConfigLiquidacion>(`${BASE}/config`)).data, staleTime: 60_000 });

/** Mutaciones de la liquidación: cada una devuelve el detalle actualizado y refresca bandeja y lista. */
export function useAccionesLiquidacion(id: string) {
  const qc = useQueryClient();
  const hecho = (l: Liquidacion) => {
    qc.setQueryData(['liquidaciones', 'detalle', id], l);
    void qc.invalidateQueries({ queryKey: ['liquidaciones', 'lista'] });
    void qc.invalidateQueries({ queryKey: ['liquidaciones', 'bandeja'] });
  };
  const editar = useMutation({ mutationFn: async (c: CambiosLiquidacion) => (await api.patch<Liquidacion>(`${BASE}/${id}`, c)).data, onSuccess: hecho });
  const agregar = useMutation({ mutationFn: async (ordenIds: string[]) => (await api.post<Liquidacion>(`${BASE}/${id}/ordenes`, { ordenIds })).data, onSuccess: hecho });
  const quitar = useMutation({ mutationFn: async (loteId: string) => (await api.delete<Liquidacion>(`${BASE}/${id}/ordenes/${loteId}`)).data, onSuccess: hecho });
  const liquidar = useMutation({ mutationFn: async () => (await api.post<Liquidacion>(`${BASE}/${id}/liquidar`)).data, onSuccess: hecho });
  const reabrir = useMutation({ mutationFn: async (motivo: string) => (await api.post<Liquidacion>(`${BASE}/${id}/reabrir`, { motivo })).data, onSuccess: hecho });
  const siesa = useMutation({ mutationFn: async (datos: EnvioSiesa) => (await api.post<Liquidacion>(`${BASE}/${id}/siesa`, datos)).data, onSuccess: hecho });
  /** Solo pide a SIESA validar (no carga nada ni cambia la liquidación). */
  const validarSiesa = useMutation({ mutationFn: async (datos: Omit<EnvioSiesa, 'documento'>) => (await api.post<ValidacionSiesa>(`${BASE}/${id}/siesa`, { ...datos, soloValidar: true })).data });
  return { editar, agregar, quitar, liquidar, reabrir, siesa, validarSiesa };
}

/** Carga a SIESA: con `documento` se registra una carga hecha a mano; sin él se envía al inventario de SIESA. */
export interface EnvioSiesa {
  documento?: string;
  fecha?: string;
  empresa?: number;
  co?: string;
  bodega?: string;
}

export interface ValidacionSiesa {
  validado: boolean;
  canales: number;
  lotes: string;
  movimientos: string;
}

/** Lo que se va a enviar a SIESA: una línea por canal y el destino propuesto. */
export interface PreviaSiesa {
  configurado: boolean;
  destino: { empresa: number; co: string; bodega: string; fecha: string };
  canales: { lote: string; tipo: string; referencia: string | null; pesoKg: number; costoTotal: number }[];
  totales: { canales: number; pesoKg: number; costoTotal: number };
  sinReferencia: string[];
}

export const usePreviaSiesa = (id: string, activo: boolean) =>
  useQuery({ queryKey: ['liquidaciones', 'siesa', id], queryFn: async () => (await api.get<PreviaSiesa>(`${BASE}/${id}/siesa`)).data, enabled: activo });

export function useCrearLiquidacion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ordenIds: string[]) => (await api.post<{ id: string; numero: number; codigo: string }>(BASE, { ordenIds })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['liquidaciones'] }),
  });
}

export function useEliminarLiquidacion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, motivo }: { id: string; motivo: string }) => (await api.delete(`${BASE}/${id}`, { data: { motivo } })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['liquidaciones'] }),
  });
}

export function useGuardarConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (c: Partial<Omit<ConfigLiquidacion, 'actualizadaAt' | 'siesaConfigurado'>>) => (await api.put<ConfigLiquidacion>(`${BASE}/config`, c)).data,
    onSuccess: (c) => {
      qc.setQueryData(['liquidaciones', 'config'], c);
      void qc.invalidateQueries({ queryKey: ['liquidaciones', 'config-proveedor'] });
    },
  });
}

/** Lo que un proveedor tiene distinto del estándar (null = usa el estándar). */
export type PropiosProveedor = { baseDefecto: BaseCompra | null } & { [K in keyof Tarifas]: number | null };
export interface ConfigProveedor {
  proveedor: string;
  estandar: { baseDefecto: BaseCompra } & Tarifas;
  propios: PropiosProveedor;
  efectivo: { baseDefecto: BaseCompra } & Tarifas;
  actualizadaAt: string | null;
}

export const useConfigProveedores = () =>
  useQuery({ queryKey: ['liquidaciones', 'config-proveedores'], queryFn: async () => (await api.get<({ clave: string; nombre: string; actualizadaAt: string } & PropiosProveedor)[]>(`${BASE}/config/proveedores`)).data, staleTime: 60_000 });

export const useConfigProveedor = (nombre: string | null) =>
  useQuery({ queryKey: ['liquidaciones', 'config-proveedor', nombre], enabled: !!nombre, queryFn: async () => (await api.get<ConfigProveedor>(`${BASE}/config/proveedor`, { params: { nombre } })).data });

export function useGuardarConfigProveedor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (c: { proveedor: string } & Partial<PropiosProveedor>) => (await api.put<ConfigProveedor>(`${BASE}/config/proveedor`, c)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['liquidaciones', 'config-proveedores'] });
      void qc.invalidateQueries({ queryKey: ['liquidaciones', 'config-proveedor'] });
    },
  });
}

// Formatos: pesos colombianos sin decimales, kg con uno, porcentajes con uno.
const pesos = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const kg1 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const fmtPesos = (n: number | null | undefined) => (n == null ? '—' : `$${pesos.format(Math.round(n))}`);
export const fmtKg = (n: number | null | undefined) => (n == null ? '—' : `${kg1.format(n)} kg`);
export const fmtNum = (n: number | null | undefined) => (n == null ? '—' : kg1.format(n));
export const fmtPct = (p: number | null | undefined) => (p == null ? '—' : `${kg1.format(p * 100)} %`);

/** Número digitado: con coma, la coma es el decimal y los puntos son miles ("1.250,5"); sin coma, el punto es decimal. */
export function parseNumero(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
}
