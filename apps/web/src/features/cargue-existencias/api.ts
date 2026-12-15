import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { FilaCargue } from './cargue-canales-parser';

const BASE = '/recibo-materia-prima/cargue-existencias';

export interface OpcionesCargue {
  siguiente: number;
  /** Cavas de la planta (número: 5 = CAVA 5). */
  cavas: number[];
  clientes: { id: string; concepto: string; nit: string | null; bodegas: { id: string; nombre: string }[] }[];
}

export interface CargueHecho {
  id: string;
  ceNumber: number;
  rcNumber: number;
  cliente: string;
  bodega: string;
  piezas: number;
  /** Canales equivalentes (media = 0,5). */
  canales: number;
  pesoKg: number;
}

export interface FilaHistorial {
  id: string;
  ceNumber: number;
  rcNumber: number;
  cliente: string;
  bodega: string;
  cava: number;
  numeroReporte: string | null;
  fechaReporte: string | null;
  piezas: number;
  /** Canales equivalentes (media = 0,5). */
  canales: number;
  pesoKg: number;
  enInventario: number;
  salidas: number;
  archivo: string;
  observaciones: string | null;
  creadoAt: string;
  usuario: string;
}

export interface PiezaCargue {
  n: number;
  barcode: string | null;
  tipo: string | null;
  lote: string | null;
  codigoAnimal: string | null;
  fechaSacrificio: string | null;
  kg: number;
  estado: string;
  salida: boolean;
  despachoKg: number | null;
}

export function useOpcionesCargue() {
  return useQuery({ queryKey: ['cargue-existencias', 'opciones'], queryFn: async () => (await api.get<OpcionesCargue>(`${BASE}/opciones`)).data });
}

export async function validarBarcodes(barcodes: string[]) {
  return (await api.post<{ barcode: string; orden: string }[]>(`${BASE}/validar`, { barcodes })).data;
}

export function useCrearCargue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      clienteId: string;
      bodegaId: string;
      cava: number;
      numeroReporte?: string;
      fechaReporte?: string;
      observaciones?: string;
      filas: FilaCargue[];
      excel: { nombre: string; base64: string };
      pdf: { nombre: string; base64: string };
    }) => (await api.post<CargueHecho>(BASE, input)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cargue-existencias'] });
      qc.invalidateQueries({ queryKey: ['inventario'] });
    },
  });
}

export function useHistorialCargues(desde: string, hasta: string) {
  return useQuery({
    queryKey: ['cargue-existencias', 'historial', desde, hasta],
    queryFn: async () => (await api.get<{ desde: string; hasta: string; filas: FilaHistorial[] }>(BASE, { params: { desde, hasta } })).data,
    placeholderData: keepPreviousData,
  });
}

export function useDetalleCargue(id: string | null) {
  return useQuery({
    queryKey: ['cargue-existencias', 'detalle', id],
    enabled: !!id,
    queryFn: async () => (await api.get<PiezaCargue[]>(`${BASE}/${id}`)).data,
  });
}

/** Descarga (o abre, el PDF) el archivo soporte del cargue. */
export async function descargarArchivoCargue(id: string, tipo: 'excel' | 'pdf', nombre: string) {
  const res = await api.get(`${BASE}/${id}/${tipo}`, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  if (tipo === 'pdf') {
    window.open(url, '_blank', 'noopener');
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
