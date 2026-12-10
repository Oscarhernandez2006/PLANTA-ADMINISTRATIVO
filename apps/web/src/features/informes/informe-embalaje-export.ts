import autoTable from 'jspdf-autotable';
import { agruparPorTienda, type InformeEmbalaje } from './api';
import { cfg, consecutivo, lote, trasladoNo } from './tipo-informe';
import { finalY, GRAY, iniciarPdf, num } from './sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from './sacrificio-excel';

/* REPORTE DESPOSTE detallado de una OP (PDF y Excel del Detalle de embalaje): el mismo
 * encabezado del Informe de producción (NIT/cliente/estado, fechas, ref.), la orden de traslado
 * de M.P. a sala y la orden de producción (pesaje y etiquetado) **una fila por canastilla** (la
 * madre de sus paquetes; los paquetes no se listan) con su
 * código de la canastilla, producto, piezas, kg y operario; cierra con TOTALES (canastillas, piezas, kg y
 * mermas) y el recuadro de observaciones, como el de FrigoAPP. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const pad = (n: number, total: number) => String(n).padStart(Math.max(2, String(total).length), '0');
const titulo = (r: InformeEmbalaje) => `${cfg(r).reporte} ORDEN/LOTE No. ${lote(r)}`;
const referencia = (r: InformeEmbalaje) => consecutivo(r);
const estado = (r: InformeEmbalaje) => (r.cerrada ? 'FINALIZADA' : 'ACTIVA');
const mermaTexto = (r: InformeEmbalaje) => {
  const t = r.totalesEtiquetas;
  return `${t.mermaKg >= 0 ? '+' : ''}${num(t.mermaKg, 2)} kg | ${t.mermaPct == null ? '—' : `${t.mermaPct >= 0 ? '+' : ''}${num(t.mermaPct, 2)}%`}`;
};

export async function generarInformeEmbalajePdf(r: InformeEmbalaje, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const negrita = { fontStyle: 'bold' as const };
  const n = r.etiquetas.length;
  const t = r.totalesEtiquetas;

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
      ...r.traslado.map((x, i) => [pad(i + 1, r.traslado.length), x.codigo, x.producto, String(x.piezas), num(x.kg, 2)]),
      [{ content: 'TOTALES', colSpan: 3, styles: { ...negrita, halign: 'right' as const } }, { content: String(r.totalesTraslado.piezas), styles: negrita }, { content: num(r.totalesTraslado.kg, 2), styles: { ...negrita, halign: 'right' as const } }],
    ],
  });

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [[{ content: `ORDEN DE PRODUCCIÓN (PESAJE Y ETIQUETADO) No. ${lote(r)}`, colSpan: 7 }], ['No.', 'CANASTILLA', 'CODIGO', 'PRODUCTO', 'PIEZAS', 'CANT.(kg)', 'OPERARIO']],
    columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 26 }, 2: { cellWidth: 18 }, 4: { cellWidth: 18 }, 5: { cellWidth: 22, halign: 'right' }, 6: { cellWidth: 44 } },
    body: [
      ...r.etiquetas.map((e, i) => [pad(i + 1, n), e.codigo ?? '—', e.productoCodigo, e.producto, String(e.unds), num(e.kg, 2), e.operario]),
      [{ content: 'TOTALES', colSpan: 7, styles: { ...negrita, fontSize: 9 } }],
      [{ content: 'CANASTILLAS', colSpan: 2, styles: lbl }, { content: '', colSpan: 2, styles: lbl }, { content: 'PIEZAS', styles: lbl }, { content: 'TOTAL.(kg)', styles: lbl }, { content: 'MERMAS', styles: lbl }],
      [{ content: String(t.etiquetas), colSpan: 2, styles: negrita }, { content: '', colSpan: 2 }, { content: String(t.unds), styles: negrita }, { content: num(t.kg, 2), styles: { ...negrita, halign: 'right' as const } }, { content: mermaTexto(r), styles: negrita }],
      [{ content: 'OBSERVACIONES', colSpan: 7, styles: lbl }],
      [{ content: '', colSpan: 7, styles: { minCellHeight: 14 } }],
    ],
  });

  pie(operario);
  return { doc, nombre: `reporte-${r.tipo}-detallado-${consecutivo(r)}.pdf` };
}

const ANCHOS = [6, 14, 10, 36, 8, 12, 24];

/** Misma información del PDF, como modelo de hoja para la vista previa y el .xlsx. */
export function hojaInformeEmbalaje(r: InformeEmbalaje, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const { filas, fila, vacia, lbl, pie } = constructorHoja(cols);
  const n = r.etiquetas.length;
  const t = r.totalesEtiquetas;
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: 3, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: 3, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: 3, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: 3, bold: true });
  fila(lbl(titulo(r), { span: cols, size: 14 }));
  fila(lbl('N.I.T / C.C.', { span: 2 }), lbl('CLIENTE', { span: 3 }), lbl('ESTADO', { span: 2 }));
  fila({ valor: r.clienteNit ?? '—', span: 2 }, { valor: r.cliente, span: 3 }, { valor: estado(r), span: 2 });
  fila(lbl('FEC. SACRIFICIO', { span: 2 }), lbl(`FEC. ${cfg(r).fechaProceso.toUpperCase()}`, { span: 3 }), lbl('REF.', { span: 2 }));
  fila({ valor: r.fechasSacrificio.map(fmtFecha).join(', ') || '—', span: 2 }, { valor: fmtFecha(r.fechaIngreso), span: 3 }, { valor: referencia(r), span: 2 });

  vacia();
  fila(lbl(`ORDEN DE TRASLADO DE M.P (${cfg(r).materiaPrima.toUpperCase()}) A SALA No. ${trasladoNo(r)}`, { span: cols }));
  fila(lbl('No.'), lbl('CODIGO'), lbl('PRODUCTO', { span: 2 }), lbl('PIEZAS'), lbl('CANT.(kg)', { span: 2 }));
  r.traslado.forEach((x, i) => fila({ valor: pad(i + 1, r.traslado.length) }, { valor: x.codigo }, { valor: x.producto, span: 2 }, { valor: x.piezas }, { valor: x.kg, fmt: '#,##0.00', span: 2 }));
  fila({ valor: 'TOTALES', span: 4, bold: true, align: 'right' }, { valor: r.totalesTraslado.piezas, bold: true }, { valor: r.totalesTraslado.kg, fmt: '#,##0.00', bold: true, span: 2 });

  vacia();
  fila(lbl(`ORDEN DE PRODUCCIÓN (PESAJE Y ETIQUETADO) No. ${lote(r)}`, { span: cols }));
  fila(...['No.', 'CANASTILLA', 'CODIGO', 'PRODUCTO', 'PIEZAS', 'CANT.(kg)', 'OPERARIO'].map((h) => lbl(h)));
  r.etiquetas.forEach((e, i) => fila({ valor: pad(i + 1, n) }, { valor: e.codigo ?? '—' }, { valor: e.productoCodigo }, { valor: e.producto }, { valor: e.unds }, { valor: e.kg, fmt: '#,##0.00' }, { valor: e.operario }));
  fila(lbl('TOTALES', { span: cols, size: 12 }));
  fila(lbl('CANASTILLAS', { span: 2 }), lbl('', { span: 2 }), lbl('PIEZAS'), lbl('TOTAL.(kg)'), lbl('MERMAS'));
  fila({ valor: t.etiquetas, span: 2, bold: true }, { valor: '', span: 2 }, { valor: t.unds, bold: true }, { valor: t.kg, fmt: '#,##0.00', bold: true }, { valor: mermaTexto(r), bold: true });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });

  pie(operario);
  return { nombre: `reporte-${r.tipo}-detallado-${consecutivo(r)}.xlsx`, anchos: ANCHOS, filas };
}

export const generarInformeEmbalajeExcel = (r: InformeEmbalaje, operario: string) => escribirXlsx(hojaInformeEmbalaje(r, operario));

/* ── Informe detallado de embalaje x tiendas: las mismas etiquetas seccionadas por tienda, con
 * las canales asignadas a cada una y subtotales; totales generales al final. ── */

const tituloTiendas = (r: InformeEmbalaje) => `{cfg(r).reporte} X TIENDAS ORDEN/LOTE No. ${lote(r)}`;
const encabezadoTienda = (g: ReturnType<typeof agruparPorTienda>[number]) => `TIENDA: ${g.codigo} | ${g.nombre}${g.canales ? ` · ${g.canales} ${g.canales === 1 ? 'CANAL' : 'CANALES'}` : ''}`;

export async function generarInformeEmbalajeTiendasPdf(r: InformeEmbalaje, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const negrita = { fontStyle: 'bold' as const };
  const t = r.totalesEtiquetas;
  const grupos = agruparPorTienda(r);

  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[tituloTiendas(r)]] });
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

  for (const g of grupos) {
    const n = g.etiquetas.length;
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      headStyles: cabecera,
      showHead: 'everyPage',
      head: [[{ content: encabezadoTienda(g), colSpan: 6, styles: { halign: 'left' as const } }], ['No.', 'CANASTILLA', 'CODIGO', 'PRODUCTO', 'PIEZAS', 'PESO(kg)']],
      columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 30 }, 2: { cellWidth: 20 }, 4: { cellWidth: 18 }, 5: { cellWidth: 28, halign: 'right' } },
      body: [
        ...g.etiquetas.map((e, i) => [pad(i + 1, n), e.codigo ?? '—', e.productoCodigo, e.producto, String(e.unds), num(e.kg, 2)]),
        [{ content: `SUBTOTAL TIENDA ${g.codigo} · ${n} ${n === 1 ? 'ETIQUETA' : 'ETIQUETAS'}`, colSpan: 4, styles: { ...negrita, halign: 'right' as const } }, { content: String(g.unds), styles: negrita }, { content: num(g.kg, 2), styles: { ...negrita, halign: 'right' as const } }],
      ],
    });
  }

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 30 }, 4: { cellWidth: 24 }, 5: { cellWidth: 30 } },
    body: [
      [{ content: 'TOTALES', colSpan: 6, styles: { ...negrita, fontSize: 9, fillColor: GRAY } }],
      [{ content: 'TIENDAS', styles: lbl }, { content: 'CANASTILLAS', styles: lbl }, { content: 'MERMAS', colSpan: 2, styles: lbl }, { content: 'PIEZAS', styles: lbl }, { content: 'TOTAL.(kg)', styles: lbl }],
      [{ content: String(grupos.length), styles: negrita }, { content: String(t.etiquetas), styles: negrita }, { content: mermaTexto(r), colSpan: 2, styles: negrita }, { content: String(t.unds), styles: negrita }, { content: num(t.kg, 2), styles: { ...negrita, halign: 'right' as const } }],
      [{ content: 'OBSERVACIONES', colSpan: 6, styles: lbl }],
      [{ content: '', colSpan: 6, styles: { minCellHeight: 14 } }],
    ],
  });

  pie(operario);
  return { doc, nombre: `reporte-${r.tipo}-tiendas-${consecutivo(r)}.pdf` };
}

const ANCHOS_TIENDAS = [6, 14, 10, 40, 8, 12];

export function hojaInformeEmbalajeTiendas(r: InformeEmbalaje, operario: string): HojaSacrificio {
  const cols = ANCHOS_TIENDAS.length;
  const { filas, fila, vacia, lbl, pie } = constructorHoja(cols);
  const t = r.totalesEtiquetas;
  const grupos = agruparPorTienda(r);
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: 3, bold: true }, { valor: '', rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: 3, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: 3, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: 3, bold: true });
  fila(lbl(tituloTiendas(r), { span: cols, size: 14 }));
  fila(lbl('N.I.T / C.C.', { span: 2 }), lbl('CLIENTE', { span: 2 }), lbl('ESTADO', { span: 2 }));
  fila({ valor: r.clienteNit ?? '—', span: 2 }, { valor: r.cliente, span: 2 }, { valor: estado(r), span: 2 });
  fila(lbl('FEC. SACRIFICIO', { span: 2 }), lbl(`FEC. ${cfg(r).fechaProceso.toUpperCase()}`, { span: 2 }), lbl('REF.', { span: 2 }));
  fila({ valor: r.fechasSacrificio.map(fmtFecha).join(', ') || '—', span: 2 }, { valor: fmtFecha(r.fechaIngreso), span: 2 }, { valor: referencia(r), span: 2 });

  for (const g of grupos) {
    const n = g.etiquetas.length;
    vacia();
    fila(lbl(encabezadoTienda(g), { span: cols, align: 'left' }));
    fila(...['No.', 'CANASTILLA', 'CODIGO', 'PRODUCTO', 'PIEZAS', 'PESO(kg)'].map((h) => lbl(h)));
    g.etiquetas.forEach((e, i) => fila({ valor: pad(i + 1, n) }, { valor: e.codigo ?? '—' }, { valor: e.productoCodigo }, { valor: e.producto }, { valor: e.unds }, { valor: e.kg, fmt: '#,##0.00' }));
    fila({ valor: `SUBTOTAL TIENDA ${g.codigo} · ${n} ${n === 1 ? 'ETIQUETA' : 'ETIQUETAS'}`, span: 4, bold: true, align: 'right' }, { valor: g.unds, bold: true }, { valor: g.kg, fmt: '#,##0.00', bold: true });
  }

  vacia();
  fila(lbl('TOTALES', { span: cols, size: 12 }));
  fila(lbl('TIENDAS'), lbl('CANASTILLAS'), lbl('MERMAS', { span: 2 }), lbl('PIEZAS'), lbl('TOTAL.(kg)'));
  fila({ valor: grupos.length, bold: true }, { valor: t.etiquetas, bold: true }, { valor: mermaTexto(r), span: 2, bold: true }, { valor: t.unds, bold: true }, { valor: t.kg, fmt: '#,##0.00', bold: true });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });

  pie(operario);
  return { nombre: `reporte-${r.tipo}-tiendas-${consecutivo(r)}.xlsx`, anchos: ANCHOS_TIENDAS, filas };
}

export const generarInformeEmbalajeTiendasExcel = (r: InformeEmbalaje, operario: string) => escribirXlsx(hojaInformeEmbalajeTiendas(r, operario));
