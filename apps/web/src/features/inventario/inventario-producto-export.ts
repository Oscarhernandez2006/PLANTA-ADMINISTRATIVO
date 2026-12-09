import autoTable from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { NivelOrdenes } from './api';

/* "Reporte de inventario por producto" de FrigoAPP (PDF y Excel): el producto (código, categoría,
 * nombre) y su existencia orden por orden (cliente, fecha de proceso, orden, kg), con totales. Aquí
 * sale para el cliente desde el que se consulta y suma piezas y fechas de vencimiento. */

const fmtFecha = (f: string | null) => {
  if (!f) return '—';
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const pad = (n: number, total: number) => String(n).padStart(Math.max(2, String(total).length), '0');
const titulo = (r: NivelOrdenes) => `REPORTE DE INVENTARIO POR PRODUCTO · ${r.producto.nombre}`;
const clienteTexto = (r: NivelOrdenes) => `${r.cliente.nit ? `${r.cliente.nit} - ` : ''}${r.cliente.concepto}`;
const fechaHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(iso));

export async function generarInventarioProductoPdf(r: NivelOrdenes, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const n = r.ordenes.length;
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(r)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 60 } },
    body: [
      [{ content: 'CÓDIGO', styles: lbl }, { content: 'CATEGORÍA', styles: lbl }, { content: 'PRODUCTO', styles: lbl }],
      [r.producto.codigo, r.producto.categoria ?? '—', r.producto.nombre],
      [{ content: 'CLIENTE', styles: lbl }, { content: 'EXISTENCIA AL', styles: lbl, colSpan: 1 }, { content: 'BODEGAS', styles: lbl }],
      [clienteTexto(r), fechaHora(r.generadoAt), [...new Set(r.ordenes.flatMap((o) => o.bodegas))].join(', ') || '—'],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [[{ content: 'INVENTARIO', colSpan: 8 }], ['No.', 'CLIENTE', 'FEC. PROCESO', 'N. ORDEN', 'PIEZAS', 'FEC. SACRIFICIO', 'FEC. VENCIMIENTO', 'CANT. (kg)']],
    columnStyles: { 0: { cellWidth: 10 }, 1: { halign: 'left' }, 2: { cellWidth: 22 }, 3: { cellWidth: 20, fontStyle: 'bold' }, 4: { cellWidth: 16 }, 5: { cellWidth: 26 }, 6: { cellWidth: 28 }, 7: { cellWidth: 22, halign: 'right' } },
    body: r.ordenes.map((o, k) => [pad(k + 1, n), r.cliente.concepto, fmtFecha(o.fechaProduccion), o.orden, String(o.unidades), fmtFecha(o.fechaSacrificio), fmtFecha(o.fechaVencimiento), num(o.kg, 2)]),
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    body: [
      [{ content: 'TOTALES', colSpan: 3, styles: { ...lbl, fontSize: 9 } }],
      [{ content: 'ÓRDENES', styles: lbl }, { content: 'PIEZAS', styles: lbl }, { content: 'TOTAL (kg)', styles: lbl }],
      [{ content: String(r.totales.ordenes), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: String(r.totales.unidades), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: num(r.totales.kg, 2), styles: { fontStyle: 'bold', fontSize: 10 } }],
    ],
  });
  autoTable(doc, { ...base, startY: finalY(doc) + 3, body: [[{ content: 'OBSERVACIONES', styles: lbl }], [{ content: '', styles: { minCellHeight: 14 } }]] });
  pie(operario);
  return { doc, nombre: `inventario-producto-${r.producto.codigo}.pdf` };
}

const ANCHOS = [6, 34, 14, 12, 10, 16, 18, 14];

export function hojaInventarioProducto(r: NivelOrdenes, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, vacia, lbl, pie } = h;
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
  fila(lbl(titulo(r), { span: cols, size: 14 }));
  fila(lbl('CÓDIGO', { span: 2 }), lbl('CATEGORÍA', { span: 3 }), lbl('PRODUCTO', { span: 3 }));
  fila({ valor: r.producto.codigo, span: 2 }, { valor: r.producto.categoria ?? '—', span: 3 }, { valor: r.producto.nombre, span: 3 });
  fila(lbl('CLIENTE', { span: 4 }), lbl('EXISTENCIA AL', { span: 4 }));
  fila({ valor: clienteTexto(r), span: 4 }, { valor: fechaHora(r.generadoAt), span: 4 });
  vacia();
  fila(lbl('INVENTARIO', { span: cols }));
  fila(lbl('No.'), lbl('CLIENTE'), lbl('FEC. PROCESO'), lbl('N. ORDEN'), lbl('PIEZAS'), lbl('FEC. SACRIFICIO'), lbl('FEC. VENCIMIENTO'), lbl('CANT. (kg)'));
  const n = r.ordenes.length;
  r.ordenes.forEach((o, k) => fila({ valor: pad(k + 1, n) }, { valor: r.cliente.concepto, align: 'left' }, { valor: fmtFecha(o.fechaProduccion) }, { valor: o.orden, bold: true }, { valor: o.unidades }, { valor: fmtFecha(o.fechaSacrificio) }, { valor: fmtFecha(o.fechaVencimiento) }, { valor: o.kg, fmt: '#,##0.00' }));
  vacia();
  fila(lbl('TOTALES', { span: cols }));
  fila(lbl('ÓRDENES', { span: 2 }), lbl('PIEZAS', { span: 3 }), lbl('TOTAL (kg)', { span: 3 }));
  fila({ valor: r.totales.ordenes, span: 2, bold: true, size: 12 }, { valor: r.totales.unidades, span: 3, bold: true, size: 12 }, { valor: r.totales.kg, fmt: '#,##0.00', span: 3, bold: true, size: 12 });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
  return { nombre: `inventario-producto-${r.producto.codigo}.xlsx`, anchos: ANCHOS, filas };
}

export const generarInventarioProductoExcel = (r: NivelOrdenes, operario: string) => escribirXlsx(hojaInventarioProducto(r, operario));
