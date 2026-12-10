import autoTable from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { NivelProductosCanales } from './canales-api';

/* "Reporte de inventario por bodega / por cliente" de canales (FrigoAPP): una fila por orden de
 * sacrificio y tipo de pieza (orden, código, pieza, especies del animal, unidades, kg, fecha de sacrificio, días,
 * estado en color), totales (órdenes, unidades, kg) y observaciones. PDF y Excel iguales. */

const fmtFecha = (f: string | null) => {
  if (!f) return '—';
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const fechaHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(iso));
const titulo = (r: NivelProductosCanales) => `REPORTE DE INVENTARIO DE CANALES POR ${r.modo === 'cliente' ? 'CLIENTE' : 'BODEGA'}`;
const grupoTexto = (r: NivelProductosCanales) => (r.modo === 'cliente' ? `${r.grupo.nit ? `${r.grupo.nit} - ` : ''}${r.grupo.nombre}` : `${r.grupo.nombre} · ${r.grupo.cliente.concepto}`);
const colorEstado = (dias: number | null): [number, number, number] => (dias == null ? [229, 231, 235] : dias <= 3 ? [34, 197, 94] : dias <= 7 ? [245, 158, 11] : [220, 38, 38]);
const estadoTexto = (dias: number | null) => (dias == null ? 'Sin fecha' : dias <= 3 ? 'Fresca' : dias <= 7 ? 'Revisar' : 'Antigua');

export async function generarInventarioCanalesPdf(r: NivelProductosCanales, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(r)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: r.modo === 'cliente' ? 'CLIENTE' : 'BODEGA', styles: lbl }, { content: 'EXISTENCIA AL', styles: lbl }],
      [grupoTexto(r), fechaHora(r.generadoAt)],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [
      [{ content: 'No.', rowSpan: 2 }, { content: 'SACRIFICIO', colSpan: 6 }, { content: 'PIEZA', colSpan: 3 }],
      ['ORDEN No.', 'CÓDIGO', 'PIEZAS', 'ESPECIES', 'UNIDADES', 'CANT. (kg)', 'FEC. SACRIFICIO', 'DÍAS', 'ESTADO'],
    ],
    columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 18, fontStyle: 'bold' }, 2: { cellWidth: 16 }, 3: { halign: 'left' }, 4: { cellWidth: 40, halign: 'left', fontSize: 7 }, 5: { cellWidth: 18 }, 6: { cellWidth: 20, halign: 'right' }, 7: { cellWidth: 24 }, 8: { cellWidth: 12 }, 9: { cellWidth: 16 } },
    body: r.detalle.map((o, k) => [String(k + 1), o.orden, o.codigo, o.producto, o.especiesTexto || '—', String(o.unidades), num(o.kg, 2), fmtFecha(o.fechaSacrificio), o.dias == null ? '—' : String(o.dias), { content: '', styles: { fillColor: colorEstado(o.dias) } }]),
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    body: [
      [{ content: 'TOTALES', colSpan: 3, styles: { ...lbl, fontSize: 9 } }],
      [{ content: 'ÓRDENES', styles: lbl }, { content: 'UNIDADES', styles: lbl }, { content: 'TOTAL (kg)', styles: lbl }],
      [{ content: String(r.totales.ordenes), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: String(r.totales.unidades), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: num(r.totales.kg, 1), styles: { fontStyle: 'bold', fontSize: 10 } }],
    ],
  });
  autoTable(doc, { ...base, startY: finalY(doc) + 3, body: [[{ content: 'OBSERVACIONES', styles: lbl }], [{ content: '', styles: { minCellHeight: 14 } }]] });
  pie(operario);
  return { doc, nombre: `inventario-canales-${r.modo}-${r.grupo.code ?? r.grupo.nombre.replace(/\s+/g, '-').toLowerCase()}.pdf` };
}

const ANCHOS = [6, 12, 10, 30, 28, 12, 14, 16, 8, 12];

export function hojaInventarioCanales(r: NivelProductosCanales, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, vacia, lbl, pie } = h;
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
  fila(lbl(titulo(r), { span: cols, size: 14 }));
  fila(lbl(r.modo === 'cliente' ? 'CLIENTE' : 'BODEGA', { span: 7 }), lbl('EXISTENCIA AL', { span: 3 }));
  fila({ valor: grupoTexto(r), span: 7 }, { valor: fechaHora(r.generadoAt), span: 3 });
  vacia();
  fila(lbl('No.'), lbl('SACRIFICIO', { span: 6 }), lbl('PIEZA', { span: 3 }));
  fila(lbl(''), lbl('ORDEN No.'), lbl('CÓDIGO'), lbl('PIEZAS'), lbl('ESPECIES'), lbl('UNIDADES'), lbl('CANT. (kg)'), lbl('FEC. SACRIFICIO'), lbl('DÍAS'), lbl('ESTADO'));
  r.detalle.forEach((o, k) => fila({ valor: k + 1 }, { valor: o.orden, bold: true }, { valor: o.codigo }, { valor: o.producto, align: 'left' }, { valor: o.especiesTexto || '—', align: 'left' }, { valor: o.unidades }, { valor: o.kg, fmt: '#,##0.00' }, { valor: fmtFecha(o.fechaSacrificio) }, { valor: o.dias ?? '—' }, { valor: estadoTexto(o.dias) }));
  vacia();
  fila(lbl('TOTALES', { span: cols }));
  fila(lbl('ÓRDENES', { span: 3 }), lbl('UNIDADES', { span: 3 }), lbl('TOTAL (kg)', { span: 4 }));
  fila({ valor: r.totales.ordenes, span: 3, bold: true, size: 12 }, { valor: r.totales.unidades, span: 3, bold: true, size: 12 }, { valor: r.totales.kg, fmt: '#,##0.0', span: 4, bold: true, size: 12 });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
  return { nombre: `inventario-canales-${r.modo}-${r.grupo.code ?? r.grupo.nombre.replace(/\s+/g, '-').toLowerCase()}.xlsx`, anchos: ANCHOS, filas };
}

export const generarInventarioCanalesExcel = (r: NivelProductosCanales, operario: string) => escribirXlsx(hojaInventarioCanales(r, operario));
