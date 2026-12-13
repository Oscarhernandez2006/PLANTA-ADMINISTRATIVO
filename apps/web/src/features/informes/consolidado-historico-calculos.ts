import type { AcumuladoConsolidado, FilaConsolidado, InformeConsolidado, MesConsolidado } from './api';

/* Cálculos del Informe consolidado histórico 2.0 sobre los lotes ya cargados: rankings por
 * firmador/proveedor/municipio, series para las gráficas, avisos de calidad del dato, nombres de
 * proveedor parecidos y agrupación de la tabla con subtotales. */

export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const TIPOS = [
  { clave: 'novillo', texto: 'Novillo', color: '#006b5b' },
  { clave: 'novilla', texto: 'Novilla', color: '#2fa58f' },
  { clave: 'vaca', texto: 'Vaca', color: '#8fd3c3' },
  { clave: 'toro', texto: 'Toro', color: '#b45309' },
  { clave: 'bufalo', texto: 'Búfalo(a)', color: '#64748b' },
] as const;
export type TipoRes = (typeof TIPOS)[number]['clave'];

const r1 = (n: number) => Math.round(n * 10) / 10;

/* ---------------------------------- Totales ---------------------------------- */

export interface Acumulado {
  lotes: number;
  reses: number;
  novillo: number;
  novilla: number;
  vaca: number;
  toro: number;
  bufalo: number;
  kgPiel: number;
  kgPie: number;
  kgCanal: number;
  pieConCanal: number;
  canalConPie: number;
}

export const acumuladoVacio = (): Acumulado => ({ lotes: 0, reses: 0, novillo: 0, novilla: 0, vaca: 0, toro: 0, bufalo: 0, kgPiel: 0, kgPie: 0, kgCanal: 0, pieConCanal: 0, canalConPie: 0 });

export function sumarLote(a: Acumulado, f: FilaConsolidado) {
  a.lotes += 1;
  a.reses += f.totales;
  a.novillo += f.novillo;
  a.novilla += f.novilla;
  a.vaca += f.vaca;
  a.toro += f.toro;
  a.bufalo += f.bufalo;
  a.kgPiel += f.pielKg ?? 0;
  a.kgPie += f.pepKg ?? 0;
  a.kgCanal += f.pecKg ?? 0;
  if (f.pepKg && f.pecKg) {
    a.pieConCanal += f.pepKg;
    a.canalConPie += f.pecKg;
  }
  return a;
}

export const acumular = (filas: FilaConsolidado[]) => filas.reduce(sumarLote, acumuladoVacio());
export const rendimientoDe = (a: Acumulado) => (a.pieConCanal > 0 ? r1((a.canalConPie / a.pieConCanal) * 100) : null);
export const promKgDe = (a: Acumulado) => (a.reses > 0 && a.kgCanal > 0 ? r1(a.kgCanal / a.reses) : null);
export const pepPromDe = (a: Acumulado) => (a.reses > 0 && a.kgPie > 0 ? r1(a.kgPie / a.reses) : null);

/* ---------------------------------- Ranking ---------------------------------- */

export type Entidad = 'firmador' | 'proveedor' | 'municipio';

export interface FilaRanking extends Acumulado {
  nombre: string;
  participacion: number;
  rendimiento: number | null;
  promKg: number | null;
  pepProm: number | null;
  /** Reses del periodo anterior (null = no aparece). */
  resesAnterior: number | null;
  /** Variación % de reses contra el periodo anterior. */
  variacion: number | null;
}

export function ranking(filas: FilaConsolidado[], entidad: Entidad, anterior: AcumuladoConsolidado[]): FilaRanking[] {
  const porNombre = new Map<string, Acumulado>();
  for (const f of filas) {
    const nombre = f[entidad] ?? '— sin dato —';
    let a = porNombre.get(nombre);
    if (!a) porNombre.set(nombre, (a = acumuladoVacio()));
    sumarLote(a, f);
  }
  const totalReses = filas.reduce((s, f) => s + f.totales, 0);
  const ant = new Map(anterior.map((a) => [a.nombre, a.reses]));
  return [...porNombre.entries()]
    .map(([nombre, a]) => {
      const resesAnterior = ant.get(nombre) ?? null;
      return {
        nombre,
        ...a,
        participacion: totalReses ? (a.reses / totalReses) * 100 : 0,
        rendimiento: rendimientoDe(a),
        promKg: promKgDe(a),
        pepProm: pepPromDe(a),
        resesAnterior,
        variacion: resesAnterior ? ((a.reses - resesAnterior) / resesAnterior) * 100 : null,
      };
    })
    .sort((x, y) => y.reses - x.reses || y.kgCanal - x.kgCanal);
}

/** Quiénes traían ganado en el periodo anterior y no aparecen en este (posibles clientes perdidos). */
export function ausentes(filas: FilaConsolidado[], entidad: Entidad, anterior: AcumuladoConsolidado[]) {
  const presentes = new Set(filas.map((f) => f[entidad]).filter(Boolean));
  return anterior.filter((a) => !presentes.has(a.nombre)).sort((x, y) => y.reses - x.reses);
}

/* ---------------------------------- Series ---------------------------------- */

/** Doce meses del año de `hasta`, con el mismo mes del año anterior al lado. */
export function serieMensual(mensual: MesConsolidado[], anio: number) {
  return MESES_CORTOS.map((mes, i) => {
    const act = mensual.find((m) => m.anio === anio && m.mes === i + 1);
    const ant = mensual.find((m) => m.anio === anio - 1 && m.mes === i + 1);
    return {
      mes,
      numero: i + 1,
      reses: act?.reses ?? null,
      resesAnterior: ant?.reses ?? null,
      lotes: act?.lotes ?? 0,
      kgCanal: act?.kgCanal ?? 0,
      kgCanalAnterior: ant?.kgCanal ?? 0,
      rendimiento: act?.rendimiento ?? null,
      rendimientoAnterior: ant?.rendimiento ?? null,
      novillo: act?.novillo ?? 0,
      novilla: act?.novilla ?? 0,
      vaca: act?.vaca ?? 0,
      toro: act?.toro ?? 0,
      bufalo: act?.bufalo ?? 0,
    };
  });
}

/** Reses del periodo por día de la semana, con los días distintos que hubo sacrificio y el promedio por día. */
export function porDiaSemana(filas: FilaConsolidado[]) {
  const acc = DIAS_SEMANA.map((dia) => ({ dia, reses: 0, lotes: 0, fechas: new Set<string>() }));
  for (const f of filas) {
    const [y, m, d] = f.fecha.split('-').map(Number);
    const dow = new Date(y, m - 1, d).getDay();
    acc[dow].reses += f.totales;
    acc[dow].lotes += 1;
    acc[dow].fechas.add(f.fecha);
  }
  // Lunes primero.
  const orden = [1, 2, 3, 4, 5, 6, 0];
  return orden.map((i) => ({ dia: acc[i].dia, reses: acc[i].reses, lotes: acc[i].lotes, dias: acc[i].fechas.size, promedio: acc[i].fechas.size ? Math.round(acc[i].reses / acc[i].fechas.size) : 0 }));
}

/* ---------------------------------- Calidad del dato ---------------------------------- */

export interface AvisoLote {
  clave: string;
  texto: string;
  grave: boolean;
}

export const RANGO_RND = { min: 45, max: 62 } as const;

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\b(S\.?A\.?S\.?|LTDA\.?|S\.?A\.?|S\.?EN\.?C\.?|E\.?U\.?|Y CIA|& CIA|CIA)\b/g, '')
    .replace(/[^A-Z0-9]/g, '');

/** Nombres de proveedor que, normalizados, son el mismo (tildes, puntos, espacios, SAS/LTDA). */
export function proveedoresParecidos(filas: FilaConsolidado[]) {
  const grupos = new Map<string, Map<string, number>>();
  for (const f of filas) {
    if (!f.proveedor) continue;
    const k = normalizar(f.proveedor);
    if (!k) continue;
    let g = grupos.get(k);
    if (!g) grupos.set(k, (g = new Map()));
    g.set(f.proveedor, (g.get(f.proveedor) ?? 0) + 1);
  }
  return [...grupos.values()]
    .filter((g) => g.size > 1)
    .map((g) => [...g.entries()].sort((a, b) => b[1] - a[1]).map(([nombre, lotes]) => ({ nombre, lotes })))
    .sort((a, b) => b.length - a.length);
}

/** Avisos de calidad de cada lote. `contexto` trae lo que depende del conjunto (guías repetidas, proveedores parecidos). */
export function contextoCalidad(filas: FilaConsolidado[]) {
  const porGuia = new Map<string, number>();
  for (const f of filas) if (f.guia) porGuia.set(f.guia, (porGuia.get(f.guia) ?? 0) + 1);
  const guiasRepetidas = new Set([...porGuia.entries()].filter(([, n]) => n > 1).map(([g]) => g));
  const parecidos = new Set(proveedoresParecidos(filas).flat().map((p) => p.nombre));
  return { guiasRepetidas, parecidos };
}

export function avisosLote(f: FilaConsolidado, ctx: ReturnType<typeof contextoCalidad>): AvisoLote[] {
  const out: AvisoLote[] = [];
  if (!f.pepKg) out.push({ clave: 'sin-pep', texto: 'Sin peso en pie', grave: true });
  if (!f.pecKg) out.push({ clave: 'sin-pec', texto: 'Sin peso en caliente', grave: true });
  if (f.totales <= 0) out.push({ clave: 'sin-reses', texto: 'Lote sin reses', grave: true });
  if (f.rendimiento != null && (f.rendimiento < RANGO_RND.min || f.rendimiento > RANGO_RND.max)) {
    out.push({ clave: 'rnd', texto: `Rendimiento ${f.rendimiento.toFixed(1)} % fuera de ${RANGO_RND.min}–${RANGO_RND.max} %`, grave: f.rendimiento < 40 || f.rendimiento > 70 });
  }
  if (f.promKg != null && (f.promKg < 120 || f.promKg > 400)) out.push({ clave: 'prom', texto: `Promedio por res ${f.promKg.toFixed(1)} kg fuera de lo normal (120–400)`, grave: false });
  if (f.pielKg != null && f.totales > 0) {
    const porRes = f.pielKg / f.totales;
    if (porRes < 15 || porRes > 60) out.push({ clave: 'piel', texto: `Piel ${porRes.toFixed(1)} kg por res fuera de lo normal (15–60)`, grave: false });
  }
  if (!f.guia) out.push({ clave: 'sin-guia', texto: 'Sin guía ICA', grave: false });
  else if (ctx.guiasRepetidas.has(f.guia)) out.push({ clave: 'guia-rep', texto: `La guía ${f.guia} aparece en más de un lote`, grave: false });
  if (f.proveedor && ctx.parecidos.has(f.proveedor)) out.push({ clave: 'prov', texto: `El proveedor "${f.proveedor}" está escrito de otra forma en otros lotes`, grave: false });
  return out;
}

export function resumenCalidad(filas: FilaConsolidado[]) {
  const ctx = contextoCalidad(filas);
  const conteo = new Map<string, { texto: string; grave: boolean; lotes: FilaConsolidado[] }>();
  let lotesConAviso = 0;
  for (const f of filas) {
    const lista = avisosLote(f, ctx);
    if (lista.length) lotesConAviso += 1;
    for (const a of lista) {
      const c = conteo.get(a.clave);
      if (c) c.lotes.push(f);
      else conteo.set(a.clave, { texto: TITULO_AVISO[a.clave] ?? a.texto, grave: a.grave, lotes: [f] });
    }
  }
  return { ctx, lotesConAviso, porTipo: [...conteo.entries()].map(([clave, c]) => ({ clave, ...c })).sort((a, b) => Number(b.grave) - Number(a.grave) || b.lotes.length - a.lotes.length), parecidos: proveedoresParecidos(filas) };
}

const TITULO_AVISO: Record<string, string> = {
  'sin-pep': 'Sin peso en pie',
  'sin-pec': 'Sin peso en caliente',
  'sin-reses': 'Sin reses',
  rnd: `Rendimiento fuera de ${RANGO_RND.min}–${RANGO_RND.max} %`,
  prom: 'Promedio por res fuera de lo normal',
  piel: 'Piel por res fuera de lo normal',
  'sin-guia': 'Sin guía ICA',
  'guia-rep': 'Guía repetida en varios lotes',
  prov: 'Proveedor escrito de varias formas',
};

/* ---------------------------------- Agrupar ---------------------------------- */

export type Agrupar = 'ninguno' | 'firmador' | 'mes' | 'proveedor' | 'municipio' | 'cliente';

export const AGRUPAR: { clave: Agrupar; texto: string }[] = [
  { clave: 'ninguno', texto: 'Sin agrupar' },
  { clave: 'firmador', texto: 'Por firmador' },
  { clave: 'mes', texto: 'Por mes' },
  { clave: 'proveedor', texto: 'Por proveedor' },
  { clave: 'cliente', texto: 'Por cliente' },
  { clave: 'municipio', texto: 'Por municipio' },
];

export const claveMes = (fecha: string) => fecha.slice(0, 7);
export const textoMes = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MESES_CORTOS[m - 1]} ${y}`;
};

export function agrupar(filas: FilaConsolidado[], por: Agrupar) {
  if (por === 'ninguno') return [{ clave: '', titulo: '', filas, total: acumular(filas) }];
  const grupos = new Map<string, FilaConsolidado[]>();
  for (const f of filas) {
    const k = por === 'mes' ? claveMes(f.fecha) : (f[por] ?? '— sin dato —');
    const g = grupos.get(k);
    if (g) g.push(f);
    else grupos.set(k, [f]);
  }
  return [...grupos.entries()].map(([clave, lista]) => ({ clave, titulo: por === 'mes' ? textoMes(clave) : clave, filas: lista, total: acumular(lista) }));
}

/* ---------------------------------- Filtro / orden ---------------------------------- */

export type ColumnaOrden = 'fecha' | 'proveedor' | 'firmador' | 'cliente' | 'procedencia' | 'municipio' | 'lote' | 'totales' | 'pielKg' | 'pepKg' | 'pecKg' | 'promKg' | 'rendimiento';

const VALOR: Record<ColumnaOrden, (f: FilaConsolidado) => string | number> = {
  fecha: (f) => f.fecha,
  proveedor: (f) => f.proveedor ?? '',
  firmador: (f) => f.firmador ?? '',
  cliente: (f) => f.cliente ?? '',
  procedencia: (f) => f.procedencia ?? '',
  municipio: (f) => f.municipio ?? '',
  lote: (f) => f.lote ?? -1,
  totales: (f) => f.totales,
  pielKg: (f) => f.pielKg ?? -1,
  pepKg: (f) => f.pepKg ?? -1,
  pecKg: (f) => f.pecKg ?? -1,
  promKg: (f) => f.promKg ?? -1,
  rendimiento: (f) => f.rendimiento ?? -1,
};

export function ordenarFilas(filas: FilaConsolidado[], col: ColumnaOrden, asc: boolean) {
  const v = VALOR[col];
  return [...filas].sort((a, b) => {
    const x = v(a), y = v(b);
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
    return (asc ? c : -c) || a.fecha.localeCompare(b.fecha) || (a.lote ?? 0) - (b.lote ?? 0);
  });
}

export function buscarFilas(filas: FilaConsolidado[], q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return filas;
  return filas.filter((f) => [f.proveedor, f.firmador, f.cliente, f.procedencia, f.municipio, f.guia, f.lote == null ? null : String(f.lote), f.ob == null ? null : `ob${f.ob}`].some((v) => v && v.toLowerCase().includes(t)));
}

/** Resumen del informe para los encabezados de PDF/Excel. */
export const resumenInforme = (r: InformeConsolidado) => acumular(r.filas);
