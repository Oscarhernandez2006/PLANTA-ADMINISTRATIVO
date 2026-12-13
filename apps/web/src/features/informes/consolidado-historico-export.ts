import autoTable from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from './sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from './sacrificio-excel';
import type { FilaConsolidado, InformeConsolidado } from './api';
import { acumular, promKgDe, ranking, rendimientoDe, type Acumulado } from './consolidado-historico-calculos';

/* INFORME CONSOLIDADO HISTÓRICO DE BENEFICIO (PDF apaisado y Excel): resumen del periodo (lotes,
 * reses, pesos, rendimiento, contra el periodo anterior y el año anterior), ranking de firmadores
 * y una fila por lote con fecha, proveedor, firmador, cliente, procedencia, municipio, guía, lote,
 * reses por tipo, totales, piel, PEP, PEC, promedio y rendimiento; al final los totales. Mismo
 * encabezado, pie y estilos que los demás informes de la planta. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const txt = (v: string | null) => v ?? '—';
const n0 = (v: number | null) => (v == null ? '—' : num(v, 0));
const n1 = (v: number | null) => (v == null ? '—' : num(v, 1));
const pct = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)} %`);
const variacion = (actual: number | null, anterior: number | null, puntos = false) => {
  if (actual == null || anterior == null || (!puntos && anterior === 0)) return '—';
  const d = puntos ? actual - anterior : ((actual - anterior) / anterior) * 100;
  return `${d > 0 ? '+' : ''}${d.toFixed(1)}${puntos ? ' pts' : ' %'}`;
};

export const COLUMNAS_CONSOLIDADO = ['FECHA', 'PROVEEDOR', 'FIRMADOR', 'CLIENTE', 'PROCEDENCIA', 'MUNICIPIO', 'GUÍA', 'LOTE', 'NOVILLO', 'NOVILLA', 'VACA', 'TORO', 'BÚFALO(A)', 'TOTALES', 'PIEL(kg)', 'PEP(kg)', 'PEC(kg)', 'PROM.(kg)', 'RND(%)'] as const;

export interface TotalesConsolidado extends Acumulado {
  totales: number;
  pielKg: number;
  pepKg: number;
  pecKg: number;
  promKg: number | null;
  rendimiento: number | null;
}

export function totalesConsolidado(filas: FilaConsolidado[]): TotalesConsolidado {
  const a = acumular(filas);
  return { ...a, totales: a.reses, pielKg: a.kgPiel, pepKg: a.kgPie, pecKg: a.kgCanal, promKg: promKgDe(a), rendimiento: rendimientoDe(a) };
}

const TITULO = 'INFORME CONSOLIDADO HISTÓRICO DE BENEFICIO';
const periodo = (r: InformeConsolidado) => `${fmtFecha(r.desde)} AL ${fmtFecha(r.hasta)}`;
const filtrosTexto = (r: InformeConsolidado) => {
  const f = r.filtros;
  const partes = [f.firmador && `FIRMADOR: ${f.firmador}`, f.proveedor && `PROVEEDOR: ${f.proveedor}`, f.cliente && `CLIENTE: ${f.cliente}`, f.municipio && `MUNICIPIO: ${f.municipio}`].filter(Boolean);
  return partes.length ? partes.join(' · ') : 'TODOS LOS FIRMADORES';
};
const sufijo = (r: InformeConsolidado) => `${r.desde}_${r.hasta}${r.filtros.firmador ? `-${r.filtros.firmador.replace(/[^\w]+/g, '_').toLowerCase()}` : ''}`;

/** Filas del cuadro comparativo (periodo · anterior · año anterior). */
function comparativo(r: InformeConsolidado, t: TotalesConsolidado) {
  const ant = r.anterior, aa = r.anioAnterior;
  const hayAA = aa.lotes > 0;
  const fila = (concepto: string, actual: number | null, a1: number | null, a2: number | null, fmt: (v: number | null) => string, puntos = false) => [concepto, fmt(actual), fmt(a1), variacion(actual, a1, puntos), hayAA ? fmt(a2) : '—', hayAA ? variacion(actual, a2, puntos) : '—'];
  return [
    fila('LOTES', t.lotes, ant.lotes, aa.lotes, n0),
    fila('RESES', t.totales, ant.reses, aa.reses, n0),
    fila('PEP (kg)', t.pepKg, ant.kgPie, aa.kgPie, n0),
    fila('PEC (kg)', t.pecKg, ant.kgCanal, aa.kgCanal, n1),
    fila('PROMEDIO POR RES (kg)', t.promKg, ant.promKg, aa.promKg, n1),
    fila('RENDIMIENTO', t.rendimiento, ant.rendimiento, aa.rendimiento, pct, true),
  ];
}

export async function generarConsolidadoHistoricoPdf(r: InformeConsolidado, operario: string) {
  const { doc, base, lbl, cabecera, pie, inicioY } = await iniciarPdf('landscape');
  const t = totalesConsolidado(r.filas);
  const negrita = { fontStyle: 'bold' as const };
  const top = ranking(r.filas, 'firmador', r.anteriorPor.firmador).slice(0, 10);
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[TITULO]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: 'PERÍODO', styles: lbl }, { content: 'FILTROS', styles: lbl }, { content: 'LOTES', styles: lbl }, { content: 'RESES', styles: lbl }],
      [periodo(r), filtrosTexto(r), String(t.lotes), String(t.totales)],
    ],
    columnStyles: { 0: { cellWidth: 60 }, 2: { cellWidth: 30 }, 3: { cellWidth: 30 } },
  });
  // Resumen comparativo y ranking de firmadores, lado a lado.
  const yResumen = finalY(doc) + 3;
  autoTable(doc, {
    ...base,
    startY: yResumen,
    tableWidth: 136,
    headStyles: cabecera,
    styles: { ...base.styles, fontSize: 7, cellPadding: 0.8 },
    head: [['CONCEPTO', 'PERÍODO', `ANTERIOR (${fmtFecha(r.anterior.desde)} – ${fmtFecha(r.anterior.hasta)})`, 'VAR.', `AÑO ANTERIOR`, 'VAR.']],
    body: comparativo(r, t),
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 36 }, 1: { fontStyle: 'bold' } },
  });
  const yFinResumen = finalY(doc);
  autoTable(doc, {
    ...base,
    startY: yResumen,
    margin: { ...base.margin, left: base.margin.left + 139 },
    tableWidth: 142,
    headStyles: cabecera,
    styles: { ...base.styles, fontSize: 7, cellPadding: 0.8 },
    head: [['#', 'FIRMADOR (TOP 10 POR RESES)', 'LOTES', 'RESES', 'PART.', 'PEC (kg)', 'PROM.', 'RND', 'VAR.']],
    body: top.map((f, i) => [String(i + 1), f.nombre, String(f.lotes), String(f.reses), `${f.participacion.toFixed(1)} %`, num(f.kgCanal, 0), n1(f.promKg), pct(f.rendimiento), f.variacion == null ? (f.resesAnterior == null ? 'nuevo' : '—') : `${f.variacion > 0 ? '+' : ''}${f.variacion.toFixed(0)} %`]),
    columnStyles: { 0: { cellWidth: 6 }, 1: { halign: 'left', cellWidth: 48 } },
  });
  const yDetalle = Math.max(yFinResumen, finalY(doc)) + 3;
  autoTable(doc, {
    ...base,
    startY: yDetalle,
    headStyles: cabecera,
    showHead: 'everyPage',
    styles: { ...base.styles, fontSize: 6, cellPadding: 0.5 },
    head: [[...COLUMNAS_CONSOLIDADO]],
    // Suma 281 mm: el ancho útil de la hoja A4 apaisada con los márgenes del encabezado.
    columnStyles: {
      0: { cellWidth: 14 },
      1: { cellWidth: 25, halign: 'left' },
      2: { cellWidth: 25, halign: 'left' },
      3: { cellWidth: 26, halign: 'left' },
      4: { cellWidth: 21, halign: 'left' },
      5: { cellWidth: 18, halign: 'left' },
      6: { cellWidth: 24 },
      7: { cellWidth: 9 },
      8: { cellWidth: 11 },
      9: { cellWidth: 10 },
      10: { cellWidth: 8 },
      11: { cellWidth: 8 },
      12: { cellWidth: 13 },
      13: { cellWidth: 12 },
      14: { cellWidth: 10, halign: 'right' },
      15: { cellWidth: 12, halign: 'right' },
      16: { cellWidth: 12, halign: 'right' },
      17: { cellWidth: 12, halign: 'right' },
      18: { cellWidth: 11, halign: 'right' },
    },
    body: [
      ...r.filas.map((f) => [fmtFecha(f.fecha), txt(f.proveedor), txt(f.firmador), txt(f.cliente), txt(f.procedencia), txt(f.municipio), txt(f.guia), f.lote == null ? (f.ob == null ? '—' : `OB${f.ob}`) : String(f.lote), String(f.novillo), String(f.novilla), String(f.vaca), String(f.toro), String(f.bufalo), String(f.totales), n0(f.pielKg), n0(f.pepKg), n1(f.pecKg), n1(f.promKg), n1(f.rendimiento)]),
      [
        { content: `TOTALES · ${t.lotes} ${t.lotes === 1 ? 'LOTE' : 'LOTES'}`, colSpan: 8, styles: { ...lbl, halign: 'right' } },
        { content: String(t.novillo), styles: negrita },
        { content: String(t.novilla), styles: negrita },
        { content: String(t.vaca), styles: negrita },
        { content: String(t.toro), styles: negrita },
        { content: String(t.bufalo), styles: negrita },
        { content: String(t.totales), styles: negrita },
        { content: num(t.pielKg, 0), styles: { ...negrita, halign: 'right' } },
        { content: num(t.pepKg, 0), styles: { ...negrita, halign: 'right' } },
        { content: num(t.pecKg, 1), styles: { ...negrita, halign: 'right' } },
        { content: n1(t.promKg), styles: { ...negrita, halign: 'right' } },
        { content: n1(t.rendimiento), styles: { ...negrita, halign: 'right' } },
      ],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 2,
    styles: { ...base.styles, fontSize: 6.5, fontStyle: 'bold', halign: 'left' },
    body: [['PEP(Peso En Pie), PEC(Peso En Caliente), PROM(Promedio por res = PEC / TOTALES), RND(Rendimiento = PEC / PEP). Variaciones contra el periodo anterior de la misma duración y el mismo periodo del año anterior.']],
  });
  pie(operario);
  return { doc, nombre: `informe-consolidado-historico-${sufijo(r)}.pdf` };
}

const ANCHOS = [11, 30, 30, 30, 20, 20, 20, 7, 8, 8, 7, 7, 10, 9, 9, 9, 9, 10, 8];

/** Informe consolidado histórico como hoja (vista previa y .xlsx). */
export function hojaConsolidadoHistorico(r: InformeConsolidado, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const { filas, fila, vacia, lbl, pie } = constructorHoja(cols);
  const t = totalesConsolidado(r.filas);
  const top = ranking(r.filas, 'firmador', r.anteriorPor.firmador).slice(0, 10);
  fila({ valor: '', span: 3, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 6, bold: true }, { valor: '', span: 3, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 6, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 6, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 6, bold: true });
  fila(lbl(TITULO, { span: cols, size: 14 }));
  fila(lbl('PERÍODO', { span: 4 }), lbl('FILTROS', { span: 9 }), lbl('LOTES', { span: 3 }), lbl('RESES', { span: 3 }));
  fila({ valor: periodo(r), span: 4 }, { valor: filtrosTexto(r), span: 9 }, { valor: t.lotes, span: 3 }, { valor: t.totales, span: 3 });
  vacia();
  // Comparativo del periodo.
  fila(lbl('RESUMEN DEL PERÍODO', { span: cols, align: 'left' }));
  fila(lbl('CONCEPTO', { span: 4 }), lbl('PERÍODO', { span: 3 }), lbl(`ANTERIOR (${fmtFecha(r.anterior.desde)} – ${fmtFecha(r.anterior.hasta)})`, { span: 4 }), lbl('VAR.', { span: 2 }), lbl(`AÑO ANTERIOR (${fmtFecha(r.anioAnterior.desde)} – ${fmtFecha(r.anioAnterior.hasta)})`, { span: 4 }), lbl('VAR.', { span: 2 }));
  comparativo(r, t).forEach(([c, a, b, v1, d, v2]) => fila({ valor: c, span: 4, align: 'left', bold: true }, { valor: a, span: 3, bold: true }, { valor: b, span: 4 }, { valor: v1, span: 2 }, { valor: d, span: 4 }, { valor: v2, span: 2 }));
  vacia();
  // Ranking de firmadores.
  fila(lbl('FIRMADORES · TOP 10 POR RESES', { span: cols, align: 'left' }));
  fila(lbl('#', { span: 1 }), lbl('FIRMADOR', { span: 6 }), lbl('LOTES', { span: 2 }), lbl('RESES', { span: 2 }), lbl('PART.', { span: 2 }), lbl('PEC (kg)', { span: 2 }), lbl('PROM. (kg)', { span: 2 }), lbl('RND', { span: 1 }), lbl('VAR.', { span: 1 }));
  top.forEach((f, i) => fila({ valor: i + 1, span: 1 }, { valor: f.nombre, span: 6, align: 'left' }, { valor: f.lotes, span: 2 }, { valor: f.reses, span: 2 }, { valor: `${f.participacion.toFixed(1)} %`, span: 2 }, { valor: f.kgCanal, span: 2, fmt: '#,##0' }, { valor: f.promKg, span: 2, fmt: '#,##0.0' }, { valor: f.rendimiento == null ? '—' : `${f.rendimiento.toFixed(1)} %`, span: 1 }, { valor: f.variacion == null ? (f.resesAnterior == null ? 'nuevo' : '—') : `${f.variacion > 0 ? '+' : ''}${f.variacion.toFixed(0)} %`, span: 1 }));
  vacia();
  fila(...COLUMNAS_CONSOLIDADO.map((h) => lbl(h)));
  r.filas.forEach((f) =>
    fila(
      { valor: fmtFecha(f.fecha) },
      { valor: txt(f.proveedor), align: 'left' },
      { valor: txt(f.firmador), align: 'left' },
      { valor: txt(f.cliente), align: 'left' },
      { valor: txt(f.procedencia), align: 'left' },
      { valor: txt(f.municipio), align: 'left' },
      { valor: txt(f.guia) },
      { valor: f.lote ?? (f.ob == null ? null : `OB${f.ob}`) },
      { valor: f.novillo },
      { valor: f.novilla },
      { valor: f.vaca },
      { valor: f.toro },
      { valor: f.bufalo },
      { valor: f.totales, bold: true },
      { valor: f.pielKg, fmt: '#,##0' },
      { valor: f.pepKg, fmt: '#,##0' },
      { valor: f.pecKg, fmt: '#,##0.0' },
      { valor: f.promKg, fmt: '#,##0.0' },
      { valor: f.rendimiento, fmt: '#,##0.0' },
    ),
  );
  fila(
    lbl(`TOTALES · ${t.lotes} ${t.lotes === 1 ? 'LOTE' : 'LOTES'}`, { span: 8, align: 'right' }),
    { valor: t.novillo, bold: true },
    { valor: t.novilla, bold: true },
    { valor: t.vaca, bold: true },
    { valor: t.toro, bold: true },
    { valor: t.bufalo, bold: true },
    { valor: t.totales, bold: true },
    { valor: t.pielKg, fmt: '#,##0', bold: true },
    { valor: t.pepKg, fmt: '#,##0', bold: true },
    { valor: t.pecKg, fmt: '#,##0.0', bold: true },
    { valor: t.promKg, fmt: '#,##0.0', bold: true },
    { valor: t.rendimiento, fmt: '#,##0.0', bold: true },
  );
  fila({ valor: 'PEP(Peso En Pie), PEC(Peso En Caliente), PROM(Promedio por res = PEC / TOTALES), RND(Rendimiento = PEC / PEP).', span: cols, bold: true, align: 'left' });
  pie(operario);
  return { nombre: `informe-consolidado-historico-${sufijo(r)}.xlsx`, anchos: ANCHOS, filas, horizontal: true };
}

export const generarConsolidadoHistoricoExcel = (r: InformeConsolidado, operario: string) => escribirXlsx(hojaConsolidadoHistorico(r, operario));
