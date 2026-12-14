import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface PuntoDiario {
  dia: string;
  animalesPie: number;
  kgPie: number;
  sacrificados: number;
  piezas: number;
  kgCanal: number;
  etiquetas: number;
  kgEtiquetado: number;
  despachos: number;
  despachosCerrados: number;
}

export interface ResumenJornada {
  fecha: string;
  hoy: boolean;
  generadoAt: string;
  recepcion: {
    guias: number;
    guiasAbiertas: number;
    kgCamion: number;
    pesajesPie: number;
    animalesPie: number;
    kgPie: number;
    promedioAnimales30: number;
    pesoPorTipo: { tipo: string; animales: number; promedioKg: number }[];
  };
  beneficio: {
    ordenes: number;
    ordenesActivas: number;
    animalesProgramados: number;
    sacrificados: number;
    promedioSacrificados30: number;
    pieles: number;
    kgPieles: number;
    rendimientoJornada: number | null;
    rendimiento30: number | null;
    rendimientoClientes: { cliente: string; lotes: number; animales: number; rendimiento: number | null }[];
    mensual: { mes: string; lotes: number; animales: number; kgPie: number; kgCaliente: number; rendimiento: number | null }[];
  };
  canalCaliente: {
    piezas: number;
    kg: number;
    promedioKg30: number;
    lotesAbiertos: number;
    pesoPorTipo: { tipo: string; piezas: number; promedioKg: number }[];
  };
  /** Línea de sacrificio: insensibilizado → pielado → canal caliente pesada. */
  sacrificio: {
    bloques: { bloque: string; insensibilizados: number; pielados: number; canales: number }[];
    lotes: {
      lote: number;
      cliente: string | null;
      animales: number;
      canales: number;
      inicio: string | null;
      fin: string | null;
      duracionMin: number | null;
      stunPielMin: number | null;
      pielCanalMin: number | null;
      cicloMin: number | null;
    }[];
    ciclo: { promedioMin: number | null; medianaMin: number | null; stunPielMin: number | null; pielCanalMin: number | null; promedio30Min: number | null; cadenciaMin: number | null };
    velocidad: { canalesHora: number; horasActivas: number; canalesHora30: number };
    pausas: { desde: string; hasta: string; minutos: number }[];
    serie: { dia: string; canales: number; horasActivas: number; canalesHora: number; cicloMin: number | null }[];
  };
  cavas: { bodega: string; cava: string; piezas: number; kg: number; diasPromedio: number; diasMax: number; piezasMas4Dias: number }[];
  desposte: {
    ordenes: number;
    ordenesActivas: number;
    etiquetas: number;
    etiquetasEliminadas: number;
    kg: number;
    promedioKg30: number;
    canastillasCerradas: number;
    ordenesAcondicionamiento: number;
    etiquetasAcondicionamiento: number;
    kgAcondicionamiento: number;
    estacionesJornada: { estacion: string; etiquetas: number; kg: number }[];
    estaciones7: { estacion: string; etiquetas: number; kg: number; dias: number }[];
    porHora: { hora: number; etiquetas: number; kg: number }[];
    topProductos: { codigo: string; nombre: string; etiquetas: number; kg: number }[];
    ordenesRecientes: { op: number; fecha: string; cliente: string; estado: string; canales: number; kgCanal: number; etiquetas: number; kgEtiquetado: number; horas: number | null; horasEtiquetado: number | null; kgHora: number | null }[];
    eliminadas30: { eliminadas: number; total: number };
    /** Ritmo de la sala de desposte (kg etiquetados por hora activa). */
    ritmo: {
      kgHora: number;
      etiquetasHora: number;
      horasActivas: number;
      kgHora30: number;
      estaciones: string[];
      bloques: { bloque: string; kg: number; etiquetas: number; porEstacion: Record<string, number> }[];
      pausas: { desde: string; hasta: string; minutos: number }[];
      entrada: { canales: number; kg: number };
      rendimiento30: number | null;
      categorias: { categoria: string; etiquetas: number; kg: number; participacion30: number | null }[];
      serie: { dia: string; kg: number; horasActivas: number; kgHora: number; etiquetas: number; estaciones: number }[];
    };
  };
  logistica: {
    caliente: { total: number; cerradas: number };
    frio: { total: number; cerradas: number };
    posta: { total: number; cerradas: number };
    traslados: number;
    trasladosActivos: number;
    arrumesTerminados: number;
    promedioDespachos30: number;
    porCliente: { cliente: string; ordenes: number; cerradas: number; kg: number }[];
    /** Ritmo del despacho (kg pistoleados por hora activa) y órdenes de la jornada. */
    ritmo: {
      kgHora: number;
      canastillasHora: number;
      horasActivas: number;
      kgHora30: number;
      kgJornada: number;
      canastillasJornada: number;
      minutosPorOrden: number | null;
      minutosPorOrden30: number | null;
      kgPorArrume: number | null;
      kgPorArrume30: number | null;
      bloques: { bloque: string; canastillas: number; kg: number }[];
      ordenes: { dc: number; tipo: string; estado: string; cliente: string; arrumes: number; canastillas: number; kg: number; inicio: string; fin: string | null; cerrada: boolean; duracionMin: number | null }[];
      serie: { dia: string; kg: number; horasActivas: number; kgHora: number; items: number; ordenes: number }[];
    };
  };
  serie: PuntoDiario[];
  /** Alertas generadas por el motor de reglas del servidor, ordenadas por nivel. */
  alertas: { id: string; nivel: 'critica' | 'atencion' | 'info' | 'bien'; proceso: 'planta' | 'beneficio' | 'desposte' | 'despacho'; titulo: string; detalle: string; ruta?: string }[];
  pendientes: { tipo: 'OP' | 'OT' | 'DC'; numero: number; detalle?: string; cliente: string; dias: number; ruta: string }[];
  /** Despacho de hoy (Listar DC 2.0): órdenes por tipo, abiertas, alistadas sin guía y registros desfasados. */
  despachoHoy?: { fecha: string; ordenes: number; abiertas: number; alistadas: number; sinGuia: number; desfasadas: number; empaques: number; kg: number; porTipo: Record<'caliente' | 'frio' | 'posta', { ordenes: number; abiertas: number; alistadas: number; empaques: number; kg: number }> };
  /** Inventario de productos (General productos 2.0): kg en bodega, vencidos, por vencer y viejos, por cliente. */
  inventarioProductos?: { kg: number; unidades: number; vencidasKg: number; vencidasUnds: number; porVencerKg: number; viejasKg: number; edadMax: number | null; porCliente: { cliente: string; kg: number; unidades: number; vencidasKg: number; porVencerKg: number; viejasKg: number; edadMax: number | null }[] };
  /** Inventario de canales (General canales 2.0): piezas en cava, antiguas, pesadas sin cava, huérfanas. */
  inventarioCanales?: { piezas: number; kg: number; kgFrio: number; antiguas: { piezas: number; kg: number }; revisar: { piezas: number; kg: number }; edadMax: number | null; sinCava: number; sinCavaKg: number; sinCavaDias: number; huerfanas: number; ambiguas: number; comprometidas: { piezas: number; kg: number }; porCliente: { cliente: string; piezas: number; kg: number; antiguas: number; edadMax: number | null; sinCava: number }[] };
  estaciones: {
    total: number;
    encendidas: number;
    lista: { numero: number; equipo: string; encendida: boolean; ultimoReporte: string | null }[];
  };
}

/** Resumen de la jornada por proceso. Hoy se refresca solo cada minuto. */
export function useResumenJornada(fecha: string | null) {
  return useQuery({
    queryKey: ['dashboard', 'resumen', fecha ?? 'hoy'],
    queryFn: async () => {
      const { data } = await api.get<ResumenJornada>('/dashboard/resumen', { params: fecha ? { fecha } : {} });
      return data;
    },
    refetchInterval: (q) => (q.state.data?.hoy ? 60_000 : false),
    staleTime: 30_000,
  });
}

/* ── Dashboard 2.0: bloques independientes ── */

export interface Kpi {
  etiqueta: string;
  unidad: string;
  decimales: number;
  subirEsBueno: boolean;
  hoy: number | null;
  ayer: number | null;
  semanaPasada: number | null;
  prom30: number | null;
  dAyer: number | null;
  dSemana: number | null;
  dProm: number | null;
  diasConActividad: number;
}
export interface Ejecutivo {
  fecha: string;
  hoy: boolean;
  generadoAt: string;
  cliente: { id: string | null; concepto: string | null };
  semaforo: 'bien' | 'atencion' | 'critico';
  razones: { nivel: 'critica' | 'atencion'; texto: string }[];
  kpis: Record<'animales' | 'kgCanal' | 'rendCanal' | 'kgDesposte' | 'rendDesposte' | 'kgDespachado' | 'merma', Kpi>;
  mermaEsperadaHoy: number | null;
  cadenaHoy: { kgPie: number; kgCaliente: number; kgEntradaDesposte: number; kgDesposte: number; kgDespachado: number; lotes: number; despachos: number; etiquetas: number };
  inventario: { productosKg: number; productosUnds: number; vencidasKg: number; porVencerKg: number; viejasKg: number; canalesPiezas: number; canalesKg: number; canalesKgFrio: number; antiguasPiezas: number; antiguasKg: number; sinCava: number; riesgoKg: number } | null;
  pendientes: { op: number; ot: number; dc: number; ob: number; total: number };
}
export interface CadenaPeriodo {
  lotes: number;
  animales: number;
  kgPie: number;
  kgCaliente: number;
  sacrificados: number;
  kgCanal: number;
  etiquetas: number;
  kgDesposte: number;
  canalesProceso: number;
  kgEntradaDesposte: number;
  kgDespachado: number;
  despachos: number;
  mermaCaliente: number;
  mermaFrio: number;
  rendCanal: number | null;
  rendDesposte: number | null;
  merma: number | null;
  mermaEsperada: number | null;
}
export interface Perdidas {
  fecha: string;
  desde: string;
  cadena: { semana: CadenaPeriodo; mes30: CadenaPeriodo };
  perdidas: { clave: string; titulo: string; kg: number; detalle: string; ruta: string }[];
  totalPerdidoKg: number;
  serie: { dia: string; rendCanal: number | null; rendDesposte: number | null; merma: number | null; mermaEsperada: number | null }[];
  bandas: Record<'rendCanal' | 'rendDesposte' | 'merma', { media: number; inferior: number | null; superior: number | null } | null>;
  rendClientes: { cliente: string; lotes: number; animales: number; kgPie: number; kgCaliente: number; rendimiento: number | null; desviacion: number | null }[];
  lotesSemana: { fecha: string; lote: number | null; obId: string | null; cliente: string; proveedor: string | null; animales: number; kgPie: number; kgCaliente: number; rendimiento: number; desviacion: number | null }[];
  mejoresLotes: Perdidas['lotesSemana'];
  opsBajas: { id: string; op: number; fecha: string; cliente: string; kgCanal: number; kgEtq: number; rendimiento: number | null; kgFaltantes: number }[];
  rendOP30: number | null;
  ops7: number;
}
export interface ResumenPeriodo {
  animales: number;
  kgCanal: number;
  kgDesposte: number;
  kgDespachado: number;
  despachos: number;
  rendCanal: number | null;
  rendDesposte: number | null;
  diasActivos: number;
}
export interface Tendencias {
  fecha: string;
  semana: { actual: ResumenPeriodo; anterior: ResumenPeriodo; desde: string };
  mes: { actual: ResumenPeriodo; anteriorMismoDia: ResumenPeriodo; anteriorCompleto: ResumenPeriodo; inicio: string; mesAnterior: string; proyeccion: { animales: number; kgCanal: number; kgDesposte: number; kgDespachado: number; habilesTranscurridos: number; habilesMes: number } };
  patron: { dia: string; dow: number; semanas: number; animales: number; kgDesposte: number; kgDespachado: number }[];
  hoyVsTipico: { dia: string; animales: number; animalesTipico: number; kgDesposte: number; kgDesposteTipico: number; kgDespachado: number; kgDespachadoTipico: number };
  serie: { dia: string; animales: number; kgCanal: number; kgDesposte: number; kgDespachado: number }[];
  meses: { mes: string; lotes: number; animales: number; kgPie: number; kgCaliente: number; rendimiento: number | null; kgDesposte: number; etiquetas: number; kgDespachado: number; despachos: number }[];
}
export interface Previsto {
  fecha: string;
  manana: string;
  beneficio: { ordenes: { id: string; ob: number; fecha: string; cliente: string; animales: number; guias: number }[]; animales: number; animalesManana: number; guiasAbiertas: { referencia: number; fecha: string; cliente: string | null; proveedor: string | null; animales: number | null; kg: number }[] };
  despacho: { programadas: { id: string; dc: number; tipo: string; fecha: string; estado: string; cliente: string; tienda: string | null }[]; pendientesAlistar: { id: string; dc: number; tipo: string; fecha: string; cliente: string; dias: number }[] };
  desposte: { opsAbiertas: { id: string; op: number; fecha: string; cliente: string; etiquetas: number; dias: number }[] };
  productos: { vencen: ProductoPrevisto[]; seAgotan: ProductoPrevisto[]; porVencerKg: number };
  canales: { pasanAntiguaManana: { piezas: number; kg: number }; cavas: { cava: string; piezas: number; capacidad: number | null; ocupacion: number | null }[] };
  estaciones: { total: number; apagadas: { numero: number; equipo: string; ultimoReporte: string | null }[] };
}
export interface ProductoPrevisto {
  codigo: string;
  producto: string;
  cliente: string;
  unidades: number;
  kg: number;
  porVencerKg: number;
  vencidasKg: number;
  proximo: string | null;
  salida7Kg: number;
  cobertura: number | null;
}
export interface Control {
  fecha: string;
  semanas: string[];
  indicadores: { clave: string; titulo: string; porSemana: Record<string, number>; kgPorSemana?: Record<string, number>; ruta: string; actual: number; promedioPrevias: number; tendencia: 'sube' | 'baja' | 'igual' }[];
  ahora: { lotesSinCerrar: number; opsSinArrancar: number; canalesSinCava: number; canalesAmbiguas: number; huerfanas: number };
  quienes: { nombre: string; rol: string; n: number; clases: string }[];
}
export interface HistoriaAlertas {
  fecha: string;
  diasConFoto: number;
  historia: { id: string; diasSeguidos: number; desde: string; recurrencia30: number; nueva: boolean }[];
  resueltas: { id: string; nivel: string; titulo: string }[];
  recurrentes: { id: string; titulo: string; nivel: string; dias: number }[];
  kpisAyer: Record<string, unknown> | null;
}

const params = (fecha: string | null, cliente?: string | null) => ({ ...(fecha ? { fecha } : {}), ...(cliente ? { cliente } : {}) });
const bloque = <T,>(nombre: string, fecha: string | null, cliente?: string | null) =>
  useQuery({ queryKey: ['dashboard', nombre, fecha ?? 'hoy', cliente ?? ''], queryFn: async () => (await api.get<T>(`/dashboard/${nombre}`, { params: params(fecha, cliente) })).data, staleTime: 60_000, refetchInterval: fecha ? false : 120_000 });
export const useEjecutivo = (fecha: string | null, cliente?: string | null) => bloque<Ejecutivo>('ejecutivo', fecha, cliente);
export const usePerdidas = (fecha: string | null, cliente?: string | null) => bloque<Perdidas>('perdidas', fecha, cliente);
export const useTendencias = (fecha: string | null, cliente?: string | null) => bloque<Tendencias>('tendencias', fecha, cliente);
export const usePrevisto = (fecha: string | null) => bloque<Previsto>('previsto', fecha);
export const useControl = (fecha: string | null) => bloque<Control>('control', fecha);
export const useHistoriaAlertas = (fecha: string | null) => bloque<HistoriaAlertas>('alertas-historia', fecha);
