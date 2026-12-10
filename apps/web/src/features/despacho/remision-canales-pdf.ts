import autoTable from 'jspdf-autotable';
import { finalY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import type { RemisionGuia } from './ordenes-api';

export async function generarRemisionCanalesPdf(r: RemisionGuia, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const fecha = new Date(r.cerradaAt).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' });
  const destino = r.destino.tienda ? `${r.destino.razonSocial} · ${[r.destino.tienda.codigo, r.destino.tienda.nombre].filter(Boolean).join(' - ')}` : r.destino.razonSocial;
  autoTable(doc, {
    ...base,
    startY: inicioY,
    styles: { ...base.styles, fontSize: 11, fontStyle: 'bold' },
    body: [[`REMISIÓN DE DESPACHO ${r.codigo}`]],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: 'TIPO', styles: lbl }, { content: 'FECHA Y HORA', styles: lbl }, { content: 'CLIENTE', styles: lbl }],
      [r.tipo === 'frio' ? 'DESPACHO FRÍO' : 'DESPACHO CALIENTE', fecha, r.cliente.nit ? `${r.cliente.nit} - ${r.cliente.razonSocial}` : r.cliente.razonSocial],
      [{ content: 'DESTINO', styles: lbl }, { content: destino, colSpan: 2 }],
      [{ content: 'NIT DESTINO', styles: lbl }, { content: r.destino.nit ?? '—', colSpan: 2 }],
      [{ content: 'DIRECCIÓN', styles: lbl }, { content: r.destino.direccion ?? '—', colSpan: 2 }],
      [{ content: 'MUNICIPIO / DEPTO.', styles: lbl }, [r.destino.municipio, r.destino.departamento].filter(Boolean).join(' - ') || '—', r.destino.telefono ?? '—'],
      [{ content: 'FECHA SACRIFICIO', styles: lbl }, { content: r.fechasSacrificio.map((f) => f.split('-').reverse().join('/')).join(', ') || '—', colSpan: 2 }],
    ],
  });
  const unds = r.items.reduce((s, i) => s + i.unds, 0);
  const kg = r.items.reduce((s, i) => s + i.kg, 0);
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    headStyles: cabecera,
    styles: { ...base.styles, fontSize: 9, cellPadding: 1.2 },
    head: [['No.', 'PRODUCTO', 'LOTE', 'ESPECIE', 'UND.', 'KG']],
    body: [
      ...r.items.map((i, n) => [String(n + 1), i.producto, i.lote, i.especie ?? '—', String(i.unds), num(i.kg, 2)]),
      [{ content: 'TOTAL', colSpan: 4, styles: lbl }, { content: String(unds), styles: lbl }, { content: num(kg, 2), styles: lbl }],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 4,
    body: [[{ content: `DESPACHA: ${r.despachador.toUpperCase()}`, styles: { ...lbl, minCellHeight: 20 } }, { content: 'RECIBE: NOMBRE, FIRMA Y CÉDULA', styles: { ...lbl, minCellHeight: 20 } }]],
  });
  pie(operario);
  return { doc, nombre: `remision-${r.codigo}.pdf` };
}
