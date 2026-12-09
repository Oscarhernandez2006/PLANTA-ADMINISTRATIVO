import { jsPDF } from 'jspdf';
import autoTable, { type CellInput } from 'jspdf-autotable';
import logoUrl from '@/assets/logo-santacruz.png';
import type { CanalPiezaTipo, DetalleSacrificio, SacrificioAnimal } from './api';
import { clienteTexto, num, tituloSacrificio } from './sacrificio-export';

/* Reporte beneficio de animales · medias canales (primer icono "P" de FrigoAPP): una fila por
 * animal, y dentro de la fila las dos medias canales una encima de la otra (barcode, tipo,
 * pieza, PEC y destino), separadas por una línea de guiones como en el informe original. */

const INK: [number, number, number] = [31, 41, 55];
const GRAY: [number, number, number] = [243, 244, 246];
const TEXT: [number, number, number] = [17, 17, 17];

export const NOMBRE_PIEZA: Record<CanalPiezaTipo, string> = {
  canal: 'CANAL COMPLETA DE RES',
  cizq: 'MEDIA CANAL CON COLA DE RES',
  cder: 'MEDIA CANAL SR DE RES',
};

/** Código de barras del precinto: {lote}-{turno}{tipoCanal}{lateralidad} (1 = completa, 2 = izq. con cola, 3 = der. sin cola). */
export function codigoBarras(lote: number, turno: number, canalTipo: SacrificioAnimal['canalTipo'], pieza: CanalPiezaTipo) {
  const digito = canalTipo === 'canal_completa' ? 1 : pieza === 'cizq' ? 2 : 3;
  const lado = pieza === 'cizq' ? 'I' : pieza === 'cder' ? 'D' : '';
  return `${lote}-${turno}${digito}${lado}`;
}

const SEP = '----------';
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'America/Bogota' });

/** Celda con un valor por pieza, apilados y separados por guiones. */
const apilado = (vals: (string | number | null | undefined)[]) => vals.map((v) => `${v ?? '—'}\n${SEP}`).join('\n');

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const finalY = (doc: jsPDF) => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
const ahora = () => new Date().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });

/** Genera el reporte de beneficio por medias canales (A4 vertical) sin descargarlo. */
export async function generarSacrificioMediasPdf(d: DetalleSacrificio, operario: string) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 8;
  const contentW = pageW - margin * 2;

  // Encabezado: logo | datos de la empresa | recuadro vacío (igual que el reporte de beneficio).
  const headerY = margin;
  const headerH = 22;
  const logoW = 0.22 * contentW;
  const derW = 0.22 * contentW;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.3);
  doc.rect(margin, headerY, contentW, headerH);
  doc.line(margin + logoW, headerY, margin + logoW, headerY + headerH);
  doc.line(pageW - margin - derW, headerY, pageW - margin - derW, headerY + headerH);
  const img = await loadImage(logoUrl);
  if (img) doc.addImage(img, 'PNG', margin + 6, headerY + 2.5, logoW - 12, headerH - 5, undefined, 'FAST');
  doc.setTextColor(...TEXT);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const cx = margin + logoW + (contentW - logoW - derW) / 2;
  doc.text('AGROPECUARIA SANTA CRUZ LTDA', cx, headerY + 5, { align: 'center' });
  doc.text('NIT. 830.505.537-2', cx, headerY + 9.5, { align: 'center' });
  doc.text('KM 3 VÍA ORIENTAL TEL. 3766701', cx, headerY + 14, { align: 'center' });
  doc.text('MALAMBO - ATLÁNTICO', cx, headerY + 18.5, { align: 'center' });

  const base = {
    margin: { left: margin, right: margin },
    theme: 'grid' as const,
    styles: { lineColor: INK, lineWidth: 0.2, textColor: TEXT, fontSize: 7, cellPadding: 0.8, halign: 'center' as const, valign: 'middle' as const },
  };
  const lbl = { fontStyle: 'bold' as const, fillColor: GRAY };

  autoTable(doc, { ...base, startY: headerY + headerH, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[tituloSacrificio(d)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: logoW } },
    body: [
      [
        { content: 'FECHA', styles: lbl },
        { content: 'CLIENTE', styles: lbl },
      ],
      [d.date, clienteTexto(d)],
    ],
  });

  // Detalle: una fila por animal; las piezas van apiladas dentro de la celda.
  const head: CellInput[][] = [
    [
      { content: 'No.', rowSpan: 2 },
      { content: 'SACRIFICIO', colSpan: 3 },
      { content: 'ANIMAL', colSpan: 5 },
      { content: 'PESAJE', colSpan: 3 },
      { content: 'DESTINO', rowSpan: 2 },
    ],
    ['GUÍA', 'HORA', 'REF.', 'CÓDIGO', 'TURNO', 'BARCODE', 'TIPO', 'PIEZA', 'PEP(kg)', 'PEC(kg)', 'PIEL(kg)'],
  ];
  const body = d.animales.map((a) => {
    const piezas = a.piezas.length ? a.piezas : [null];
    return [
      a.sequence,
      a.guia ?? '—',
      hora(a.stunnedAt),
      a.referencia ?? '—',
      a.codigo,
      a.turno,
      apilado(piezas.map((p) => (p ? codigoBarras(d.reference, p.turno ?? a.turno, a.canalTipo, p.pieza) : null))),
      apilado(piezas.map(() => a.tipo ?? null)),
      apilado(piezas.map((p) => (p ? NOMBRE_PIEZA[p.pieza] : null))),
      num(a.pepKg),
      apilado(piezas.map((p) => (p ? num(p.pesoKg, 0) : null))),
      num(a.pielKg),
      apilado(piezas.map((p) => p?.destino ?? a.destino ?? null)),
    ];
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: { fillColor: GRAY, textColor: TEXT, fontStyle: 'bold', lineColor: INK, lineWidth: 0.2, halign: 'center' },
    styles: { ...base.styles, fontSize: 6.5, cellPadding: 0.7 },
    columnStyles: { 1: { cellWidth: 26 }, 6: { cellWidth: 15 }, 8: { cellWidth: 34 }, 9: { halign: 'right' }, 10: { halign: 'right' }, 11: { halign: 'right' } },
    head,
    body,
  });

  const t = d.totales;
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: 'TOTALES', colSpan: 7, styles: lbl }],
      ['ANIMALES', 'PEP(kg)', 'PIEL(kg)', 'SEBO(kg)', 'PEC(kg)', 'PROM(kg)', 'RND(%)'].map((h) => ({ content: h, styles: lbl })),
      [String(t.animales), num(t.pepKg), num(t.pielKg), num(t.seboKg), num(t.pecKg, 0), num(t.promedioKg), num(t.rendimiento)].map((v, i) => ({ content: v, styles: { fontStyle: (i === 4 ? 'bold' : 'normal') as 'bold' | 'normal' } })),
      [{ content: 'PEP(Peso En Pie), PEC(Peso En Caliente), RND(Rendimiento) PROM(Promedio).', colSpan: 7, styles: { halign: 'left' as const, fontStyle: 'bold' as const } }],
    ],
  });

  // Observaciones de la orden (recuadro, aunque esté vacío).
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    body: [
      [{ content: 'OBSERVACIONES', styles: lbl }],
      [{ content: d.observaciones ?? '', styles: { halign: 'left' as const, minCellHeight: 18 } }],
    ],
  });

  const pieY = Math.min(finalY(doc) + 6, pageH - 8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.text('Elaboró: © SIGPRO · Grupo Santacruz, 2026', margin, pieY);
  doc.setFontSize(7.5);
  doc.text(`Operario: ${operario.toUpperCase()} | ${ahora()}`, pageW - margin, pieY, { align: 'right' });

  return { doc, nombre: `infobeneficio-medias-canales-OB${d.reference}-${d.date}.pdf` };
}
