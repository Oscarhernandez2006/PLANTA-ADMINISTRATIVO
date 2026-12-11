import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/* 04. Orden de producción: Listar (OP de desposte y OC de acondicionamiento juntas) y la ficha
 * de cada orden. Las órdenes se crean y cierran en SIGPRO Operativo (Canal Fría / Rotulado). */

export type ServicioOP = 'desposte' | 'acondicionamiento';

export interface FilaOrdenProduccion {
  id: string;
  servicio: ServicioOP;
  numero: number;
  traslado: number;
  cliente: string;
  proceso: string | null;
  fechaRegistro: string;
  fecha: string;
  estado: string;
  cerrada: boolean;
  piezas: number;
  etiquetas: number;
  /** Acondicionamiento: la OT sigue abierta, así que la OC todavía no sale en Operativo. */
  trasladoAbierto: boolean;
  /** Estado de la OT/OD: activo = abierta, facturado = cerrada, inactivo = no sale en la estación. */
  trasladoEstado: EstadoTraslado | null;
}

export type EstadoTraslado = 'activo' | 'facturado' | 'inactivo';

export interface ListaOrdenesProduccion {
  desde: string;
  hasta: string;
  servicio: ServicioOP | null;
  cliente: string | null;
  clientes: string[];
  filas: FilaOrdenProduccion[];
}

export interface FiltroOrdenesProduccion {
  desde: string;
  hasta: string;
  servicio: '' | ServicioOP;
  cliente: string;
}

export function useOrdenesProduccion(f: FiltroOrdenesProduccion, para: 'listar' | 'editar' = 'listar') {
  return useQuery({
    queryKey: ['ordenes-produccion', para, f],
    queryFn: async () => (await api.get<ListaOrdenesProduccion>(para === 'editar' ? '/ordenes-produccion/editar' : '/ordenes-produccion', { params: { desde: f.desde, hasta: f.hasta, servicio: f.servicio || undefined, cliente: f.cliente || undefined } })).data,
    staleTime: 30_000,
  });
}

export interface FichaOrdenProduccion {
  id: string;
  servicio: ServicioOP;
  numero: number;
  traslado: number;
  fechaTraslado: string;
  cliente: string;
  clienteNit: string | null;
  proceso: string | null;
  fechaRegistro: string;
  fecha: string;
  /** Fijada a mano en la orden; null = la estación la calcula al etiquetar. */
  fechaSacrificio: string | null;
  estado: string;
  cerrada: boolean;
  cerradaAt: string | null;
  cerradaPor: string | null;
  creadoPor: string;
  creadoAt: string;
  etiquetas: number;
  tiendas: number;
  trasladoAbierto: boolean;
  trasladoEstado: EstadoTraslado;
}

export function useFichaOrdenProduccion(servicio: string | undefined, id: string | undefined) {
  return useQuery({
    queryKey: ['ordenes-produccion', 'ficha', servicio, id],
    queryFn: async () => (await api.get<FichaOrdenProduccion>(`/ordenes-produccion/ficha/${servicio}/${id}`)).data,
    enabled: !!servicio && !!id,
  });
}

/* 04.2 Registrar. */

export interface TrasladoCandidato {
  id: string;
  numero: number;
  fecha: string;
  estado: string;
  clienteId: string;
  cliente: string;
  nit: string | null;
  piezas: number;
  kg: number;
  fechaSacrificio: string | null;
  /** Órdenes de producción que ya salieron de este traslado. */
  ordenes: number;
}

export interface CandidatosOP {
  fecha: string;
  siguiente: Record<ServicioOP, number> & { traslado: number; despacho: number };
  desposte: TrasladoCandidato[];
  /** Acondicionamiento: se escoge el cliente y la OT se abre junto con la OC. */
  clientes: { id: string; cliente: string; nit: string | null }[];
}

export function useCandidatosOP() {
  return useQuery({
    queryKey: ['ordenes-produccion', 'candidatos'],
    queryFn: async () => (await api.get<CandidatosOP>('/ordenes-produccion/candidatos')).data,
    refetchInterval: 15_000,
  });
}

export interface OrdenProduccionCreada {
  id: string;
  servicio: ServicioOP;
  numero: number;
  traslado: number;
  /** Desposte con T: la OD se abrio en esta misma accion. */
  trasladoNuevo?: boolean;
  cliente: string;
  estado: string;
  proceso?: string;
}

export function useCrearOP() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { servicio: ServicioOP; trasladoId?: string; clienteId?: string; status: 'activo' | 'inactivo'; proceso?: 'inyectado' | 'porcionado'; fechaSacrificio?: string | null }) =>
      (await api.post<OrdenProduccionCreada>('/ordenes-produccion', input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ordenes-produccion'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}
/* 04.5 Editar información. */

export interface OrdenParaEditar extends FichaOrdenProduccion {
  movimientos: { etiquetas: number; canastillas: number; itemsOT: number; tiendas: number; total: number };
  /** Sin movimientos: se puede cambiar servicio, OD (desposte) o cliente (acondicionamiento). */
  puedeCambiarOrigen: boolean;
  otItems: number;
  desposte: TrasladoCandidato[];
  clientes: { id: string; cliente: string; nit: string | null }[];
  siguiente: Record<ServicioOP, number> & { traslado: number; despacho: number };
}

export function useOrdenParaEditar(servicio: string | undefined, id: string | undefined) {
  return useQuery({
    queryKey: ['ordenes-produccion', 'editar', servicio, id],
    queryFn: async () => (await api.get<OrdenParaEditar>(`/ordenes-produccion/editar/${servicio}/${id}`)).data,
    enabled: !!servicio && !!id,
  });
}

export interface EditarOrdenInput {
  servicio?: ServicioOP;
  trasladoId?: string;
  clienteId?: string;
  status?: 'activo' | 'inactivo';
  proceso?: 'inyectado' | 'porcionado';
  otStatus?: EstadoTraslado;
  fechaSacrificio?: string | null;
}

export function useEditarOP(servicio: string | undefined, id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: EditarOrdenInput) => (await api.patch<OrdenParaEditar>(`/ordenes-produccion/editar/${servicio}/${id}`, input)).data,
    onSuccess: (data) => {
      qc.setQueryData(['ordenes-produccion', 'editar', data.servicio, data.id], data);
      void qc.invalidateQueries({ queryKey: ['ordenes-produccion'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}
