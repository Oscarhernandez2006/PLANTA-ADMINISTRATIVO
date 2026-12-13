import autoTable from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import type { GuiaCandidata, OrdenBeneficioCreada, OrdenDia } from './api';

/* ORDEN DE INGRESO DE MATERIA PRIMA (PDF, una página por orden): lo que se imprime o se manda por
 * WhatsApp al abrir la OB: número, fechas, cliente, guía, proveedor, finca, placa, corral,
 * animales por tipo, kg en pie y promedio, posición del día y corral de salida, quién la abrió. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '—');

export interface DatosOrdenIngreso {
  reference: number;
  date: string;
  cliente: string;
  guia: string;
  animalCount: number;
  proveedor: string | null;
  procedencia: string | null;
  placa: string | null;
  corrales: string[];
  tipos: { tipo: string; cantidad: number }[];
  kgPie: number | null;
  pesoPromedioKg: number | null;
  ordenDia: number | null;
  corralSalida: string | null;
  creadaPor: string;
  creadaAt: string | null;
  tarifa: number | null;
}

export const datosDesdeCreada = (c: OrdenBeneficioCreada, g: GuiaCandidata | null, creadaPor: string, tarifa: number | null): DatosOrdenIngreso => ({
  reference: c.reference,
  date: c.date,
  cliente: c.cliente,
  guia: c.guias[0] ?? '—',
  animalCount: c.animalCount,
  proveedor: g?.proveedor ?? null,
  procedencia: g?.procedencia ?? null,
  placa: g?.placa ?? null,
  corrales: g?.corrales ?? [],
  tipos: g?.tipos ?? [],
  kgPie: g && g.pesoPromedioKg ? Math.round(g.pesoPromedioKg * c.animalCount * 10) / 10 : null,
  pesoPromedioKg: g?.pesoPromedioKg ?? null,
  ordenDia: null,
  corralSalida: null,
  creadaPor,
  creadaAt: new Date().toISOString(),
  tarifa,
});

export const datosDesdeDia = (o: OrdenDia): DatosOrdenIngreso => ({
  reference: o.reference,
  date: o.date,
  cliente: o.cliente,
  guia: o.guias.join(' / '),
  animalCount: o.animalCount,
  proveedor: o.proveedor,
  procedencia: o.procedencia,
  placa: null,
  corrales: o.corrales,
  tipos: o.tipos,
  kgPie: o.kgPie || null,
  pesoPromedioKg: o.kgPie && o.animalCount ? Math.round((o.kgPie / o.animalCount) * 10) / 10 : null,
  ordenDia: o.ordenDia,
  corralSalida: o.corralSalida,
  creadaPor: o.creadaPor,
  creadaAt: o.creadaAt,
  tarifa: null,
});

export async function generarOrdenIngresoPdf(ordenes: DatosOrdenIngreso[], operario: string) {
  const { doc, base, lbl, cabecera, pie, inicioY } = await iniciarPdf('portrait');
  ordenes.forEach((o, i) => {
    if (i > 0) doc.addPage();
    autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 12, fontStyle: 'bold', fillColor: GRAY }, body: [['ORDEN DE INGRESO DE MATERIA PRIMA · SACRIFICIO']] });
    autoTable(doc, {
      ...base,
      startY: finalY(doc),
      styles: { ...base.styles, fontSize: 9 },
      body: [
        [{ content: 'OB No.', styles: lbl }, { content: `OB${o.reference}`, styles: { fontStyle: 'bold', fontSize: 14 } }, { content: 'FECHA DE SACRIFICIO', styles: lbl }, fmtFecha(o.date)],
        [{ content: 'CLIENTE / FIRMADOR', styles: lbl }, { content: o.cliente, styles: { fontStyle: 'bold' } }, { content: 'GUÍA DE MOVILIZACIÓN', styles: lbl }, o.guia],
        [{ content: 'PROVEEDOR', styles: lbl }, o.proveedor ?? '—', { content: 'PROCEDENCIA (FINCA)', styles: lbl }, o.procedencia ?? '—'],
        [{ content: 'PLACA', styles: lbl }, o.placa ?? '—', { content: 'CORRAL', styles: lbl }, o.corrales.join(', ') || '—'],
        [{ content: 'POSICIÓN DEL DÍA', styles: lbl }, o.ordenDia == null ? '—' : `${o.ordenDia}.º`, { content: 'CORRAL DE SALIDA', styles: lbl }, o.corralSalida ?? '—'],
      ],
      columnStyles: { 0: { cellWidth: 40 }, 1: { cellWidth: 57, halign: 'left' }, 2: { cellWidth: 40 }, 3: { cellWidth: 57, halign: 'left' } },
    });
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      headStyles: cabecera,
      styles: { ...base.styles, fontSize: 9 },
      head: [['ANIMALES', 'TIPO', 'KG EN PIE', 'PROMEDIO (kg)', 'TARIFA ($/RES)']],
      body: [[String(o.animalCount), o.tipos.map((t) => `${t.cantidad} ${t.tipo}`).join(' · ') || '—', o.kgPie == null ? '—' : num(o.kgPie, 1), o.pesoPromedioKg == null ? '—' : num(o.pesoPromedioKg, 1), o.tarifa == null ? '—' : num(o.tarifa, 0)]],
    });
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      styles: { ...base.styles, fontSize: 8, halign: 'left', minCellHeight: 30, valign: 'top' },
      body: [[{ content: 'OBSERVACIONES', styles: lbl }], ['']],
      didParseCell: (d) => {
        if (d.row.index === 0) d.cell.styles.minCellHeight = 6;
      },
    });
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 8,
      styles: { ...base.styles, fontSize: 8, minCellHeight: 18, valign: 'bottom' },
      body: [['ABRIÓ LA ORDEN', 'RECIBE CORRALES', 'BOX / SACRIFICIO']],
      didDrawCell: (d) => {
        if (d.section !== 'body') return;
        doc.setDrawColor(120);
        doc.line(d.cell.x + 6, d.cell.y + 10, d.cell.x + d.cell.width - 6, d.cell.y + 10);
      },
    });
    autoTable(doc, {
      ...base,
      theme: 'plain',
      startY: finalY(doc) + 1,
      styles: { ...base.styles, fontSize: 7.5, halign: 'right', textColor: [90, 90, 90] },
      body: [[`Abierta en SIGPRO por ${o.creadaPor}${o.creadaAt ? ` · ${fmtFecha(o.creadaAt.slice(0, 10))} ${hora(o.creadaAt)}` : ''}`]],
    });
    pie(operario);
  });
  const nombre = ordenes.length === 1 ? `orden-ingreso-OB${ordenes[0].reference}.pdf` : `ordenes-ingreso-OB${ordenes[0].reference}-OB${ordenes[ordenes.length - 1].reference}.pdf`;
  return { doc, nombre };
}
