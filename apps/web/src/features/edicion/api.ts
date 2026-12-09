import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CanalAnimalTipo, CanalPiezaTipo, CanalTipo } from '@/features/informes/api';

/* Editar guía / Editar información canal caliente. */

export type EstadoGuia = 'activo' | 'inactivo';

export interface GuiaFila {
  id: string;
  reference: number;
  referenciaLote: string | null;
  date: string;
  guia: string | null;
  cliente: string | null;
  procedencia: string | null;
  proveedor: string | null;
  placa: string | null;
  cantidad: number | null;
  netoKg: number | null;
  estado: EstadoGuia;
  observaciones: string | null;
}

export interface GuiaDetalle extends GuiaFila {
  conductor: string | null;
  animalesEnPie: number;
  ordenes: { reference: number; cliente: string }[];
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
  });
}

export function useGuia(id: string | undefined) {
  return useQuery({
    queryKey: ['edicion', 'guia', id],
    queryFn: async () => (await api.get<GuiaDetalle>(`/edicion/guias/${id}`)).data,
    enabled: !!id,
  });
}

export function useEditarGuia(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { cliente?: string; procedencia?: string; proveedor?: string; estado?: EstadoGuia; observaciones?: string }) =>
      (await api.patch<GuiaFila & { animalesActualizados: number }>(`/edicion/guias/${id}`, input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['edicion'] });
      void qc.invalidateQueries({ queryKey: ['ordenes-beneficio'] });
      void qc.invalidateQueries({ queryKey: ['informes'] });
    },
  });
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
