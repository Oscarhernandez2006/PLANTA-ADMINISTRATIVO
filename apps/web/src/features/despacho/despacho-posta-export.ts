import autoTable from 'jspdf-autotable';
import type { RowInput } from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { DetalleDCPosta } from './api';

/* Reportes de una orden de despacho de posta (DC de productos), como los de FrigoAPP:
 *  - REPORTE DESPACHO DE POSTA(CORTES) A CLIENTE No. DCn (PDF y Excel): consolidado por producto
 *    (código, producto, empaques, unds, promedio, kg), EMPAQUES/TOTAL y DETALLES empaque por
 *    empaque (ref., barcode, código, producto, unds, kg).
 *  - … POR REF. (PDF): el consolidado con el desglose de cada producto por referencia (pre-orden).
 *  - Excel detallado: una fila por empaque con su referencia y los empaques del producto. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const pad = (n: number, total: number) => String(n).padStart(Math.max(2, String(total).length), '0');
const titulo = (r: DetalleDCPosta, porRef: boolean) =>
  r.tipo === 'OT' ? `REPORTE DESPACHO DE M.P. A PROCESO${porRef ? ' POR REF.' : ''} No. ${r.orden}` : `REPORTE DESPACHO DE POSTA(CORTES) A CLIENTE${porRef ? ' POR REF.' : ''} No. ${r.dc}`;
const clienteTexto = (r: DetalleDCPosta) => `${r.cliente.nit ? `${r.cliente.nit} - ` : ''}${r.cliente.nombre}`;
const referencias = (r: DetalleDCPosta) => r.referencias.join(', ') || '—';
const detalles = (r: DetalleDCPosta) => [...r.items].sort((a, b) => a.producto.localeCompare(b.producto) || a.codigo.localeCompare(b.codigo));

async function cabeceraPdf(r: DetalleDCPosta, porRef: boolean) {
  const pdf = await iniciarPdf();
  const { doc, inicioY, base, lbl } = pdf;
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(r, porRef)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: 46 }, 2: { cellWidth: 46 } },
    body: [
      [{ content: 'FECHA DE PROCESO', styles: lbl }, { content: 'CLIENTE', styles: lbl }, { content: 'REFERENCIA', styles: lbl }],
      [fmtFecha(r.fecha), clienteTexto(r), referencias(r)],
      [{ content: 'DESTINO', styles: lbl }, { content: 'DIRECCIÓN', styles: lbl }, { content: 'CIUDAD', styles: lbl }],
      [r.destino.nombre, r.destino.direccion ?? '—', r.destino.ciudad ?? '—'],
      ...(r.guia ? [[{ content: 'GUÍA DE TRANSPORTE', styles: lbl }, { content: `${r.guia.codigo}${r.guia.placa ? ` · ${r.guia.placa}` : ''}${r.guia.conductor ? ` · ${r.guia.conductor}` : ''}`, colSpan: 2 }]] : []),
    ],
  });
  return pdf;
}

function tablaDetalles(r: DetalleDCPosta, pdf: Awaited<ReturnType<typeof iniciarPdf>>) {
  const { doc, base, lbl, cabecera } = pdf;
  const det = detalles(r);
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [[{ content: 'DETALLES', colSpan: 7 }], ['No.', 'REF.', 'BARCODE', 'CÓDIGO', 'PRODUCTO', 'UNDS.', 'CANT.(kg)']],
    columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 16 }, 2: { cellWidth: 26, fontStyle: 'bold' }, 3: { cellWidth: 18 }, 4: { halign: 'left' }, 5: { cellWidth: 16 }, 6: { cellWidth: 22, halign: 'right' } },
    body: [
      ...det.map((i, k) => [pad(k + 1, det.length), i.ref ?? '—', i.codigo, i.productoCodigo, i.producto, pad(i.unds, 99), num(i.kg, 2)]),
      [{ content: 'OBSERVACIONES', colSpan: 7, styles: lbl }],
      [{ content: '', colSpan: 7, styles: { minCellHeight: 14 } }],
    ],
  });
}

export async function generarDespachoPostaPdf(r: DetalleDCPosta, operario: string, porRef = false) {
  const pdf = await cabeceraPdf(r, porRef);
  const { doc, base, lbl, cabecera, pie } = pdf;
  const negrita = { fontStyle: 'bold' as const };
  const n = r.productos.length;
  const body: RowInput[] = [];
  for (const p of r.productos) {
    body.push([pad(p.no, n), p.productoCodigo, { content: p.producto, styles: { halign: 'left' } }, String(p.empaques), pad(p.unds, 99), num(p.promedioKg, 2), { content: num(p.kg, 2), styles: porRef ? negrita : {} }]);
    if (porRef) for (const x of p.porRef) body.push([{ content: '', colSpan: 5 }, { content: `REF.: ${x.ref}`, styles: { halign: 'right' } }, num(x.kg, 2)]);
  }
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [['No.', 'CODIGO', 'PRODUCTO', 'EMPAQUES', 'UNDS.', 'PROMEDIO(kg)', 'CANT.(kg)']],
    columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 20 }, 3: { cellWidth: 24 }, 4: { cellWidth: 16 }, 5: { cellWidth: 28 }, 6: { cellWidth: 26, halign: 'right' } },
    body,
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    body: [
      [{ content: 'EMPAQUES', styles: lbl }, { content: 'TOTAL(kg)', styles: lbl }],
      [{ content: String(r.totales.empaques), styles: { ...negrita, fontSize: 10 } }, { content: num(r.totales.kg, 2), styles: { ...negrita, fontSize: 10 } }],
    ],
  });
  tablaDetalles(r, pdf);
  pie(operario);
  return { doc, nombre: `reporte-despacho-posta${porRef ? '-por-ref' : ''}-${r.orden}.pdf` };
}

export const generarDespachoPostaPorRefPdf = (r: DetalleDCPosta, operario: string) => generarDespachoPostaPdf(r, operario, true);

const ANCHOS = [6, 10, 16, 12, 36, 12, 10, 14, 14];

function encabezadoHoja(r: DetalleDCPosta, h: ReturnType<typeof constructorHoja>, cols: number) {
  const { fila, lbl } = h;
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
  fila(lbl(titulo(r, false), { span: cols, size: 14 }));
  fila(lbl('FECHA DE PROCESO', { span: 2 }), lbl('CLIENTE', { span: 5 }), lbl('REFERENCIA', { span: 2 }));
  fila({ valor: fmtFecha(r.fecha), span: 2 }, { valor: clienteTexto(r), span: 5 }, { valor: referencias(r), span: 2 });
  fila(lbl('DESTINO', { span: 3 }), lbl('DIRECCIÓN', { span: 4 }), lbl('CIUDAD', { span: 2 }));
  fila({ valor: r.destino.nombre, span: 3 }, { valor: r.destino.direccion ?? '—', span: 4 }, { valor: r.destino.ciudad ?? '—', span: 2 });
  h.vacia();
}

/** Excel consolidado por producto + detalles (mismo contenido del PDF). */
export function hojaDespachoPosta(r: DetalleDCPosta, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, vacia, lbl, pie } = h;
  encabezadoHoja(r, h, cols);
  const n = r.productos.length;
  fila(lbl('No.'), lbl('CODIGO'), lbl('PRODUCTO', { span: 3 }), lbl('EMPAQUES'), lbl('UNDS.'), lbl('PROMEDIO(kg)'), lbl('CANT.(kg)'));
  r.productos.forEach((p) => fila({ valor: pad(p.no, n) }, { valor: p.productoCodigo }, { valor: p.producto, span: 3, align: 'left' }, { valor: p.empaques }, { valor: p.unds }, { valor: p.promedioKg, fmt: '#,##0.00' }, { valor: p.kg, fmt: '#,##0.00' }));
  vacia();
  fila(lbl('EMPAQUES', { span: 4 }), lbl('TOTAL(kg)', { span: 5 }));
  fila({ valor: r.totales.empaques, span: 4, bold: true, size: 12 }, { valor: r.totales.kg, fmt: '#,##0.00', span: 5, bold: true, size: 12 });
  vacia();
  fila(lbl('DETALLES', { span: cols }));
  fila(lbl('No.'), lbl('REF.'), lbl('BARCODE'), lbl('CÓDIGO'), lbl('PRODUCTO', { span: 2 }), lbl('UNDS.'), lbl('CANT.(kg)', { span: 2 }));
  const det = detalles(r);
  det.forEach((i, k) => fila({ valor: pad(k + 1, det.length) }, { valor: i.ref ?? '—' }, { valor: i.codigo, bold: true }, { valor: i.productoCodigo }, { valor: i.producto, span: 2, align: 'left' }, { valor: i.unds }, { valor: i.kg, fmt: '#,##0.00', span: 2 }));
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
  return { nombre: `reporte-despacho-posta-${r.orden}.xlsx`, anchos: ANCHOS, filas };
}

/** Excel detallado: una fila por empaque con su referencia y su barcode; EMPAQUES = empaques del producto. */
export function hojaDespachoPostaDetallado(r: DetalleDCPosta, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, vacia, lbl, pie } = h;
  encabezadoHoja(r, h, cols);
  const empaquesDe = new Map(r.productos.map((p) => [p.productoCodigo, p.empaques]));
  const det = detalles(r);
  fila(lbl('No.'), lbl('REF'), lbl('BARCODE'), lbl('CODIGO'), lbl('PRODUCTO'), lbl('EMPAQUES'), lbl('UNDS.'), lbl('PROMEDIO(kg)'), lbl('CANT.(kg)'));
  det.forEach((i, k) => fila({ valor: pad(k + 1, det.length) }, { valor: i.ref ?? '—' }, { valor: i.codigo, bold: true }, { valor: i.productoCodigo }, { valor: i.producto, align: 'left' }, { valor: empaquesDe.get(i.productoCodigo) ?? 1 }, { valor: i.unds }, { valor: i.unds ? i.kg / i.unds : null, fmt: '#,##0.00' }, { valor: i.kg, fmt: '#,##0.00' }));
  vacia();
  fila(lbl('EMPAQUES', { span: 4 }), lbl('TOTAL(kg)', { span: 5 }));
  fila({ valor: r.totales.empaques, span: 4, bold: true, size: 12 }, { valor: r.totales.kg, fmt: '#,##0.00', span: 5, bold: true, size: 12 });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
  return { nombre: `reporte-despacho-posta-detallado-${r.orden}.xlsx`, anchos: ANCHOS, filas };
}

export const generarDespachoPostaExcel = (r: DetalleDCPosta, operario: string) => escribirXlsx(hojaDespachoPosta(r, operario));
export const generarDespachoPostaDetalladoExcel = (r: DetalleDCPosta, operario: string) => escribirXlsx(hojaDespachoPostaDetallado(r, operario));
