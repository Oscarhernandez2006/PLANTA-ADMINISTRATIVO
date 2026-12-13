import autoTable from 'jspdf-autotable';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { finalY, GRAY, iniciarPdf } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { EtiquetasPorVencer, FilaPorVencer } from './api';

/* Etiquetas por vencer 2.0: Excel, PDF y texto para WhatsApp del inventario vencido / por vencer,
 * por producto y canastilla, con bodega. */

const kg = (n: number, dec = 1) => `${n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`;
export const NOMBRE_TRAMO: Record<FilaPorVencer['tramo'], string> = { sin_fecha: 'Sin fecha', vencida: 'Vencida', hoy: 'Vence hoy', d1_3: '1–3 días', d4_7: '4–7 días', d8_15: '8–15 días', mas: '> 15 días' };
const diasTxt = (d: number | null) => (d == null ? '—' : d < 0 ? `vencida hace ${-d}` : d === 0 ? 'hoy' : `${d}`);

/** Grupos producto → canastilla (el inventario se mueve por canastilla). */
export function agrupar(filas: FilaPorVencer[]) {
  const porProducto = new Map<string, { codigo: string; nombre: string; etiquetas: number; kg: number; venceMin: string | null; canastillas: Map<string, { numero: number | null; bodega: string | null; etiquetas: number; kg: number; venceMin: string | null; pendiente: boolean; piezas: FilaPorVencer[] }> }>();
  for (const f of filas) {
    const p = porProducto.get(f.productoCodigo) ?? { codigo: f.productoCodigo, nombre: f.productoNombre, etiquetas: 0, kg: 0, venceMin: null, canastillas: new Map() };
    p.etiquetas++;
    p.kg += f.netoKg;
    if (f.fechaVencimiento && (!p.venceMin || f.fechaVencimiento < p.venceMin)) p.venceMin = f.fechaVencimiento;
    const kc = f.canastillaId ?? `suelta-${f.id}`;
    const c = p.canastillas.get(kc) ?? { numero: f.canastilla, bodega: f.bodega, etiquetas: 0, kg: 0, venceMin: null, pendiente: f.pendiente, piezas: [] };
    c.etiquetas++;
    c.kg += f.netoKg;
    if (f.fechaVencimiento && (!c.venceMin || f.fechaVencimiento < c.venceMin)) c.venceMin = f.fechaVencimiento;
    c.piezas.push(f);
    p.canastillas.set(kc, c);
    porProducto.set(f.productoCodigo, p);
  }
  return [...porProducto.values()]
    .map((p) => ({ ...p, kg: Math.round(p.kg * 100) / 100, canastillas: [...p.canastillas.values()].map((c) => ({ ...c, kg: Math.round(c.kg * 100) / 100 })).sort((a, b) => (a.venceMin ?? '').localeCompare(b.venceMin ?? '') || (a.numero ?? 0) - (b.numero ?? 0)) }))
    .sort((a, b) => (a.venceMin ?? '').localeCompare(b.venceMin ?? '') || a.nombre.localeCompare(b.nombre));
}

const titulo = (d: EtiquetasPorVencer) => `ETIQUETAS POR VENCER · ${d.cliente ?? 'TODOS LOS CLIENTES'} · HOY ${fmtFecha(d.hoy)} · HASTA ${d.dias} DÍAS`;

export async function generarPorVencerPdf(d: EtiquetasPorVencer, filas: FilaPorVencer[], operario: string) {
  const { doc, inicioY, base, cabecera, pie } = await iniciarPdf('landscape');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(d)]] });
  const t = d.tramos;
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    headStyles: cabecera,
    head: [['Vencidas', 'Vence hoy', '1–3 días', '4–7 días', '8–15 días', 'Total', 'Canastillas', 'Sin fecha', 'Fecha ≠ regla']],
    body: [[`${t.vencida.etiquetas} · ${kg(t.vencida.kg)}`, `${t.hoy.etiquetas} · ${kg(t.hoy.kg)}`, `${t.d1_3.etiquetas} · ${kg(t.d1_3.kg)}`, `${t.d4_7.etiquetas} · ${kg(t.d4_7.kg)}`, `${t.d8_15.etiquetas} · ${kg(t.d8_15.kg)}`, `${filas.length} · ${kg(filas.reduce((s, f) => s + f.netoKg, 0))}`, String(new Set(filas.map((f) => f.canastillaId).filter(Boolean)).size), String(d.totales.sinFecha), String(d.totales.reglaDistinta)]],
  });
  const grupos = agrupar(filas);
  const body: (string | { content: string; colSpan?: number; styles?: Record<string, unknown> })[][] = [];
  for (const g of grupos) {
    body.push([{ content: `${g.codigo} - ${g.nombre} · ${g.etiquetas} piezas · ${kg(g.kg)} · vence desde ${g.venceMin ? fmtFecha(g.venceMin) : '—'}`, colSpan: 9, styles: { fontStyle: 'bold', fillColor: [243, 244, 246], halign: 'left' } }]);
    for (const c of g.canastillas) {
      const primera = c.piezas[0];
      body.push([c.numero != null ? `N.º ${c.numero}${c.pendiente ? ' (abierta)' : ''}` : 'Suelta', c.bodega ?? '—', primera.lote, primera.cliente, String(c.etiquetas), kg(c.kg), c.venceMin ? fmtFecha(c.venceMin) : '—', diasTxt(primera.dias), primera.retoma ? 'Retoma' : NOMBRE_TRAMO[primera.tramo]]);
    }
  }
  autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [['Canastilla', 'Bodega', 'Lote', 'Cliente', 'Piezas', 'Kg', 'Vence', 'Días', 'Tramo']], body, columnStyles: { 1: { halign: 'left' }, 3: { halign: 'left' } } });
  pie(operario);
  return { doc, nombre: `Etiquetas-por-vencer-${d.hoy}.pdf` };
}

export function hojaPorVencer(d: EtiquetasPorVencer, filas: FilaPorVencer[], operario: string): HojaSacrificio {
  const columnas = 15;
  const h = constructorHoja(columnas);
  h.fila({ valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: columnas, bold: true });
  h.fila(h.lbl(titulo(d), { span: columnas, size: 13 }));
  h.vacia();
  h.fila(...['Código', 'Tipo', 'Lote', 'Cliente', 'Producto', 'Tienda', 'Bodega', 'Canastilla', 'Pieza', 'Neto kg', 'Conservación', 'F. empaque', 'F. vencimiento', 'Días', 'Estado'].map((v) => h.lbl(v)));
  for (const f of filas) {
    h.fila(
      { valor: f.codigo ?? '' },
      { valor: f.tipo === 'desposte' ? 'Desposte' : 'Acond.' },
      { valor: f.lote },
      { valor: f.cliente, align: 'left' },
      { valor: `${f.productoCodigo} - ${f.productoNombre}`, align: 'left' },
      { valor: f.tienda, align: 'left' },
      { valor: f.bodega ?? '' , align: 'left' },
      { valor: f.canastilla != null ? `${f.canastilla}${f.pendiente ? ' (abierta)' : ''}` : 'suelta' },
      { valor: f.pieza },
      { valor: f.netoKg, fmt: '#,##0.00' },
      { valor: f.conservacion },
      { valor: fmtFecha(f.fechaEmpaque) },
      { valor: f.fechaVencimiento ? fmtFecha(f.fechaVencimiento) : '' },
      { valor: f.dias ?? '' },
      { valor: f.retoma ? `${NOMBRE_TRAMO[f.tramo]} · retoma` : NOMBRE_TRAMO[f.tramo] },
    );
  }
  h.vacia();
  h.fila(h.lbl(`${filas.length} piezas · ${kg(filas.reduce((s, f) => s + f.netoKg, 0), 2)} · ${d.totales.vencidas} vencidas`, { span: columnas, align: 'left' }));
  h.pie(operario);
  return { nombre: `Etiquetas-por-vencer-${d.hoy}.xlsx`, pestana: 'Por vencer', anchos: [12, 9, 7, 24, 30, 22, 22, 11, 7, 9, 12, 11, 12, 6, 14], filas: h.filas, horizontal: true };
}
export const generarPorVencerExcel = (d: EtiquetasPorVencer, filas: FilaPorVencer[], operario: string) => escribirXlsx(hojaPorVencer(d, filas, operario));

/** Resumen corto para WhatsApp: vencidas y ≤ 3 días por producto, con bodega. */
export function textoWhatsAppPorVencer(d: EtiquetasPorVencer, filas: FilaPorVencer[]) {
  const urgentes = filas.filter((f) => f.dias != null && f.dias <= 3);
  const grupos = agrupar(urgentes);
  const lineas = [`*Etiquetas por vencer · ${fmtFecha(d.hoy)}*${d.cliente ? ` · ${d.cliente}` : ''}`, `Vencidas: ${d.tramos.vencida.etiquetas} (${kg(d.tramos.vencida.kg)}) · Hoy: ${d.tramos.hoy.etiquetas} · 1–3 días: ${d.tramos.d1_3.etiquetas} (${kg(d.tramos.d1_3.kg)}) · 4–7: ${d.tramos.d4_7.etiquetas} · 8–15: ${d.tramos.d8_15.etiquetas}`];
  if (grupos.length) {
    lineas.push('', '*Urgente (vencidas y ≤ 3 días):*');
    for (const g of grupos.slice(0, 12)) lineas.push(`• ${g.codigo} ${g.nombre}: ${g.etiquetas} pzas · ${kg(g.kg)} · vence ${g.venceMin ? fmtFecha(g.venceMin) : '—'} · canast. ${g.canastillas.map((c) => c.numero ?? 's/n').join(', ')}${g.canastillas[0]?.bodega ? ` · ${g.canastillas[0].bodega}` : ''}`);
    if (grupos.length > 12) lineas.push(`… y ${grupos.length - 12} productos más`);
  }
  if (d.totales.sinFecha) lineas.push('', `⚠ ${d.totales.sinFecha} piezas en inventario sin fecha de vencimiento.`);
  if (d.fefo.roto.length) lineas.push(`⚠ FEFO roto en ${d.fefo.roto.length} producto(s): ${d.fefo.roto.slice(0, 3).map((r) => r.productoNombre).join(', ')}.`);
  return lineas.join('\n');
}
