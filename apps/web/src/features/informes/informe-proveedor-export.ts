import autoTable from 'jspdf-autotable';
import type { DetalleSacrificio } from './api';
import { finalY, GRAY, iniciarPdf, num } from './sacrificio-export';

/* Informe para el proveedor (PDF, A4 vertical): lo que el ganadero necesita de su remesa, sin
 * logística interna ni frío: datos de la orden, resumen (reses, pesos, rendimiento, piel),
 * comparación con sus remesas anteriores y el detalle animal por animal en orden de sacrificio. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const titulo = (s: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '—');

/** Promedio y desviación estándar del peso en pie. */
export function estadisticaPie(d: DetalleSacrificio) {
  const pesos = d.animales.map((a) => a.pepKg).filter((x): x is number => x != null && x > 0);
  if (!pesos.length) return { n: 0, prom: null as number | null, desv: null as number | null, min: null as number | null, max: null as number | null };
  const prom = pesos.reduce((s, x) => s + x, 0) / pesos.length;
  const desv = Math.sqrt(pesos.reduce((s, x) => s + (x - prom) ** 2, 0) / pesos.length);
  return { n: pesos.length, prom, desv, min: Math.min(...pesos), max: Math.max(...pesos) };
}

/** Machos / hembras según la báscula en pie. */
export function sexos(d: DetalleSacrificio) {
  let machos = 0, hembras = 0;
  for (const a of d.animales) {
    const s = (a.sexo ?? '').toUpperCase();
    if (s.startsWith('MACHO')) machos++;
    else if (s.startsWith('HEMBRA')) hembras++;
  }
  return { machos, hembras, sinDato: d.animales.length - machos - hembras };
}

export async function generarInformeProveedorPdf(d: DetalleSacrificio, operario: string) {
  const { doc, base, lbl, cabecera, pie, inicioY } = await iniciarPdf('portrait');
  const negrita = { fontStyle: 'bold' as const };
  const guia = d.guiasDetalle[0];
  const proveedor = guia?.proveedor ?? d.animales.find((a) => a.proveedor)?.proveedor ?? '—';
  const finca = guia?.procedencia ?? d.finca ?? '—';
  const t = d.totales;
  const e = estadisticaPie(d);
  const sx = sexos(d);
  const pielPct = t.pepKg ? (t.pielKg / t.pepKg) * 100 : null;

  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[`INFORME DE BENEFICIO PARA EL PROVEEDOR · OB${d.reference}`]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: 38 }, 2: { cellWidth: 38 } },
    body: [
      [{ content: 'PROVEEDOR', styles: lbl }, { content: proveedor, styles: { halign: 'left' } }, { content: 'FECHA DE PROCESO', styles: lbl }, fmtFecha(d.date)],
      [{ content: 'FINCA / PROCEDENCIA', styles: lbl }, { content: finca, styles: { halign: 'left' } }, { content: 'GUÍAS', styles: lbl }, d.guias.join(', ') || '—'],
      [{ content: 'CLIENTE', styles: lbl }, { content: d.clienteNit ? `${d.clienteNit} - ${d.cliente}` : d.cliente, styles: { halign: 'left' } }, { content: 'RESES', styles: lbl }, `${t.animales}${t.animales < d.animalCount ? ` de ${d.animalCount}` : ''} · ${sx.machos} machos · ${sx.hembras} hembras`],
    ],
  });

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    head: [['PESO EN PIE (kg)', 'PROMEDIO PIE (kg)', 'PESO CANAL (kg)', 'PROMEDIO CANAL (kg)', 'RENDIMIENTO', 'PIEL (kg)']],
    headStyles: cabecera,
    styles: { ...base.styles, fontSize: 9 },
    body: [[num(t.pepKg), e.prom == null ? '—' : `${num(e.prom)} ± ${num(e.desv)}`, num(t.pecKg), num(t.promedioKg), { content: t.rendimiento == null ? '—' : `${num(t.rendimiento)} %`, styles: negrita }, `${num(t.pielKg)}${pielPct == null ? '' : ` (${num(pielPct)} %)`}`]],
  });

  const h = d.historicoProveedor;
  if (h) {
    const dif = t.rendimiento == null ? null : t.rendimiento - h.rendimiento;
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      head: [[{ content: `COMPARACIÓN CON LAS ÚLTIMAS ${h.ordenes.length} REMESAS DE ${h.proveedor.toUpperCase()}`, colSpan: 6 }], ['', 'RESES', 'PROMEDIO PIE (kg)', 'PROMEDIO CANAL (kg)', 'RENDIMIENTO', 'PIEL (% del pie)']],
      headStyles: cabecera,
      body: [
        [{ content: 'Esta remesa', styles: lbl }, String(t.animales), num(e.prom), num(t.promedioKg), { content: t.rendimiento == null ? '—' : `${num(t.rendimiento)} %`, styles: negrita }, pielPct == null ? '—' : `${num(pielPct)} %`],
        [{ content: 'Remesas anteriores', styles: lbl }, String(h.reses), num(h.pepProm), num(h.pecProm), `${num(h.rendimiento)} %`, h.pielPct == null ? '—' : `${num(h.pielPct)} %`],
        [{ content: 'Diferencia', styles: lbl }, '', e.prom != null && h.pepProm != null ? `${e.prom - h.pepProm >= 0 ? '+' : ''}${num(e.prom - h.pepProm)}` : '—', t.promedioKg != null && h.pecProm != null ? `${t.promedioKg - h.pecProm >= 0 ? '+' : ''}${num(t.promedioKg - h.pecProm)}` : '—', { content: dif == null ? '—' : `${dif >= 0 ? '+' : ''}${num(dif)} pts`, styles: negrita }, pielPct != null && h.pielPct != null ? `${pielPct - h.pielPct >= 0 ? '+' : ''}${num(pielPct - h.pielPct)} pts` : '—'],
        ...h.ordenes.map((o) => [`OB${o.ob} · ${fmtFecha(o.fecha)}`, String(o.reses), num(o.pepProm), '', `${num(o.rendimiento)} %`, o.finca ?? '']),
      ],
    });
  }

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    showHead: 'everyPage',
    headStyles: cabecera,
    head: [['TURNO', 'CÓDIGO ANIMAL', 'TIPO', 'PESO EN PIE (kg)', 'PESO CANAL (kg)', 'RENDIMIENTO (%)', 'PIEL (kg)']],
    body: d.animales.map((a) => [String(a.turno), a.codigo, titulo(a.tipo), num(a.pepKg), a.pecKg == null ? 'sin pesar' : num(a.pecKg), a.rendimiento == null ? '—' : num(a.rendimiento), num(a.pielKg)]),
    foot: [[{ content: 'TOTALES', colSpan: 3, styles: { ...lbl, halign: 'right' } }, num(t.pepKg), num(t.pecKg), t.rendimiento == null ? '—' : num(t.rendimiento), num(t.pielKg)]],
    footStyles: { ...cabecera },
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text('Rendimiento = peso canal caliente / peso en pie. Los pesos en pie se toman en la báscula de corrales al ingreso; las canales, en caliente al salir del sacrificio.', base.margin.left, finalY(doc) + 4);
  pie(operario);
  return { doc, nombre: `informe-proveedor-OB${d.reference}-${d.date}.pdf` };
}
