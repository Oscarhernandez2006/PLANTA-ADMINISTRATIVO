import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/* 08A Despacho → 08.1 Listar / 08.2 Registrar / 08.3 Editar información (órdenes de despacho DC)
 * y Guías de transporte. Misma tabla que la estación: la DC se abre aquí (o en la estación) y la
 * estación la llena y la cierra; al cerrarla queda "alistada" con su remisión. */

export type TipoDespacho = 'caliente' | 'frio' | 'posta';
export type EstadoDC = 'activo' | 'inactivo' | 'facturado';

export const TIPO_DESPACHO: Record<TipoDespacho, { label: string; corto: string; descripcion: string; informe: string }> = {
  caliente: { label: 'Despacho caliente', corto: 'Caliente', descripcion: 'canales recién sacrificadas, al salir del beneficio', informe: '/despacho/informe-canales/caliente' },
  frio: { label: 'Despacho frío', corto: 'Frío', descripcion: 'canales de las cavas, pesadas en frío', informe: '/despacho/informe-canales/frio' },
  posta: { label: 'Despacho posta', corto: 'Posta', descripcion: 'productos empacados: canastillas y etiquetas', informe: '/despacho/informe-productos' },
};

export const ESTADOS_DC: Record<EstadoDC, { label: string; descripcion: string; clase: string }> = {
  activo: { label: 'Activa', descripcion: 'abierta, se muestra en la estación', clase: 'bg-amber-100 text-amber-900' },
  inactivo: { label: 'Inactiva', descripcion: 'no se muestra en la estación', clase: 'bg-muted text-muted-foreground' },
  facturado: { label: 'Alistada', descripcion: 'cerrada desde la estación con su remisión', clase: 'bg-emerald-100 text-emerald-800' },
};

export interface FiltroOrdenes {
  desde: string;
  hasta: string;
  cliente: string;
  tipo: '' | TipoDespacho;
}

export interface FilaOrdenDC {
  id: string;
  dc: number;
  tipo: TipoDespacho;
  fechaRegistro: string;
  fecha: string;
  cliente: string;
  clienteNit: string | null;
  tienda: string | null;
  destino: string | null;
  estado: EstadoDC;
  cerradaAt: string | null;
  creadaAt: string;
  creadaPor: string;
  empaques: number;
  unds: number;
  canales: number;
  productos: number;
  recibidas: number;
  kg: number;
  arrumes: number;
  operarios: number;
  guia: string | null;
  guiaPlaca: string | null;
  guiaConductor: string | null;
  remisiones: number;
  sinGuia: number;
  /* 2.0 */
  estadoReal: EstadoRealDC;
  avisos: AvisoDC[];
  tiempos: TiemposOrdenDC;
  /** La estación la creó pasada la medianoche y guardó la fecha de registro del día anterior. */
  registroDesfasado: boolean;
  /** Registrada para una fecha de proceso posterior. */
  programada: boolean;
}

export type EstadoRealDC = 'abierta_vacia' | 'en_alistamiento' | 'alistada_sin_guia' | 'alistada' | 'inactiva';
export interface AvisoDC {
  texto: string;
  grave: boolean;
}
export interface TiemposOrdenDC {
  creadaAt: string;
  primera: string | null;
  ultima: string | null;
  cerradaAt: string | null;
  /** Minutos entre registrar la orden y el primer empaque. */
  esperaMin: number | null;
  /** Minutos entre el primer y el último empaque. */
  minutosAlistamiento: number | null;
  /** Minutos entre registrar y cerrar. */
  minutosTotal: number | null;
  /** Minutos entre cerrar y asignar la guía. */
  minutosHastaGuia: number | null;
  empaquesHora: number | null;
}
export type PorTipoDC = Record<TipoDespacho, { ordenes: number; empaques: number; kg: number }>;
export interface ResumenOrdenesDC {
  ordenes: number;
  empaques: number;
  kg: number;
  porTipo: PorTipoDC;
  abiertas: number;
  sinGuia: number;
  avisos: number;
  graves: number;
  desfasadas: number;
  anuladas: number;
  saltos: number;
}
export interface DiaOrdenesDC {
  fecha: string;
  ordenes: number;
  empaques: number;
  kg: number;
  abiertas: number;
  sinGuia: number;
  avisos: number;
  porTipo: PorTipoDC;
  clientes: number;
  primera: string | null;
  ultima: string | null;
  ordenesIds: string[];
}
export interface ClienteTipoDC {
  cliente: string;
  tipo: TipoDespacho;
  ordenes: number;
  empaques: number;
  kg: number;
  sinGuia: number;
  alistamientoProm: number | null;
}
export interface AnuladaDC {
  id: string;
  dc: number;
  tipo: TipoDespacho;
  estado: EstadoDC;
  fecha: string;
  creadaAt: string;
  anuladaAt: string;
  cliente: string;
  creadaPor: string;
  registros: number;
}
export interface PersonalDespacho {
  id: string;
  nombre: string;
  ordenes: number;
  empaques: number;
  kg: number;
}

export interface ListaOrdenesDC {
  desde: string;
  hasta: string;
  hoy: string;
  cliente: string | null;
  tipo: TipoDespacho | null;
  clientes: string[];
  filas: FilaOrdenDC[];
  resumen: ResumenOrdenesDC;
  porDia: DiaOrdenesDC[];
  porClienteTipo: ClienteTipoDC[];
  tiempos: { alistamientoProm: number | null; alistamientoMax: number | null; esperaProm: number | null; esperaMax: number | null; cierreProm: number | null; cierreMax: number | null; guiaProm: number | null };
  personal: PersonalDespacho[];
  anuladas: AnuladaDC[];
  /** DC que no están ni activas ni anuladas en el rango (otra fecha de proceso). */
  saltos: number[];
}

const BASE = '/despacho/ordenes';
const filtroParams = (f: FiltroOrdenes) => ({ desde: f.desde, hasta: f.hasta, cliente: f.cliente || undefined, tipo: f.tipo || undefined });
export const filtroValido = (f: { desde: string; hasta: string }) => /^\d{4}-\d{2}-\d{2}$/.test(f.desde) && /^\d{4}-\d{2}-\d{2}$/.test(f.hasta) && f.desde <= f.hasta;

export function useOrdenesDespacho(f: FiltroOrdenes, para: 'listar' | 'editar' = 'listar') {
  return useQuery({
    queryKey: ['despacho', 'ordenes', para, f],
    queryFn: async () => (await api.get<ListaOrdenesDC>(para === 'editar' ? `${BASE}/editar` : BASE, { params: filtroParams(f) })).data,
    enabled: filtroValido(f),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export interface GuiaBreve {
  id: string;
  codigo: string;
  placa: string;
  conductor: string;
}

export interface RemisionDC {
  pickingId: string | null;
  codigo: string;
  tienda: string | null;
  ocNumero: string | null;
  empaques: number;
  guia: GuiaBreve | null;
}

export interface DetalleOrdenDC {
  id: string;
  dc: number;
  tipo: TipoDespacho;
  fechaRegistro: string;
  fecha: string;
  estado: EstadoDC;
  alistada: boolean;
  cerradaAt: string | null;
  creadaAt: string;
  creadaPor: string;
  cliente: { id: string; concepto: string; nit: string | null };
  tienda: { id: string; codigo: string; nombre: string } | null;
  destino: string | null;
  registrado: { canales: number; productos: number; recibidas: number; preordenes: number; empaques: number; kg: number };
  remisiones: RemisionDC[];
  preordenes: { id: string; tienda: string | null; ocNumero: string | null; estado: 'en_curso' | 'terminado'; empaques: number }[];
  /* 2.0 */
  estadoReal: EstadoRealDC;
  avisos: AvisoDC[];
  tiempos: TiemposOrdenDC;
  registroDesfasado: boolean;
  programada: boolean;
  contenido: {
    canales: { piezas: number; animales: number; lotes: number[]; cavas: string[]; calienteKg: number; frioKg: number | null; mermaPct: number | null; sinPesoFrio: number; recibidas: number; recibidasKg: number };
    productos: { empaques: number; unds: number; kg: number; productos: number; porOrigen: { origen: string; empaques: number; unds: number; kg: number }[]; arrumes: { numero: number | null; empaques: number; esperadoKg: number; brutoKg: number | null; difKg: number | null; fuera: boolean; terminadoAt: string }[]; arrumesFuera: number; arrumesDifKg: number };
  };
  personal: { id: string; nombre: string; empaques: number; kg: number; primera: string; ultima: string }[];
  linea: { fecha: string; usuario: string; accion: 'creada' | 'pistoleo' | 'arrume' | 'cerrada' | 'guia' | string; detalle: string }[];
  guia: { id: string; codigo: string; placa: string; conductor: string; fecha: string; creadaAt: string; creadaPor: string } | null;
}

export function useDetalleOrdenDC(id: string | undefined) {
  return useQuery({
    queryKey: ['despacho', 'ordenes', 'detalle', id],
    queryFn: async () => (await api.get<DetalleOrdenDC>(`${BASE}/${id}`)).data,
    enabled: !!id,
    // La estación registra en vivo: se refresca sola mientras la vista está abierta.
    refetchInterval: 15_000,
  });
}

export interface TiendaCandidata {
  id: string;
  codigo: string;
  nombre: string;
  /** Cuántas DC se le han registrado y la última fecha de proceso (para "recientes"). */
  dcs: number;
  ultima: string | null;
}
export interface PuntoEnvioCandidato {
  id: string;
  razonSocial: string;
  municipio: string | null;
  departamento: string | null;
  direccion: string | null;
}
export interface ClienteCandidato {
  id: string;
  nit: string | null;
  concepto: string;
  tiendas: TiendaCandidata[];
  puntosEnvio: PuntoEnvioCandidato[];
}

export interface CandidatosDC {
  fecha: string;
  manana: string;
  siguiente: number;
  clientes: ClienteCandidato[];
}

/** Contexto del cliente al registrar: abiertas, última, inventario listo para despachar, sin guía. */
export interface ContextoDC {
  hoy: string;
  abiertas: { id: string; dc: number; tipo: TipoDespacho; fecha: string; destino: string | null; creadaAt: string; creadaPor: string; empaques: number; horas: number }[];
  ultima: { id: string; dc: number; tipo: TipoDespacho; fecha: string; destino: string | null; estado: EstadoDC; empaques: number; kg: number; minutosAlistamiento: number | null; minutosTotal: number | null } | null;
  recientes: { id: string; dc: number; tipo: TipoDespacho; fecha: string; destino: string | null; estado: EstadoDC; empaques: number; kg: number }[];
  tiendasUltimaJornada: { fecha: string | null; tiendas: string[] };
  inventario: {
    posta: { canastillas: number; kg: number; porTienda: { tiendaId: string | null; tienda: string; canastillas: number; kg: number; diasMasVieja: number | null }[] };
    frio: { piezas: number; kg: number; diasMax: number | null; lotes: number };
    caliente: { lotes: number; animales: number };
  };
  sinGuia: { id: string; dc: number; tipo: TipoDespacho; fecha: string }[];
}

export function useContextoDC(clienteId: string, tipo: TipoDespacho | '') {
  return useQuery({
    queryKey: ['despacho', 'ordenes', 'contexto', clienteId, tipo],
    queryFn: async () => (await api.get<ContextoDC>(`${BASE}/contexto`, { params: { clienteId, tipo: tipo || undefined } })).data,
    enabled: !!clienteId,
    staleTime: 15_000,
  });
}

/** Registradas hoy (o para hoy) con estado real: para ver que la estación las tomó. */
export interface RegistradaHoy {
  id: string;
  dc: number;
  tipo: TipoDespacho;
  fecha: string;
  cliente: string;
  destino: string | null;
  creadaAt: string;
  creadaPor: string;
  estado: EstadoDC;
  cerradaAt: string | null;
  empaques: number;
  kg: number;
  guia: string | null;
  estadoReal: EstadoRealDC;
  avisos: AvisoDC[];
  tiempos: TiemposOrdenDC;
  registroDesfasado: boolean;
  programada: boolean;
}
export function useRegistradasHoy() {
  return useQuery({
    queryKey: ['despacho', 'ordenes', 'hoy'],
    queryFn: async () => (await api.get<{ hoy: string; filas: RegistradaHoy[] }>(`${BASE}/hoy`)).data,
    refetchInterval: 15_000,
  });
}

export function useCandidatosDC() {
  return useQuery({
    queryKey: ['despacho', 'ordenes', 'candidatos'],
    queryFn: async () => (await api.get<CandidatosDC>(`${BASE}/candidatos`)).data,
    refetchInterval: 20_000,
  });
}

export interface OrdenDCCreada {
  id: string;
  dc: number;
  tipo: TipoDespacho;
  cliente: string;
  tienda: string | null;
  puntoEnvio: string | null;
  fecha: string;
  estado: EstadoDC;
}

export interface CrearOrdenDCInput {
  tipo: TipoDespacho;
  clienteId: string;
  tiendaId?: string | null;
  puntoEnvioId?: string | null;
  status: 'activo' | 'inactivo';
  processDate?: 'hoy' | 'manana';
  /** Ya vio la orden igual abierta y quiere otra. */
  confirmado?: boolean;
}

export function useCrearOrdenDC() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CrearOrdenDCInput) => (await api.post<OrdenDCCreada>(BASE, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['despacho'] }),
  });
}

export interface CrearLoteDCInput {
  clienteId: string;
  tiendaIds: string[];
  processDate?: 'hoy' | 'manana';
  confirmado?: boolean;
}
export interface LoteDCCreado {
  cliente: string;
  fecha: string;
  tipo: 'posta';
  ordenes: { id: string; dc: number; tienda: string }[];
}
export function useCrearLoteDC() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CrearLoteDCInput) => (await api.post<LoteDCCreado>(`${BASE}/lote`, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['despacho'] }),
  });
}

/** El servidor pide confirmación cuando ya hay una orden igual abierta. */
export function duplicadasDe(err: unknown): { message: string; duplicadas: { dc: number; tienda?: string; empaques?: number }[] } | null {
  const data = (err as { response?: { data?: { codigo?: string; message?: string; duplicadas?: { dc: number; tienda?: string; empaques?: number }[] } } })?.response?.data;
  return data?.codigo === 'DUPLICADA' ? { message: data.message ?? 'Ya hay una orden igual abierta.', duplicadas: data.duplicadas ?? [] } : null;
}

export interface OrdenDCParaEditar extends DetalleOrdenDC {
  puedeCambiarCliente: boolean;
  puedeCambiarTienda: boolean;
  puedeCambiarFecha: boolean;
  puedeCambiarPunto: boolean;
  puedeCambiarEstado: boolean;
  /** Alistada sin guía de transporte: se puede volver a abrir (estado activo). */
  puedeReabrir: boolean;
  /** Sin registros ni pre-órdenes y no alistada. */
  puedeAnular: boolean;
  /** Activa, con registros y sin arrumes abiertos. */
  puedeCerrar: boolean;
  arrumesAbiertos: number;
  preordenesIncompletas: number;
  sinPesoFrio: number;
  remisionesConGuia: number;
  puntoEnvioId: string | null;
  /** Por qué no se puede cambiar cada cosa (null = se puede). */
  porque: Record<'cliente' | 'tienda' | 'fecha' | 'punto' | 'estado' | 'anular' | 'cerrar', string | null>;
  /** Ayer, hoy y mañana. */
  fechasPermitidas: string[];
  hoy: string;
  clientes: ClienteCandidato[];
}

export function useOrdenDCParaEditar(id: string | undefined) {
  return useQuery({
    queryKey: ['despacho', 'ordenes', 'editar', id],
    queryFn: async () => (await api.get<OrdenDCParaEditar>(`${BASE}/editar/${id}`)).data,
    enabled: !!id,
  });
}

export interface EditarOrdenDCInput {
  tipo?: TipoDespacho;
  clienteId?: string;
  tiendaId?: string | null;
  status?: 'activo' | 'inactivo';
  processDate?: string;
  puntoEnvioId?: string | null;
  motivo?: string;
}

export function useAnularOrdenDC(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { pin: string; motivo: string }) => (await api.post<{ ok: true; dc: number }>(`${BASE}/editar/${id}/anular`, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['despacho'] }),
  });
}
export function useCerrarOrdenDC(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { pin: string; motivo?: string; puntoEnvioId?: string | null; confirmarSinPesoFrio?: boolean }) => (await api.post<{ ok: true; dc: number; remisiones: number }>(`${BASE}/editar/${id}/cerrar`, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['despacho'] }),
  });
}
export interface ResultadoLoteDC {
  ok: { id: string; dc: number }[];
  errores: { id: string; dc: number | null; error: string }[];
}
export function useLoteOrdenesDC(accion: 'cerrar' | 'anular') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { ids: string[]; pin: string; motivo?: string }) => (await api.post<ResultadoLoteDC>(`${BASE}/editar/${accion}-lote`, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['despacho'] }),
  });
}
/** El servidor pide confirmación cuando hay canales sin peso en frío. */
export function sinPesoFrioDe(err: unknown): number | null {
  const data = (err as { response?: { data?: { codigo?: string; sinPesoFrio?: number } } })?.response?.data;
  return data?.codigo === 'SIN_PESO_FRIO' ? (data.sinPesoFrio ?? 0) : null;
}

export function useEditarOrdenDC(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: EditarOrdenDCInput) => (await api.patch<OrdenDCParaEditar>(`${BASE}/editar/${id}`, input)).data,
    onSuccess: (data) => {
      qc.setQueryData(['despacho', 'ordenes', 'editar', id], data);
      void qc.invalidateQueries({ queryKey: ['despacho'] });
    },
  });
}

/* ── Guías de transporte ── */

const GUIAS = '/despacho/guias-transporte';

export interface GuiaTransporte {
  id: string;
  numero: number;
  anio: number;
  codigo: string;
  fecha: string;
  tipoVehiculo: string;
  placa: string;
  conductor: string;
  cedula: string | null;
  observacion: string | null;
  creadaAt: string;
  creadaPor: string;
  destino: string | null;
  ordenes: { id: string; dc: number; tipo: TipoDespacho; estado: EstadoDC; cliente: string; destino: string | null; remisiones: { pickingId: string | null; codigo: string; tienda: string | null }[] }[];
}

export interface FiltroGuias {
  desde: string;
  hasta: string;
  buscar: string;
}

export function useGuiasTransporte(f: FiltroGuias) {
  return useQuery({
    queryKey: ['despacho', 'guias', f],
    queryFn: async () => (await api.get<{ desde: string; hasta: string; buscar: string | null; filas: GuiaTransporte[] }>(GUIAS, { params: { desde: f.desde, hasta: f.hasta, buscar: f.buscar || undefined } })).data,
    enabled: filtroValido(f),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export interface OrdenSinGuia {
  id: string;
  dc: number;
  tipo: TipoDespacho;
  cerradaAt: string;
  cliente: string;
  clienteNit: string | null;
  destino: string | null;
  empaques: number;
  remisiones: { pickingId: string; codigo: string; tienda: string | null; ocNumero: string | null; empaques: number; conGuia: boolean }[];
}

export interface CandidatosGuia {
  fecha: string;
  siguiente: { numero: number; codigo: string };
  tiposVehiculo: string[];
  ordenes: OrdenSinGuia[];
}

export function useCandidatosGuia(activo: boolean) {
  return useQuery({
    queryKey: ['despacho', 'guias', 'candidatos'],
    queryFn: async () => (await api.get<CandidatosGuia>(`${GUIAS}/candidatos`)).data,
    enabled: activo,
    refetchInterval: activo ? 20_000 : false,
  });
}

export interface CrearGuiaInput {
  canalDispatchOrderId: string;
  pickingIds?: string[];
  tipoVehiculo: string;
  placa: string;
  conductor: string;
  cedula?: string;
  observacion?: string;
}

export function useCrearGuia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CrearGuiaInput) => (await api.post<GuiaTransporte>(GUIAS, input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['despacho'] }),
  });
}

export function useEliminarGuia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, pin }: { id: string; pin: string }) => (await api.delete<{ ok: true; codigo: string; ordenes: string[] }>(`${GUIAS}/${id}`, { data: { pin } })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['despacho'] }),
  });
}

export interface RemisionGuia {
  id: string;
  pickingId: string | null;
  codigo: string;
  dc: number;
  tipo: TipoDespacho;
  fecha: string;
  cerradaAt: string;
  cliente: { razonSocial: string; nit: string | null };
  destino: { puntoEnvio: boolean; razonSocial: string; nit: string | null; telefono: string | null; direccion: string | null; municipio: string | null; departamento: string | null; tienda: { codigo: string | null; nombre: string | null; ocNumero: string | null } | null };
  despachador: string;
  fechasSacrificio: string[];
  items: { producto: string; lote: string; especie: string | null; unds: number; kg: number; fechaSacrificio: string | null }[];
}

export interface DocumentoGuia {
  guia: GuiaTransporte;
  planta: { razonSocial: string; invima: string | null };
  remisiones: RemisionGuia[];
}

export const cargarDocumentoGuia = async (id: string) => (await api.get<DocumentoGuia>(`${GUIAS}/${id}/documento`)).data;
export const cargarRemisionCanales = async (id: string) => (await api.get<RemisionGuia>(`${BASE}/${id}/remision-canales`)).data;
