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
const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '—');
const duracion = (min: number | null | undefined) => (min == null ? '—' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`);
/** Campos 2.0 (solo el desposte los trae). */
const dos = (r: InformeProduccion) => !!r.estadoReal;
const hayEsperadas = (r: InformeProduccion) => r.produccion.some((p) => p.esperadas != null);
const hayHist = (r: InformeProduccion) => r.produccion.some((p) => p.historico?.rnd != null);
const rendimientoTexto = (r: InformeProduccion) => `${r.totales.mermaPct == null ? '—' : `${num(100 + r.totales.mermaPct, 2)} %`}${r.comparativo?.rnd != null ? ` (prom. cliente ${num(r.comparativo.rnd, 2)} % en ${r.comparativo.ops} OP)` : ''}`;
const tiempoTexto = (r: InformeProduccion) => `${duracion(r.tiempos?.duracionMin)} · ${r.tiempos?.kgHora ? num(r.tiempos.kgHora, 0) : '—'} kg/h · ${r.personal?.length ?? 0} estaciones`;
const undsTexto = (p: InformeProduccion['produccion'][number]) => (p.esperadas != null ? `${p.unds} / ${p.esperadas}` : String(p.unds));
const rndTexto = (p: InformeProduccion['produccion'][number]) => (p.historico?.rnd != null ? `${num(p.rnd, 2)} · ${num(p.historico.rnd, 2)}` : num(p.rnd, 2));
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
      ...(dos(r) && r.tiempos ? [['INICIO – FIN', 'TIEMPO · KG/HORA', 'RENDIMIENTO'].map((h) => ({ content: h, styles: lbl })), [`${hora(r.tiempos.primera)} – ${hora(r.tiempos.ultima)}`, tiempoTexto(r), rendimientoTexto(r)]] : []),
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
    head: [[{ content: `ORDEN DE PRODUCCIÓN (PESAJE Y ETIQUETADO) No. ${lote(r)}`, colSpan: 7 }], ['No.', 'CODIGO', 'PRODUCTO', 'CANASTILLAS', hayEsperadas(r) ? 'UNDS / ESP.' : 'UNDS', 'CANT.(kg)', hayHist(r) ? 'RND(%) · PROM' : 'RND(%)']],
    columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 20 }, 3: { cellWidth: 24 }, 4: { cellWidth: hayEsperadas(r) ? 24 : 18 }, 5: { cellWidth: 26, halign: 'right' }, 6: { cellWidth: hayHist(r) ? 30 : 22 } },
    body: [
      ...r.produccion.map((p, i) => [pad2(i + 1), p.codigo, p.producto, String(p.canastillas), undsTexto(p), num(p.kg, 2), rndTexto(p)]),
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

  if (dos(r) && r.personal?.length) {
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      headStyles: cabecera,
      head: [[{ content: 'TIEMPOS Y PERSONAL', colSpan: 6 }], ['ESTACIÓN / OPERARIO', 'ETIQUETAS', 'CANASTILLAS', 'KG', 'INICIO – FIN', 'KG/H']],
      columnStyles: { 0: { halign: 'left' } },
      body: r.personal.flatMap((e) => [
        [{ content: `${e.estacion} (${num(e.pct, 1)} %)`, styles: negrita }, { content: String(e.etiquetas), styles: negrita }, { content: String(e.canastillas), styles: negrita }, { content: num(e.kg, 0), styles: negrita }, { content: `${hora(e.primera)} – ${hora(e.ultima)}`, styles: negrita }, { content: e.kgHora ? num(e.kgHora, 0) : '—', styles: negrita }],
        ...e.operarios.map((o) => [`    ${o.usuario}`, String(o.etiquetas), String(o.canastillas), num(o.kg, 0), `${hora(o.primera)} – ${hora(o.ultima)}`, '']),
      ]),
    });
  }
  if (dos(r) && r.avisos?.length) {
    autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [['AVISOS']], columnStyles: { 0: { halign: 'left' } }, body: r.avisos.map((a) => [`${a.grave ? '(!) ' : ''}${a.texto}`]) });
  }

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
  if (dos(r) && r.tiempos) {
    fila(lbl('INICIO – FIN', { span: 2 }), lbl('TIEMPO · KG/HORA', { span: 3 }), lbl('RENDIMIENTO', { span: 2 }));
    fila({ valor: `${hora(r.tiempos.primera)} – ${hora(r.tiempos.ultima)}`, span: 2 }, { valor: tiempoTexto(r), span: 3 }, { valor: rendimientoTexto(r), span: 2 });
  }

  vacia();
  fila(lbl(`ORDEN DE TRASLADO DE M.P (${cfg(r).materiaPrima.toUpperCase()}) A SALA No. ${trasladoNo(r)}`, { span: n }));
  fila(lbl('No.'), lbl('CODIGO'), lbl('PRODUCTO', { span: 2 }), lbl('PIEZAS'), lbl('CANT.(kg)', { span: 2 }));
  r.traslado.forEach((x, i) => fila({ valor: pad2(i + 1) }, { valor: x.codigo }, { valor: x.producto, span: 2 }, { valor: x.piezas }, { valor: x.kg, fmt: '#,##0.00', span: 2 }));
  fila({ valor: 'TOTALES', span: 4, bold: true, align: 'right' }, { valor: r.totalesTraslado.piezas, bold: true }, { valor: r.totalesTraslado.kg, fmt: '#,##0.00', bold: true, span: 2 });

  vacia();
  const t = r.totales;
  fila(lbl(`ORDEN DE PRODUCCIÓN (PESAJE Y ETIQUETADO) No. ${lote(r)}`, { span: n }));
  fila(...['No.', 'CODIGO', 'PRODUCTO', 'CANASTILLAS', hayEsperadas(r) ? 'UNDS / ESPERADAS' : 'UNDS', 'CANT.(kg)', hayHist(r) ? 'RND(%) · PROM' : 'RND(%)'].map((h) => lbl(h)));
  r.produccion.forEach((p, i) => fila({ valor: pad2(i + 1) }, { valor: p.codigo }, { valor: p.producto }, { valor: p.canastillas }, p.esperadas != null ? { valor: undsTexto(p) } : { valor: p.unds }, { valor: p.kg, fmt: '#,##0.00' }, p.historico?.rnd != null ? { valor: rndTexto(p) } : { valor: p.rnd, fmt: '0.00' }));
  fila({ valor: 'TOTALES', span: 3, bold: true, align: 'right' }, { valor: t.canastillas, bold: true }, { valor: t.unds, bold: true }, { valor: t.kg, fmt: '#,##0.00', bold: true }, { valor: `MERMA\n${mermaTexto(r)}`, bold: true });
  fila(lbl('OBSERVACIONES', { span: n }));
  fila({ valor: '', span: n, align: 'left', alto: 40 });
  fila({ valor: LEYENDA, span: n, align: 'left' });
  if (dos(r) && r.personal?.length) {
    vacia();
    fila(lbl('TIEMPOS Y PERSONAL', { span: n }));
    fila(lbl('ESTACIÓN / OPERARIO', { span: 2 }), lbl('ETIQUETAS'), lbl('CANASTILLAS'), lbl('KG'), lbl('INICIO – FIN'), lbl('KG/H'));
    for (const e of r.personal) {
      fila({ valor: `${e.estacion} (${num(e.pct, 1)} %)`, span: 2, bold: true, align: 'left' }, { valor: e.etiquetas, bold: true }, { valor: e.canastillas, bold: true }, { valor: e.kg, fmt: '#,##0', bold: true }, { valor: `${hora(e.primera)} – ${hora(e.ultima)}`, bold: true }, { valor: e.kgHora, fmt: '#,##0', bold: true });
      for (const o of e.operarios) fila({ valor: `    ${o.usuario}`, span: 2, align: 'left' }, { valor: o.etiquetas }, { valor: o.canastillas }, { valor: o.kg, fmt: '#,##0' }, { valor: `${hora(o.primera)} – ${hora(o.ultima)}` }, { valor: '' });
    }
  }
  if (dos(r) && r.avisos?.length) {
    vacia();
    fila(lbl('AVISOS', { span: n }));
    for (const a of r.avisos) fila({ valor: `${a.grave ? '(!) ' : ''}${a.texto}`, span: n, align: 'left' });
  }

  pie(operario);
  return { nombre: `reporte-${r.tipo}-${consecutivo(r)}.xlsx`, anchos: ANCHOS, filas };
}

export const generarInformeProduccionExcel = (r: InformeProduccion, operario: string) => escribirXlsx(hojaInformeProduccion(r, operario));
