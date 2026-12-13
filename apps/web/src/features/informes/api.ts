import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { TipoInforme } from './tipo-informe';

export interface FilaSacrificio {
  ob: number;
  fecha: string;
  cliente: string;
  proveedor: string | null;
  procedencia: string | null;
  guias: string[];
  animales: number;
  machos: number;
  hembras: number;
  sacrificados: number;
  pieles: number;
  kgPiel: number;
  piezas: number;
  /** Animales con al menos una canal pesada. */
  conCanal: number;
  kgPie: number;
  kgCanal: number;
  rendimiento: number | null;
  /** Rendimiento histórico del proveedor (120 días antes del rango) y con cuántas órdenes. */
  referenciaProveedor: { rendimiento: number; ordenes: number } | null;
  estado: string;
  cerrada: boolean;
  pielesCerrada: boolean;
  /** Horas que lleva activa (null si ya no está activa). */
  horasAbierta: number | null;
  /** Reses tumbadas o canales pesadas en ráfaga: la orden se digitó después desde planilla. */
  digitadaPosterior: boolean;
  observaciones: string | null;
}

export interface ResumenPeriodo {
  desde: string;
  hasta: string;
  ordenes: number;
  reses: number;
  kgPie: number;
  kgCanal: number;
  kgPiel: number;
  rendimiento: number | null;
}

export interface InformeSacrificio {
  desde: string;
  hasta: string;
  cliente: string | null;
  clientes: string[];
  /** Periodo anterior de la misma duración (para las variaciones del panel). */
  anterior: ResumenPeriodo;
  filas: FilaSacrificio[];
}

export interface FiltroSacrificio {
  desde: string;
  hasta: string;
  cliente: string;
}

export type CanalAnimalTipo = 'vaca' | 'novilla' | 'toro' | 'novillo' | 'bufalo' | 'bufala';
export type CanalTipo = 'canal_completa' | 'media_canal' | 'media_canal_con_cola' | 'media_canal_sin_cola';
export type CanalPiezaTipo = 'canal' | 'cizq' | 'cder';

export interface SacrificioAnimal {
  sequence: number;
  turno: number;
  /** Gancho = lote de la orden + turno diario (p. ej. 21-29). */
  gancho: string;
  /** Código del animal tomado en báscula en pie: año + semana ISO + consecutivo semanal (AASSTTTT). */
  codigo: string;
  guia: string | null;
  /** Referencia del ganado/finca digitada en Peso en Camión. */
  referencia: string | null;
  proveedor: string | null;
  procedencia: string | null;
  lote: string | null;
  tipo: string | null;
  /** Sexo de báscula en pie (MACHO/HEMBRA), aparte de la clasificación de la canal. */
  sexo: string | null;
  canalAnimalTipo: CanalAnimalTipo | null;
  canalTipo: CanalTipo | null;
  conCola: boolean | null;
  piezas: { pieza: CanalPiezaTipo; turno: number | null; pesoKg: number; destino: string | null; cava: string | null; observacion: string | null }[];
  stunnedAt: string;
  pepKg: number | null;
  pecKg: number | null;
  /** Peso en frío (kg) = peso de despacho de la canal. */
  pecfKg: number | null;
  pielKg: number | null;
  rendimiento: number | null;
  mermaFrioKg: number | null;
  /** Orden en la que salió la canal (OD a proceso o DC de canales), si ya se despachó. */
  ordenDespacho: string | null;
  /** Cliente de la orden de despacho en la que salió la canal. */
  clienteDespacho: string | null;
  observacion: string | null;
  /** Cava de Canal Caliente. */
  ubicacion: string | null;
  destino: string | null;
}

export interface DetalleSacrificio {
  id: string;
  reference: number;
  date: string;
  status: string;
  cliente: string;
  clienteNit: string | null;
  guias: string[];
  /** Guías de movilización con su proveedor y procedencia (código - nombre). */
  guiasDetalle: { guia: string; referencia: string | null; proveedor: string | null; procedencia: string | null }[];
  finca: string | null;
  animalCount: number;
  observaciones: string | null;
  pielesCerrada: boolean;
  canalCalienteCerrada: boolean;
  animales: SacrificioAnimal[];
  /** Últimas 5 órdenes anteriores del mismo proveedor, para comparar esta remesa. */
  historicoProveedor: {
    proveedor: string;
    ordenes: { ob: number; fecha: string; finca: string | null; reses: number; rendimiento: number; pepProm: number }[];
    reses: number;
    rendimiento: number;
    pepProm: number | null;
    pecProm: number | null;
    pielPct: number | null;
  } | null;
  totales: {
    animales: number;
    pepKg: number;
    pecKg: number;
    pecfKg: number;
    pielKg: number;
    seboKg: number;
    promedioKg: number | null;
    rendimiento: number | null;
  };
}
/** Detalle por animal de una orden de beneficio. */
export function useDetalleSacrificio(ob: number | null) {
  return useQuery({
    queryKey: ['informes', 'sacrificio', 'detalle', ob],
    queryFn: async () => {
      const { data } = await api.get<DetalleSacrificio>(`/informes/sacrificio/${ob}`);
      return data;
    },
    enabled: ob != null && ob > 0,
    staleTime: 30_000,
  });
}

/** 02.0 Informe sacrificio: órdenes de beneficio por rango de fecha de proceso y cliente. */
export function useInformeSacrificio(filtro: FiltroSacrificio) {
  return useQuery({
    queryKey: ['informes', 'sacrificio', filtro],
    queryFn: async () => {
      const { data } = await api.get<InformeSacrificio>('/informes/sacrificio', {
        params: { desde: filtro.desde, hasta: filtro.hasta, cliente: filtro.cliente || undefined },
      });
      return data;
    },
    staleTime: 30_000,
  });
}

/* 02.0 Informe consolidado histórico: una fila por lote de sacrificio (histórico de beneficio). */

export interface FilaConsolidado {
  id: string;
  fecha: string;
  proveedor: string | null;
  firmador: string | null;
  cliente: string | null;
  procedencia: string | null;
  municipio: string | null;
  guia: string | null;
  lote: number | null;
  novillo: number;
  novilla: number;
  vaca: number;
  toro: number;
  bufalo: number;
  totales: number;
  pielKg: number | null;
  pepKg: number | null;
  pecKg: number | null;
  promKg: number | null;
  rendimiento: number | null;
  /** Generada desde una orden de beneficio de SIGPRO (no importada del Excel). */
  deOrden: boolean;
  /** OB No. cuando viene de una orden de SIGPRO. */
  ob: number | null;
  /** Correcciones hechas desde el informe. */
  ediciones: number;
}

export interface FiltroConsolidado {
  desde: string;
  hasta: string;
  firmador: string;
  proveedor: string;
  cliente: string;
  municipio: string;
}

export interface ResumenConsolidado {
  desde: string;
  hasta: string;
  lotes: number;
  reses: number;
  kgPie: number;
  kgCanal: number;
  kgPiel: number;
  rendimiento: number | null;
  promKg: number | null;
}

export interface MesConsolidado {
  anio: number;
  mes: number;
  lotes: number;
  reses: number;
  novillo: number;
  novilla: number;
  vaca: number;
  toro: number;
  bufalo: number;
  kgPie: number;
  kgCanal: number;
  rendimiento: number | null;
}

export interface AcumuladoConsolidado {
  nombre: string;
  reses: number;
  kgCanal: number;
}

export interface ProyeccionConsolidado {
  anio: string;
  ultimaFecha: string;
  resesALaFecha: number;
  kgCanalALaFecha: number;
  resesPorDia: number;
  kgCanalPorDia: number;
  diasRestantes: number;
  resesProyectadas: number;
  kgCanalProyectado: number;
}

export interface InformeConsolidado {
  desde: string;
  hasta: string;
  filtros: { firmador: string | null; proveedor: string | null; cliente: string | null; municipio: string | null };
  opciones: { firmadores: string[]; proveedores: string[]; clientes: string[]; municipios: string[] };
  filas: FilaConsolidado[];
  /** Periodo anterior de la misma duración (mismos filtros). */
  anterior: ResumenConsolidado;
  /** Mismo rango del año anterior. */
  anioAnterior: ResumenConsolidado;
  /** Acumulados del periodo anterior por firmador, proveedor y municipio (para el ranking). */
  anteriorPor: { firmador: AcumuladoConsolidado[]; proveedor: AcumuladoConsolidado[]; municipio: AcumuladoConsolidado[] };
  /** Serie mensual del año de `hasta` y del anterior. */
  mensual: MesConsolidado[];
  proyeccion: ProyeccionConsolidado | null;
}

export function useInformeConsolidado(filtro: FiltroConsolidado) {
  return useQuery({
    queryKey: ['informes', 'consolidado-historico', filtro],
    queryFn: async () => {
      const { data } = await api.get<InformeConsolidado>('/informes/consolidado-historico', {
        params: { desde: filtro.desde, hasta: filtro.hasta, firmador: filtro.firmador || undefined, proveedor: filtro.proveedor || undefined, cliente: filtro.cliente || undefined, municipio: filtro.municipio || undefined },
      });
      return data;
    },
    staleTime: 30_000,
  });
}

export interface EdicionConsolidado {
  id: string;
  campo: string;
  valorAnterior: string | null;
  valorNuevo: string | null;
  motivo: string | null;
  usuario: string;
  fecha: string;
}

export function useEdicionesConsolidado(id: string | null) {
  return useQuery({
    queryKey: ['informes', 'consolidado-historico', 'ediciones', id],
    queryFn: async () => (await api.get<EdicionConsolidado[]>(`/informes/consolidado-historico/${id}/ediciones`)).data,
    enabled: !!id,
  });
}

/** Campos corregibles de un lote del histórico (solo viajan los que cambian). */
export type EditarConsolidado = Partial<{
  fecha: string;
  proveedor: string | null;
  firmador: string | null;
  cliente: string | null;
  procedencia: string | null;
  municipio: string | null;
  guia: string | null;
  lote: number | null;
  novillo: number;
  novilla: number;
  vaca: number;
  toro: number;
  bufalo: number;
  pielKg: number | null;
  pepKg: number | null;
  pecKg: number | null;
  motivo: string;
}>;

export function useEditarConsolidado() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, cambios }: { id: string; cambios: EditarConsolidado }) => (await api.patch<{ cambios: number }>(`/informes/consolidado-historico/${id}`, cambios)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['informes', 'consolidado-historico'] }),
  });
}

/* Consultar por número de animal → trazabilidad completa del animal (código AASSTTTT). */

export interface PasoTrazabilidad {
  etapa: string;
  at: string | null;
  operario: string | null;
  datos: { etiqueta: string; valor: string }[];
  orden: number;
  estado: 'hecho' | 'pendiente' | 'sin_registro';
}

export interface PiezaTrazabilidad {
  pieza: CanalPiezaTipo;
  nombre: string;
  precinto: string;
  pesoKg: number;
  pesadaAt: string | null;
  operario: string | null;
  cava: string | null;
  bodega: string | null;
  dueno: string | null;
  destino: string | null;
  observaciones: string | null;
  salida: { tipo: 'OD' | 'DC'; numero: string; cliente: string; kg: number | null; at: string | null } | null;
  situacion: string;
}

export interface TrazabilidadAnimal {
  codigo: string;
  /** Precinto con el que se buscó, si no se buscó por código. */
  precinto: string | null;
  orden: { reference: number; date: string; cliente: string; clienteNit: string | null; status: string; animalCount: number; guias: string[]; observaciones: string | null };
  sequence: number;
  vecinos: { anterior: string | null; siguiente: string | null };
  identidad: {
    codigo: string;
    turno: number | null;
    gancho: string | null;
    tipo: string | null;
    canalTipo: CanalTipo | null;
    conCola: boolean | null;
    guia: string | null;
    procedencia: string | null;
    proveedor: string | null;
    corral: string | null;
    expendio: string | null;
    situacion: string;
  };
  pasos: PasoTrazabilidad[];
  piezas: PiezaTrazabilidad[];
  resumen: {
    pepKg: number | null;
    pecKg: number | null;
    pecfKg: number | null;
    pielKg: number | null;
    rendimiento: number | null;
    mermaFrioKg: number | null;
    orden: { pepProm: number | null; pecProm: number | null; pielProm: number | null; rendimiento: number | null; animalesPesados: number };
    tiempos: { basculaABoxMin: number | null; boxAPielMin: number | null; boxACanalMin: number | null };
  };
  /* 2.0 */
  companeros: CompaneroAnimal[];
  ranking: { rendimiento: Posicion | null; pepKg: Posicion | null; pielKg: Posicion | null };
  proveedor: { nombre: string; rendimiento: number | null; reses: number; lotes: number } | null;
  productosDesposte: { op: number; fecha: string | null; estado: string; etiquetas: number; kg: number; productos: { producto: string; etiquetas: number; kg: number }[] }[];
  avisos: { texto: string; grave: boolean }[];
}

export interface Posicion {
  posicion: number;
  de: number;
}

export interface CompaneroAnimal {
  sequence: number;
  codigo: string;
  turno: number;
  tipo: string | null;
  pepKg: number | null;
  pecKg: number | null;
  pielKg: number | null;
  rendimiento: number | null;
  situacion: string;
  actual: boolean;
}

/** Fila de una lista de animales (búsqueda por OB/guía/BP o consulta por lote). */
export interface FilaAnimalLista {
  codigo: string;
  ob: number;
  fecha: string;
  cliente: string;
  sequence: number;
  turno: number;
  guia: string | null;
  tipo: string | null;
  proveedor: string | null;
  pepKg: number | null;
  pecKg: number | null;
  pielKg: number | null;
  rendimiento: number | null;
  situacion: string;
}

export type ResultadoBusqueda = { tipo: 'animal'; codigo: string } | { tipo: 'lista'; titulo: string; animales: FilaAnimalLista[] };

export async function buscarAnimal(q: string) {
  return (await api.get<ResultadoBusqueda>('/informes/animal-buscar', { params: { q } })).data;
}

export type FilaLote = { entrada: string; error: string } | ({ entrada: string; error: null } & FilaAnimalLista);

export function useLoteAnimales() {
  return useMutation({ mutationFn: async (codigos: string[]) => (await api.post<{ filas: FilaLote[] }>('/informes/animal-lote', { codigos })).data });
}

export function useEnlaceAnimal() {
  return useMutation({ mutationFn: async (codigo: string) => (await api.post<{ token: string; codigo: string; vence: string }>(`/informes/animal/${codigo}/enlace`)).data });
}

export interface TrazabilidadPublica {
  codigo: string;
  orden: { reference: number; date: string; cliente: string };
  identidad: { tipo: string | null; canalTipo: CanalTipo | null; guia: string | null; procedencia: string | null; proveedor: string | null; situacion: string; turno: number | null };
  pasos: { etapa: string; at: string | null; estado: PasoTrazabilidad['estado']; datos: { etiqueta: string; valor: string }[] }[];
  piezas: { nombre: string; precinto: string; pesoKg: number; pesadaAt: string | null; situacion: string }[];
  resumen: { pepKg: number | null; pecKg: number | null; pielKg: number | null; rendimiento: number | null };
}

export function useTrazabilidadPublica(token: string) {
  return useQuery({ queryKey: ['publico', 'trazabilidad', token], queryFn: async () => (await api.get<TrazabilidadPublica>(`/publico/trazabilidad/${token}`)).data, enabled: !!token, retry: false });
}

/** Código del animal (8 dígitos) o precinto de la canal ({lote}-{turno}{1|2|3}{I|D}). */
export const ES_BUSQUEDA_ANIMAL = /^(\d{8}|\d{1,7}-\d{1,5}[123][ID]?)$/;

export function useTrazabilidadAnimal(codigo: string) {
  return useQuery({
    queryKey: ['informes', 'animal', codigo],
    queryFn: async () => {
      const { data } = await api.get<TrazabilidadAnimal>(`/informes/animal/${codigo}`);
      return data;
    },
    enabled: ES_BUSQUEDA_ANIMAL.test(codigo),
    retry: false,
    staleTime: 30_000,
  });
}

/* 01.6 Informe desposte / Informe acondicionamiento (mismas formas; ver tipo-informe.ts). */

export type EstadoRealOP = 'programada' | 'en_proceso' | 'etiquetada' | 'cerrada';
export type ProcesoAcond = 'porcionado' | 'inyectado';
export interface RangoRnd {
  min: number;
  max: number;
  graveMin: number;
  graveMax: number;
}
export interface AvisoOP {
  texto: string;
  grave: boolean;
}
export interface RangosDesposte {
  rendimiento: { min: number; max: number; graveMin: number; graveMax: number };
  eliminadasPct: { aviso: number; grave: number };
  horasSinActividad: number;
  horasAbierta: number;
}

export interface FilaDesposte {
  id: string;
  /** Número de la orden: OP en desposte, OC en acondicionamiento. */
  op: number;
  /** Número de la orden de traslado de M.P. a sala: OD en desposte, OT en acondicionamiento. */
  od: number;
  cliente: string;
  fecha: string;
  cerrada: boolean;
  estado: string;
  canales: number;
  kgEntrada: number;
  etiquetas: number;
  productos: number;
  kgEtiquetado: number;
  /** kg etiquetados / kg que entraron (balance de masa del desposte). */
  rendimiento: number | null;
  /* ---- 2.0 ---- */
  estadoReal?: EstadoRealOP;
  /** Acondicionamiento: inyectado / porcionado. */
  proceso?: ProcesoAcond | null;
  /** Rango normal del rendimiento de esta fila (depende del proceso en acondicionamiento). */
  rangoRnd?: RangoRnd;
  /** KPI del proceso en acondicionamiento (% de inyección o merma de porcionado). */
  kpi?: { nombre: string; valor: number } | null;
  otCompartida?: number;
  cerradaAt?: string | null;
  mermaKg?: number;
  eliminadas?: number;
  retomas?: number;
  sobrantes?: number;
  canastillas?: { cerradas: number; abiertas: number; trasladadas: number; despachadas: number };
  tiempos?: { primera: string | null; ultima: string | null; duracionMin: number | null; kgHora: number | null; etiquetasHora: number | null };
  estaciones?: number;
  operarios?: number;
  tiendas?: number;
  avisos?: AvisoOP[];
}

export interface InformeDesposte {
  tipo: TipoInforme;
  desde: string;
  hasta: string;
  cliente: string | null;
  clientes: string[];
  rangos?: RangosDesposte;
  rangosProceso?: Record<ProcesoAcond, RangoRnd>;
  filas: FilaDesposte[];
}

export function useInformeDesposte(tipo: TipoInforme, filtro: FiltroSacrificio) {
  return useQuery({
    queryKey: ['informes', tipo, filtro],
    queryFn: async () => {
      const { data } = await api.get<InformeDesposte>(`/informes/${tipo}`, { params: { desde: filtro.desde, hasta: filtro.hasta, cliente: filtro.cliente || undefined } });
      return data;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useOpPorNumero(tipo: TipoInforme, op: number | null) {
  return useQuery({
    queryKey: ['informes', tipo, 'por-numero', op],
    queryFn: async () => (await api.get<{ id: string }>(`/informes/${tipo}/por-numero/${op}`)).data,
    enabled: op != null && op > 0,
    retry: false,
  });
}

export interface ProductoProduccion {
  codigo: string;
  producto: string;
  categoria: string | null;
  empaque: string;
  canastillas: number;
  unds: number;
  kg: number;
  rnd: number | null;
  /* 2.0 */
  sinPlu?: boolean;
  esperadas?: number | null;
  diferencia?: number | null;
  retomas?: number;
  sobrantes?: number;
  primera?: string | null;
  ultima?: string | null;
  historico?: { ops: number; rnd: number | null; diferenciaRnd: number | null } | null;
}

export interface GrupoProduccion {
  nombre: string;
  productos: number;
  canastillas: number;
  unds: number;
  kg: number;
  rnd: number | null;
}

export interface OperarioOP {
  usuario: string;
  etiquetas: number;
  kg: number;
  canastillas: number;
  productos: number;
  primera: string;
  ultima: string;
}
export interface EstacionOP {
  estacion: string;
  etiquetas: number;
  kg: number;
  pct: number;
  canastillas: number;
  primera: string;
  ultima: string;
  duracionMin: number;
  kgHora: number | null;
  operarios: OperarioOP[];
}

export interface DocumentoSalidaOP {
  tipo: 'ot' | 'dc';
  numero: number;
  fecha: string;
  estado: string;
  destino: string | null;
  canastillas: number;
  kg: number;
  productos: number;
}

export interface EntradaBitacoraOP {
  fecha: string;
  usuario: string;
  accion: string;
  detalle: string;
}

/** Informe de producción de una OP (icono de la hoja). Los campos 2.0 son opcionales: acondicionamiento no los trae. */
export interface InformeProduccion {
  tipo: TipoInforme;
  id: string;
  op: number;
  od: number;
  /** Id de la orden de traslado (OT) en acondicionamiento; abre su detalle empaque por empaque. */
  odId?: string;
  cliente: string;
  clienteNit: string | null;
  productoTerminado: string;
  fechasSacrificio: string[];
  fechaIngreso: string;
  fechaRegistro: string;
  cerrada: boolean;
  cerradaAt: string | null;
  traslado: { codigo: string; producto: string; categoria?: string | null; piezas: number; kg: number; kgCaliente?: number | null; conFrio?: number; reproceso?: number }[];
  totalesTraslado: { piezas: number; kg: number; canalesEquivalentes?: number; conFrio?: number };
  produccion: ProductoProduccion[];
  totales: { canastillas: number; unds: number; kg: number; mermaKg: number; mermaPct: number | null; esperadas?: number | null };
  /* ---- 2.0 ---- */
  estadoReal?: EstadoRealOP;
  proceso?: ProcesoAcond | null;
  rangoRnd?: RangoRnd;
  kpi?: { nombre: string; valor: number } | null;
  otCompartida?: number;
  /** Acondicionamiento: la OT con sus arrumes, otras OC que la comparten y de qué OP/OC viene la M.P. */
  ot?: { estado: string; cerradaAt: string | null; proceso: string; arrumes: { numero: number; brutoKg: number; taraCanastillasKg: number; taraEstibaKg: number; netoKg: number; terminadoAt: string | null }[]; otrasOC: { id: string; oc: number; estado: string; fecha: string }[]; origen: { tipo: string; numero: number; items: number; kg: number }[] };
  /** Acondicionamiento: entrada → salida por categoría. */
  transformacion?: { categoria: string; kgEntrada: number; kgSalida: number; pct: number | null; productosEntrada: string[]; productosSalida: string[] }[];
  canales?: number;
  kgEntrada?: number;
  etiquetas?: number;
  kgEtiquetado?: number;
  rendimiento?: number | null;
  eliminadas?: number;
  retomas?: number;
  sobrantes?: number;
  canastillas?: { cerradas: number; abiertas: number; trasladadas: number; despachadas: number };
  tiempos?: { primera: string | null; ultima: string | null; duracionMin: number | null; kgHora: number | null; etiquetasHora: number | null };
  creadaPor?: string;
  cerradaPor?: string | null;
  anterior?: { id: string; opNumber: number } | null;
  siguiente?: { id: string; opNumber: number } | null;
  porCategoria?: GrupoProduccion[];
  porEmpaque?: GrupoProduccion[];
  comparativo?: { ops: number; rnd: number | null; kgPromedio: number } | null;
  personal?: EstacionOP[];
  porHora?: { hora: string; etiquetas: number; kg: number }[];
  salida?: { documentos: DocumentoSalidaOP[]; bodegas: { bodega: string; etiquetas: number; kg: number; canastillas: number }[]; enInventario: number; inventarios: { oi: number; estado: string; fecha: string | null; canastillas: number; cerrada: boolean }[] };
  tiendasPreparacion?: { codigo: string; nombre: string; canales: number }[];
  bitacora?: EntradaBitacoraOP[];
  avisos?: AvisoOP[];
  rangos?: RangosDesposte;
}

export function useInformeProduccion(tipo: TipoInforme, id: string | undefined) {
  return useQuery({
    queryKey: ['informes', tipo, 'detalle', id],
    queryFn: async () => (await api.get<InformeProduccion>(`/informes/${tipo}/${id}`)).data,
    enabled: !!id,
    staleTime: 30_000,
  });
}

/** Consolidado del periodo (desposte 2.0): por cliente y producto, con el periodo anterior. */
export interface ConsolidadoDesposte {
  desde: string;
  hasta: string;
  cliente: string | null;
  anterior: { desde: string; hasta: string; ops: number; canales: number; kgEntrada: number; kgSalida: number; etiquetas: number; canastillas: number; eliminadas: number; retomas: number; rendimiento: number | null };
  totales: { ops: number; canales: number; kgEntrada: number; kgSalida: number; etiquetas: number; canastillas: number; eliminadas: number; retomas: number; rendimiento: number | null; kgHora: number | null };
  porProceso?: { proceso: ProcesoAcond; ops: number; canales: number; kgEntrada: number; kgSalida: number; etiquetas: number; canastillas: number; eliminadas: number; retomas: number; rendimiento: number | null; kgHora: number | null; anterior: { ops: number; kgEntrada: number; kgSalida: number; rendimiento: number | null } }[];
  clientes: { cliente: string; proceso?: ProcesoAcond; ops: number; canales: number; kgEntrada: number; kgSalida: number; etiquetas: number; canastillas: number; eliminadas: number; retomas: number; avisos: number; graves: number; rendimiento: number | null; kgHora: number | null }[];
  productos: { cliente: string; proceso?: ProcesoAcond; codigo: string; producto: string; categoria: string | null; ops: number; unds: number; canastillas: number; kg: number; rnd: number | null; anteriorKg: number | null; variacionPct: number | null }[];
  ops: { id: string; op: number; od: number; cliente: string; proceso?: ProcesoAcond; fecha: string; estadoReal: EstadoRealOP; canales: number; kgEntrada: number; kgEtiquetado: number; rendimiento: number | null; etiquetas: number; avisos: number; graves: number; duracionMin: number | null; kgHora: number | null }[];
}

export function useConsolidadoDesposte(tipo: TipoInforme, filtro: FiltroSacrificio, habilitado: boolean) {
  return useQuery({
    queryKey: ['informes', tipo, 'consolidado', filtro],
    queryFn: async () => (await api.get<ConsolidadoDesposte>(`/informes/${tipo}/consolidado`, { params: { desde: filtro.desde, hasta: filtro.hasta, cliente: filtro.cliente || undefined } })).data,
    enabled: habilitado,
    staleTime: 60_000,
  });
}
/* Preparación de la OP: reparto de canales por tienda (el clip). */
export interface PreparacionOP {
  op: number;
  od: number;
  cliente: string;
  cerrada: boolean;
  totalCanales: number;
  asignadas: number;
  disponibles: number;
  tiendas: { id: string; tiendaId: string; codigo: string; nombre: string; ciudad: string | null; cantidad: number; etiquetas: number }[];
  tiendasCliente: { id: string; codigo: string; nombre: string; ciudad: string | null }[];
}

export function usePreparacionOP(id: string | undefined, activo: boolean) {
  return useQuery({
    queryKey: ['produccion', 'preparacion', id],
    queryFn: async () => (await api.get<PreparacionOP>(`/ordenes-produccion/${id}/preparacion`)).data,
    enabled: !!id && activo,
  });
}

export function useAsignarTienda(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { tiendaId: string; cantidad: number }) => (await api.post<PreparacionOP>(`/ordenes-produccion/${id}/preparacion`, input)).data,
    onSuccess: (data) => qc.setQueryData(['produccion', 'preparacion', id], data),
  });
}

/** Quita una tienda del reparto; si ya tiene etiquetas impresas, `moverA` es la tienda del reparto que las recibe. */
export function useQuitarTienda(id: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ filaId, moverA }: { filaId: string; moverA?: string }) =>
      (await api.delete<PreparacionOP>(`/ordenes-produccion/${id}/preparacion/${filaId}`, { params: moverA ? { moverA } : undefined })).data,
    onSuccess: (data) => qc.setQueryData(['produccion', 'preparacion', id], data),
  });
}

/* Informe detallado de embalaje: una fila por etiqueta impresa de la OP. */
export interface EtiquetaEmbalaje {
  id: string;
  codigo: string | null;
  pieza: number;
  productoCodigo: string;
  producto: string;
  empaque: string;
  unds: number;
  kg: number;
  brutoKg: number;
  taraKg: number;
  fecha: string;
  estacion: string | null;
  sobrante: boolean;
  operarioDocumento: string | null;
  operario: string;
  tiendaCodigo: string;
  tienda: string;
  canastilla: number | null;
  canastillaCodigo: string | null;
  canastillaCerrada: boolean;
}

export interface InformeEmbalaje extends Omit<InformeProduccion, 'etiquetas'> {
  etiquetas: EtiquetaEmbalaje[];
  porProducto: { codigo: string; producto: string; unds: number; kg: number }[];
  tiendas: { codigo: string; nombre: string; ciudad: string | null; canales: number }[];
  totalesEtiquetas: { etiquetas: number; unds: number; kg: number; mermaKg: number; mermaPct: number | null };
}

/** Agrupa las etiquetas por tienda (orden por código) con subtotales; incluye las canales asignadas. */
export function agruparPorTienda(r: InformeEmbalaje) {
  const grupos = new Map<string, { codigo: string; nombre: string; canales: number; etiquetas: EtiquetaEmbalaje[]; unds: number; kg: number }>();
  for (const t of r.tiendas) grupos.set(t.codigo, { codigo: t.codigo, nombre: t.nombre, canales: t.canales, etiquetas: [], unds: 0, kg: 0 });
  for (const e of r.etiquetas) {
    const g = grupos.get(e.tiendaCodigo) ?? { codigo: e.tiendaCodigo, nombre: e.tienda, canales: 0, etiquetas: [], unds: 0, kg: 0 };
    g.etiquetas.push(e);
    g.unds += e.unds;
    g.kg += e.kg;
    grupos.set(e.tiendaCodigo, g);
  }
  return [...grupos.values()].sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }));
}

export function useInformeEmbalaje(tipo: TipoInforme, id: string | undefined) {
  return useQuery({
    queryKey: ['informes', tipo, 'embalaje', id],
    queryFn: async () => (await api.get<InformeEmbalaje>(`/informes/${tipo}/${id}/embalaje`)).data,
    enabled: !!id,
    staleTime: 30_000,
  });
}
