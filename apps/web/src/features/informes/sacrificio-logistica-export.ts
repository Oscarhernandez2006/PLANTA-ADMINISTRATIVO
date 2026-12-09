import autoTable, { type CellInput } from 'jspdf-autotable';
import type { DetalleSacrificio } from './api';
import { clienteTexto, conteoAnimales, finalY, GRAY, guiasEncabezado, iniciarPdf, num, TIPOS_ANIMAL, tituloSacrificio } from './sacrificio-export';

/* Reporte beneficio de animales con logística (icono "W" de FrigoAPP): igual al reporte de
 * beneficio pero con el peso en frío (PEF) en lugar de la piel y la logística completa de cada
 * canal: observación, ubicación (cava), destino y la orden de despacho en la que salió (OD/DC).
 * En FrigoAPP esas últimas columnas se cortan; aquí va en A4 horizontal para que quepan todas. */

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'America/Bogota' });

/** Rendimiento en frío (PEF/PEP) de un animal, o null si aún no se ha pesado en frío. */
const rndFrio = (pep: number | null, pef: number | null) => (pep && pef != null ? Math.round((pef / pep) * 1000) / 10 : null);

export async function generarSacrificioLogisticaPdf(d: DetalleSacrificio, operario: string) {
  const { doc, logoW, derW, inicioY, base, lbl, cabecera, pie } = await iniciarPdf('landscape');

  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[tituloSacrificio(d)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: logoW } },
    body: [
      [
        { content: 'FECHA DE PROCESO', styles: lbl },
        { content: 'CLIENTE', styles: lbl },
      ],
      [d.date, clienteTexto(d)],
      [{ content: 'GUÍAS DE MOVILIZACIÓN DE ANIMALES EN PIE', colSpan: 2, styles: { ...lbl, fontSize: 8 } }],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: logoW }, 2: { cellWidth: derW + 14 } },
    body: [
      [
        { content: 'No.', styles: lbl },
        { content: 'PROVEEDOR', styles: lbl },
        { content: 'PROCEDENCIA', styles: lbl },
      ],
      ...guiasEncabezado(d).map((g) => [g.guia, g.proveedor ?? '—', g.procedencia ?? '—']),
    ],
  });

  // Detalle por animal con la logística completa.
  const head: CellInput[][] = [
    [
      { content: 'No.', rowSpan: 2 },
      { content: 'SACRIFICIO', colSpan: 3 },
      { content: 'ANIMAL', colSpan: 3 },
      { content: 'PESAJE', colSpan: 3 },
      { content: 'RND(%)', rowSpan: 2 },
      { content: 'LOGÍSTICA', colSpan: 4 },
    ],
    ['GUÍA', 'HORA', 'REF.', 'TIPO', 'CÓDIGO', 'TURNO', 'PEP(kg)', 'PEC(kg)', 'PEF(kg)', 'OBSERVACIÓN', 'UBICACIÓN', 'DESTINO', 'OD'],
  ];
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 32 },
      2: { cellWidth: 15 },
      3: { cellWidth: 12 },
      7: { halign: 'right', cellWidth: 15 },
      8: { halign: 'right', fontStyle: 'bold', cellWidth: 15 },
      9: { halign: 'right', cellWidth: 15 },
      10: { halign: 'right', cellWidth: 14 },
      14: { cellWidth: 18 },
    },
    head,
    body: d.animales.map((a) => [
      a.sequence,
      a.guia ?? '—',
      hora(a.stunnedAt),
      a.referencia ?? '—',
      a.tipo ?? '—',
      a.codigo,
      a.turno,
      num(a.pepKg),
      num(a.pecKg),
      num(a.pecfKg),
      num(rndFrio(a.pepKg, a.pecfKg)),
      a.observacion ?? '',
      a.ubicacion ?? '',
      a.destino ?? '',
      a.ordenDespacho ?? '',
    ]),
  });

  // Animales por sexo y tipo.
  const c = conteoAnimales(d);
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    body: [
      [{ content: 'ANIMALES', colSpan: 8, styles: lbl }],
      [
        { content: 'SEXO', colSpan: 2, styles: lbl },
        { content: 'TIPO', colSpan: 6, styles: lbl },
      ],
      [{ content: 'HEMBRAS', styles: lbl }, { content: 'MACHOS', styles: lbl }, ...TIPOS_ANIMAL.map(([, t]) => ({ content: t, styles: lbl }))],
      [String(c.hembras), String(c.machos), ...TIPOS_ANIMAL.map(([t]) => String(c.tipos[t]))].map((v) => ({ content: v, styles: { fontStyle: 'bold' as const } })),
    ],
  });

  // Totales con el peso en frío y el rendimiento en frío de la orden.
  const t = d.totales;
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    body: [
      [{ content: 'TOTALES', colSpan: 7, styles: lbl }],
      ['ANIMALES', 'PEP(kg)', 'SEBO(kg)', 'PEC(kg)', 'PEF(kg)', 'PROM(kg)', 'RND(%)'].map((h) => ({ content: h, styles: lbl })),
      [String(t.animales), num(t.pepKg), num(t.seboKg), num(t.pecKg), num(t.pecfKg), num(t.promedioKg), num(t.pecfKg ? rndFrio(t.pepKg, t.pecfKg) : t.rendimiento)].map((v) => ({
        content: v,
        styles: { fontStyle: 'bold' as const },
      })),
      [{ content: 'PEP(Peso En Pie), PEC(Peso En Caliente), PEF(Peso En Frío), RND(Rendimiento) PROM(Promedio).', colSpan: 7, styles: { halign: 'left' as const, fontStyle: 'bold' as const } }],
    ],
  });

  pie(operario);
  return { doc, nombre: `infobeneficio-logistica-OB${d.reference}-${d.date}.pdf` };
}
