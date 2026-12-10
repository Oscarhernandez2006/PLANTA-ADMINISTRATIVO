import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import logoUrl from '@/assets/logo-santacruz.png';
import type { DocumentoGuia, RemisionGuia } from './ordenes-api';

/* Guía de transporte nacional de carne (guía de movilización): el documento sanitario que viaja
 * con el camión. Mismo formato que imprime la estación al cerrar la orden; aquí sale una hoja por
 * cada remisión que va en la guía (una orden, o una tienda de un despacho posta por tiendas). */

const INK: [number, number, number] = [31, 41, 55];
const GRAY: [number, number, number] = [243, 244, 246];
const TEXT: [number, number, number] = [17, 17, 17];
const MARGIN = 10;

const kg = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const v = (s: string | null | undefined) => (s && s.trim()) || 'N/A';
const fechaCO = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric' });
const horaCO = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const fechaDia = (f: string) => f.split('-').reverse().join('/');
const finalY = (doc: jsPDF) => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const base = {
  margin: { left: MARGIN, right: MARGIN },
  theme: 'grid' as const,
  styles: { lineColor: INK, lineWidth: 0.25, textColor: TEXT, fontSize: 9, cellPadding: 1.4, halign: 'center' as const, valign: 'middle' as const },
};
const lbl = { fontStyle: 'bold' as const, fillColor: GRAY };
const izq = { halign: 'left' as const };

/** Recuadro con el logo a la izquierda y las líneas de texto centradas a la derecha. */
function encabezado(doc: jsPDF, img: HTMLImageElement | null) {
  const pageW = doc.internal.pageSize.getWidth();
  const contentW = pageW - MARGIN * 2;
  const logoW = 42;
  const alto = 42;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.3);
  doc.rect(MARGIN, MARGIN, contentW, alto);
  doc.line(MARGIN + logoW, MARGIN, MARGIN + logoW, MARGIN + alto);
  if (img) doc.addImage(img, 'PNG', MARGIN + 5, MARGIN + (alto - 18) / 2, 32, 18, undefined, 'FAST');
  doc.setTextColor(...TEXT);
  doc.setFont('helvetica', 'bold');
  const cx = MARGIN + logoW + (contentW - logoW) / 2;
  let y = MARGIN + 6;
  const lineas = [
    { t: 'FRIGORÍFICO AGROPECUARIA SANTACRUZ LTDA', size: 10.5 },
    { t: '', size: 0 },
    { t: 'Planta de Sacrificio Desposte de Ganado Bovino y Porcino', size: 9.5 },
    { t: 'Km 3 Vía Oriental, Malambo - Atlántico', size: 9.5 },
    { t: 'Tel. 3766701 / administracion@frigorificosantacruz.com', size: 9.5 },
    { t: '', size: 0 },
    { t: 'GUÍA DE TRANSPORTE NACIONAL DE CARNE EN CANAL BOVINO,', size: 9.5 },
    { t: 'DESHUESADA Y SUBPRODUCTOS COMESTIBLES', size: 9.5 },
  ];
  for (const l of lineas) {
    if (!l.t) {
      y += 2;
      continue;
    }
    doc.setFontSize(l.size);
    doc.text(l.t, cx, y, { align: 'center', maxWidth: contentW - logoW - 6 });
    y += l.size * 0.45;
  }
  return MARGIN + alto;
}

function hoja(doc: jsPDF, img: HTMLImageElement | null, d: DocumentoGuia, r: RemisionGuia) {
  const contentW = doc.internal.pageSize.getWidth() - MARGIN * 2;
  const g = d.guia;
  const dest = r.destino;
  const titulo = (t: string, colSpan: number) => [{ content: t, colSpan, styles: { ...lbl, fontSize: 10, halign: 'center' as const } }];
  const fin = encabezado(doc, img);

  autoTable(doc, {
    ...base,
    startY: fin,
    columnStyles: { 0: { cellWidth: contentW * 0.3 }, 1: { cellWidth: contentW * 0.22 }, 2: { cellWidth: contentW * 0.2 }, 3: { cellWidth: contentW * 0.1 }, 4: { cellWidth: contentW * 0.18 } },
    body: [
      [{ content: 'AUTORIZACIÓN SANITARIA', styles: lbl }, { content: 'ÚNICAMENTE PARA CONSUMO NACIONAL', rowSpan: 2, styles: { fontStyle: 'bold' } }, { content: 'FECHA DE EXPEDICIÓN', styles: lbl }, { content: 'HORA', styles: lbl }, { content: 'NÚMERO', styles: lbl }],
      [v(d.planta.invima), fechaCO(r.cerradaAt), horaCO(r.cerradaAt), { content: r.codigo, styles: { fontStyle: 'bold' } }],
    ],
  });

  const destino = dest.tienda ? `${dest.razonSocial} (${[dest.tienda.codigo, dest.tienda.nombre].filter(Boolean).join(' - ')})` : dest.razonSocial;
  const tercio = contentW / 3;
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    styles: { ...base.styles, ...izq, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: tercio }, 1: { cellWidth: tercio * 0.8 }, 2: { cellWidth: tercio * 1.2 } },
    body: [
      titulo('1. ESTABLECIMIENTO DE DESTINO', 3),
      [{ content: `Razón Social:\n${destino}`, colSpan: 2 }, `Teléfono:\n${v(dest.telefono)}`],
      [{ content: `Dirección:\n${v(dest.direccion)}`, colSpan: 2 }, `Municipio y Departamento:\n${[dest.municipio, dest.departamento].filter(Boolean).join(' - ') || 'N/A'}`],
      [`Fecha de Sacrificio: ${r.fechasSacrificio.map(fechaDia).join(', ') || 'N/A'}`, `Fecha de Despacho: ${fechaCO(r.cerradaAt)}`, `Hora de Despacho: ${horaCO(r.cerradaAt)}`],
    ],
  });

  const totUnds = r.items.reduce((s, i) => s + i.unds, 0);
  const totKg = r.items.reduce((s, i) => s + i.kg, 0);
  const conEspecie = r.tipo !== 'posta';
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    headStyles: { fillColor: GRAY, textColor: TEXT, fontStyle: 'bold', lineColor: INK, lineWidth: 0.25 },
    columnStyles: conEspecie
      ? { 0: { cellWidth: 12 }, 2: { cellWidth: 22 }, 3: { cellWidth: 23 }, 4: { cellWidth: 15 }, 5: { cellWidth: 20 }, 6: { cellWidth: 25, fontStyle: 'bold' } }
      : { 0: { cellWidth: 16 }, 2: { cellWidth: 26 }, 3: { cellWidth: 20 }, 4: { cellWidth: 22 }, 5: { cellWidth: 28, fontStyle: 'bold' } },
    head: [[{ content: '2. CONDICIONES DE PRODUCTO', colSpan: conEspecie ? 7 : 6, styles: { fontSize: 10 } }], ['ITEM', 'PRODUCTO', 'LOTE', ...(conEspecie ? ['ESPECIE'] : []), 'Tª. °C', 'CANT.\n(und)', 'CANT.\n(kg)']],
    body: [
      ...r.items.map((i, n) => [String(n + 1), i.producto, i.lote, ...(conEspecie ? [i.especie ?? '—'] : []), '', String(i.unds), kg(i.kg)]),
      [{ content: 'TOTAL', colSpan: conEspecie ? 5 : 4, styles: { fontStyle: 'bold' as const, halign: 'right' as const, fontSize: 13 } }, { content: String(totUnds), styles: { fontStyle: 'bold' as const, fontSize: 13 } }, { content: kg(totKg), styles: { fontStyle: 'bold' as const, fontSize: 13 } }],
      [{ content: 'Dictamen de los Productos:   APROBADOS', colSpan: conEspecie ? 7 : 6, styles: { fontStyle: 'bold' as const, ...izq, fontSize: 10, minCellHeight: 12 } }],
    ],
  });

  const mitad = contentW / 2;
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    styles: { ...base.styles, ...izq, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: mitad }, 1: { cellWidth: mitad } },
    body: [
      titulo('3. INFORMACIÓN GENERAL DEL VEHÍCULO TRANSPORTADOR', 2),
      [`Tipo de Vehículo: ${v(g.tipoVehiculo)}`, `Placa: ${v(g.placa)}`],
      [`Conductor: ${v(g.conductor)}${g.cedula ? `\nC.C. ${g.cedula}` : ''}`, 'Sistema de Conservación:\nTemp:_______   Refrigeración:______   Isotermo:______'],
      [{ content: `Observaciones: ${g.observacion?.trim() ?? ''}`, colSpan: 2, styles: { minCellHeight: 14, valign: 'top' } }],
    ],
  });

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    styles: { ...base.styles, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: mitad }, 1: { cellWidth: mitad } },
    body: [
      titulo('4. RESPONSABLE DE LA PLANTA DE BENEFICIO BOVINO', 2),
      [{ content: `DESPACHADOR:\n${r.despachador.toUpperCase()}`, styles: { valign: 'top', minCellHeight: 26 } }, { content: 'QUIÉN RECIBE:', styles: { valign: 'top', minCellHeight: 26 } }],
    ],
  });

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 1,
    theme: 'plain',
    styles: { ...base.styles, fontSize: 8, fontStyle: 'bold' },
    body: [['Esta guía se expide bajo la responsabilidad de la planta y su alteración, modificación o sustitución, será objeto de acciones penales correspondientes conforme a la ley 906 de 2004.']],
  });
}

function pie(doc: jsPDF, operario: string) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.text('Elaboró: © Grupo Santacruz, 2026', MARGIN, pageH - 8);
    doc.text(`Operario: ${operario.toUpperCase()} | ${new Date().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })}`, pageW - MARGIN, pageH - 8, { align: 'right' });
    if (total > 1) doc.text(`Hoja ${p} de ${total}`, pageW / 2, pageH - 8, { align: 'center' });
  }
}

/** PDF de la guía: una hoja por remisión. Si la guía no lleva ninguna orden, sale solo con el vehículo. */
export async function generarGuiaTransportePdf(d: DocumentoGuia, operario: string) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const img = await loadImage(logoUrl);
  if (!d.remisiones.length) {
    const g = d.guia;
    const ahora = new Date(g.creadaAt).toISOString();
    hoja(doc, img, d, { id: g.id, pickingId: null, codigo: g.codigo, dc: 0, tipo: 'posta', fecha: g.fecha, cerradaAt: ahora, cliente: { razonSocial: '', nit: null }, destino: { puntoEnvio: false, razonSocial: 'N/A', nit: null, telefono: null, direccion: null, municipio: null, departamento: null, tienda: null }, despachador: g.creadaPor, fechasSacrificio: [], items: [] });
  }
  d.remisiones.forEach((r, k) => {
    if (k > 0) doc.addPage();
    hoja(doc, img, d, r);
  });
  pie(doc, operario);
  return { doc, nombre: `guia-transporte-${d.guia.codigo}.pdf` };
}
