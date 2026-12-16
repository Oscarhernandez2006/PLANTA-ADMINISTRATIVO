import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/* Configuración → 10. Proveedores / Clientes: clientes, sus tiendas (15. Tiendas) y sus puntos
 * de envío (las "sedes" de FrigoAPP). Todo cuelga del módulo /configuracion/clientes. */

export const RUTA_CLIENTES = '/configuracion/clientes';
export const RUTA_TIENDAS = '/configuracion/clientes/tiendas';
export const RUTA_PUNTOS_ENVIO = '/configuracion/clientes/puntos-envio';
const BASE = '/configuracion/clientes';
const KEY = ['configuracion', 'clientes'] as const;

export interface ClienteBase {
  id: string;
  code: number;
  concepto: string;
  nit: string | null;
  direccion: string | null;
  telefono: string | null;
  ciudad: string | null;
  contacto: string | null;
  correo: string | null;
  celular: string | null;
  active: boolean;
  creadaAt: string;
  actualizadaAt: string;
}

export interface ClienteLista extends ClienteBase {
  tiendas: number;
  puntosEnvio: number;
  bodegas: number;
}

export interface Movimientos {
  ordenes: number;
  beneficio: number;
  inventario: number;
  configuracion: number;
  tiendas: number;
  puntosEnvio: number;
  bodegas: number;
  total: number;
}

export interface TiendaDeCliente {
  id: string;
  codigo: string;
  nombre: string;
  direccion: string | null;
  ciudad: string | null;
  active: boolean;
}

export interface PuntoDeCliente {
  id: string;
  razonSocial: string;
  nit: string | null;
  telefono: string | null;
  direccion: string | null;
  municipio: string | null;
  departamento: string | null;
  active: boolean;
}

export interface ClienteFicha extends ClienteBase {
  tiendas: TiendaDeCliente[];
  puntosEnvio: PuntoDeCliente[];
  bodegas: { id: string; code: number; nombre: string; active: boolean; predeterminada?: boolean }[];
  movimientos: Movimientos;
  eliminable: boolean;
}

export interface ClienteDatos {
  concepto?: string;
  nit?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  ciudad?: string | null;
  contacto?: string | null;
  correo?: string | null;
  celular?: string | null;
  active?: boolean;
}

export const useClientes = () => useQuery({ queryKey: [...KEY, 'lista'], queryFn: async () => (await api.get<ClienteLista[]>(BASE)).data, staleTime: 15_000 });
export const useClienteFicha = (id: string | undefined) => useQuery({ queryKey: [...KEY, 'ficha', id], queryFn: async () => (await api.get<ClienteFicha>(`${BASE}/${id}`)).data, enabled: !!id });

function invalidar(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: KEY });
  // Bodegas, inventarios y órdenes muestran el nombre del cliente.
  void qc.invalidateQueries({ queryKey: ['inventario'] });
}

export function useGuardarCliente() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id?: string } & ClienteDatos) => (id ? (await api.patch<ClienteBase & { renombrado: boolean }>(`${BASE}/${id}`, body)).data : (await api.post<ClienteBase & { bodegas: { code: number; nombre: string }[] }>(BASE, body)).data),
    onSuccess: () => invalidar(qc),
  });
}

export interface ResultadoEliminar {
  accion: 'eliminado' | 'inactivado';
  concepto: string;
  movimientos: Movimientos;
}

/** Marca o desmarca la bodega predeterminada del cliente (sale escogida en Canal caliente y el etiquetado). */
export function useBodegaPredeterminada(clienteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ bodegaId, predeterminada }: { bodegaId: string; predeterminada: boolean }) => (await api.patch(`${BASE}/${clienteId}/bodegas/${bodegaId}/predeterminada`, { predeterminada })).data,
    onSuccess: () => invalidar(qc),
  });
}

export function useEliminarCliente() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (id: string) => (await api.delete<ResultadoEliminar>(`${BASE}/${id}`)).data, onSuccess: () => invalidar(qc) });
}

/* ── Tiendas ── */

export interface Tienda extends TiendaDeCliente {
  codigoCompleto: string;
  uso: number;
  cliente: { id: string; nit: string | null; concepto: string };
}

export interface TiendaDatos {
  clienteId?: string;
  codigo?: string;
  nombre?: string;
  direccion?: string | null;
  ciudad?: string | null;
  active?: boolean;
}

export const useTiendas = (clienteId?: string) => useQuery({ queryKey: [...KEY, 'tiendas', clienteId ?? ''], queryFn: async () => (await api.get<Tienda[]>(`${BASE}/tiendas`, { params: { cliente: clienteId || undefined } })).data, staleTime: 15_000 });
export const useSiguienteCodigoTienda = (clienteId: string) => useQuery({ queryKey: [...KEY, 'tiendas', 'siguiente', clienteId], queryFn: async () => (await api.get<{ siguiente: string }>(`${BASE}/tiendas/siguiente-codigo`, { params: { cliente: clienteId } })).data, enabled: !!clienteId, staleTime: 0 });

export function useGuardarTienda() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id?: string } & TiendaDatos) => (id ? (await api.patch<Tienda>(`${BASE}/tiendas/${id}`, body)).data : (await api.post<Tienda>(`${BASE}/tiendas`, body)).data),
    onSuccess: () => invalidar(qc),
  });
}

export function useEliminarTienda() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (id: string) => (await api.delete<{ accion: 'eliminada' | 'inactivada'; nombre: string; uso: number }>(`${BASE}/tiendas/${id}`)).data, onSuccess: () => invalidar(qc) });
}

/* ── Puntos de envío ── */

export interface PuntoEnvio extends PuntoDeCliente {
  despachos: number;
  cliente: { id: string; nit: string | null; concepto: string };
}

export interface PuntoEnvioDatos {
  clienteId?: string;
  razonSocial?: string;
  nit?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  municipio?: string | null;
  departamento?: string | null;
  active?: boolean;
}

export const usePuntosEnvio = (clienteId?: string) => useQuery({ queryKey: [...KEY, 'puntos-envio', clienteId ?? ''], queryFn: async () => (await api.get<PuntoEnvio[]>(`${BASE}/puntos-envio`, { params: { cliente: clienteId || undefined } })).data, staleTime: 15_000 });

export function useGuardarPuntoEnvio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id?: string } & PuntoEnvioDatos) => (id ? (await api.patch<PuntoEnvio>(`${BASE}/puntos-envio/${id}`, body)).data : (await api.post<PuntoEnvio>(`${BASE}/puntos-envio`, body)).data),
    onSuccess: () => invalidar(qc),
  });
}

export function useEliminarPuntoEnvio() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (id: string) => (await api.delete<{ accion: 'eliminado' | 'inactivado'; razonSocial: string; despachos: number }>(`${BASE}/puntos-envio/${id}`)).data, onSuccess: () => invalidar(qc) });
}

/** "900123456-7 - RAZÓN SOCIAL" o solo la razón social si no tiene NIT. */
export const nombreCliente = (c: { nit: string | null; concepto: string }) => (c.nit ? `${c.nit} - ${c.concepto}` : c.concepto);
export const fmtFechaCorta = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Bogota' }).format(new Date(iso));
