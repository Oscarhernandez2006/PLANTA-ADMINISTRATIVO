import autoTable from 'jspdf-autotable';
import type { TrazabilidadAnimal } from './api';
import { finalY, GRAY, iniciarPdf, num } from './sacrificio-export';

/* Ficha de trazabilidad del animal en PDF (A4 vertical, diseño de los informes de la planta):
 * identidad, pesos comparados con la orden, piezas con su precinto y la línea de tiempo completa. */

const fechaHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '—');
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const min = (m: number | null) => (m == null ? '—' : `${m} min`);
// Helvetica (fuente estándar de jsPDF) no trae la flecha; en el PDF va como "->".
const txt = (s: string) => s.replace(/→/g, '->').replace(/−/g, '-');

export async function generarFichaAnimalPdf(t: TrazabilidadAnimal, operario: string) {
  const { doc, logoW, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const { identidad: i, resumen: r } = t;

  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[`FICHA DE TRAZABILIDAD DEL ANIMAL ${t.codigo}`]] });

  const canal = i.canalTipo ? (i.canalTipo === 'canal_completa' ? 'Canal completa' : `Media canal · ${i.conCola ? 'con cola' : 'sin cola'}`) : '—';
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: logoW, ...lbl }, 2: { cellWidth: logoW, ...lbl } },
    body: [
      ['ORDEN', `OB${t.orden.reference} · ${fmtFecha(t.orden.date)}`, 'CLIENTE', t.orden.clienteNit ? `${t.orden.clienteNit} - ${t.orden.cliente}` : t.orden.cliente],
      ['ANIMAL', `${t.sequence} de ${t.orden.animalCount} · turno ${i.turno ?? '—'} · gancho ${i.gancho ?? '—'}`, 'TIPO', `${i.tipo ?? '—'} · ${canal}`],
      ['GUÍA', i.guia ?? '—', 'CORRAL', i.corral ?? '—'],
      ['PROCEDENCIA', i.procedencia ?? '—', 'PROVEEDOR', i.proveedor ?? '—'],
      [{ content: 'SITUACIÓN', styles: lbl }, { content: i.situacion, colSpan: 3, styles: { fontStyle: 'bold' as const, halign: 'left' as const } }],
    ],
  });

  // Pesos y rendimiento del animal frente al promedio de su orden.
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    head: [['', 'PEP(kg)', 'PEC(kg)', 'PEF(kg)', 'PIEL(kg)', 'RND(%)', 'MERMA FRÍO(kg)']],
    body: [
      [{ content: 'ANIMAL', styles: lbl }, num(r.pepKg), { content: num(r.pecKg), styles: { fontStyle: 'bold' as const } }, num(r.pecfKg), num(r.pielKg), num(r.rendimiento), num(r.mermaFrioKg)],
      [{ content: `PROMEDIO OB${t.orden.reference} (${r.orden.animalesPesados} pesados)`, styles: lbl }, num(r.orden.pepProm), num(r.orden.pecProm), '—', num(r.orden.pielProm), num(r.orden.rendimiento), '—'],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      ['TIEMPOS', 'Báscula a box', 'Box a piel', 'Box a canal pesada'].map((h, k) => ({ content: h, styles: k === 0 ? lbl : { fontStyle: 'bold' as const, fillColor: GRAY } })),
      [{ content: '', styles: lbl }, min(r.tiempos.basculaABoxMin), min(r.tiempos.boxAPielMin), min(r.tiempos.boxACanalMin)],
    ],
  });

  if (t.piezas.length) {
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      headStyles: cabecera,
      head: [['PRECINTO', 'PIEZA', 'PEC(kg)', 'PESADA', 'OPERARIO', 'CAVA', 'DESTINO', 'SALIDA']],
      columnStyles: { 2: { halign: 'right' } },
      body: t.piezas.map((p) => [p.precinto, p.nombre, num(p.pesoKg), fechaHora(p.pesadaAt), p.operario ?? '—', p.cava ?? '—', p.destino ?? '—', p.salida ? `${p.salida.numero} · ${p.salida.cliente}${p.salida.kg != null ? ` · ${num(p.salida.kg)} kg` : ''}` : 'Sin despachar']),
    });
  }

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    head: [['ETAPA', 'FECHA Y HORA', 'OPERARIO', 'DETALLE']],
    columnStyles: { 0: { cellWidth: 38, fontStyle: 'bold', halign: 'left' }, 1: { cellWidth: 28 }, 2: { cellWidth: 34 }, 3: { halign: 'left' } },
    body: t.pasos.map((p) => [
      txt(p.etapa),
      p.estado === 'hecho' ? fechaHora(p.at) : p.estado === 'pendiente' ? 'Pendiente' : 'Sin registro',
      p.operario ?? '—',
      txt(p.datos.map((d) => `${d.etiqueta}: ${d.valor}`).join('\n')) || (p.estado === 'hecho' ? '' : '—'),
    ]),
  });

  pie(operario);
  return { doc, nombre: `trazabilidad-animal-${t.codigo}.pdf` };
}
