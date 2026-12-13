import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CanalAnimalTipo, CanalPiezaTipo, CanalTipo } from '@/features/informes/api';

/* Editar guía / Editar información canal caliente. */

export type EstadoGuia = 'activo' | 'inactivo';
export type EstadoRealGuia = 'en_bascula' | 'pesada_sin_orden' | 'parcial' | 'en_orden' | 'en_sacrificio' | 'cerrada';

export interface GuiaFila {
  id: string;
  reference: number;
  referenciaLote: string | null;
  date: string;
  llegadaAt: string;
  creadaPor: string;
  guia: string | null;
  cliente: string | null;
  procedencia: string | null;
  proveedor: string | null;
  placa: string | null;
  conductor: string | null;
  cantidad: number | null;
  entradaKg: number | null;
  salidaKg: number | null;
  netoKg: number | null;
  pesoPromedioKg: number | null;
  repesajeRonda: number;
  estado: EstadoGuia;
  estadoReal: EstadoRealGuia;
  observaciones: string | null;
  guiaExpedicion: string | null;
  guiaVence: string | null;
  pesados: number;
  libres: number;
  enOrden: number;
  kgPie: number;
  pesoPromedioPie: number | null;
  diferenciaKg: number | null;
  diferenciaPct: number | null;
  promediado: boolean;
  corrales: string[];
  primerPesaje: string | null;
  ultimoPesaje: string | null;
  box: number;
  pieles: number;
  canal: number;
  ordenes: { id: string; reference: number; animalCount: number; status: string; cerrada: boolean }[];
  avisos: { texto: string; grave: boolean }[];
  bitacora: number;
  adjuntos: number;
}

export interface AnimalGuia {
  pieId: string;
  referencia: number;
  bp: number;
  corral: string | null;
  tipo: string | null;
  pesoKg: number | null;
  promediado: boolean;
  pesadoAt: string;
  repesajes: { ronda: number; antes: number; despues: number; merma: number; at: string }[];
  ob: number | null;
  obId: string | null;
  posicion: number | null;
  codigo: string | null;
  turno: number | null;
  stunnedAt: string | null;
  pielKg: number | null;
  canalKg: number | null;
  estado: 'libre' | 'en_orden' | 'box' | 'piel' | 'canal';
}

export interface GuiaDetalle extends GuiaFila {
  animales: AnimalGuia[];
  anterior: { id: string; reference: number; guia: string | null } | null;
  siguiente: { id: string; reference: number; guia: string | null } | null;
  opciones: {
    clientes: { valor: string; etiqueta: string }[];
    procedencias: { valor: string; etiqueta: string }[];
    proveedores: { valor: string; etiqueta: string }[];
  };
}

export function useGuias(desde: string, hasta: string) {
  return useQuery({
    queryKey: ['edicion', 'guias', desde, hasta],
    queryFn: async () => (await api.get<{ desde: string; hasta: string; filas: GuiaFila[] }>('/edicion/guias', { params: { desde, hasta } })).data,
    refetchInterval: 60_000,
  });
}

export function useGuia(id: string | undefined) {
  return useQuery({
    queryKey: ['edicion', 'guia', id],
    queryFn: async () => (await api.get<GuiaDetalle>(`/edicion/guias/${id}`)).data,
    enabled: !!id,
  });
}

export function useGuiaPorNumero(guia: string | null) {
  return useQuery({
    queryKey: ['edicion', 'guia-por-numero', guia],
    queryFn: async () => (await api.get<{ id: string }>(`/edicion/guias/por-numero/${encodeURIComponent(guia!)}`)).data,
    enabled: !!guia,
    retry: false,
  });
}

export interface EditarGuiaInput {
  cliente?: string;
  procedencia?: string;
  proveedor?: string;
  estado?: EstadoGuia;
  observaciones?: string;
  placa?: string | null;
  conductor?: string | null;
  cantidad?: number | null;
  referenciaLote?: string | null;
  guiaExpedicion?: string | null;
  guiaVence?: string | null;
  motivo?: string;
}

export function useEditarGuia(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: EditarGuiaInput) => (await api.patch<{ id: string; guia: string | null; animalesActualizados: number; cambios: string[] }>(`/edicion/guias/${id}`, input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['edicion'] });
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}

export interface EntradaBitacoraGuia {
  id: string;
  accion: string;
  detalle: string;
  motivo: string | null;
  usuario: string;
  fecha: string;
}

export function useBitacoraGuia(id: string | null) {
  return useQuery({ queryKey: ['edicion', 'guia-bitacora', id], queryFn: async () => (await api.get<EntradaBitacoraGuia[]>(`/edicion/guias/${id}/bitacora`)).data, enabled: !!id });
}

export interface AdjuntoGuia {
  id: string;
  nombre: string;
  mime: string;
  bytes: number;
  paginas: number | null;
  descripcion: string | null;
  usuario: string;
  fecha: string;
}

export function useAdjuntosGuia(id: string | null) {
  return useQuery({ queryKey: ['edicion', 'guia-adjuntos', id], queryFn: async () => (await api.get<AdjuntoGuia[]>(`/edicion/guias/${id}/adjuntos`)).data, enabled: !!id });
}

export function useAdjuntarGuia(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { nombre: string; mime: string; base64: string; paginas?: number; descripcion?: string }) => (await api.post<AdjuntoGuia>(`/edicion/guias/${id}/adjuntos`, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['edicion'] }),
  });
}

export function useEliminarAdjuntoGuia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, motivo }: { id: string; motivo?: string }) => (await api.delete(`/edicion/guias/adjuntos/${id}`, { data: { motivo } })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['edicion'] }),
  });
}

/** Descarga el archivo de un adjunto (con el token) y devuelve una URL blob para el visor. */
export async function urlAdjuntoGuia(adjuntoId: string) {
  const r = await api.get<Blob>(`/edicion/guias/adjuntos/${adjuntoId}/archivo`, { responseType: 'blob' });
  return URL.createObjectURL(r.data);
}
export interface PiezaCanalEdicion {
  id: string;
  pieza: CanalPiezaTipo;
  pesoKg: number;
  pecfKg: number | null;
  despachada: boolean;
  ordenDespacho: string | null;
  bodega: string | null;
  cava: string | null;
  destino: string | null;
  observaciones: string | null;
}

export interface AnimalCanalEdicion {
  eventoId: string;
  sequence: number;
  codigo: string;
  turno: number;
  pieId: string | null;
  pepKg: number | null;
  corral: string | null;
  pielKg: number | null;
  canalAnimalTipo: CanalAnimalTipo | null;
  canalTipo: CanalTipo | null;
  conCola: boolean | null;
  piezas: PiezaCanalEdicion[];
}

export interface CanalCalienteEdicion {
  orden: { id: string; reference: number; date: string; cliente: string; guias: string[]; animalCount: number; status: string };
  animales: AnimalCanalEdicion[];
  opciones: { especies: CanalAnimalTipo[]; bodegas: string[]; cavas: string[]; destinos: string[] };
}

export interface CambioPieza {
  id: string;
  pesoKg?: number;
  pecfKg?: number;
  destino?: string;
  bodega?: string;
  cava?: string;
  observaciones?: string;
}

export interface CambioAnimal {
  eventoId: string;
  pepKg?: number;
  pielKg?: number;
  canalAnimalTipo?: CanalAnimalTipo;
  piezas?: CambioPieza[];
}

export function useCanalCalienteEdicion(id: string | undefined) {
  return useQuery({
    queryKey: ['edicion', 'canal-caliente', id],
    queryFn: async () => (await api.get<CanalCalienteEdicion>(`/edicion/canal-caliente/${id}`)).data,
    enabled: !!id,
  });
}

export function useEditarCanalCaliente(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (animales: CambioAnimal[]) => (await api.patch<{ reference: number; cambios: number }>(`/edicion/canal-caliente/${id}`, { animales })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['edicion'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
    },
  });
}
