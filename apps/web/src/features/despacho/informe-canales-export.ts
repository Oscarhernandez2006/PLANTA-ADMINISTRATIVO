import autoTable from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { DetalleDC } from './api';

/* Reportes de una orden de despacho de canales (DC), como los de FrigoAPP:
 *  - REPORTE TRASLADO DE CANALES No. DCn (PDF y Excel): sacrificio (lote, fecha, código, turno,
 *    género), pieza (barcode/precinto, tipo), pesaje caliente/frío, merma kg y % y observación;
 *    totales (piezas, caliente, frío, promedio, merma).
 *  - REPORTE DESPACHO DE CANALES A CLIENTE No. DCn (PDF): lo mismo sin pesaje en frío ni merma. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const pad = (n: number, total: number) => String(n).padStart(Math.max(2, String(total).length), '0');
const TIPO_DC = { caliente: 'CANAL CALIENTE', frio: 'CANAL FRÍA' } as const;
const etiquetaOrden = (r: DetalleDC) => r.orden ?? `DC${r.dc}`;
const tituloTraslado = (r: DetalleDC) => `REPORTE TRASLADO DE CANALES No. ${r.orden ?? r.dc}`;
const tituloDespacho = (r: DetalleDC) => (r.tipo === 'frio' ? `REPORTE DESPACHO DE CANALES FRÍAS A CLIENTE No. ${r.dc}` : `REPORTE DESPACHO DE CANALES A CLIENTE No. ${r.dc}`);
const clienteTexto = (r: DetalleDC) => `${r.cliente.nit ? `${r.cliente.nit} - ` : ''}${r.cliente.nombre}`;
const estadoTexto = (r: DetalleDC) => (r.cerrada ? 'CERRADA' : 'ACTIVA');
const mermaTexto = (t: DetalleDC['totales']) => (t.mermaKg == null ? '—' : `${num(t.mermaKg, 2)} | ${num(t.mermaPct, 2)}`);
const frio = (n: number | null) => (n == null ? '—' : num(n, 2));

async function cabeceraPdf(r: DetalleDC, titulo: string) {
  const pdf = await iniciarPdf();
  const { doc, inicioY, base, lbl } = pdf;
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: 46 } },
    body: [
      [{ content: 'FECHA DE PROCESO', styles: lbl }, { content: 'CLIENTE', styles: lbl, colSpan: 2 }, { content: 'ESTADO', styles: lbl }],
      [fmtFecha(r.fecha), { content: clienteTexto(r), colSpan: 2 }, estadoTexto(r)],
      [{ content: 'TIPO', styles: lbl }, { content: 'DESTINO', styles: lbl }, { content: 'DIRECCIÓN', styles: lbl }, { content: 'CIUDAD', styles: lbl }],
      [TIPO_DC[r.tipo], r.destino.nombre, r.destino.direccion ?? '—', r.destino.ciudad ?? '—'],
      ...(r.guia ? [[{ content: 'GUÍA DE TRANSPORTE', styles: lbl }, { content: `${r.guia.codigo}${r.guia.placa ? ` · ${r.guia.placa}` : ''}${r.guia.conductor ? ` · ${r.guia.conductor}` : ''}`, colSpan: 3 }]] : []),
    ],
  });
  return pdf;
}

export async function generarTrasladoCanalesPdf(r: DetalleDC, operario: string) {
  const { doc, base, lbl, cabecera, pie } = await cabeceraPdf(r, tituloTraslado(r));
  const negrita = { fontStyle: 'bold' as const };
  const n = r.piezas.length;
  const t = r.totales;
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    styles: { ...base.styles, fontSize: 6.5, cellPadding: 0.6 },
    head: [
      [{ content: 'No.', rowSpan: 2 }, { content: 'SACRIFICIO', colSpan: 5 }, { content: 'PIEZA', colSpan: 2 }, { content: 'PESAJE', colSpan: 2 }, { content: 'MERMA', colSpan: 2 }, { content: 'OBSERVACIÓN', rowSpan: 2 }],
      ['LOTE', 'FECHA', 'CÓDIGO', 'TURNO', 'GÉNERO', 'BARCODE', 'TIPO', 'CALIENTE(kg)', 'FRÍO(kg)', 'kg', '%'],
    ],
    columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 10 }, 2: { cellWidth: 17 }, 3: { cellWidth: 15 }, 4: { cellWidth: 11 }, 5: { cellWidth: 24 }, 6: { cellWidth: 14 }, 8: { cellWidth: 17, halign: 'right' }, 9: { cellWidth: 14, halign: 'right' }, 10: { cellWidth: 10, halign: 'right' }, 11: { cellWidth: 9, halign: 'right' }, 12: { cellWidth: 18 } },
    body: [
      ...r.piezas.map((p) => [pad(p.no, n), String(p.lote), fmtFecha(p.fechaSacrificio), p.codigoAnimal ?? '—', p.turno == null ? '—' : String(p.turno).padStart(3, '0'), p.genero ?? '—', p.precinto ?? '—', p.producto, num(p.calienteKg, 2), frio(p.frioKg), frio(p.mermaKg), frio(p.mermaPct), p.recibida ? 'RECIBIDA' : '']),
      [{ content: 'TOTALES', colSpan: 13, styles: { ...negrita, fontSize: 8 } }],
      [{ content: 'PIEZAS', colSpan: 2, styles: lbl }, { content: 'CALIENTE(kg)', colSpan: 3, styles: lbl }, { content: 'FRÍO(kg)', colSpan: 2, styles: lbl }, { content: 'PROMEDIO(kg)', colSpan: 3, styles: lbl }, { content: 'MERMA(kg | %)', colSpan: 3, styles: lbl }],
      [{ content: String(t.piezas), colSpan: 2, styles: negrita }, { content: num(t.calienteKg, 1), colSpan: 3, styles: negrita }, { content: frio(t.frioKg), colSpan: 2, styles: negrita }, { content: num(t.promedioKg, 1), colSpan: 3, styles: negrita }, { content: mermaTexto(t), colSpan: 3, styles: negrita }],
      [{ content: 'OBSERVACIONES', colSpan: 13, styles: lbl }],
      [{ content: '', colSpan: 13, styles: { minCellHeight: 14 } }],
    ],
  });
  pie(operario);
  return { doc, nombre: `reporte-traslado-canales-${etiquetaOrden(r)}.pdf` };
}

export async function generarDespachoCanalesPdf(r: DetalleDC, operario: string) {
  const { doc, base, lbl, cabecera, pie } = await cabeceraPdf(r, tituloDespacho(r));
  const negrita = { fontStyle: 'bold' as const };
  const n = r.piezas.length;
  const t = r.totales;
  // Canal fría: se despacha repesada, así que el reporte lleva pesaje caliente/frío y merma.
  const conFrio = r.tipo === 'frio';
  const cols = conFrio ? 12 : 9;
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    styles: { ...base.styles, fontSize: conFrio ? 6.5 : 7, cellPadding: conFrio ? 0.6 : 0.8 },
    head: conFrio
      ? [
          [{ content: 'No.', rowSpan: 2 }, { content: 'SACRIFICIO', colSpan: 5 }, { content: 'PIEZA', colSpan: 2 }, { content: 'PESAJE', colSpan: 2 }, { content: 'MERMA', colSpan: 2 }],
          ['LOTE', 'FECHA', 'CÓDIGO', 'TURNO', 'GÉNERO', 'BARCODE', 'TIPO', 'CALIENTE(kg)', 'FRÍO(kg)', 'kg', '%'],
        ]
      : [
          [{ content: 'No.', rowSpan: 2 }, { content: 'SACRIFICIO', colSpan: 5 }, { content: 'PIEZA', colSpan: 2 }, { content: 'CALIENTE(kg)', rowSpan: 2 }],
          ['LOTE', 'FECHA', 'CÓDIGO', 'TURNO', 'GÉNERO', 'BARCODE', 'TIPO'],
        ],
    columnStyles: conFrio
      ? { 0: { cellWidth: 8 }, 1: { cellWidth: 10 }, 2: { cellWidth: 17 }, 3: { cellWidth: 15 }, 4: { cellWidth: 11 }, 5: { cellWidth: 26 }, 6: { cellWidth: 16 }, 8: { cellWidth: 19, halign: 'right' }, 9: { cellWidth: 15, halign: 'right' }, 10: { cellWidth: 10, halign: 'right' }, 11: { cellWidth: 10, halign: 'right' } }
      : { 0: { cellWidth: 10 }, 1: { cellWidth: 14 }, 2: { cellWidth: 20 }, 3: { cellWidth: 18 }, 4: { cellWidth: 14 }, 5: { cellWidth: 30 }, 6: { cellWidth: 20 }, 8: { cellWidth: 24, halign: 'right' } },
    body: [
      ...r.piezas.map((p) => [pad(p.no, n), String(p.lote), fmtFecha(p.fechaSacrificio), p.codigoAnimal ?? '—', p.turno == null ? '—' : String(p.turno), p.genero ?? '—', p.precinto ?? '—', p.producto, num(p.calienteKg, 2), ...(conFrio ? [frio(p.frioKg), frio(p.mermaKg), frio(p.mermaPct)] : [])]),
      [{ content: 'TOTALES', colSpan: cols, styles: { ...negrita, fontSize: 8 } }],
      ...(conFrio
        ? [
            [{ content: 'PIEZAS', colSpan: 2, styles: lbl }, { content: 'CALIENTE(kg)', colSpan: 3, styles: lbl }, { content: 'FRÍO(kg)', colSpan: 2, styles: lbl }, { content: 'PROMEDIO(kg)', colSpan: 2, styles: lbl }, { content: 'MERMA(kg | %)', colSpan: 3, styles: lbl }],
            [{ content: String(t.piezas), colSpan: 2, styles: negrita }, { content: num(t.calienteKg, 1), colSpan: 3, styles: negrita }, { content: frio(t.frioKg), colSpan: 2, styles: negrita }, { content: num(t.promedioKg, 1), colSpan: 2, styles: negrita }, { content: mermaTexto(t), colSpan: 3, styles: negrita }],
          ]
        : [
            [{ content: 'PIEZAS', colSpan: 2, styles: lbl }, { content: 'CALIENTE(kg)', colSpan: 4, styles: lbl }, { content: 'PROMEDIO(kg)', colSpan: 3, styles: lbl }],
            [{ content: String(t.piezas), colSpan: 2, styles: negrita }, { content: num(t.calienteKg, 1), colSpan: 4, styles: negrita }, { content: num(t.promedioKg, 1), colSpan: 3, styles: negrita }],
          ]),
      [{ content: 'OBSERVACIONES', colSpan: cols, styles: lbl }],
      [{ content: '', colSpan: cols, styles: { minCellHeight: 14 } }],
    ],
  });
  pie(operario);
  return { doc, nombre: `reporte-despacho-canales${conFrio ? '-frias' : ''}-DC${r.dc}.pdf` };
}

const ANCHOS = [5, 8, 12, 11, 8, 16, 12, 30, 12, 10, 8, 8, 16];

/** Reporte de traslado de canales como hoja (vista previa y .xlsx). */
export function hojaTrasladoCanales(r: DetalleDC, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const { filas, fila, vacia, lbl, pie } = constructorHoja(cols);
  const n = r.piezas.length;
  const t = r.totales;
  fila({ valor: '', span: 3, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: 7, bold: true }, { valor: '', span: 3, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: 7, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: 7, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: 7, bold: true });
  fila(lbl(tituloTraslado(r), { span: cols, size: 14 }));
  fila(lbl('FECHA DE PROCESO', { span: 3 }), lbl('CLIENTE', { span: 7 }), lbl('ESTADO', { span: 3 }));
  fila({ valor: fmtFecha(r.fecha), span: 3 }, { valor: clienteTexto(r), span: 7 }, { valor: estadoTexto(r), span: 3 });
  fila(lbl('TIPO', { span: 3 }), lbl('DESTINO', { span: 4 }), lbl('DIRECCIÓN', { span: 3 }), lbl('CIUDAD', { span: 3 }));
  fila({ valor: TIPO_DC[r.tipo], span: 3 }, { valor: r.destino.nombre, span: 4 }, { valor: r.destino.direccion ?? '—', span: 3 }, { valor: r.destino.ciudad ?? '—', span: 3 });
  if (r.guia) {
    fila(lbl('GUÍA DE TRANSPORTE', { span: 3 }), { valor: `${r.guia.codigo}${r.guia.placa ? ` · ${r.guia.placa}` : ''}${r.guia.conductor ? ` · ${r.guia.conductor}` : ''}`, span: 10, align: 'left' });
  }
  vacia();
  fila(lbl('No.', { rowSpan: 2 }), lbl('SACRIFICIO', { span: 5 }), lbl('PIEZA', { span: 2 }), lbl('PESAJE', { span: 2 }), lbl('MERMA', { span: 2 }), lbl('OBSERVACIÓN', { rowSpan: 2 }));
  fila(...['LOTE', 'FECHA', 'CÓDIGO', 'TURNO', 'GÉNERO', 'BARCODE', 'TIPO', 'CALIENTE(kg)', 'FRÍO(kg)', 'kg', '%'].map((h) => lbl(h)));
  r.piezas.forEach((p) =>
    fila({ valor: pad(p.no, n) }, { valor: p.lote }, { valor: fmtFecha(p.fechaSacrificio) }, { valor: p.codigoAnimal ?? '—' }, { valor: p.turno ?? '—' }, { valor: p.genero ?? '—' }, { valor: p.precinto ?? '—' }, { valor: p.producto }, { valor: p.calienteKg, fmt: '#,##0.00' }, { valor: p.frioKg, fmt: '#,##0.00' }, { valor: p.mermaKg, fmt: '#,##0.00' }, { valor: p.mermaPct, fmt: '#,##0.00' }, { valor: p.recibida ? 'RECIBIDA' : '' }),
  );
  fila(lbl('TOTALES', { span: cols, size: 12 }));
  fila(lbl('PIEZAS', { span: 2 }), lbl('CALIENTE(kg)', { span: 3 }), lbl('FRÍO(kg)', { span: 2 }), lbl('PROMEDIO(kg)', { span: 3 }), lbl('MERMA(kg | %)', { span: 3 }));
  fila({ valor: t.piezas, span: 2, bold: true }, { valor: t.calienteKg, fmt: '#,##0.0', span: 3, bold: true }, { valor: t.frioKg, fmt: '#,##0.0', span: 2, bold: true }, { valor: t.promedioKg, fmt: '#,##0.0', span: 3, bold: true }, { valor: mermaTexto(t), span: 3, bold: true });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
  return { nombre: `reporte-traslado-canales-${etiquetaOrden(r)}.xlsx`, anchos: ANCHOS, filas };
}

export const generarTrasladoCanalesExcel = (r: DetalleDC, operario: string) => escribirXlsx(hojaTrasladoCanales(r, operario));
