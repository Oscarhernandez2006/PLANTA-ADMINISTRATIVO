import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CanalPiezaTipo, CanalTipo } from '@/features/informes/api';

/* 07 Embalaje → 07.2 Consultar etiqueta: búsqueda por código de barras/QR y hoja de vida
 * completa de la etiqueta (la misma información del modal de trazabilidad de la estación). */

/** Código de etiqueta o canastilla: OP{orden}{estación}{n} (vigente; el consecutivo se puede digitar sin ceros), …C{n} (canastillas anteriores) o 8 dígitos. */
export const ES_CODIGO_ETIQUETA = /^(?:\d{4,12}|O[PC]\d{1,7}[1-9]C?\d{1,4})$/i;

export interface PiezaEncontrada {
  id: string;
  codigo: string | null;
  pieza: number;
  netoKg: number;
  productoCodigo: string;
  productoNombre: string;
  eliminada: boolean;
  eliminadaPor: string | null;
  /** Fuera del inventario por despacho u OT (la misma razón que muestra la hoja de vida). */
  salida?: { clave: 'despachada' | 'en_despacho' | 'en_proceso'; texto: string } | null;
}

export interface BusquedaEtiqueta {
  tipo: 'pieza' | 'acondicionamiento' | 'canastilla';
  codigo: string;
  /** Al pistolear un paquete que está en canastilla, la API devuelve la canastilla completa. */
  canastilla: { id: string; codigo: string | null; numero: number; cerrada: boolean; orden: string; productoCodigo: string; productoNombre: string } | null;
  /** Pieza pistoleada (para abrirla de una vez); null si se pistoleó la canastilla. */
  piezaId: string | null;
  piezas: PiezaEncontrada[];
}

export type EstadoEtiqueta = 'disponible' | 'pendiente' | 'retoma' | 'vencida' | 'en_proceso' | 'transformada' | 'en_despacho' | 'despachada' | 'eliminada';

export interface PasoHistorial {
  id: string;
  accion: string;
  at: string;
  operario: string | null;
}

export interface CanalOrigen {
  piezaId: string;
  reference: number;
  obDate: string;
  cliente: string;
  sequence: number;
  turno: number;
  precinto: string | null;
  canalTipo: CanalTipo | null;
  canalAnimalTipo: string | null;
  pieza: CanalPiezaTipo;
  pesoCalienteKg: number;
  pesoFrioKg: number | null;
  proveedor: string | null;
  procedencia: string | null;
  eventoId: string;
  guias: string[];
  conCola: boolean | null;
  expendio: string | null;
  piezasAnimal: { id: string; pieza: CanalPiezaTipo; pesoKg: number; turno: number | null; precinto: string | null }[];
}

export interface GuiaDespacho {
  numero: number;
  codigo: string;
  fecha: string | null;
  tipoVehiculo: string | null;
  placa: string | null;
  conductor: string | null;
  cedula: string | null;
  observacion: string | null;
}

export interface DespachoEtiqueta {
  dcId: string;
  dcNumber: number;
  remisionCodigo: string | null;
  tiendaRemision: string | null;
  tipo: string;
  cerrada: boolean;
  processDate: string;
  cerradaAt: string | null;
  creadaPor: string;
  codigo: string;
  comoCanastilla: boolean;
  brutoKg: number;
  taraKg: number;
  netoKg: number;
  at: string;
  operario: string;
  arrume: { pesoBrutoKg: number; taraCanastillaKg: number; taraEstibaKg: number; at: string; terminadoAt: string | null; operario: string } | null;
  preorden: {
    ocNumero: string | null;
    tienda: string | null;
    status: string;
    creadaPor: string;
    creadaAt: string;
    asignadoA: string | null;
    terminadoAt: string | null;
    terminadoPor: string | null;
    codigo: string;
    alistadoPor: string;
    alistadoAt: string;
  } | null;
  cliente: { razonSocial: string; nit: string | null };
  destino: { puntoEnvio: boolean; razonSocial: string; nit: string | null; telefono: string | null; direccion: string | null; municipio: string | null; departamento: string | null };
  guia: GuiaDespacho | null;
}

export interface SituacionEtiqueta {
  pendiente: boolean;
  retoma: boolean;
  vencida: boolean;
  diasVence: number | null;
  enPreordenEnCurso: { ocNumero: string | null; tienda: string | null } | null;
  inventarios: { oi: number; estado: string; punteada: boolean; punteadaAt: string | null; bodega: string | null; cerradaAt: string | null }[];
  reimpresiones: number;
  noImpresa: boolean;
  reprocesada: boolean;
}

export interface PiezaHermana {
  id: string;
  codigo: string | null;
  pieza: number;
  netoKg: number;
  eliminada: boolean;
  impresa: boolean;
  canastilla: number | null;
  canastillaCerrada: boolean;
  canal: number | null;
  actual: boolean;
  createdAt: string;
}

export interface ImpactoEliminacion {
  piezaKg: number;
  canastilla: { numero: number; cerrada: boolean; piezas: number; kg: number; piezasDespues: number; kgDespues: number } | null;
  orden: { kgEtiquetado: number; kgEntrada: number; rendimiento: number | null; rendimientoDespues: number | null };
}

export interface TrazabilidadEtiqueta {
  tipo: 'desposte' | 'acondicionamiento';
  estado: { clave: EstadoEtiqueta; texto: string };
  /* ---- 2.0 ---- */
  situacion: SituacionEtiqueta;
  hermanas: { total: number; eliminadas: number; promedioKg: number; piezas: PiezaHermana[] };
  anomalias: { texto: string; grave: boolean }[];
  impacto: ImpactoEliminacion | null;
  eliminacion: { motivo: string; solicito: string; autorizo: string | null; impacto: string | null; at: string } | null;
  restaurable: boolean;
  historial: PasoHistorial[];
  origenes: { etiquetaId: string; etiquetaCodigo: string | null; piezaId: string; eventoId: string; posicion: number; piezaEnCanal: number; piezasPorCanal: number; totalCanales: number }[];
  origenesSinCanal: number;
  etiqueta: {
    id: string;
    codigo: string | null;
    productoCodigo: string;
    productoNombre: string;
    pieza: number;
    netoKg: number;
    brutoKg: number;
    taraKg: number;
    tiendaCodigo: string;
    tiendaNombre: string;
    empaque: string;
    conservacion: string;
    temperatura: string;
    fechaSacrificio: string;
    fechaEmpaque: string;
    fechaVencimiento: string | null;
    ref: string | null;
    estacion: string | null;
    diseno: number | null;
    sobrante: boolean;
    bodega: string | null;
    anulada: boolean;
    anuladaAt: string | null;
    anuladaPor: string | null;
    /** piezas = paquetes que siguen en inventario dentro de la canastilla. */
    canastilla: { id: string; numero: number; codigo: string | null; netoKg: number | null; taraKg: number | null; brutoKg: number | null; unds: number | null; piezas: number; cerrada: boolean; cerradaAt: string | null; cerradaPor: string | null; tienda: string; enDespacho: boolean; enOT: boolean } | null;
    operario: string;
    createdAt: string;
  };
  traslado: { otNumber: number; netoKg: number; at: string; operario: string; transformadoOc: number | null } | null;
  despacho: DespachoEtiqueta | null;
  acondicionamiento: {
    ocNumber: number;
    proceso: string;
    processDate: string;
    status: string;
    creadaPor: string;
    otNumber: number;
    otProcessDate: string;
    entradas: { codigo: string; productoCodigo: string; productoNombre: string; unds: number; netoKg: number; opNumber: number | null }[];
  } | null;
  ordenesProduccion: { opNumber: number; processDate: string; status: string; creadaPor: string; odNumber: number; odProcessDate: string; canales: CanalOrigen[] }[];
}

export function useBuscarEtiqueta(codigo: string) {
  return useQuery({
    queryKey: ['embalaje', 'etiquetas', 'buscar', codigo],
    queryFn: async () => (await api.get<BusquedaEtiqueta>('/embalaje/etiquetas/buscar', { params: { codigo } })).data,
    enabled: ES_CODIGO_ETIQUETA.test(codigo),
    retry: false,
  });
}

export function useTrazabilidadEtiqueta(id: string | null) {
  return useQuery({
    queryKey: ['embalaje', 'etiquetas', id, 'trazabilidad'],
    queryFn: async () => (await api.get<TrazabilidadEtiqueta>(`/embalaje/etiquetas/${id}/trazabilidad`)).data,
    enabled: !!id,
    retry: false,
  });
}

/* ---- Búsqueda 2.0 sin código ---- */
export interface FiltroBusquedaEtiquetas {
  orden?: string;
  producto?: string;
  tienda?: string;
  fecha?: string;
  canastilla?: string;
  precinto?: string;
  tipo?: '' | 'desposte' | 'acondicionamiento';
}
export interface FilaBusquedaEtiqueta {
  id: string;
  tipo: 'desposte' | 'acondicionamiento';
  codigo: string | null;
  pieza: number;
  netoKg: number;
  productoCodigo: string;
  productoNombre: string;
  tienda: string;
  orden: string;
  canastilla: number | null;
  fechaEmpaque: string;
  createdAt: string;
  estado: EstadoEtiqueta;
}
export function useBuscarEtiquetasAvanzado(f: FiltroBusquedaEtiquetas | null) {
  return useQuery({
    queryKey: ['embalaje', 'etiquetas', 'buscar-avanzado', f],
    queryFn: async () => (await api.get<{ filas: FilaBusquedaEtiqueta[]; total: number; truncado: boolean }>('/embalaje/etiquetas/buscar-avanzado', { params: { ...f, tipo: f?.tipo || undefined } })).data,
    enabled: !!f && Object.values(f).some((v) => v && String(v).trim()),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

/** Elimina la etiqueta del inventario con PIN de supervisor y motivo; queda marcada y su hoja de vida se conserva. */
export function useEliminarEtiqueta(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ pin, motivo }: { pin: string; motivo: string }) => (await api.delete<{ ok: true }>(`/embalaje/etiquetas/${id}`, { data: { pin, motivo } })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['embalaje', 'etiquetas'] }),
  });
}

/** Elimina del inventario la canastilla completa con todos sus paquetes (PIN de supervisor). */
export function useEliminarCanastilla(canastillaId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ pin, motivo }: { pin: string; motivo: string }) => (await api.delete<{ ok: true; eliminadas: number }>(`/embalaje/etiquetas/canastillas/${canastillaId}`, { data: { pin, motivo } })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['embalaje', 'etiquetas'] }),
  });
}

/** 2.0: elimina varias piezas elegidas (de la canastilla) con un PIN y motivo. */
export function useEliminarPiezas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { ids: string[]; pin: string; motivo: string }) => (await api.post<{ ok: true; eliminadas: number }>('/embalaje/etiquetas/eliminar-piezas', input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['embalaje', 'etiquetas'] }),
  });
}

/** 2.0: deshace la eliminación (permiso deshacer). */
export function useRestaurarEtiqueta(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (motivo: string) => (await api.post<{ ok: true }>(`/embalaje/etiquetas/${id}/restaurar`, { motivo })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['embalaje', 'etiquetas'] }),
  });
}

export type TramoVencimiento = 'sin_fecha' | 'vencida' | 'hoy' | 'd1_3' | 'd4_7' | 'd8_15' | 'mas';
export interface FilaPorVencer {
  id: string;
  tipo: 'desposte' | 'acondicionamiento';
  codigo: string | null;
  lote: string;
  cliente: string;
  productoCodigo: string;
  productoNombre: string;
  categoria: string | null;
  tienda: string;
  bodega: string | null;
  canastillaId: string | null;
  canastilla: number | null;
  /** Sin canastilla o canastilla abierta: no cuenta en inventario. */
  pendiente: boolean;
  retoma: boolean;
  pieza: number;
  empaque: string;
  conservacion: string;
  netoKg: number;
  fechaEmpaque: string;
  fechaVencimiento: string | null;
  /** Días hasta el vencimiento; negativo = vencida; null = sin fecha. */
  dias: number | null;
  tramo: TramoVencimiento;
  edadDias: number;
  /** % de vida útil consumida (0–100). */
  vidaPct: number | null;
  /** Lo que diría la regla del cliente (empaque + días según conservación). */
  vencimientoEsperado: string | null;
  reglaDistinta: boolean;
  sinRegla: boolean;
  estado: 'vencida' | 'por_vencer' | 'sin_fecha';
}
export interface TramoResumen {
  etiquetas: number;
  kg: number;
  canastillas: number;
}
export interface SalioJusta {
  id: string;
  tipo: string;
  codigo: string | null;
  productoCodigo: string;
  productoNombre: string;
  netoKg: number;
  dc: number;
  cliente: string;
  despachadaAt: string;
  fechaVencimiento: string;
  diasAlSalir: number;
}
export interface FefoRoto {
  productoCodigo: string;
  productoNombre: string;
  vencMinInventario: string;
  piezasInventario: number;
  piezasDespachadas: number;
  vencMinDespachado: string;
  ultimaSalida: string;
}
export interface ProyeccionDia {
  fecha: string;
  dias: number;
  etiquetas: number;
  kg: number;
  productos: { producto: string; etiquetas: number; kg: number }[];
}
export interface ClientePorVencer {
  cliente: string;
  etiquetas: number;
  kg: number;
  vencidas: number;
  kgVencidos: number;
  tresDias: number;
  kgTresDias: number;
  bodegas: string[];
}

export interface EtiquetasPorVencer {
  hoy: string;
  dias: number;
  cliente: string | null;
  clientes: string[];
  bodegas: string[];
  filas: FilaPorVencer[];
  tramos: Record<Exclude<TramoVencimiento, 'sin_fecha'>, TramoResumen>;
  sinFecha: FilaPorVencer[];
  reglaDistinta: FilaPorVencer[];
  fefo: { salieronJustas: SalioJusta[]; roto: FefoRoto[] };
  proyeccion: ProyeccionDia[];
  porCliente: ClientePorVencer[];
  totales: { etiquetas: number; vencidas: number; porVencer: number; kg: number; kgVencidos: number; canastillas: number; sinFecha: number; reglaDistinta: number; pendientes: number; retoma: number };
}

export function useEtiquetasPorVencer(dias: string, cliente: string) {
  return useQuery({
    queryKey: ['embalaje', 'etiquetas', 'por-vencer', dias, cliente],
    queryFn: async () => (await api.get<EtiquetasPorVencer>('/embalaje/etiquetas/por-vencer', { params: { dias: dias || undefined, cliente: cliente || undefined } })).data,
    placeholderData: keepPreviousData,
    refetchInterval: 120_000,
  });
}
/* 07.5 Etiquetas pendientes 2.0: paquetes impresos que no quedaron en una canastilla cerrada. */
export interface EtiquetaPendiente {
  id: string;
  tipo: 'desposte' | 'acondicionamiento';
  codigo: string | null;
  pieza: number;
  productoCodigo: string;
  productoNombre: string;
  tienda: string;
  empaque: string;
  netoKg: number;
  estacion: string | null;
  impresa: boolean;
  canastillaId: string | null;
  /** Número de la canastilla abierta en que quedó; null = suelta. */
  canastilla: number | null;
  usuario: string;
  fecha: string;
  /** Horas desde que se imprimió. */
  horas: number;
}

export interface CanastillaPendiente {
  id: string;
  numero: number;
  productoCodigo: string;
  productoNombre: string;
  piezas: number;
  kg: number;
  /** Unds por caja del producto para el cliente (null = sin regla). */
  capacidad: number | null;
  estacion: string | null;
  ultima: string;
  horas: number;
  sugerencia: string;
}

export interface OrdenPendiente {
  ordenId: string;
  orden: string;
  tipo: 'desposte' | 'acondicionamiento';
  cliente: string;
  activa: boolean;
  estado: string;
  unds: number;
  kg: number;
  sinCanastilla: number;
  canastillasAbiertas: number;
  mayorHoras: number;
  grave: boolean;
  sugerencia: string;
  estaciones: string[];
  operarios: string[];
  canastillas: CanastillaPendiente[];
  etiquetas: EtiquetaPendiente[];
}

export interface CanastillaVacia {
  id: string;
  tipo: 'desposte' | 'acondicionamiento';
  orden: string;
  ordenActiva: boolean;
  cliente: string;
  numero: number;
  productoCodigo: string;
  productoNombre: string;
  estacion: string | null;
  creadaAt: string;
  horas: number;
}

export interface PendienteHistorico {
  id: string;
  tipo: 'desposte' | 'acondicionamiento';
  codigo: string | null;
  orden: string;
  cliente: string;
  productoCodigo: string;
  productoNombre: string;
  netoKg: number;
  estacion: string | null;
  operario: string;
  eliminadaPor: string;
  motivo: string | null;
  creadaAt: string;
  eliminadaAt: string;
}

export interface EtiquetasPendientes {
  ordenes: OrdenPendiente[];
  vacias: CanastillaVacia[];
  historico: { etiquetas: PendienteHistorico[]; porOrden: { clave: string; etiquetas: number; kg: number }[]; porEstacion: { clave: string; etiquetas: number; kg: number }[]; porOperario: { clave: string; etiquetas: number; kg: number }[]; totales: { etiquetas: number; kg: number } };
  totales: { ordenes: number; etiquetas: number; kg: number; sueltas: number; canastillasAbiertas: number; ordenesCerradas: number; mayorHoras: number; vacias: number };
}

export function useEtiquetasPendientes() {
  return useQuery({
    queryKey: ['embalaje', 'etiquetas', 'pendientes'],
    queryFn: async () => (await api.get<EtiquetasPendientes>('/embalaje/etiquetas/pendientes')).data,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

const invalidarPendientes = (qc: ReturnType<typeof useQueryClient>) => void Promise.all([qc.invalidateQueries({ queryKey: ['embalaje', 'etiquetas'] }), qc.invalidateQueries({ queryKey: ['inventario'] }), qc.invalidateQueries({ queryKey: ['informes'] }), qc.invalidateQueries({ queryKey: ['ordenes-produccion'] })]);

/** Elimina varias etiquetas pendientes con un solo PIN y motivo (eliminación 2.0). */
export function useEliminarPendientes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { ids: string[]; pin: string; motivo: string }) => (await api.post<{ eliminadas: number; errores: { id: string; error: string }[] }>('/embalaje/etiquetas/pendientes/eliminar', input)).data,
    onSuccess: () => invalidarPendientes(qc),
  });
}

/** 2.0: cierra una canastilla abierta con piezas (como la estación). */
export function useCerrarCanastillaPendiente() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { canastillaId: string; pin: string }) => (await api.post<{ ok: true; numero: number; unds: number; netoKg: number; brutoKg: number }>(`/embalaje/etiquetas/pendientes/canastillas/${input.canastillaId}/cerrar`, { pin: input.pin })).data,
    onSuccess: () => invalidarPendientes(qc),
  });
}

/** 2.0: borra canastillas abiertas vacías. */
export function useLimpiarCanastillasVacias() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { ids: string[]; pin: string }) => (await api.post<{ borradas: number; errores: { id: string; error: string }[] }>('/embalaje/etiquetas/pendientes/canastillas/limpiar', input)).data,
    onSuccess: () => invalidarPendientes(qc),
  });
}