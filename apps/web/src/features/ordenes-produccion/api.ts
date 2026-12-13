import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { FilaDesposte, InformeProduccion, ProcesoAcond } from '@/features/informes/api';

/* 04. Orden de producción: Listar (OP de desposte y OC de acondicionamiento juntas) y la ficha
 * de cada orden. Las órdenes se crean y cierran en SIGPRO Operativo (Canal Fría / Rotulado). */

export type ServicioOP = 'desposte' | 'acondicionamiento';

/** Fila de Listar 2.0: los mismos cálculos del informe de producción (estado real, kg, rendimiento, tiempos, salida, avisos). */
export interface FilaOrdenProduccion extends FilaDesposte {
  servicio: ServicioOP;
  numero: number;
  traslado: number;
  proceso: ProcesoAcond | null;
  fechaRegistro: string;
  /** La OT/OD sigue abierta (en acondicionamiento la OC todavía no sale en Operativo). */
  trasladoAbierto: boolean;
  /** Estado de la OT/OD: activo = abierta, facturado = cerrada, inactivo = no sale en la estación. */
  trasladoEstado: EstadoTraslado | null;
  /** Tiene etiquetas, canastillas o productos en la OT: en Editar solo se cambian estado y tipo. */
  conMovimientos: boolean;
}
export type EstadoTraslado = 'activo' | 'facturado' | 'inactivo';

export interface ResumenOrdenes {
  total: number;
  programadas: number;
  enProceso: number;
  sinCerrar: number;
  cerradas: number;
  kgEntrada: number;
  kgSalida: number;
  etiquetas: number;
  avisos: number;
  graves: number;
}

export interface ListaOrdenesProduccion {
  desde: string;
  hasta: string;
  servicio: ServicioOP | null;
  cliente: string | null;
  clientes: string[];
  resumen: { todas: ResumenOrdenes; desposte: ResumenOrdenes; acondicionamiento: ResumenOrdenes };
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
    refetchInterval: 60_000,
  });
}

export function useOrdenPorNumero(servicio: ServicioOP | null, numero: number | null) {
  return useQuery({
    queryKey: ['ordenes-produccion', 'por-numero', servicio, numero],
    queryFn: async () => (await api.get<{ id: string; servicio: ServicioOP }>(`/ordenes-produccion/por-numero/${servicio}/${numero}`)).data,
    enabled: !!servicio && numero != null && numero > 0,
    retry: false,
  });
}

/** Ficha 2.0: el informe de producción completo más los datos de la orden de FrigoAPP. */
export interface FichaOrdenProduccion extends InformeProduccion {
  servicio: ServicioOP;
  numero: number;
  numeroTraslado: number;
  fechaTraslado: string;
  fecha: string;
  proceso?: ProcesoAcond | null;
  fechaRegistro: string;
  /** Fijada a mano en la orden; null = la estación la calcula al etiquetar. */
  fechaSacrificio: string | null;
  estado: string;
  creadoPor: string;
  creadoAt: string | null;
  tiendas?: number;
  trasladoAbierto: boolean;
  trasladoEstado: EstadoTraslado;
  conMovimientos: boolean;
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
  siguientes: Record<ServicioOP, number> & { traslado: number; despacho: number };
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
