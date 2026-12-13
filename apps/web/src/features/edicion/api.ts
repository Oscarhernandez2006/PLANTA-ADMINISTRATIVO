import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CanalAnimalTipo, CanalPiezaTipo, CanalTipo } from '@/features/informes/api';
import type { EntradaBitacora, OrdenDia } from '@/features/ordenes-beneficio/api';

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
/* ------------------------- Editar información canal caliente 2.0 ------------------------- */

export interface PiezaCanalEdicion {
  id: string;
  pieza: CanalPiezaTipo;
  pesoKg: number;
  turno: number | null;
  pesadaAt: string;
  precinto: string;
  pecfKg: number | null;
  despachada: boolean;
  ordenDespacho: string | null;
  bodega: string | null;
  bodegaId: string | null;
  cliente: string | null;
  cava: string | null;
  destino: string | null;
  observaciones: string | null;
}

export interface AvisoCanal {
  texto: string;
  grave: boolean;
}

export interface AnimalCanalEdicion {
  eventoId: string;
  sequence: number;
  codigo: string;
  turno: number;
  stunnedAt: string;
  pieId: string | null;
  pepKg: number | null;
  promediado: boolean;
  corral: string | null;
  tipoPie: string | null;
  pielKg: number | null;
  canalAnimalTipo: CanalAnimalTipo | null;
  canalTipo: CanalTipo | null;
  conCola: boolean | null;
  expendio: string | null;
  canalKg: number | null;
  rendimiento: number | null;
  faltantes: CanalPiezaTipo[];
  avisos: AvisoCanal[];
  piezas: PiezaCanalEdicion[];
}

export interface CorreccionCanal {
  fecha: string;
  usuario: string;
  animal: number;
  que: string;
  antes: string | null;
  despues: string | null;
  motivo: string | null;
}

export interface BodegaOpcion {
  id: string;
  code: number;
  nombre: string;
  cliente: string;
}

export interface RangosCanal {
  rendimiento: { min: number; max: number };
  pielPct: { min: number; max: number };
  pepKg: { min: number; max: number };
  canalKg: { min: number; max: number };
  cambioGrandePct: number;
}

export interface CanalCalienteEdicion extends Omit<OrdenDia, 'bitacora'> {
  cerradaCanal: boolean;
  anterior: { id: string; reference: number } | null;
  siguiente: { id: string; reference: number } | null;
  kgPiel: number;
  piezas: { total: number; despachadas: number };
  avisos: number;
  animales: AnimalCanalEdicion[];
  correcciones: CorreccionCanal[];
  bitacora: EntradaBitacora[];
  opciones: { especies: CanalAnimalTipo[]; canalTipos: CanalTipo[]; bodegas: BodegaOpcion[]; cavas: string[]; destinos: string[]; expendios: string[] };
  rangos: RangosCanal;
}

export interface CambioPieza {
  id: string;
  pesoKg?: number;
  pecfKg?: number;
  pieza?: CanalPiezaTipo;
  destino?: string;
  bodegaId?: string;
  cava?: string;
  observaciones?: string;
}

export interface CambioAnimal {
  eventoId: string;
  pepKg?: number;
  pielKg?: number;
  canalAnimalTipo?: CanalAnimalTipo;
  canalTipo?: CanalTipo;
  conCola?: boolean;
  expendio?: string;
  piezas?: CambioPieza[];
  piezasNuevas?: { pieza: CanalPiezaTipo; pesoKg: number }[];
}

export interface EditarCanalCalienteInput {
  animales: CambioAnimal[];
  motivo?: string;
  confirmado?: boolean;
}

export interface ResultadoCanalCaliente {
  reference: number;
  cambios: number;
  /** Campos del histórico que se recalcularon (pepKg, pecKg, pielKg, reses…). */
  historico: string[];
  /** Remisiones TBB generadas por cambios de bodega. */
  tbbs: number[];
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
    mutationFn: async (input: EditarCanalCalienteInput) => (await api.patch<ResultadoCanalCaliente>(`/edicion/canal-caliente/${id}`, input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['edicion'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['inventario'] });
    },
  });
}

/** El servidor pide confirmación (OB cerrada o cambios > 10 %). */
export function pideConfirmacion(err: unknown): string | null {
  const d = (err as { response?: { data?: { confirmar?: boolean; message?: string } } })?.response?.data;
  return d?.confirmar ? (d.message ?? 'Confirma los cambios.') : null;
}
