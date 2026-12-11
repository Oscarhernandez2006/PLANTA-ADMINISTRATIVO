import autoTable from 'jspdf-autotable';
import type { RowInput } from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { TIPO_EXISTENCIA, type FilaOrdenBodega, type NivelCanastillasBodega, type NivelOrdenesBodega, type NivelProductosBodega } from './api';

/* "Reporte de inventario por bodega" de FrigoAPP: PDF por orden (agrupado por producto, sin subtotales, días y
 * estado en color), Excel por orden (con REF.) y Excel por canastilla (código QR de cada
 * canastilla). Totales y observaciones al final. */

const fmtFecha = (f: string | null) => {
  if (!f) return '—';
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const fechaHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(iso));
const TITULO = 'REPORTE DE INVENTARIO POR BODEGA';
const nombreBodega = (r: { bodega: { code: number; nombre: string; cliente: { concepto: string } } }) => `${r.bodega.code} - ${r.bodega.nombre} · ${r.bodega.cliente.concepto}`;
const archivoSeguro = (valor: string) => valor.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');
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

/** Excel por orden: igual al PDF, una fila por producto y orden (sin subtotales; solo el total al pie). */
export function hojaInventarioBodega(r: NivelProductosBodega, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, lbl } = h;
  encabezadoHoja(r, h, cols);
  fila(lbl('CÓDIGO'), lbl('PRODUCTO'), lbl('ORDEN'), lbl('REF.'), lbl('DESPOSTE'), lbl('UNDS.', { span: 2 }), lbl('CANT. (kg)'), lbl('FEC. SACRIFICIO'), lbl('FEC. PRODUCCIÓN'), lbl('FEC. VENCIMIENTO'), lbl('DÍAS'), lbl('ESTADO'));
  for (const grupo of porProducto(r.detalle)) {
    for (const o of grupo) fila({ valor: o.codigo }, { valor: o.producto, align: 'left' }, { valor: o.orden, bold: true }, { valor: o.ref ?? '—' }, { valor: o.ordenCliente, align: 'left' }, { valor: o.unidades, span: 2 }, { valor: o.kg, fmt: '#,##0.00' }, { valor: fmtFecha(o.fechaSacrificio) }, { valor: fmtFecha(o.fechaProduccion) }, { valor: fmtFecha(o.fechaVencimiento) }, { valor: o.dias ?? '—' }, { valor: estadoTexto(o.dias) });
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
  }
  pieHoja(r, h, cols, operario, 'CANASTILLAS', r.totales.canastillas);
  return { nombre: `inventario-bodega-${r.bodega.code}-canastillas.xlsx`, anchos: ANCHOS, filas };
}

export const generarInventarioBodegaExcel = (r: NivelProductosBodega, operario: string) => escribirXlsx(hojaInventarioBodega(r, operario));
export const generarInventarioBodegaCanastillasExcel = (r: NivelProductosBodega, operario: string) => escribirXlsx(hojaInventarioBodegaCanastillas(r, operario));

const tituloProductoBodega = (r: NivelOrdenesBodega) => `REPORTE DE INVENTARIO POR PRODUCTO · ${r.producto.nombre}`;
const tituloLoteBodega = (r: NivelCanastillasBodega) => `REPORTE DE INVENTARIO POR LOTE · ${r.orden}`;

function encabezadoDetalleHoja(
  r: NivelOrdenesBodega | NivelCanastillasBodega,
  h: ReturnType<typeof constructorHoja>,
  cols: number,
  titulo: string,
) {
  const { fila, lbl, vacia } = h;
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
  fila(lbl(titulo, { span: cols, size: 14 }));
  fila(lbl('FECHA', { span: 3 }), lbl('BODEGA', { span: cols - 3 }));
  fila({ valor: fechaHora(r.generadoAt), span: 3 }, { valor: nombreBodega(r), span: cols - 3 });
  fila(lbl('CLIENTE', { span: 3 }), lbl('PRODUCTO', { span: cols - 3 }));
  fila({ valor: r.bodega.cliente.concepto, span: 3 }, { valor: `${r.producto.codigo} - ${r.producto.nombre}${r.producto.categoria ? ` · ${r.producto.categoria}` : ''}`, span: cols - 3 });
  if ('orden' in r) {
    fila(lbl('LOTE / ORDEN', { span: 3 }), lbl('DESPOSTE', { span: cols - 3 }));
    fila({ valor: r.orden, span: 3, bold: true }, { valor: r.ordenCliente ?? '—', span: cols - 3 });
  }
  vacia();
}

function pieDetalleHoja(
  h: ReturnType<typeof constructorHoja>,
  cols: number,
  operario: string,
  etiqueta: string,
  cuenta: number,
  unidades: number,
  kg: number,
) {
  const { fila, vacia, lbl, pie } = h;
  vacia();
  fila(lbl('TOTALES', { span: cols }));
  fila(lbl(etiqueta, { span: 4 }), lbl('PIEZAS', { span: 4 }), lbl('CANT. (kg)', { span: cols - 8 }));
  fila({ valor: cuenta, span: 4, bold: true, size: 12 }, { valor: unidades, span: 4, bold: true, size: 12 }, { valor: kg, fmt: '#,##0.00', span: cols - 8, bold: true, size: 12 });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
}

/** PDF y Excel del detalle de lotes de un producto dentro de una bodega. */
export async function generarInventarioProductoBodegaPdf(r: NivelOrdenesBodega, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf('landscape');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[tituloProductoBodega(r)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: 'BODEGA', styles: lbl }, { content: 'EXISTENCIA AL', styles: lbl }],
      [nombreBodega(r), fechaHora(r.generadoAt)],
      [{ content: 'PRODUCTO', styles: lbl }, { content: 'CATEGORÍA', styles: lbl }],
      [`${r.producto.codigo} - ${r.producto.nombre}`, r.producto.categoria ?? '—'],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [['No.', 'LOTE / ORDEN', 'TIPO', 'REF.', 'DESPOSTE', 'PIEZAS', 'CANT. (kg)', 'FEC. SACRIFICIO', 'FEC. PRODUCCIÓN', 'FEC. VENCIMIENTO', 'DÍAS', 'ESTADO']],
    columnStyles: { 0: { cellWidth: 9 }, 1: { cellWidth: 22, fontStyle: 'bold' }, 2: { cellWidth: 24 }, 3: { cellWidth: 14 }, 4: { cellWidth: 40, halign: 'left' }, 5: { cellWidth: 15 }, 6: { cellWidth: 20, halign: 'right' }, 7: { cellWidth: 22 }, 8: { cellWidth: 22 }, 9: { cellWidth: 22 }, 10: { cellWidth: 11 }, 11: { cellWidth: 18 } },
    body: r.ordenes.map((o, k) => [
      String(k + 1), o.orden, TIPO_EXISTENCIA[o.tipo], o.ref ?? '—', { content: o.ordenCliente, styles: { halign: 'left' } },
      String(o.unidades), num(o.kg, 2), fmtFecha(o.fechaSacrificio), fmtFecha(o.fechaProduccion), fmtFecha(o.fechaVencimiento),
      o.dias == null ? '—' : String(o.dias), estadoTexto(o.dias),
    ]),
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    body: [[
      { content: 'TOTALES', styles: lbl }, { content: `${r.totales.ordenes} lotes`, styles: { fontStyle: 'bold' } },
      { content: `${r.totales.unidades} piezas`, styles: { fontStyle: 'bold' } }, { content: `${num(r.totales.kg, 2)} kg`, styles: { fontStyle: 'bold' } },
    ]],
  });
  autoTable(doc, { ...base, startY: finalY(doc) + 3, body: [[{ content: 'OBSERVACIONES', styles: lbl }], [{ content: '', styles: { minCellHeight: 12 } }]] });
  pie(operario);
  return { doc, nombre: `inventario-producto-bodega-${archivoSeguro(r.producto.codigo)}.pdf` };
}

const ANCHOS_PRODUCTO_BODEGA = [7, 18, 16, 10, 28, 10, 12, 15, 15, 15, 7, 11];

export function hojaInventarioProductoBodega(r: NivelOrdenesBodega, operario: string): HojaSacrificio {
  const cols = ANCHOS_PRODUCTO_BODEGA.length;
  const h = constructorHoja(cols);
  const { filas, fila, lbl } = h;
  encabezadoDetalleHoja(r, h, cols, tituloProductoBodega(r));
  fila(lbl('No.'), lbl('LOTE / ORDEN'), lbl('TIPO'), lbl('REF.'), lbl('DESPOSTE'), lbl('PIEZAS'), lbl('CANT. (kg)'), lbl('FEC. SACRIFICIO'), lbl('FEC. PRODUCCIÓN'), lbl('FEC. VENCIMIENTO'), lbl('DÍAS'), lbl('ESTADO'));
  r.ordenes.forEach((o, k) => fila(
    { valor: k + 1 }, { valor: o.orden, bold: true }, { valor: TIPO_EXISTENCIA[o.tipo] }, { valor: o.ref ?? '—' },
    { valor: o.ordenCliente, align: 'left' }, { valor: o.unidades }, { valor: o.kg, fmt: '#,##0.00' },
    { valor: fmtFecha(o.fechaSacrificio) }, { valor: fmtFecha(o.fechaProduccion) }, { valor: fmtFecha(o.fechaVencimiento) },
    { valor: o.dias ?? '—' }, { valor: estadoTexto(o.dias) },
  ));
  pieDetalleHoja(h, cols, operario, 'LOTES', r.totales.ordenes, r.totales.unidades, r.totales.kg);
  return { nombre: `inventario-producto-bodega-${archivoSeguro(r.producto.codigo)}.xlsx`, anchos: ANCHOS_PRODUCTO_BODEGA, filas };
}

/** PDF y Excel del detalle de canastillas (lote/orden) de un producto en una bodega. */
export async function generarInventarioLoteBodegaPdf(r: NivelCanastillasBodega, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf('landscape');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[tituloLoteBodega(r)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: 'BODEGA', styles: lbl }, { content: 'PRODUCTO', styles: lbl }, { content: 'LOTE / ORDEN', styles: lbl }],
      [nombreBodega(r), `${r.producto.codigo} - ${r.producto.nombre}`, r.orden],
      [{ content: 'CLIENTE', styles: lbl }, { content: 'DESPOSTE', styles: lbl }, { content: 'EXISTENCIA AL', styles: lbl }],
      [r.bodega.cliente.concepto, r.ordenCliente ?? '—', fechaHora(r.generadoAt)],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [['No.', 'CANASTILLA · QR', 'ORIGEN', 'ETIQUETAS', 'PIEZAS', 'CANT. (kg)', 'FEC. VENCIMIENTO', 'DÍAS', 'ESTADO', 'OTROS PRODUCTOS']],
    columnStyles: { 0: { cellWidth: 9 }, 1: { cellWidth: 34, fontStyle: 'bold' }, 2: { cellWidth: 26 }, 3: { cellWidth: 16 }, 4: { cellWidth: 14 }, 5: { cellWidth: 20, halign: 'right' }, 6: { cellWidth: 25 }, 7: { cellWidth: 11 }, 8: { cellWidth: 18 }, 9: { cellWidth: 34 } },
    body: r.canastillas.map((c, k) => [
      String(k + 1),
      c.canastilla ?? (c.tipo === 'posta' ? 'Recibo en posta (sin canastilla)' : 'Etiquetas sueltas (a granel)'),
      TIPO_EXISTENCIA[c.tipo], String(c.etiquetas), String(c.unidades), num(c.kg, 2), fmtFecha(c.fechaVencimiento),
      c.dias == null ? '—' : String(c.dias), estadoTexto(c.dias),
      c.otrosProductos ? `${c.otrosProductos.etiquetas} etiquetas · ${num(c.otrosProductos.kg, 2)} kg` : '—',
    ]),
  });
  const etiquetas = r.canastillas.reduce((total, c) => total + c.etiquetas, 0);
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    body: [[
      { content: 'TOTALES', styles: lbl }, { content: `${r.totales.canastillas} canastillas`, styles: { fontStyle: 'bold' } },
      { content: `${etiquetas} etiquetas`, styles: { fontStyle: 'bold' } }, { content: `${r.totales.unidades} piezas`, styles: { fontStyle: 'bold' } },
      { content: `${num(r.totales.kg, 2)} kg`, styles: { fontStyle: 'bold' } },
    ]],
  });
  autoTable(doc, { ...base, startY: finalY(doc) + 3, body: [[{ content: 'OBSERVACIONES', styles: lbl }], [{ content: '', styles: { minCellHeight: 12 } }]] });
  pie(operario);
  return { doc, nombre: `inventario-lote-${archivoSeguro(r.producto.codigo)}-${archivoSeguro(r.orden)}.pdf` };
}

const ANCHOS_LOTE_BODEGA = [7, 26, 16, 10, 10, 12, 15, 7, 12, 22];

export function hojaInventarioLoteBodega(r: NivelCanastillasBodega, operario: string): HojaSacrificio {
  const cols = ANCHOS_LOTE_BODEGA.length;
  const h = constructorHoja(cols);
  const { filas, fila, lbl } = h;
  encabezadoDetalleHoja(r, h, cols, tituloLoteBodega(r));
  fila(lbl('No.'), lbl('CANASTILLA · QR'), lbl('ORIGEN'), lbl('ETIQUETAS'), lbl('PIEZAS'), lbl('CANT. (kg)'), lbl('FEC. VENCIMIENTO'), lbl('DÍAS'), lbl('ESTADO'), lbl('OTROS PRODUCTOS'));
  r.canastillas.forEach((c, k) => fila(
    { valor: k + 1 }, { valor: c.canastilla ?? (c.tipo === 'posta' ? 'Recibo en posta (sin canastilla)' : 'Etiquetas sueltas (a granel)'), bold: !!c.canastilla },
    { valor: TIPO_EXISTENCIA[c.tipo] }, { valor: c.etiquetas }, { valor: c.unidades }, { valor: c.kg, fmt: '#,##0.00' },
    { valor: fmtFecha(c.fechaVencimiento) }, { valor: c.dias ?? '—' }, { valor: estadoTexto(c.dias) },
    { valor: c.otrosProductos ? `${c.otrosProductos.etiquetas} etiquetas · ${num(c.otrosProductos.kg, 2)} kg` : '—' },
  ));
  const etiquetas = r.canastillas.reduce((total, c) => total + c.etiquetas, 0);
  pieDetalleHoja(h, cols, operario, 'CANASTILLAS', r.totales.canastillas, etiquetas, r.totales.kg);
  return { nombre: `inventario-lote-${archivoSeguro(r.producto.codigo)}-${archivoSeguro(r.orden)}.xlsx`, anchos: ANCHOS_LOTE_BODEGA, filas };
}

export const generarInventarioProductoBodegaExcel = (r: NivelOrdenesBodega, operario: string) => escribirXlsx(hojaInventarioProductoBodega(r, operario));
export const generarInventarioLoteBodegaExcel = (r: NivelCanastillasBodega, operario: string) => escribirXlsx(hojaInventarioLoteBodega(r, operario));
