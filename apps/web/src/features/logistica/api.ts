import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/* 07B Logística: órdenes de inventario (OI) = punteo de una bodega desde la terminal. */

export type EstadoOI = 'activo' | 'inactivo' | 'facturado';

export interface FilaOI {
  id: string;
  oi: number;
  fecha: string;
  bodegaCode: number | null;
  bodega: string | null;
  /** OI antiguas por orden de producción. */
  op: number | null;
  cliente: string | null;
  estado: EstadoOI;
  cerradaAt: string | null;
  creadaPor: string;
  canastillas: number;
  punteadas: number;
}

export interface ListaOI {
  desde: string;
  hasta: string;
  cliente: string | null;
  clientes: string[];
  filas: FilaOI[];
}

export interface FiltroOI {
  desde: string;
  hasta: string;
  cliente: string;
}

const BASE = '/logistica/ordenes-inventario';

export function useOrdenesInventario(f: FiltroOI, para: 'listar' | 'editar' = 'listar') {
  return useQuery({
    queryKey: ['logistica', 'oi', para, f],
    queryFn: async () => (await api.get<ListaOI>(para === 'editar' ? `${BASE}/editar` : BASE, { params: { desde: f.desde, hasta: f.hasta, cliente: f.cliente || undefined } })).data,
    staleTime: 30_000,
  });
}

export type EstadoCanastillaOI = 'punteada' | 'pendiente' | 'salio';

export interface CanastillaOI {
  id: string;
  tipo: 'desposte' | 'acondicionamiento';
  /** OPn / OCn de la que salió la canastilla. */
  orden: string;
  codigo: string;
  numero: number;
  productoCodigo: string;
  productoNombre: string;
  tienda: string;
  unds: number;
  netoKg: number;
  punteadaAt: string | null;
  punteadaPor: string | null;
  estado: EstadoCanastillaOI;
  /** DC/OT por la que salió de la bodega después de abrir la OI. */
  salida: string | null;
}

export interface ProductoOI {
  codigo: string;
  producto: string;
  canastillas: number;
  punteadas: number;
  salieron: number;
  existenciaKg: number;
  verificadoKg: number;
  diferenciaKg: number;
}

export interface DetalleOI {
  id: string;
  oi: number;
  estado: EstadoOI;
  fecha: string;
  creadaAt: string;
  creadaPor: string;
  cerradaAt: string | null;
  cerradaPor: string | null;
  bodega: { id: string; code: number; nombre: string } | null;
  op: { id: string; numero: number; fecha: string } | null;
  cliente: { id: string; nit: string | null; concepto: string } | null;
  productos: ProductoOI[];
  totales: { canastillas: number; punteadas: number; salieron: number; existenciaKg: number; verificadoKg: number; diferenciaKg: number };
  canastillas: CanastillaOI[];
}

export function useDetalleOI(id: string | undefined) {
  return useQuery({
    queryKey: ['logistica', 'oi', 'detalle', id],
    queryFn: async () => (await api.get<DetalleOI>(`${BASE}/${id}`)).data,
    enabled: !!id,
    // La terminal puntea en vivo: se refresca sola mientras la vista está abierta.
    refetchInterval: 15_000,
  });
}

export interface BodegaCandidata {
  id: string;
  code: number;
  nombre: string;
  clienteId: string;
  cliente: string;
  nit: string | null;
  canastillas: number;
  kg: number;
  oiAbierta: number | null;
}

export interface CandidatosOI {
  fecha: string;
  siguiente: number;
  bodegas: BodegaCandidata[];
}

export function useCandidatosOI() {
  return useQuery({
    queryKey: ['logistica', 'oi', 'candidatos'],
    queryFn: async () => (await api.get<CandidatosOI>(`${BASE}/candidatos`)).data,
    refetchInterval: 20_000,
  });
}

export interface OICreada {
  id: string;
  oi: number;
  bodega: string;
  cliente: string;
  estado: EstadoOI;
  canastillas: number;
}

export function useCrearOI() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { bodegaId: string; status: 'activo' | 'inactivo' }) => (await api.post<OICreada>(BASE, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['logistica'] }),
  });
}

export interface OIParaEditar extends DetalleOI {
  puedeCambiarBodega: boolean;
  bodegas: BodegaCandidata[];
}

export function useOIParaEditar(id: string | undefined) {
  return useQuery({
    queryKey: ['logistica', 'oi', 'editar', id],
    queryFn: async () => (await api.get<OIParaEditar>(`${BASE}/editar/${id}`)).data,
    enabled: !!id,
  });
}

export function useEditarOI(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { bodegaId?: string; status?: 'activo' | 'inactivo' }) => (await api.patch<OIParaEditar>(`${BASE}/editar/${id}`, input)).data,
    onSuccess: (data) => {
      qc.setQueryData(['logistica', 'oi', 'editar', id], data);
      void qc.invalidateQueries({ queryKey: ['logistica'] });
    },
  });
}

export const nombreBodega = (b: { code: number; nombre: string }) => `${b.code} - ${b.nombre}`;
export const ESTADOS_OI: Record<EstadoOI, { label: string; descripcion: string }> = {
  activo: { label: 'Activa', descripcion: 'abierta, se muestra en la terminal' },
  inactivo: { label: 'Inactiva', descripcion: 'no se muestra en la terminal' },
  facturado: { label: 'Cerrada', descripcion: 'punteo cerrado desde la terminal' },
};
