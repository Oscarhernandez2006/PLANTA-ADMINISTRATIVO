/* ------------------------------------------------------------------------------------------------
 * Motor de alertas de la jornada. Recorre el resumen ya calculado (línea de sacrificio, desposte,
 * despacho, cavas, órdenes, estaciones) y produce una lista priorizada de lo que hay que mirar hoy.
 * Cada regla es independiente: agregar una nueva es añadir una función a `REGLAS`.
 * ---------------------------------------------------------------------------------------------- */

export type NivelAlerta = 'critica' | 'atencion' | 'info' | 'bien';
export type ProcesoAlerta = 'planta' | 'beneficio' | 'desposte' | 'despacho';

export interface Alerta {
  id: string;
  nivel: NivelAlerta;
  proceso: ProcesoAlerta;
  titulo: string;
  detalle: string;
  /** Módulo al que lleva la alerta (opcional). */
  ruta?: string;
}

/** Lo que las reglas necesitan del resumen (estructural: el servicio entrega un objeto más grande). */
export interface ResumenParaAlertas {
  hoy: boolean;
  recepcion: { animalesPie: number; guias: number };
  beneficio: {
    sacrificados: number;
    animalesProgramados: number;
    ordenesActivas: number;
    rendimientoJornada: number | null;
    rendimiento30: number | null;
    rendimientoClientes: { cliente: string; lotes: number; animales: number; rendimiento: number | null }[];
  };
  canalCaliente: { piezas: number; lotesAbiertos: number };
  sacrificio: {
    velocidad: { canalesHora: number; horasActivas: number; canalesHora30: number };
    ciclo: { promedioMin: number | null; promedio30Min: number | null; stunPielMin: number | null; pielCanalMin: number | null };
    pausas: { desde: string; hasta: string; minutos: number }[];
    lotes: { lote: number; animales: number; canales: number; cicloMin: number | null }[];
  };
  cavas: { bodega: string; cava: string; piezas: number; kg: number; diasMax: number; piezasMas4Dias: number }[];
  desposte: {
    etiquetas: number;
    kg: number;
    ordenesActivas: number;
    canastillasCerradas: number;
    eliminadas30: { eliminadas: number; total: number };
    estacionesJornada: { estacion: string; etiquetas: number; kg: number }[];
    ordenesRecientes: { op: number; cliente: string; estado: string; kgCanal: number; kgEtiquetado: number; fecha: string }[];
    ritmo: {
      kgHora: number;
      kgHora30: number;
      horasActivas: number;
      pausas: { desde: string; hasta: string; minutos: number }[];
      entrada: { canales: number; kg: number };
      categorias: { categoria: string; kg: number; participacion30: number | null }[];
    };
  };
  logistica: {
    trasladosActivos: number;
    ritmo: {
      kgHora: number;
      kgHora30: number;
      kgJornada: number;
      minutosPorOrden: number | null;
      minutosPorOrden30: number | null;
      ordenes: { dc: number; cliente: string; canastillas: number; kg: number; inicio: string; cerrada: boolean; duracionMin: number | null }[];
    };
  };
  pendientes: { tipo: string; numero: number; cliente: string; dias: number }[];
  estaciones: { total: number; encendidas: number };
  vencimientos?: { vencidas: number; kgVencidos: number; tresDias: number; kgTresDias: number };
  pendientesEtiquetas?: { pendientes: number; kg: number; mayorHoras: number; enOrdenesCerradas: number };
  canalFria?: { vacias: { dc: number; cliente: string; horas: number }[]; sinGuia: { dc: number; cliente: string; fecha: string }[]; anomalas: { dc: number; cliente: string; mermaPct: number; esperada: number }[] };
  despachoProductos?: { vacias: { dc: number; cliente: string; horas: number }[]; sinGuia: { dc: number; cliente: string; fecha: string }[]; arrumes: { dc: number; cliente: string; numero: number | null; difKg: number }[]; vencidos: { dc: number; cliente: string; n: number }[] };
  despachoHoy?: { fecha: string; ordenes: number; abiertas: number; alistadas: number; sinGuia: number; desfasadas: number; empaques: number; kg: number; porTipo: Record<'caliente' | 'frio' | 'posta', { ordenes: number; abiertas: number; alistadas: number; empaques: number; kg: number }> };
  inventarioProductos?: { kg: number; unidades: number; vencidasKg: number; vencidasUnds: number; porVencerKg: number; viejasKg: number; edadMax: number | null; porCliente: { cliente: string; kg: number; unidades: number; vencidasKg: number; porVencerKg: number; viejasKg: number; edadMax: number | null }[] };
  /** Inventario de canales (General canales 2.0): piezas en cava, antiguas, pesadas sin cava, huérfanas. */
  inventarioCanales?: { piezas: number; kg: number; kgFrio: number; antiguas: { piezas: number; kg: number }; revisar: { piezas: number; kg: number }; edadMax: number | null; sinCava: number; sinCavaKg: number; sinCavaDias: number; huerfanas: number; ambiguas: number; comprometidas: { piezas: number; kg: number }; porCliente: { cliente: string; piezas: number; kg: number; antiguas: number; edadMax: number | null; sinCava: number }[] };
}

const ORDEN_NIVEL: Record<NivelAlerta, number> = { critica: 0, atencion: 1, info: 2, bien: 3 };

const entero = (n: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(n));
const kg = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} t` : `${entero(n)} kg`);
const pct = (n: number | null, dec = 1) => (n == null ? '—' : `${n.toFixed(dec)} %`);
const minutos = (m: number) => (m >= 90 ? `${(m / 60).toFixed(1)} h` : `${Math.round(m)} min`);
const variacion = (actual: number, ref: number) => (ref > 0 ? ((actual - ref) / ref) * 100 : null);
const minutosDesde = (iso: string) => (Date.now() - new Date(iso).getTime()) / 60_000;
const nombreEstacion = (e: string) => e.replace('BOV-', '');
const nombreCategoria = (c: string) => c.replace(/^RES\s+/, '').replace(/CARNES? DE /, '').toLowerCase();

type Regla = (r: ResumenParaAlertas) => Alerta | Alerta[] | null | undefined;

const REGLAS: Regla[] = [
  // ---------- Planta ----------
  (r) =>
    r.hoy && r.estaciones.total > 0 && r.estaciones.encendidas === 0
      ? { id: 'estaciones-apagadas', nivel: 'atencion', proceso: 'planta', titulo: 'Ninguna estación está reportando', detalle: `Las ${r.estaciones.total} estaciones del operativo llevan más de 2,5 minutos sin reportar. Si hay turno, revisar red o equipos.` }
      : null,
  (r) =>
    r.pendientes.length
      ? {
          id: 'ordenes-atrasadas',
          nivel: r.pendientes.some((p) => p.dias >= 3) ? 'critica' : 'atencion',
          proceso: 'planta',
          titulo: `${r.pendientes.length} ${r.pendientes.length === 1 ? 'orden de días anteriores sigue abierta' : 'órdenes de días anteriores siguen abiertas'}`,
          detalle: `${r.pendientes
            .slice(0, 4)
            .map((p) => `${p.tipo}${p.numero} (${p.cliente}, ${p.dias} ${p.dias === 1 ? 'día' : 'días'})`)
            .join(', ')}${r.pendientes.length > 4 ? ' y más' : ''}. Cerrarlas o anularlas para que el inventario cuadre.`,
        }
      : null,

  (r) => {
    const v = r.vencimientos;
    if (!v || (!v.vencidas && !v.tresDias)) return null;
    return {
      id: 'etiquetas-por-vencer',
      nivel: v.vencidas ? 'critica' : 'atencion',
      proceso: 'despacho',
      titulo: v.vencidas ? `${entero(v.vencidas)} ${v.vencidas === 1 ? 'pieza vencida' : 'piezas vencidas'} en inventario` : `${entero(v.tresDias)} ${v.tresDias === 1 ? 'pieza vence' : 'piezas vencen'} en los próximos 3 días`,
      detalle: `${v.vencidas ? `Vencidas: ${entero(v.vencidas)} (${kg(v.kgVencidos)}). ` : ''}${v.tresDias ? `Vencen en ≤ 3 días: ${entero(v.tresDias)} (${kg(v.kgTresDias)}). ` : ''}Sacarlas del inventario o despacharlas primero (FEFO).`,
      ruta: '/embalaje/etiquetas-por-vencer',
    };
  },
  (r) => {
    const p = r.pendientesEtiquetas;
    if (!p || !p.pendientes || (p.mayorHoras < 12 && !p.enOrdenesCerradas)) return null;
    return {
      id: 'etiquetas-pendientes',
      nivel: p.enOrdenesCerradas ? 'critica' : 'atencion',
      proceso: 'desposte',
      titulo: `${entero(p.pendientes)} ${p.pendientes === 1 ? 'pieza etiquetada sin canastilla cerrada' : 'piezas etiquetadas sin canastilla cerrada'}`,
      detalle: `${kg(p.kg)} que no cuentan en inventario ni se pueden despachar; la más vieja lleva ${p.mayorHoras >= 48 ? `${Math.floor(p.mayorHoras / 24)} días` : `${entero(p.mayorHoras)} h`}.${p.enOrdenesCerradas ? ` ${entero(p.enOrdenesCerradas)} ${p.enOrdenesCerradas === 1 ? 'está en una orden ya cerrada' : 'están en órdenes ya cerradas'}.` : ''} Cerrar las canastillas, reabrir la orden o eliminarlas con motivo.`,
      ruta: '/embalaje/etiquetas-pendientes',
    };
  },
  (r) => {
    const c = r.canalFria;
    if (!c) return null;
    const out: Alerta[] = [];
    if (c.vacias.length) out.push({ id: 'dc-fria-vacia', nivel: c.vacias.some((v) => v.horas > 48) ? 'atencion' : 'info', proceso: 'despacho', titulo: `${c.vacias.length} ${c.vacias.length === 1 ? 'DC de canal fría abierta sin piezas' : 'DC de canal fría abiertas sin piezas'}`, detalle: `${c.vacias.slice(0, 3).map((v) => `DC${v.dc} (${v.cliente}, ${v.horas >= 48 ? `${Math.floor(v.horas / 24)} días` : `${v.horas} h`})`).join(', ')}. Pistolear las canales o anularla.`, ruta: '/despacho/informe-canales/frio' });
    if (c.sinGuia.length) out.push({ id: 'dc-fria-sin-guia', nivel: 'atencion', proceso: 'despacho', titulo: `${c.sinGuia.length} ${c.sinGuia.length === 1 ? 'despacho de canal fría cerrado sin guía' : 'despachos de canal fría cerrados sin guía'}`, detalle: `${c.sinGuia.slice(0, 3).map((v) => `DC${v.dc} (${v.cliente})`).join(', ')} en los últimos 7 días. Asignar la guía de transporte.`, ruta: '/despacho/informe-canales/frio' });
    if (c.anomalas.length) out.push({ id: 'dc-fria-merma', nivel: 'atencion', proceso: 'despacho', titulo: `Merma fuera de lo esperado en ${c.anomalas.length} ${c.anomalas.length === 1 ? 'despacho de canal fría' : 'despachos de canal fría'} hoy`, detalle: c.anomalas.slice(0, 3).map((v) => `DC${v.dc} ${v.cliente}: ${pct(v.mermaPct)} frente a ${pct(v.esperada)} esperada`).join(' · '), ruta: '/despacho/informe-canales/frio' });
    return out.length ? out : null;
  },
  (r) => {
    const c = r.despachoProductos;
    if (!c) return null;
    const out: Alerta[] = [];
    const ruta = '/despacho/informe-productos';
    if (c.vacias.length) out.push({ id: 'dc-posta-vacia', nivel: c.vacias.some((v) => v.horas > 48) ? 'atencion' : 'info', proceso: 'despacho', titulo: `${c.vacias.length} ${c.vacias.length === 1 ? 'DC de productos abierta sin empaques' : 'DC de productos abiertas sin empaques'}`, detalle: `${c.vacias.slice(0, 3).map((v) => `DC${v.dc} (${v.cliente}, ${v.horas >= 48 ? `${Math.floor(v.horas / 24)} días` : `${v.horas} h`})`).join(', ')}. Pistolear los empaques o anularla.`, ruta });
    if (c.sinGuia.length) out.push({ id: 'dc-posta-sin-guia', nivel: c.sinGuia.length > 3 ? 'atencion' : 'info', proceso: 'despacho', titulo: `${c.sinGuia.length} ${c.sinGuia.length === 1 ? 'despacho de productos cerrado sin guía' : 'despachos de productos cerrados sin guía'}`, detalle: `${c.sinGuia.slice(0, 4).map((v) => `DC${v.dc} (${v.cliente})`).join(', ')}${c.sinGuia.length > 4 ? '…' : ''} en los últimos 7 días. Asignar la guía de transporte.`, ruta });
    if (c.arrumes.length) out.push({ id: 'arrume-descuadrado', nivel: c.arrumes.some((a) => Math.abs(a.difKg) > 10) ? 'critica' : 'atencion', proceso: 'despacho', titulo: `${c.arrumes.length} ${c.arrumes.length === 1 ? 'arrume descuadrado' : 'arrumes descuadrados'} hoy`, detalle: `${c.arrumes.slice(0, 3).map((a) => `DC${a.dc} ${a.cliente} arrume ${a.numero ?? '?'}: ${a.difKg > 0 ? '+' : ''}${a.difKg} kg entre báscula y etiquetas`).join(' · ')}. Revisar peso de la estiba o empaques sin leer.`, ruta });
    if (c.vencidos.length) out.push({ id: 'despacho-vencido', nivel: 'critica', proceso: 'despacho', titulo: `${c.vencidos.reduce((s, v) => s + v.n, 0)} ${c.vencidos.reduce((s, v) => s + v.n, 0) === 1 ? 'empaque vencido despachado' : 'empaques vencidos despachados'} hoy`, detalle: c.vencidos.map((v) => `DC${v.dc} ${v.cliente}: ${v.n}`).join(' · '), ruta });
    return out.length ? out : null;
  },
  (r) => {
    const h = r.despachoHoy;
    if (!h?.desfasadas) return null;
    return { id: 'dc-registro-desfasado', nivel: 'info', proceso: 'despacho', titulo: `${h.desfasadas} ${h.desfasadas === 1 ? 'DC de hoy con fecha de registro de ayer' : 'DC de hoy con fecha de registro de ayer'}`, detalle: 'La estación las creó pasada la medianoche y guardó la fecha de registro del día anterior. No afecta la fecha de proceso; revisar la hora de la estación.', ruta: '/despacho/listar' };
  },
  (r) => {
    const i = r.inventarioProductos;
    if (!i) return null;
    const out: Alerta[] = [];
    const ruta = '/inventario/general-productos';
    if (i.vencidasKg > 0) out.push({ id: 'inventario-vencido', nivel: 'critica', proceso: 'despacho', titulo: `${kg(i.vencidasKg)} de producto vencido en inventario`, detalle: `${i.vencidasUnds} ${i.vencidasUnds === 1 ? 'pieza' : 'piezas'} · ${i.porCliente.filter((c) => c.vencidasKg > 0).map((c) => `${c.cliente}: ${kg(c.vencidasKg)}`).join(' · ')}. Retirarlas o darles salida.`, ruta });
    if (i.porVencerKg > 0) out.push({ id: 'inventario-por-vencer', nivel: 'atencion', proceso: 'despacho', titulo: `${kg(i.porVencerKg)} vencen en 3 días o menos`, detalle: `${i.porCliente.filter((c) => c.porVencerKg > 0).map((c) => `${c.cliente}: ${kg(c.porVencerKg)}`).join(' · ')}. Despacharlos primero (FEFO).`, ruta });
    if (i.viejasKg > 0) out.push({ id: 'inventario-viejo', nivel: 'atencion', proceso: 'despacho', titulo: `${kg(i.viejasKg)} llevan más de 15 días en inventario`, detalle: `La canastilla más vieja tiene ${i.edadMax} días. ${i.porCliente.filter((c) => c.viejasKg > 0).map((c) => `${c.cliente}: ${kg(c.viejasKg)}`).join(' · ')}.`, ruta });
    return out.length ? out : null;
  },

  (r) => {
    const c = r.inventarioCanales;
    if (!c) return null;
    const out: Alerta[] = [];
    const ruta = '/inventario/general-canales/cliente';
    if (c.sinCava > 0) out.push({ id: 'canales-sin-cava', nivel: c.sinCavaDias >= 1 ? 'critica' : 'atencion', proceso: 'beneficio', titulo: `${c.sinCava} ${c.sinCava === 1 ? 'canal pesada sin cava' : 'canales pesadas sin cava'} (${kg(c.sinCavaKg)})`, detalle: `No aparecen en ningún inventario desde hace hasta ${c.sinCavaDias} día(s). ${c.porCliente.filter((x) => x.sinCava > 0).map((x) => `${x.cliente}: ${x.sinCava}`).join(' · ')}. Ubicarlas en cava desde la estación o corregirlas en Editar canal caliente.`, ruta });
    if (c.huerfanas > 0) out.push({ id: 'canales-huerfanas', nivel: 'info', proceso: 'despacho', titulo: `${c.huerfanas} media(s) canal huérfanas en cava`, detalle: 'La otra media del mismo animal ya salió o está en otra bodega. Revisar si quedaron por error.', ruta });
    if (c.ambiguas > 0) out.push({ id: 'canales-ambiguas', nivel: 'atencion', proceso: 'despacho', titulo: `${c.ambiguas} canal(es) sin bodega resuelta`, detalle: 'Su bodega tiene el mismo nombre en más de un cliente; no se cuentan en el inventario. Revisar los nombres de las bodegas.', ruta: '/inventario/bodegas' });
    return out.length ? out : null;
  },

  // ---------- Beneficio ----------
  (r) => {
    const viejas = r.cavas.reduce((a, c) => a + c.piezasMas4Dias, 0);
    if (!viejas) return null;
    const kgViejas = r.cavas.filter((c) => c.piezasMas4Dias > 0).reduce((a, c) => a + c.kg * (c.piezasMas4Dias / c.piezas), 0);
    const peor = [...r.cavas].sort((a, b) => b.diasMax - a.diasMax)[0];
    return {
      id: 'canales-viejas',
      nivel: viejas >= 20 ? 'critica' : 'atencion',
      proceso: 'despacho',
      titulo: `${entero(viejas)} canales llevan más de 4 días en cava`,
      detalle: `Son unos ${kg(kgViejas)} en frío; la más antigua tiene ${peor.diasMax.toFixed(1)} días (${peor.bodega} · ${peor.cava}). Priorizar su despacho o pasarlas a desposte.`,
      ruta: '/despacho/informe-canales/frio',
    };
  },
  (r) =>
    r.hoy && r.canalCaliente.lotesAbiertos
      ? { id: 'lotes-sin-cerrar', nivel: 'atencion', proceso: 'beneficio', titulo: `${r.canalCaliente.lotesAbiertos} ${r.canalCaliente.lotesAbiertos === 1 ? 'lote de beneficio sin cerrar' : 'lotes de beneficio sin cerrar'} canal caliente`, detalle: 'Mientras el lote siga abierto, el rendimiento y el inventario de canales de la jornada quedan incompletos.' }
      : null,
  (r) => {
    const faltan = r.beneficio.animalesProgramados - r.beneficio.sacrificados;
    return r.hoy && r.beneficio.ordenesActivas > 0 && faltan > 0
      ? { id: 'sacrificio-pendiente', nivel: 'info', proceso: 'beneficio', titulo: `Faltan ${entero(faltan)} animales por sacrificar`, detalle: `Van ${entero(r.beneficio.sacrificados)} de ${entero(r.beneficio.animalesProgramados)} programados en las órdenes de beneficio abiertas.` }
      : null;
  },
  (r) => {
    const { rendimientoJornada: j, rendimiento30: m } = r.beneficio;
    if (j == null || m == null || r.canalCaliente.piezas < 5) return null;
    if (j < m - 2) return { id: 'rendimiento-bajo', nivel: 'atencion', proceso: 'beneficio', titulo: `Rendimiento en canal bajo: ${pct(j)}`, detalle: `El promedio de los últimos 30 días es ${pct(m)}. Revisar el tipo de ganado recibido, el pesaje en pie y el peso de las pieles del día.` };
    if (j > m + 2) return { id: 'rendimiento-alto', nivel: 'bien', proceso: 'beneficio', titulo: `Buen rendimiento en canal: ${pct(j)}`, detalle: `Está ${(j - m).toFixed(1)} puntos por encima del promedio de 30 días (${pct(m)}).` };
    return null;
  },
  (r) => {
    const { canalesHora, canalesHora30, horasActivas } = r.sacrificio.velocidad;
    if (!canalesHora || !canalesHora30 || horasActivas < 0.5) return null;
    const v = variacion(canalesHora, canalesHora30);
    if (v == null) return null;
    if (v <= -15) return { id: 'linea-lenta', nivel: 'atencion', proceso: 'beneficio', titulo: `La línea va lenta: ${entero(canalesHora)} canales/h`, detalle: `Es ${entero(-v)} % menos que el promedio de 30 días (${entero(canalesHora30)} canales/h). Ver las pausas y el ciclo por etapa para ubicar el cuello de botella.` };
    if (v >= 15) return { id: 'linea-rapida', nivel: 'bien', proceso: 'beneficio', titulo: `La línea va rápida: ${entero(canalesHora)} canales/h`, detalle: `Es ${entero(v)} % más que el promedio de 30 días (${entero(canalesHora30)} canales/h).` };
    return null;
  },
  (r) => {
    const { promedioMin, promedio30Min, stunPielMin, pielCanalMin } = r.sacrificio.ciclo;
    if (promedioMin == null || promedio30Min == null || promedioMin <= promedio30Min + 10) return null;
    const etapa = (stunPielMin ?? 0) >= (pielCanalMin ?? 0) ? 'entre insensibilizado y pielado' : 'entre pielado y pesaje de canal';
    return { id: 'ciclo-largo', nivel: 'atencion', proceso: 'beneficio', titulo: `Ciclo por animal de ${minutos(promedioMin)}`, detalle: `Son ${Math.round(promedioMin - promedio30Min)} minutos más que el promedio de 30 días (${minutos(promedio30Min)}). El tiempo se está yendo ${etapa}.` };
  },
  (r) => {
    const largas = r.sacrificio.pausas.filter((p) => p.minutos >= 30);
    if (!largas.length) return null;
    const total = largas.reduce((a, p) => a + p.minutos, 0);
    return { id: 'pausas-linea', nivel: total >= 90 ? 'atencion' : 'info', proceso: 'beneficio', titulo: `La línea estuvo detenida ${minutos(total)}`, detalle: largas.map((p) => `de ${p.desde} a ${p.hasta} (${minutos(p.minutos)})`).join(', ') + '. Si no fue programado, registrar la causa.' };
  },
  (r) => {
    const incompletos = r.sacrificio.lotes.filter((l, i) => l.canales < l.animales && i < r.sacrificio.lotes.length - 1);
    return incompletos.length
      ? { id: 'lotes-sin-pesar', nivel: 'atencion', proceso: 'beneficio', titulo: `${incompletos.length} ${incompletos.length === 1 ? 'lote con canales sin pesar' : 'lotes con canales sin pesar'}`, detalle: incompletos.map((l) => `OB${l.lote}: ${l.animales - l.canales} de ${l.animales}`).join(', ') + '. Ya pasó el lote siguiente, así que probablemente falta registrar el pesaje.' }
      : null;
  },
  (r) => {
    const { rendimiento30: m, rendimientoClientes } = r.beneficio;
    if (m == null) return null;
    const bajos = rendimientoClientes.filter((c) => c.lotes >= 2 && c.rendimiento != null && c.rendimiento < m - 2);
    return bajos.length
      ? { id: 'clientes-rendimiento', nivel: 'info', proceso: 'beneficio', titulo: `${bajos.length === 1 ? 'Un cliente rinde' : `${bajos.length} clientes rinden`} por debajo del promedio`, detalle: bajos.map((c) => `${c.cliente}: ${pct(c.rendimiento)} en ${c.lotes} lotes`).join('; ') + ` frente a ${pct(m)} de la planta en 30 días.` }
      : null;
  },

  // ---------- Desposte ----------
  (r) => {
    const { eliminadas, total } = r.desposte.eliminadas30;
    const p = total ? (eliminadas / total) * 100 : 0;
    return p >= 4
      ? { id: 'etiquetas-eliminadas', nivel: p >= 8 ? 'critica' : 'atencion', proceso: 'desposte', titulo: `${pct(p)} de las etiquetas se eliminaron`, detalle: `${entero(eliminadas)} de ${entero(total)} en los últimos 30 días. Revisar reimpresiones, errores de pesaje y la báscula de las estaciones que más eliminan.` }
      : null;
  },
  (r) => {
    const { kgHora, kgHora30, horasActivas } = r.desposte.ritmo;
    if (!kgHora || !kgHora30 || horasActivas < 1) return null;
    const v = variacion(kgHora, kgHora30);
    if (v == null) return null;
    if (v <= -15) return { id: 'desposte-lento', nivel: 'atencion', proceso: 'desposte', titulo: `El desposte va lento: ${entero(kgHora)} kg/h`, detalle: `Es ${entero(-v)} % menos que el promedio de 30 días (${entero(kgHora30)} kg/h). Revisar pausas de la sala y la carga por estación.` };
    if (v >= 15) return { id: 'desposte-rapido', nivel: 'bien', proceso: 'desposte', titulo: `El desposte va rápido: ${entero(kgHora)} kg/h`, detalle: `Es ${entero(v)} % más que el promedio de 30 días (${entero(kgHora30)} kg/h).` };
    return null;
  },
  (r) => {
    const largas = r.desposte.ritmo.pausas.filter((p) => p.minutos >= 30);
    if (!largas.length) return null;
    const total = largas.reduce((a, p) => a + p.minutos, 0);
    return { id: 'pausas-desposte', nivel: total >= 120 ? 'atencion' : 'info', proceso: 'desposte', titulo: `La sala de desposte estuvo detenida ${minutos(total)}`, detalle: largas.map((p) => `de ${p.desde} a ${p.hasta} (${minutos(p.minutos)})`).join(', ') + '.' };
  },
  (r) => {
    const est = r.desposte.estacionesJornada.filter((e) => e.estacion !== 'Sin estación');
    if (est.length < 3) return null;
    const max = Math.max(...est.map((e) => e.kg));
    const flojas = est.filter((e) => e.kg < max * 0.5);
    return flojas.length
      ? { id: 'estaciones-desbalanceadas', nivel: 'info', proceso: 'desposte', titulo: `${flojas.map((e) => nombreEstacion(e.estacion)).join(' y ')} con menos de la mitad de carga`, detalle: `${flojas.map((e) => `${nombreEstacion(e.estacion)} ${kg(e.kg)}`).join(', ')} frente a ${kg(max)} de la estación más productiva. Puede ser por producto asignado o por falta de personal.` }
      : null;
  },
  (r) => {
    const sobre = r.desposte.ordenesRecientes.filter((o) => o.kgCanal > 0 && o.kgEtiquetado / o.kgCanal > 1.02);
    return sobre.length
      ? { id: 'op-sobre-100', nivel: 'atencion', proceso: 'desposte', titulo: `${sobre.length === 1 ? 'Una OP etiquetó' : `${sobre.length} OP etiquetaron`} más kilos que los de canal`, detalle: sobre.map((o) => `OP${o.op} ${pct((o.kgEtiquetado / o.kgCanal) * 100, 0)}`).join(', ') + '. La orden de despacho a desposte no tiene todas las canales que se despostaron: el rendimiento real no se puede medir.' }
      : null;
  },
  (r) => {
    const bajas = r.desposte.ordenesRecientes.filter((o) => o.estado !== 'activo' && o.kgCanal > 500 && o.kgEtiquetado / o.kgCanal < 0.6);
    return bajas.length
      ? { id: 'op-rendimiento-bajo', nivel: 'atencion', proceso: 'desposte', titulo: `${bajas.length === 1 ? 'Una OP cerró' : `${bajas.length} OP cerraron`} con rendimiento menor al 60 %`, detalle: bajas.map((o) => `OP${o.op} (${o.cliente}) ${pct((o.kgEtiquetado / o.kgCanal) * 100, 0)}`).join(', ') + '. Verificar si quedaron canastillas sin etiquetar o producto sin registrar.' }
      : null;
  },
  (r) => {
    const { categorias } = r.desposte.ritmo;
    const total = categorias.reduce((a, c) => a + c.kg, 0);
    if (total < 500) return null;
    const cambios = categorias
      .map((c) => ({ ...c, hoy: (c.kg / total) * 100 }))
      .filter((c) => c.participacion30 != null && c.participacion30 >= 5 && Math.abs(c.hoy - (c.participacion30 ?? 0)) >= 8);
    return cambios.length
      ? { id: 'mezcla-desposte', nivel: 'info', proceso: 'desposte', titulo: 'La mezcla de productos cambió frente al mes', detalle: cambios.map((c) => `${nombreCategoria(c.categoria)} ${pct(c.hoy, 0)} (30 días: ${pct(c.participacion30, 0)})`).join('; ') + '. Confirmar que corresponde al pedido del cliente.' }
      : null;
  },
  (r) =>
    r.hoy && r.desposte.ritmo.entrada.canales > 0 && r.desposte.etiquetas === 0
      ? { id: 'desposte-sin-arrancar', nivel: 'info', proceso: 'desposte', titulo: `${entero(r.desposte.ritmo.entrada.canales)} canales entraron a desposte y aún no hay etiquetado`, detalle: `Son ${kg(r.desposte.ritmo.entrada.kg)} esperando en la sala.` }
      : null,

  // ---------- Despacho ----------
  (r) => {
    if (!r.hoy) return null;
    const quietas = r.logistica.ritmo.ordenes.filter((o) => !o.cerrada && o.canastillas === 0 && minutosDesde(o.inicio) >= 120);
    return quietas.length
      ? { id: 'dc-sin-pistolear', nivel: 'atencion', proceso: 'despacho', titulo: `${quietas.length === 1 ? 'Una orden de despacho lleva' : `${quietas.length} órdenes de despacho llevan`} más de 2 horas sin pistolear`, detalle: quietas.map((o) => `DC${o.dc} (${o.cliente}, abierta hace ${minutos(minutosDesde(o.inicio))})`).join(', ') + '. Verificar si el pedido existe o si debe anularse.' }
      : null;
  },
  (r) => {
    const { minutosPorOrden: j, minutosPorOrden30: m } = r.logistica.ritmo;
    if (j == null || m == null || r.logistica.ritmo.ordenes.filter((o) => o.cerrada).length < 2) return null;
    if (j > m + 10) return { id: 'despacho-lento', nivel: 'atencion', proceso: 'despacho', titulo: `Cada orden de despacho está tardando ${minutos(j)}`, detalle: `El promedio de 30 días es ${minutos(m)}. Revisar si falta personal en pistoleo o si el producto no está listo en bodega.` };
    if (j < m - 10) return { id: 'despacho-agil', nivel: 'bien', proceso: 'despacho', titulo: `Las órdenes de despacho salen en ${minutos(j)}`, detalle: `Más rápido que el promedio de 30 días (${minutos(m)}).` };
    return null;
  },
  (r) => {
    const { kgHora, kgHora30, kgJornada } = r.logistica.ritmo;
    if (!kgHora || !kgHora30 || kgJornada < 1000) return null;
    const v = variacion(kgHora, kgHora30);
    return v != null && v <= -25 ? { id: 'pistoleo-lento', nivel: 'info', proceso: 'despacho', titulo: `El pistoleo va a ${entero(kgHora)} kg/h`, detalle: `Es ${entero(-v)} % menos que el promedio de 30 días (${entero(kgHora30)} kg/h).` } : null;
  },
  (r) =>
    r.logistica.trasladosActivos
      ? { id: 'traslados-abiertos', nivel: 'info', proceso: 'despacho', titulo: `${r.logistica.trasladosActivos} ${r.logistica.trasladosActivos === 1 ? 'traslado abierto' : 'traslados abiertos'}`, detalle: 'El producto en tránsito no cuenta en ninguna bodega hasta que se cierre el traslado.' }
      : null,
  (r) => {
    const total = r.cavas.reduce((a, c) => a + c.piezas, 0);
    const kgTotal = r.cavas.reduce((a, c) => a + c.kg, 0);
    return total >= 100
      ? { id: 'inventario-cavas', nivel: 'info', proceso: 'despacho', titulo: `${entero(total)} canales en cavas (${kg(kgTotal)})`, detalle: `Repartidas en ${r.cavas.length} ${r.cavas.length === 1 ? 'cava' : 'cavas'}. Es el inventario disponible para despachar o despostar.` }
      : null;
  },
];

export function generarAlertas(r: ResumenParaAlertas): Alerta[] {
  const alertas = REGLAS.flatMap((regla) => {
    const salida = regla(r);
    return salida ? (Array.isArray(salida) ? salida : [salida]) : [];
  });
  if (!alertas.length) {
    const sinActividad = r.recepcion.animalesPie + r.beneficio.sacrificados + r.desposte.etiquetas + r.logistica.ritmo.kgJornada === 0;
    return [
      sinActividad
        ? { id: 'sin-actividad', nivel: 'info', proceso: 'planta', titulo: r.hoy ? 'Todavía no hay actividad registrada hoy' : 'Esta jornada no registró actividad', detalle: r.hoy ? 'Las alertas aparecerán a medida que las estaciones registren recepción, sacrificio, desposte o despachos.' : 'No hubo recepción, sacrificio, desposte ni despachos ese día.' }
        : { id: 'todo-en-orden', nivel: 'bien', proceso: 'planta', titulo: 'Todo en orden', detalle: 'Ningún indicador de la jornada se sale de lo normal.' },
    ];
  }
  return alertas.sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel]);
}
