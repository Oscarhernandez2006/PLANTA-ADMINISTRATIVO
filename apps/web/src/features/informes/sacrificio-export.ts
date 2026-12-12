import { jsPDF } from 'jspdf';
import autoTable, { type CellInput } from 'jspdf-autotable';
import logoUrl from '@/assets/logo-santacruz.png';
import type { CanalAnimalTipo, DetalleSacrificio } from './api';

const formatOB = (n: number) => `OB${n}`;

const INK: [number, number, number] = [31, 41, 55];
export const GRAY: [number, number, number] = [243, 244, 246];
const TEXT: [number, number, number] = [17, 17, 17];

export const LEYENDA_SACRIFICIO =
  'PEP(Peso En Pie), PEC(Peso En Caliente), PECF(Peso En Frío), RND(Rendimiento) PROM(Promedio). Gancho = lote-turno.';

/** Columnas del detalle por animal, agrupadas como en el reporte de beneficio. */
export const GRUPOS_SACRIFICIO = [
  { titulo: 'SACRIFICIO', columnas: ['REF.'] },
  { titulo: 'ANIMAL', columnas: ['TIPO', 'CÓDIGO', 'TURNO', 'GANCHO'] },
  { titulo: 'PESAJE', columnas: ['PEP(kg)', 'PEC(kg)', 'PECF(kg)', 'PIEL(kg)'] },
  { titulo: 'LOGÍSTICA', columnas: ['OBSERVACIÓN', 'UBICACIÓN', 'DESTINO'] },
] as const;

export const COLUMNAS_SACRIFICIO = [
  'No.',
  'REF.',
  'TIPO',
  'CÓDIGO',
  'TURNO',
  'GANCHO',
  'PEP(kg)',
  'PEC(kg)',
  'PECF(kg)',
  'PIEL(kg)',
  'RND(%)',
  'OBSERVACIÓN',
  'UBICACIÓN',
  'DESTINO',
] as const;

export const num = (n: number | null | undefined, dec = 1) =>
  n == null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });

export const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Filas del informe (iguales en pantalla, PDF y Excel). */
export function filasSacrificio(d: DetalleSacrificio) {
  return d.animales.map((a, i) => ({
    // Número de fila (el informe va en orden de sacrificio); el animal se identifica por su código.
    no: i + 1,
    ref: a.referencia ?? '—',
    tipo: a.tipo ?? '—',
    // Código del animal tomado en báscula en pie (año + semana + consecutivo semanal).
    codigo: a.codigo,
    turno: a.turno,
    gancho: a.gancho,
    pep: a.pepKg,
    pec: a.pecKg,
    pecf: a.pecfKg,
    piel: a.pielKg,
    rnd: a.rendimiento,
    observacion: a.observacion ?? '',
    ubicacion: a.ubicacion ?? '',
    destino: a.destino ?? '',
  }));
}

const HEMBRAS: CanalAnimalTipo[] = ['vaca', 'novilla', 'bufala'];
export const TIPOS_ANIMAL: [CanalAnimalTipo, string][] = [
  ['vaca', 'VACA'],
  ['novilla', 'NOVILLA'],
  ['toro', 'TORO'],
  ['novillo', 'NOVILLO'],
  ['bufalo', 'BUFALO'],
  ['bufala', 'BUFALA'],
];

/** Conteo de animales por sexo y por tipo (clasificación de Canal Caliente). */
export function conteoAnimales(d: DetalleSacrificio) {
  const tipos = Object.fromEntries(TIPOS_ANIMAL.map(([t]) => [t, 0])) as Record<CanalAnimalTipo, number>;
  let hembras = 0;
  let machos = 0;
  for (const a of d.animales) {
    if (!a.canalAnimalTipo) continue;
    tipos[a.canalAnimalTipo]++;
    if (HEMBRAS.includes(a.canalAnimalTipo)) hembras++;
    else machos++;
  }
  return { hembras, machos, tipos };
}

export const clienteTexto = (d: DetalleSacrificio) =>
  d.clienteNit ? `${d.clienteNit} - ${d.cliente}` : d.cliente;

export const tituloSacrificio = (d: DetalleSacrificio) =>
  `REPORTE BENEFICIO DE ANIMALES ORDEN/LOTE No. ${formatOB(d.reference)}`;

/** Guías del encabezado; si no hay datos de Peso en Camión, al menos el número. */
export const guiasEncabezado = (d: DetalleSacrificio) =>
  d.guiasDetalle?.length
    ? d.guiasDetalle
    : d.guias.map((guia) => ({ guia, referencia: null, proveedor: null, procedencia: d.finca }));

function ahora() {
  return new Date().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
}

const nombreArchivo = (d: DetalleSacrificio) => `infobeneficio-${formatOB(d.reference)}-${d.date}`;

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function finalY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
}

/**
 * Crea el documento con el encabezado común de los informes (logo | datos de la empresa | recuadro
 * vacío) y devuelve las medidas y los estilos base de autotable para seguir dibujando.
 */
export async function iniciarPdf(orientation: 'portrait' | 'landscape' = 'portrait') {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 8;
  const contentW = pageW - margin * 2;

  const headerY = margin;
  const headerH = 22;
  const logoW = 0.22 * contentW;
  const derW = 0.22 * contentW;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.3);
  doc.rect(margin, headerY, contentW, headerH);
  doc.line(margin + logoW, headerY, margin + logoW, headerY + headerH);
  doc.line(pageW - margin - derW, headerY, pageW - margin - derW, headerY + headerH);
  const img = await loadImage(logoUrl);
  if (img) doc.addImage(img, 'PNG', margin + 6, headerY + 2.5, logoW - 12, headerH - 5, undefined, 'FAST');
  doc.setTextColor(...TEXT);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const cx = margin + logoW + (contentW - logoW - derW) / 2;
  doc.text('AGROPECUARIA SANTA CRUZ LTDA', cx, headerY + 5, { align: 'center' });
  doc.text('NIT. 830.505.537-2', cx, headerY + 9.5, { align: 'center' });
  doc.text('KM 3 VÍA ORIENTAL TEL. 3766701', cx, headerY + 14, { align: 'center' });
  doc.text('MALAMBO - ATLÁNTICO', cx, headerY + 18.5, { align: 'center' });

  const base = {
    margin: { left: margin, right: margin },
    theme: 'grid' as const,
    styles: {
      lineColor: INK,
      lineWidth: 0.2,
      textColor: TEXT,
      fontSize: 7,
      cellPadding: 0.8,
      halign: 'center' as const,
      valign: 'middle' as const,
    },
  };
  const lbl = { fontStyle: 'bold' as const, fillColor: GRAY };
  const cabecera = { fillColor: GRAY, textColor: TEXT, fontStyle: 'bold' as const, lineColor: INK, lineWidth: 0.2, halign: 'center' as const };

  /** Pie: "Elaboró" a la izquierda y operario/fecha a la derecha, bajo la última tabla. */
  const pie = (operario: string) => {
    const pieY = Math.min(finalY(doc) + 6, pageH - 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text('Elaboró: © SIGPRO · Grupo Santacruz, 2026', margin, pieY);
    doc.setFontSize(7.5);
    doc.text(`Operario: ${operario.toUpperCase()} | ${ahora()}`, pageW - margin, pieY, { align: 'right' });
  };

  return { doc, pageW, pageH, margin, contentW, logoW, derW, inicioY: headerY + headerH, base, lbl, cabecera, pie };
}

/** Genera el reporte de beneficio de animales en PDF (A4 vertical) sin descargarlo. */
export async function generarSacrificioPdf(d: DetalleSacrificio, operario: string) {
  const { doc, logoW, derW, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();

  autoTable(doc, {
    ...base,
    startY: inicioY,
    styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY },
    body: [[tituloSacrificio(d)]],
  });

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
        { content: 'GUÍA DE MOVILIZACIÓN', styles: lbl },
        { content: 'PROVEEDOR', styles: lbl },
        { content: 'PROCEDENCIA', styles: lbl },
      ],
      ...guiasEncabezado(d).map((g) => [g.guia, g.proveedor ?? '—', g.procedencia ?? '—']),
    ],
  });

  // Detalle por animal con encabezado agrupado.
  const head: CellInput[][] = [
    [
      { content: 'No.', rowSpan: 2 },
      ...GRUPOS_SACRIFICIO.slice(0, 3).map((g) => ({ content: g.titulo, colSpan: g.columnas.length })),
      { content: 'RND(%)', rowSpan: 2 },
      { content: GRUPOS_SACRIFICIO[3].titulo, colSpan: GRUPOS_SACRIFICIO[3].columnas.length },
    ],
    GRUPOS_SACRIFICIO.flatMap((g) => [...g.columnas]),
  ];
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    head,
    columnStyles: {
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'right' },
      9: { halign: 'right' },
      10: { halign: 'right' },
    },
    body: filasSacrificio(d).map((f) => [
      f.no,
      f.ref,
      f.tipo,
      f.codigo,
      f.turno,
      f.gancho,
      num(f.pep),
      num(f.pec),
      num(f.pecf),
      num(f.piel),
      num(f.rnd),
      f.observacion,
      f.ubicacion,
      f.destino,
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
      [
        { content: 'HEMBRAS', styles: lbl },
        { content: 'MACHOS', styles: lbl },
        ...TIPOS_ANIMAL.map(([, t]) => ({ content: t, styles: lbl })),
      ],
      [
        { content: String(c.hembras), styles: { fontStyle: 'bold' } },
        { content: String(c.machos), styles: { fontStyle: 'bold' } },
        ...TIPOS_ANIMAL.map(([t]) => ({ content: String(c.tipos[t]), styles: { fontStyle: 'bold' as const } })),
      ],
    ],
  });

  // Totales.
  const t = d.totales;
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    body: [
      [{ content: 'TOTALES', colSpan: 8, styles: lbl }],
      ['ANIMALES', 'PEP(kg)', 'PIEL(kg)', 'SEBO(kg)', 'PEC(kg)', 'PECF(kg)', 'PROM(kg)', 'RND(%)'].map((h) => ({ content: h, styles: lbl })),
      [
        String(t.animales),
        num(t.pepKg),
        num(t.pielKg),
        num(t.seboKg),
        num(t.pecKg),
        num(t.pecfKg),
        num(t.promedioKg),
        num(t.rendimiento),
      ].map((v) => ({ content: v, styles: { fontStyle: 'bold' as const } })),
      [{ content: LEYENDA_SACRIFICIO, colSpan: 8, styles: { halign: 'left' as const, fontStyle: 'bold' as const } }],
    ],
  });

  pie(operario);
  return { doc, nombre: `${nombreArchivo(d)}.pdf` };
}

/** Descarga el reporte de beneficio de animales en PDF. */
export async function descargarSacrificioPdf(d: DetalleSacrificio, operario: string) {
  const { doc, nombre } = await generarSacrificioPdf(d, operario);
  doc.save(nombre);
}
