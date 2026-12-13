import autoTable from 'jspdf-autotable';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { finalY, GRAY, iniciarPdf } from '@/features/informes/sacrificio-export';
import type { TrazabilidadEtiqueta } from './api';

/* Consultar etiqueta 2.0: "Hoja de vida de la etiqueta" en PDF (A4 vertical) para reclamos de
 * cliente o visitas de INVIMA: identidad, situación, cadena beneficio → desposte →
 * acondicionamiento → despacho con precintos, fechas y operarios, y texto corto para WhatsApp. */

const kg = (n: number | null | undefined, dec = 2) => (n == null ? '—' : `${n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`);
const fh = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '—');
const NOMBRE_PIEZA: Record<string, string> = { canal: 'Canal completa', cizq: 'Media izq.', cder: 'Media der.' };

export async function generarHojaVidaEtiquetaPdf(t: TrazabilidadEtiqueta, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const e = t.etiqueta;
  const lote = t.acondicionamiento ? `OC${t.acondicionamiento.ocNumber} ← OT${t.acondicionamiento.otNumber}` : t.ordenesProduccion.map((o) => `OP${o.opNumber}`).join(', ');

  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[`HOJA DE VIDA DE LA ETIQUETA ${e.codigo ?? '—'}`]] });

  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    styles: { ...base.styles, fontSize: 8, halign: 'left' },
    columnStyles: { 0: { cellWidth: 38, ...lbl }, 2: { cellWidth: 38, ...lbl } },
    body: [
      ['Producto', `${e.productoCodigo} - ${e.productoNombre}`, 'Situación', t.estado.texto],
      ['Pieza', String(e.pieza), 'Tipo', t.tipo === 'desposte' ? 'Desposte' : 'Acondicionamiento'],
      ['Peso neto', kg(e.netoKg), 'Bruto / tara', `${kg(e.brutoKg)} / ${kg(e.taraKg)}`],
      ['Tienda', `${e.tiendaCodigo} - ${e.tiendaNombre}`, 'Empaque', `${e.empaque} · ${e.conservacion} · ${e.temperatura}`],
      ['Lote', lote, 'Canastilla', e.canastilla ? `N.º ${e.canastilla.numero}${e.canastilla.codigo ? ` (${e.canastilla.codigo})` : ''} · ${e.canastilla.piezas} piezas · ${kg(e.canastilla.netoKg)}` : 'Sin canastilla'],
      ['Sacrificio', fmtFecha(e.fechaSacrificio), 'Empaque', fmtFecha(e.fechaEmpaque)],
      ['Vencimiento', e.fechaVencimiento ? fmtFecha(e.fechaVencimiento) : '—', 'Bodega', e.bodega ?? '—'],
      ['Etiquetada', `${fh(e.createdAt)} · ${e.operario}${e.estacion ? ` · ${e.estacion}` : ''}`, 'Ref.', e.ref ?? '—'],
    ],
  });

  if (t.anomalias.length || t.eliminacion) {
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      headStyles: cabecera,
      styles: { ...base.styles, halign: 'left' },
      head: [['AVISOS']],
      body: [...(t.eliminacion ? [[`Eliminada del inventario el ${fh(t.eliminacion.at)} · pidió ${t.eliminacion.solicito}${t.eliminacion.autorizo ? ` · autorizó ${t.eliminacion.autorizo}` : ''} · motivo: ${t.eliminacion.motivo}`]] : []), ...t.anomalias.map((a) => [`${a.grave ? '⚠ ' : '• '}${a.texto}`])],
    });
  }

  // Beneficio: animales de origen con precintos.
  const canales = t.ordenesProduccion.flatMap((op) => op.canales);
  const origenes = new Set(t.origenes.map((o) => o.eventoId));
  const delLote = canales.filter((c) => origenes.has(c.eventoId));
  const animales = (delLote.length ? delLote : canales).slice(0, 40);
  if (animales.length) {
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      headStyles: cabecera,
      head: [[{ content: `BENEFICIO · ${delLote.length ? 'ANIMAL(ES) DE ORIGEN DE LA PIEZA' : `CANALES DEL LOTE (${canales.length})`}`, colSpan: 8 }], ['OB', 'Fecha', 'Turno', 'Precinto', 'Pieza', 'Kg caliente', 'Kg frío', 'Proveedor / procedencia']],
      body: animales.map((c) => [`OB${c.reference}`, fmtFecha(c.obDate), String(c.turno), c.precinto ?? '—', NOMBRE_PIEZA[c.pieza] ?? c.pieza, kg(c.pesoCalienteKg, 1), kg(c.pesoFrioKg, 1), [c.proveedor, c.procedencia].filter(Boolean).join(' · ') || '—']),
    });
  }

  // Órdenes.
  const filasOrdenes: string[][] = t.ordenesProduccion.map((op) => ['Desposte', `OP${op.opNumber}`, fmtFecha(op.processDate), `OD${op.odNumber} (${op.canales.length} piezas)`, op.creadaPor, op.status === 'activo' ? 'Abierta' : 'Cerrada']);
  if (t.acondicionamiento) filasOrdenes.push(['Acondicionamiento', `OC${t.acondicionamiento.ocNumber} · ${t.acondicionamiento.proceso}`, fmtFecha(t.acondicionamiento.processDate), `OT${t.acondicionamiento.otNumber} (${t.acondicionamiento.entradas.length} empaques)`, t.acondicionamiento.creadaPor, t.acondicionamiento.status === 'activo' ? 'Abierta' : 'Cerrada']);
  if (filasOrdenes.length) {
    autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [[{ content: 'ÓRDENES DE PRODUCCIÓN', colSpan: 6 }], ['Servicio', 'Orden', 'Proceso', 'Traslado', 'Registrada por', 'Estado']], body: filasOrdenes });
  }

  // Despacho.
  if (t.despacho) {
    const d = t.despacho;
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      styles: { ...base.styles, fontSize: 8, halign: 'left' },
      columnStyles: { 0: { cellWidth: 38, ...lbl }, 2: { cellWidth: 38, ...lbl } },
      head: [[{ content: 'LOGÍSTICA Y DESPACHO', colSpan: 4, styles: cabecera }]],
      body: [
        ['Despacho', `DC${d.dcNumber}${d.remisionCodigo ? ` · remisión ${d.remisionCodigo}` : ''}`, 'Estado', d.cerrada ? `Cerrado ${fh(d.cerradaAt)}` : 'Abierto'],
        ['Cliente', `${d.cliente.razonSocial}${d.cliente.nit ? ` · ${d.cliente.nit}` : ''}`, 'Destino', [d.destino.razonSocial, d.destino.direccion, d.destino.municipio].filter(Boolean).join(' · ')],
        ['Registrado', `${fh(d.at)} · ${d.operario}${d.comoCanastilla ? ' (canastilla)' : ''}`, 'Pesos', `${kg(d.netoKg)} neto · ${kg(d.brutoKg)} bruto`],
        ['Pre-orden', d.preorden ? `${d.preorden.ocNumero ?? '—'}${d.preorden.tienda ? ` · ${d.preorden.tienda}` : ''} · alistó ${d.preorden.alistadoPor}` : '—', 'Guía', d.guia ? `${d.guia.codigo} · ${d.guia.placa ?? ''} · ${d.guia.conductor ?? ''}` : '—'],
      ],
    });
  }

  // Historial.
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    styles: { ...base.styles, halign: 'left' },
    head: [[{ content: 'HISTORIAL', colSpan: 3 }], ['Fecha', 'Acción', 'Quién']],
    body: t.historial.map((h) => [fh(h.at), h.accion, h.operario ?? '—']),
  });

  pie(operario);
  return { doc, nombre: `Hoja-de-vida-etiqueta-${e.codigo ?? e.id.slice(0, 8)}.pdf` };
}

/** Texto corto para WhatsApp (reclamo / consulta rápida). */
export function textoWhatsAppEtiqueta(t: TrazabilidadEtiqueta, url: string) {
  const e = t.etiqueta;
  const origen = t.ordenesProduccion.flatMap((op) => op.canales).filter((c) => t.origenes.some((o) => o.eventoId === c.eventoId));
  return [
    `*Etiqueta ${e.codigo ?? '—'}* · ${e.productoCodigo} ${e.productoNombre}`,
    `${kg(e.netoKg)} · pieza ${e.pieza} · tienda ${e.tiendaCodigo} ${e.tiendaNombre}`,
    `Lote: ${t.acondicionamiento ? `OC${t.acondicionamiento.ocNumber} ← OT${t.acondicionamiento.otNumber}` : t.ordenesProduccion.map((o) => `OP${o.opNumber}`).join(', ')} · sacrificio ${fmtFecha(e.fechaSacrificio)} · empaque ${fmtFecha(e.fechaEmpaque)}${e.fechaVencimiento ? ` · vence ${fmtFecha(e.fechaVencimiento)}` : ''}`,
    origen.length ? `Origen: ${origen.map((c) => `OB${c.reference} turno ${c.turno}${c.precinto ? ` (${c.precinto})` : ''}`).join(', ')}` : null,
    `Situación: ${t.estado.texto}${t.despacho ? ` · ${t.despacho.cliente.razonSocial}${t.despacho.guia ? ` · guía ${t.despacho.guia.codigo}` : ''}` : ''}`,
    url,
  ]
    .filter(Boolean)
    .join('\n');
}
