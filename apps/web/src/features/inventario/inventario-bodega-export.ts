import autoTable from 'jspdf-autotable';
import type { RowInput } from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { FilaOrdenBodega, NivelProductosBodega } from './api';

/* "Reporte de inventario por bodega" de FrigoAPP: PDF por orden (subtotal por producto, días y
 * estado en color), Excel por orden (con REF.) y Excel por canastilla (código QR de cada
 * canastilla). Totales y observaciones al final. */

const fmtFecha = (f: string | null) => {
  if (!f) return '—';
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const fechaHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(iso));
const TITULO = 'REPORTE DE INVENTARIO POR BODEGA';
const nombreBodega = (r: NivelProductosBodega) => `${r.bodega.code} - ${r.bodega.nombre} · ${r.bodega.cliente.concepto}`;
/** Color del estado: rojo vencida o ≤3 días, ámbar ≤7, verde vigente. */
const colorEstado = (dias: number | null): [number, number, number] => (dias == null ? [229, 231, 235] : dias <= 3 ? [220, 38, 38] : dias <= 7 ? [245, 158, 11] : [34, 197, 94]);
const estadoTexto = (dias: number | null) => (dias == null ? 'Sin fecha' : dias < 0 ? 'Vencida' : dias <= 3 ? 'Por vencer' : 'Vigente');

/** Agrupa filas por producto conservando el orden. */
function porProducto<T extends FilaOrdenBodega>(filas: T[]) {
  const m = new Map<string, T[]>();
  for (const f of filas) m.set(f.codigo, [...(m.get(f.codigo) ?? []), f]);
  return [...m.values()];
}

export async function generarInventarioBodegaPdf(r: NivelProductosBodega, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf('landscape');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[TITULO]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: 'BODEGA', styles: lbl }, { content: 'EXISTENCIA AL', styles: lbl }],
      [nombreBodega(r), fechaHora(r.generadoAt)],
    ],
  });
  const body: RowInput[] = [];
  for (const grupo of porProducto(r.detalle)) {
    for (const o of grupo) {
      body.push([o.codigo, { content: o.producto, styles: { halign: 'left' } }, o.orden, o.ref ?? '—', { content: o.ordenCliente, styles: { halign: 'left' } }, String(o.unidades), num(o.kg, 2), fmtFecha(o.fechaSacrificio), fmtFecha(o.fechaProduccion), fmtFecha(o.fechaVencimiento), o.dias == null ? '—' : String(o.dias), { content: '', styles: { fillColor: colorEstado(o.dias) } }]);
    }
    body.push([{ content: 'SUBTOTAL:', colSpan: 5, styles: { fontStyle: 'bold', halign: 'right' } }, { content: String(grupo.reduce((s, o) => s + o.unidades, 0)), styles: { fontStyle: 'bold' } }, { content: num(grupo.reduce((s, o) => s + o.kg, 0), 2), styles: { fontStyle: 'bold' } }, { content: '', colSpan: 5 }]);
  }
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [['CÓDIGO', 'PRODUCTO', 'ORDEN', 'REF.', 'DESPOSTE', 'UNDS.', 'CANT. (kg)', 'FEC. SACRIFICIO', 'FEC. PRODUCCIÓN', 'FEC. VENCIMIENTO', 'DÍAS', 'ESTADO']],
    columnStyles: { 0: { cellWidth: 16 }, 2: { cellWidth: 16, fontStyle: 'bold' }, 3: { cellWidth: 16 }, 4: { cellWidth: 48 }, 5: { cellWidth: 14 }, 6: { cellWidth: 20, halign: 'right' }, 7: { cellWidth: 24 }, 8: { cellWidth: 24 }, 9: { cellWidth: 24 }, 10: { cellWidth: 12 }, 11: { cellWidth: 16 } },
    body,
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    body: [
      [{ content: 'TOTALES', colSpan: 3, styles: { ...lbl, fontSize: 9 } }],
      [{ content: 'PRODUCTOS', styles: lbl }, { content: 'UNDS.', styles: lbl }, { content: 'CANT. (kg)', styles: lbl }],
      [{ content: String(r.totales.productos), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: String(r.totales.unidades), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: num(r.totales.kg, 2), styles: { fontStyle: 'bold', fontSize: 10 } }],
    ],
  });
  autoTable(doc, { ...base, startY: finalY(doc) + 3, body: [[{ content: 'OBSERVACIONES', styles: lbl }], [{ content: '', styles: { minCellHeight: 14 } }]] });
  pie(operario);
  return { doc, nombre: `inventario-bodega-${r.bodega.code}.pdf` };
}

const ANCHOS = [8, 32, 8, 8, 26, 14, 7, 10, 12, 12, 12, 6, 10];

function encabezadoHoja(r: NivelProductosBodega, h: ReturnType<typeof constructorHoja>, cols: number) {
  const { fila, lbl, vacia } = h;
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
  fila(lbl(TITULO, { span: cols, size: 14 }));
  fila(lbl('FECHA', { span: 3 }), lbl('BODEGA', { span: cols - 3 }));
  fila({ valor: fechaHora(r.generadoAt), span: 3 }, { valor: nombreBodega(r), span: cols - 3 });
  vacia();
}

function pieHoja(r: NivelProductosBodega, h: ReturnType<typeof constructorHoja>, cols: number, operario: string, etiquetaCuenta: string, cuenta: number) {
  const { fila, vacia, lbl, pie } = h;
  vacia();
  fila(lbl('TOTALES', { span: cols }));
  fila(lbl(etiquetaCuenta, { span: 4 }), lbl('UNDS.', { span: 4 }), lbl('CANT. (kg)', { span: cols - 8 }));
  fila({ valor: cuenta, span: 4, bold: true, size: 12 }, { valor: r.totales.unidades, span: 4, bold: true, size: 12 }, { valor: r.totales.kg, fmt: '#,##0.00', span: cols - 8, bold: true, size: 12 });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
}

/** Excel por orden: igual al PDF, una fila por producto y orden con subtotal por producto. */
export function hojaInventarioBodega(r: NivelProductosBodega, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, lbl } = h;
  encabezadoHoja(r, h, cols);
  fila(lbl('CÓDIGO'), lbl('PRODUCTO'), lbl('ORDEN'), lbl('REF.'), lbl('DESPOSTE'), lbl('UNDS.', { span: 2 }), lbl('CANT. (kg)'), lbl('FEC. SACRIFICIO'), lbl('FEC. PRODUCCIÓN'), lbl('FEC. VENCIMIENTO'), lbl('DÍAS'), lbl('ESTADO'));
  for (const grupo of porProducto(r.detalle)) {
    for (const o of grupo) fila({ valor: o.codigo }, { valor: o.producto, align: 'left' }, { valor: o.orden, bold: true }, { valor: o.ref ?? '—' }, { valor: o.ordenCliente, align: 'left' }, { valor: o.unidades, span: 2 }, { valor: o.kg, fmt: '#,##0.00' }, { valor: fmtFecha(o.fechaSacrificio) }, { valor: fmtFecha(o.fechaProduccion) }, { valor: fmtFecha(o.fechaVencimiento) }, { valor: o.dias ?? '—' }, { valor: estadoTexto(o.dias) });
    fila(lbl('SUBTOTAL:', { span: 5 }), { valor: grupo.reduce((s, o) => s + o.unidades, 0), span: 2, bold: true }, { valor: grupo.reduce((s, o) => s + o.kg, 0), fmt: '#,##0.00', bold: true }, { valor: '', span: 5 });
  }
  pieHoja(r, h, cols, operario, 'ÓRDENES', r.detalle.length);
  return { nombre: `inventario-bodega-${r.bodega.code}.xlsx`, anchos: ANCHOS, filas };
}

/** Excel por canastilla: una fila por canastilla (código QR) de cada producto y orden. */
export function hojaInventarioBodegaCanastillas(r: NivelProductosBodega, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, lbl } = h;
  encabezadoHoja(r, h, cols);
  fila(lbl('CÓDIGO'), lbl('PRODUCTO'), lbl('ORDEN'), lbl('REF.'), lbl('DESPOSTE'), lbl('BARCODE'), lbl('UNDS.'), lbl('CANT. (kg)'), lbl('FEC. SACRIFICIO'), lbl('FEC. PRODUCCIÓN'), lbl('FEC. VENCIMIENTO'), lbl('DÍAS'), lbl('ESTADO'));
  for (const grupo of porProducto(r.canastillas)) {
    for (const c of grupo) fila({ valor: c.codigo }, { valor: c.producto, align: 'left' }, { valor: c.orden, bold: true }, { valor: c.ref ?? '—' }, { valor: c.ordenCliente, align: 'left' }, { valor: c.canastilla ?? 'Sin canastilla', bold: !!c.canastilla }, { valor: c.unidades }, { valor: c.kg, fmt: '#,##0.00' }, { valor: fmtFecha(c.fechaSacrificio) }, { valor: fmtFecha(c.fechaProduccion) }, { valor: fmtFecha(c.fechaVencimiento) }, { valor: c.dias ?? '—' }, { valor: estadoTexto(c.dias) });
    fila(lbl('SUBTOTAL:', { span: 5 }), { valor: `${grupo.filter((c) => c.canastilla).length} canastillas`, bold: true }, { valor: grupo.reduce((s, c) => s + c.unidades, 0), bold: true }, { valor: grupo.reduce((s, c) => s + c.kg, 0), fmt: '#,##0.00', bold: true }, { valor: '', span: 5 });
  }
  pieHoja(r, h, cols, operario, 'CANASTILLAS', r.totales.canastillas);
  return { nombre: `inventario-bodega-${r.bodega.code}-canastillas.xlsx`, anchos: ANCHOS, filas };
}

export const generarInventarioBodegaExcel = (r: NivelProductosBodega, operario: string) => escribirXlsx(hojaInventarioBodega(r, operario));
export const generarInventarioBodegaCanastillasExcel = (r: NivelProductosBodega, operario: string) => escribirXlsx(hojaInventarioBodegaCanastillas(r, operario));
