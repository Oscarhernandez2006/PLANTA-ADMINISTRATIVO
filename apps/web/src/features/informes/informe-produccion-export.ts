import autoTable from 'jspdf-autotable';
import type { InformeProduccion } from './api';
import { cfg, consecutivo, lote, trasladoNo } from './tipo-informe';
import { finalY, GRAY, iniciarPdf, num } from './sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from './sacrificio-excel';

/* REPORTE DESPOSTE de una OP (PDF y Excel del Informe de producción), con la información del
 * reporte de FrigoAPP y el diseño de los informes de la planta: NIT/cliente/estado, fechas de
 * sacrificio y desposte, referencia, la orden de traslado de M.P. a sala y la orden de producción
 * (pesaje y etiquetado) por producto con totales, merma y recuadro de observaciones. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const pad2 = (n: number) => String(n).padStart(2, '0');
const titulo = (r: InformeProduccion) => `${cfg(r).reporte} ORDEN/LOTE No. ${lote(r)}`;
const referencia = (r: InformeProduccion) => consecutivo(r);
const estado = (r: InformeProduccion) => (r.cerrada ? 'FINALIZADA' : 'ACTIVA');
const mermaTexto = (r: InformeProduccion) => `${r.totales.mermaKg >= 0 ? '+' : ''}${num(r.totales.mermaKg, 2)} kg | ${r.totales.mermaPct == null ? '—' : `${r.totales.mermaPct >= 0 ? '+' : ''}${num(r.totales.mermaPct, 2)}%`}`;
const LEYENDA = 'Canastillas = canastillas cerradas; UNDS = unidades etiquetadas (empaques al vacío o canastillas a granel); RND = kg del producto sobre los kg que entraron a sala; MERMA = kg etiquetados - kg de entrada.';

export async function generarInformeProduccionPdf(r: InformeProduccion, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const negrita = { fontStyle: 'bold' as const };

  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(r)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: 46 }, 2: { cellWidth: 46 } },
    body: [
      ['N.I.T / C.C.', 'CLIENTE', 'ESTADO'].map((h) => ({ content: h, styles: lbl })),
      [r.clienteNit ?? '—', r.cliente, estado(r)],
      ['FEC. SACRIFICIO', `FEC. ${cfg(r).fechaProceso.toUpperCase()}`, 'REF.'].map((h) => ({ content: h, styles: lbl })),
      [r.fechasSacrificio.map(fmtFecha).join(', ') || '—', fmtFecha(r.fechaIngreso), referencia(r)],
    ],
  });

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    head: [[{ content: `ORDEN DE TRASLADO DE M.P (${cfg(r).materiaPrima.toUpperCase()}) A SALA No. ${trasladoNo(r)}`, colSpan: 5 }], ['No.', 'CODIGO', 'PRODUCTO', 'PIEZAS', 'CANT.(kg)']],
    columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 22 }, 3: { cellWidth: 24 }, 4: { cellWidth: 30, halign: 'right' } },
    body: [
      ...r.traslado.map((t, i) => [pad2(i + 1), t.codigo, t.producto, String(t.piezas), num(t.kg, 2)]),
      [{ content: 'TOTALES', colSpan: 3, styles: { ...negrita, halign: 'right' as const } }, { content: String(r.totalesTraslado.piezas), styles: negrita }, { content: num(r.totalesTraslado.kg, 2), styles: { ...negrita, halign: 'right' as const } }],
    ],
  });

  const t = r.totales;
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    head: [[{ content: `ORDEN DE PRODUCCIÓN (PESAJE Y ETIQUETADO) No. ${lote(r)}`, colSpan: 7 }], ['No.', 'CODIGO', 'PRODUCTO', 'CANASTILLAS', 'UNDS', 'CANT.(kg)', 'RND(%)']],
    columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 20 }, 3: { cellWidth: 26 }, 4: { cellWidth: 18 }, 5: { cellWidth: 26, halign: 'right' }, 6: { cellWidth: 22 } },
    body: [
      ...r.produccion.map((p, i) => [pad2(i + 1), p.codigo, p.producto, String(p.canastillas), String(p.unds), num(p.kg, 2), num(p.rnd, 2)]),
      [
        { content: 'TOTALES', colSpan: 3, styles: { ...negrita, halign: 'right' as const } },
        { content: String(t.canastillas), styles: negrita },
        { content: String(t.unds), styles: negrita },
        { content: num(t.kg, 2), styles: { ...negrita, halign: 'right' as const } },
        { content: `MERMA\n${mermaTexto(r)}`, styles: negrita },
      ],
      [{ content: 'OBSERVACIONES', colSpan: 7, styles: lbl }],
      [{ content: '', colSpan: 7, styles: { minCellHeight: 14 } }],
      [{ content: LEYENDA, colSpan: 7, styles: { halign: 'left' as const, fontSize: 6.5 } }],
    ],
  });

  pie(operario);
  return { doc, nombre: `reporte-${r.tipo}-${consecutivo(r)}.pdf` };
}

const ANCHOS = [6, 12, 36, 14, 9, 12, 12];

/** Misma información del PDF, como modelo de hoja para la vista previa y el .xlsx. */
export function hojaInformeProduccion(r: InformeProduccion, operario: string): HojaSacrificio {
  const n = ANCHOS.length;
  const { filas, fila, vacia, lbl, pie } = constructorHoja(n);
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: 3, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: 3, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: 3, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: 3, bold: true });
  fila(lbl(titulo(r), { span: n, size: 14 }));
  fila(lbl('N.I.T / C.C.', { span: 2 }), lbl('CLIENTE', { span: 3 }), lbl('ESTADO', { span: 2 }));
  fila({ valor: r.clienteNit ?? '—', span: 2 }, { valor: r.cliente, span: 3 }, { valor: estado(r), span: 2 });
  fila(lbl('FEC. SACRIFICIO', { span: 2 }), lbl(`FEC. ${cfg(r).fechaProceso.toUpperCase()}`, { span: 3 }), lbl('REF.', { span: 2 }));
  fila({ valor: r.fechasSacrificio.map(fmtFecha).join(', ') || '—', span: 2 }, { valor: fmtFecha(r.fechaIngreso), span: 3 }, { valor: referencia(r), span: 2 });

  vacia();
  fila(lbl(`ORDEN DE TRASLADO DE M.P (${cfg(r).materiaPrima.toUpperCase()}) A SALA No. ${trasladoNo(r)}`, { span: n }));
  fila(lbl('No.'), lbl('CODIGO'), lbl('PRODUCTO', { span: 2 }), lbl('PIEZAS'), lbl('CANT.(kg)', { span: 2 }));
  r.traslado.forEach((x, i) => fila({ valor: pad2(i + 1) }, { valor: x.codigo }, { valor: x.producto, span: 2 }, { valor: x.piezas }, { valor: x.kg, fmt: '#,##0.00', span: 2 }));
  fila({ valor: 'TOTALES', span: 4, bold: true, align: 'right' }, { valor: r.totalesTraslado.piezas, bold: true }, { valor: r.totalesTraslado.kg, fmt: '#,##0.00', bold: true, span: 2 });

  vacia();
  const t = r.totales;
  fila(lbl(`ORDEN DE PRODUCCIÓN (PESAJE Y ETIQUETADO) No. ${lote(r)}`, { span: n }));
  fila(...['No.', 'CODIGO', 'PRODUCTO', 'CANASTILLAS', 'UNDS', 'CANT.(kg)', 'RND(%)'].map((h) => lbl(h)));
  r.produccion.forEach((p, i) => fila({ valor: pad2(i + 1) }, { valor: p.codigo }, { valor: p.producto }, { valor: p.canastillas }, { valor: p.unds }, { valor: p.kg, fmt: '#,##0.00' }, { valor: p.rnd, fmt: '0.00' }));
  fila({ valor: 'TOTALES', span: 3, bold: true, align: 'right' }, { valor: t.canastillas, bold: true }, { valor: t.unds, bold: true }, { valor: t.kg, fmt: '#,##0.00', bold: true }, { valor: `MERMA\n${mermaTexto(r)}`, bold: true });
  fila(lbl('OBSERVACIONES', { span: n }));
  fila({ valor: '', span: n, align: 'left', alto: 40 });
  fila({ valor: LEYENDA, span: n, align: 'left' });

  pie(operario);
  return { nombre: `reporte-${r.tipo}-${consecutivo(r)}.xlsx`, anchos: ANCHOS, filas };
}

export const generarInformeProduccionExcel = (r: InformeProduccion, operario: string) => escribirXlsx(hojaInformeProduccion(r, operario));
