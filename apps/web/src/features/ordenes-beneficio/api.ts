import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type OrdenBeneficioStatus = 'activo' | 'inactivo' | 'procesado';

export interface GuiaCandidata {
  guia: string;
  corrales: string[];
  animalesEnPie: number;
  asignados: number;
  disponibles: number;
  pcReference: number | null;
  proveedor: string | null;
  procedencia: string | null;
  placa: string | null;
  fechaCamion: string | null;
  /** Primer y último pesaje en pie de los animales libres (ISO). */
  pesadoDesde: string | null;
  pesadoHasta: string | null;
  kgLibres: number;
  pesoPromedioKg: number | null;
  tipoPesaje: 'individual' | 'promediado' | 'mixto';
  tipos: { tipo: string; cantidad: number }[];
  sinCorral: number;
  rendimientoProveedor: number | null;
  resesProveedor: number;
}

export interface ClienteCandidato {
  cliente: string;
  guias: GuiaCandidata[];
  totalDisponibles: number;
  tarifa: number | null;
}

export interface OrdenBeneficioCreada {
  id: string;
  reference: number;
  date: string;
  cliente: string;
  guias: string[];
  animalCount: number;
  status: OrdenBeneficioStatus;
  disponiblesRestantes: number;
}

/** Mensaje legible de un error del API (NestJS devuelve `message` como texto o lista). */
export function mensajeError(err: unknown, porDefecto: string) {
  const m = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  if (!m) return porDefecto;
  return Array.isArray(m) ? m.join(' · ') : m;
}

export function useCandidatosOB() {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'candidatos'],
    queryFn: async () => (await api.get<ClienteCandidato[]>('/ordenes-beneficio/candidatos')).data,
    refetchInterval: 30_000,
  });
}

export function useSiguienteOB() {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'siguiente'],
    queryFn: async () => (await api.get<{ siguiente: number; fecha: string }>('/ordenes-beneficio/siguiente')).data,
    refetchInterval: 30_000,
  });
}

export function useCrearOB() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { cliente: string; guia: string; animalCount?: number; status?: OrdenBeneficioStatus }) =>
      (await api.post<OrdenBeneficioCreada>('/ordenes-beneficio', input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}

/* 02.2 Editar información 2.0. */

export type EstadoReal = 'programada' | 'en_box' | 'en_pieles' | 'en_canal' | 'por_cerrar' | 'cerrada';
export type SubproductoDestino = 'empresa' | 'firmante';

/** Fila de la lista (la misma ficha resumida que usa Registrar → Órdenes del día). */
export type OrdenBeneficioFila = OrdenDia & { insensibilizados: number };

export interface AnimalOB {
  pieId: string;
  sequence: number | null;
  codigo: string | null;
  referencia: number;
  guia: string | null;
  corral: string | null;
  tipo: string | null;
  pesoKg: number | null;
  promediado: boolean;
  turno: number | null;
  stunnedAt: string | null;
  pielKg: number | null;
  canalTipo: string | null;
  piezas: number;
  canalKg: number | null;
  /** Aún no pasó por el Box: se puede devolver a la guía o mover. */
  movible: boolean;
}

export interface OrdenBeneficioDetalle extends OrdenDia {
  guia: string | null;
  insensibilizados: number;
  /** Falso cuando ya hay animales sacrificados o la orden está procesada. */
  editableGuia: boolean;
  editableFecha: boolean;
  /** Animales libres de su misma guía con los que se puede ampliar. */
  libresGuia: number;
  /** Animales de la orden que aún se pueden devolver (no sacrificados). */
  devolvibles: number;
  anterior: { id: string; reference: number } | null;
  siguiente: { id: string; reference: number } | null;
  animales: AnimalOB[];
  opciones: ClienteCandidato[];
}

export function useOrdenesBeneficio(desde: string, hasta: string, para: 'editar' | 'mover' | 'canal' = 'editar') {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'lista', para, desde, hasta],
    queryFn: async () => (await api.get<{ desde: string; hasta: string; filas: OrdenBeneficioFila[] }>('/ordenes-beneficio', { params: { desde, hasta, para } })).data,
    refetchInterval: 60_000,
  });
}

export function useOrdenBeneficio(id: string | undefined) {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'detalle', id],
    queryFn: async () => (await api.get<OrdenBeneficioDetalle>(`/ordenes-beneficio/${id}`)).data,
    enabled: !!id,
  });
}

export function useOrdenPorReferencia(ref: number | null) {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'por-referencia', ref],
    queryFn: async () => (await api.get<{ id: string }>(`/ordenes-beneficio/por-referencia/${ref}`)).data,
    enabled: ref != null && ref > 0,
    retry: false,
  });
}

export interface EditarOBInput {
  cliente?: string;
  guia?: string;
  status?: OrdenBeneficioStatus;
  date?: string;
  animalCount?: number;
  observaciones?: string | null;
  subproductoDestino?: SubproductoDestino;
  cabezasPatas?: boolean;
  ordenDia?: number | null;
  corralSalida?: string | null;
  motivo?: string;
}

export function useEditarOB(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: EditarOBInput) =>
      (await api.patch<{ id: string; reference: number; date: string; cliente: string; guia: string | null; animalCount: number; status: OrdenBeneficioStatus; guiaCambiada: boolean; cambios: string[] }>(`/ordenes-beneficio/${id}`, input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}
/* Mover animales. */

export interface AnimalMovible {
  pieId: string;
  sequence: number | null;
  codigo: string | null;
  guia: string | null;
  corral: string | null;
  tipo: string | null;
  pesoKg: number | null;
  /** Falso si ya pasó por Sacrificio. */
  movible: boolean;
}

export interface OpcionesMover {
  orden: { id: string; reference: number; date: string; cliente: string; guias: string[]; animalCount: number; status: OrdenBeneficioStatus; sacrificados: number };
  animales: AnimalMovible[];
  destinos: { id: string; reference: number; date: string; cliente: string; guias: string[]; animalCount: number; status: OrdenBeneficioStatus }[];
}

export function useOpcionesMover(id: string | undefined) {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'mover', id],
    queryFn: async () => (await api.get<OpcionesMover>(`/ordenes-beneficio/${id}/mover`)).data,
    enabled: !!id,
  });
}

export function useMoverAnimales(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { destinoId: string; pieIds?: string[]; todos?: boolean }) =>
      (await api.post<{ movidos: number; origen: { reference: number; animalCount: number }; destino: { reference: number; animalCount: number } }>(`/ordenes-beneficio/${id}/mover`, input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}

/* Registrar OB 2.0: órdenes del día, tanda, eliminar, planear y bitácora. */

export interface OrdenDia {
  id: string;
  reference: number;
  date: string;
  deOtroDia: boolean;
  cliente: string;
  guias: string[];
  animalCount: number;
  status: OrdenBeneficioStatus;
  estadoReal: EstadoReal;
  ordenDia: number | null;
  corralSalida: string | null;
  observaciones: string | null;
  subproductoDestino: SubproductoDestino;
  cabezasPatas: boolean;
  creadaAt: string;
  creadaPor: string;
  proveedor: string | null;
  procedencia: string | null;
  corrales: string[];
  tipos: { tipo: string; cantidad: number }[];
  kgPie: number;
  box: { n: number; primera: string | null; ultima: string | null };
  pieles: { n: number; cerradaAt: string | null };
  canal: { n: number; kg: number; cerradaAt: string | null };
  rendimiento: number | null;
  bitacora: number;
  eliminable: boolean;
}

export interface ResumenDia {
  ordenes: number;
  programadas: number;
  sacrificadas: number;
  pieles: number;
  canales: number;
  kgPie: number;
  kgCanal: number;
  cerradas: number;
}

export function useOrdenesDia(fecha?: string) {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'dia', fecha ?? 'hoy'],
    queryFn: async () => (await api.get<{ jornada: string; ordenes: OrdenDia[]; resumen: ResumenDia }>('/ordenes-beneficio/dia', { params: { fecha } })).data,
    refetchInterval: 30_000,
  });
}

export interface ItemLote {
  cliente: string;
  guia: string;
  animalCount?: number;
  status?: OrdenBeneficioStatus;
}

export function useCrearLoteOB() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ordenes: ItemLote[]) => (await api.post<{ creadas: OrdenBeneficioCreada[]; errores: { guia: string; mensaje: string }[] }>('/ordenes-beneficio/lote', { ordenes })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}

/** Animal de Peso en Pie aún sin orden, para repartirlo a mano. */
export interface AnimalLibre {
  pieId: string;
  /** Número de pesaje en Peso en Pie (1, 2, 3… de la báscula). */
  pesaje: number;
  bpReference: number;
  animalNo: string | null;
  tipo: string | null;
  corral: string | null;
  pesoKg: number | null;
}

export function useAnimalesGuia(guia: string | null) {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'guia-animales', guia],
    /** `prefijo` (AASS) y `base` (animales de la semana hasta hoy) dan el código semanal: prefijo + (base + n). */
    queryFn: async () => (await api.get<{ prefijo: string; base: number; animales: AnimalLibre[] }>('/ordenes-beneficio/guia-animales', { params: { guia } })).data,
    enabled: !!guia,
  });
}

/** Abre varias órdenes de una guía con los animales escogidos para cada una (todo o nada). */
export function useRepartirOB() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { cliente: string; guia: string; status: OrdenBeneficioStatus; ordenes: { pieIds: string[] }[] }) =>
      (await api.post<{ creadas: OrdenBeneficioCreada[]; restantes: number }>('/ordenes-beneficio/repartir', input)).data,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}

export function useEliminarOB() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, motivo }: { id: string; motivo: string }) => (await api.delete<{ reference: number; liberados: number }>(`/ordenes-beneficio/${id}`, { data: { motivo } })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
}

export function usePlanearOB() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ordenes: { id: string; ordenDia?: number | null; corralSalida?: string | null }[]) => (await api.patch<{ cambiadas: number }>('/ordenes-beneficio/planear', { ordenes })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ordenes-beneficio', 'dia'] }),
  });
}

export interface EntradaBitacora {
  id: string;
  accion: string;
  detalle: string;
  motivo: string | null;
  usuario: string;
  fecha: string;
}

export function useBitacoraOB(id: string | null) {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'bitacora', id],
    queryFn: async () => (await api.get<EntradaBitacora[]>(`/ordenes-beneficio/${id}/bitacora`)).data,
    enabled: !!id,
  });
}