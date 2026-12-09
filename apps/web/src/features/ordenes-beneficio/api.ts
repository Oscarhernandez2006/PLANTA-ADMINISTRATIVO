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
}

export interface ClienteCandidato {
  cliente: string;
  guias: GuiaCandidata[];
  totalDisponibles: number;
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

/* 02.2 Editar información. */

export interface OrdenBeneficioFila {
  id: string;
  reference: number;
  date: string;
  cliente: string;
  guias: string[];
  animalCount: number;
  status: OrdenBeneficioStatus;
  insensibilizados: number;
}

export interface OrdenBeneficioDetalle {
  id: string;
  reference: number;
  date: string;
  cliente: string;
  guia: string | null;
  animalCount: number;
  status: OrdenBeneficioStatus;
  insensibilizados: number;
  /** Falso cuando ya hay animales sacrificados o la orden está procesada: solo se edita el estado. */
  editableGuia: boolean;
  opciones: ClienteCandidato[];
}

export function useOrdenesBeneficio(desde: string, hasta: string, para: 'editar' | 'mover' | 'canal' = 'editar') {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'lista', para, desde, hasta],
    queryFn: async () => (await api.get<{ desde: string; hasta: string; filas: OrdenBeneficioFila[] }>('/ordenes-beneficio', { params: { desde, hasta, para } })).data,
  });
}

export function useOrdenBeneficio(id: string | undefined) {
  return useQuery({
    queryKey: ['ordenes-beneficio', 'detalle', id],
    queryFn: async () => (await api.get<OrdenBeneficioDetalle>(`/ordenes-beneficio/${id}`)).data,
    enabled: !!id,
  });
}

export function useEditarOB(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { cliente?: string; guia?: string; status?: OrdenBeneficioStatus }) =>
      (await api.patch<{ id: string; reference: number; cliente: string; guia: string | null; animalCount: number; status: OrdenBeneficioStatus; guiaCambiada: boolean }>(`/ordenes-beneficio/${id}`, input)).data,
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