import autoTable from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from './sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from './sacrificio-excel';
import type { FilaConsolidado, InformeConsolidado } from './api';

/* INFORME CONSOLIDADO HISTÓRICO DE BENEFICIO (PDF apaisado y Excel): una fila por lote de
 * sacrificio con fecha, proveedor, firmador, cliente, procedencia, municipio, guía, lote, reses por
 * tipo, totales, piel, PEP, PEC y promedio; al final los totales del rango. Mismo encabezado,
 * pie y estilos que los demás informes de la planta. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const txt = (v: string | null) => v ?? '—';
const n0 = (v: number | null) => (v == null ? '—' : num(v, 0));
const n1 = (v: number | null) => (v == null ? '—' : num(v, 1));

export const COLUMNAS_CONSOLIDADO = ['FECHA', 'PROVEEDOR', 'FIRMADOR', 'CLIENTE', 'PROCEDENCIA', 'MUNICIPIO', 'GUÍA', 'LOTE', 'NOVILLO', 'NOVILLA', 'VACA', 'TORO', 'BÚFALO(A)', 'TOTALES', 'PIEL(kg)', 'PEP(kg)', 'PEC(kg)', 'PROM.(kg)'] as const;

export interface TotalesConsolidado {
  lotes: number;
  novillo: number;
  novilla: number;
  vaca: number;
  toro: number;
  bufalo: number;
  totales: number;
  pielKg: number;
  pepKg: number;
  pecKg: number;
  promKg: number | null;
}

export function totalesConsolidado(filas: FilaConsolidado[]): TotalesConsolidado {
  const t = filas.reduce(
    (a, f) => ({
      lotes: a.lotes + 1,
      novillo: a.novillo + f.novillo,
      novilla: a.novilla + f.novilla,
      vaca: a.vaca + f.vaca,
      toro: a.toro + f.toro,
      bufalo: a.bufalo + f.bufalo,
      totales: a.totales + f.totales,
      pielKg: a.pielKg + (f.pielKg ?? 0),
      pepKg: a.pepKg + (f.pepKg ?? 0),
      pecKg: a.pecKg + (f.pecKg ?? 0),
    }),
    { lotes: 0, novillo: 0, novilla: 0, vaca: 0, toro: 0, bufalo: 0, totales: 0, pielKg: 0, pepKg: 0, pecKg: 0 },
  );
  return { ...t, promKg: t.totales > 0 && t.pecKg > 0 ? Math.round((t.pecKg / t.totales) * 10) / 10 : null };
}

const TITULO = 'INFORME CONSOLIDADO HISTÓRICO DE BENEFICIO';
const periodo = (r: InformeConsolidado) => `${fmtFecha(r.desde)} AL ${fmtFecha(r.hasta)}`;
const firmadorTexto = (r: InformeConsolidado) => r.firmador ?? 'TODOS LOS FIRMADORES';
const sufijo = (r: InformeConsolidado) => `${r.desde}_${r.hasta}${r.firmador ? `-${r.firmador.replace(/[^\w]+/g, '_').toLowerCase()}` : ''}`;

export async function generarConsolidadoHistoricoPdf(r: InformeConsolidado, operario: string) {
  const { doc, base, lbl, cabecera, pie, inicioY } = await iniciarPdf('landscape');
  const t = totalesConsolidado(r.filas);
  const negrita = { fontStyle: 'bold' as const };
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[TITULO]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: 'PERÍODO', styles: lbl }, { content: 'FIRMADOR', styles: lbl }, { content: 'LOTES', styles: lbl }, { content: 'RESES', styles: lbl }],
      [periodo(r), firmadorTexto(r), String(t.lotes), String(t.totales)],
    ],
    columnStyles: { 0: { cellWidth: 60 }, 2: { cellWidth: 30 }, 3: { cellWidth: 30 } },
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    styles: { ...base.styles, fontSize: 6, cellPadding: 0.5 },
    head: [[...COLUMNAS_CONSOLIDADO]],
    // Suma 281 mm: el ancho útil de la hoja A4 apaisada con los márgenes del encabezado.
    columnStyles: {
      0: { cellWidth: 14 },
      1: { cellWidth: 27, halign: 'left' },
      2: { cellWidth: 27, halign: 'left' },
      3: { cellWidth: 27, halign: 'left' },
      4: { cellWidth: 22, halign: 'left' },
      5: { cellWidth: 18, halign: 'left' },
      6: { cellWidth: 25 },
      7: { cellWidth: 9 },
      8: { cellWidth: 11 },
      9: { cellWidth: 10 },
      10: { cellWidth: 9 },
      11: { cellWidth: 8 },
      12: { cellWidth: 13 },
      13: { cellWidth: 12 },
      14: { cellWidth: 11, halign: 'right' },
      15: { cellWidth: 12, halign: 'right' },
      16: { cellWidth: 13, halign: 'right' },
      17: { cellWidth: 13, halign: 'right' },
    },
    body: [
      ...r.filas.map((f) => [fmtFecha(f.fecha), txt(f.proveedor), txt(f.firmador), txt(f.cliente), txt(f.procedencia), txt(f.municipio), txt(f.guia), f.lote == null ? '—' : String(f.lote), String(f.novillo), String(f.novilla), String(f.vaca), String(f.toro), String(f.bufalo), String(f.totales), n0(f.pielKg), n0(f.pepKg), n1(f.pecKg), n1(f.promKg)]),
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
      ],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 2,
    styles: { ...base.styles, fontSize: 6.5, fontStyle: 'bold', halign: 'left' },
    body: [['PEP(Peso En Pie), PEC(Peso En Caliente), PROM(Promedio por res = PEC / TOTALES).']],
  });
  pie(operario);
  return { doc, nombre: `informe-consolidado-historico-${sufijo(r)}.pdf` };
}

const ANCHOS = [11, 30, 30, 30, 20, 20, 20, 7, 8, 8, 7, 7, 10, 9, 9, 9, 9, 10];

/** Informe consolidado histórico como hoja (vista previa y .xlsx). */
export function hojaConsolidadoHistorico(r: InformeConsolidado, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const { filas, fila, vacia, lbl, pie } = constructorHoja(cols);
  const t = totalesConsolidado(r.filas);
  fila({ valor: '', span: 3, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 6, bold: true }, { valor: '', span: 3, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 6, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 6, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 6, bold: true });
  fila(lbl(TITULO, { span: cols, size: 14 }));
  fila(lbl('PERÍODO', { span: 4 }), lbl('FIRMADOR', { span: 8 }), lbl('LOTES', { span: 3 }), lbl('RESES', { span: 3 }));
  fila({ valor: periodo(r), span: 4 }, { valor: firmadorTexto(r), span: 8 }, { valor: t.lotes, span: 3 }, { valor: t.totales, span: 3 });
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
      { valor: f.lote },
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
  );
  fila({ valor: 'PEP(Peso En Pie), PEC(Peso En Caliente), PROM(Promedio por res = PEC / TOTALES).', span: cols, bold: true, align: 'left' });
  pie(operario);
  return { nombre: `informe-consolidado-historico-${sufijo(r)}.xlsx`, anchos: ANCHOS, filas };
}

export const generarConsolidadoHistoricoExcel = (r: InformeConsolidado, operario: string) => escribirXlsx(hojaConsolidadoHistorico(r, operario));
