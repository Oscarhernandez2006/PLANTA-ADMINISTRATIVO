import autoTable from 'jspdf-autotable';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { finalY, GRAY, iniciarPdf } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { DetalleDCPosta, FilaDCPosta, FiltroDC } from './api';
import { duracionMin, ESTADO_REAL_DC } from './informe-canal-fria-export';

/* Informe despacho productos 2.0: listado de órdenes (PDF y Excel) con estado real, vencimiento al
 * despachar, arrumes y tiempos; y textos cortos para WhatsApp (listado y detalle). */

const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg = (n: number | null | undefined, dec = 1) => (n == null ? '—' : `${(dec === 2 ? n2 : n1).format(n)} kg`);
const dif = (n: number | null | undefined) => (n == null ? '—' : `${n > 0 ? '+' : ''}${n2.format(n)} kg`);
const rangoTxt = (f: FiltroDC) => (f.desde === f.hasta ? fmtFecha(f.desde) : `${fmtFecha(f.desde)} al ${fmtFecha(f.hasta)}`);
const titulo = (f: FiltroDC) => `ÓRDENES DE DESPACHO · PRODUCTOS · ${rangoTxt(f).toUpperCase()}${f.cliente ? ` · ${f.cliente.toUpperCase()}` : ''}`;
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '');

/** Texto corto de vencimiento de una orden. */
export const vencimientoTxt = (v: FilaDCPosta['vencimiento']) => {
  const p: string[] = [];
  if (v.vencidos) p.push(`${v.vencidos} vencidos`);
  if (v.justos) p.push(`${v.justos} justos`);
  if (v.sinFecha) p.push(`${v.sinFecha} sin fecha`);
  return p.length ? p.join(' · ') : v.vidaMin == null ? '—' : `mín. ${v.vidaMin} d`;
};

export async function generarListadoProductosPdf(filas: FilaDCPosta[], f: FiltroDC, operario: string) {
  const { doc, inicioY, base, cabecera, pie } = await iniciarPdf('landscape');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(f)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    headStyles: cabecera,
    head: [['Órdenes', 'DC · OT', 'Empaques', 'Unds.', 'Kg', 'Abiertas', 'Sin guía', 'Con aviso', 'Vencidos · justos', 'Arrumes descuadrados']],
    body: [[String(filas.length), `${filas.filter((x) => x.tipo === 'DC').length} · ${filas.filter((x) => x.tipo === 'OT').length}`, String(filas.reduce((s, x) => s + x.empaques, 0)), String(filas.reduce((s, x) => s + x.unds, 0)), kg(filas.reduce((s, x) => s + x.kg, 0)), String(filas.filter((x) => x.estadoReal === 'en_pistoleo' || x.estadoReal === 'abierta_vacia').length), String(filas.filter((x) => x.estadoReal === 'cerrada_sin_guia').length), String(filas.filter((x) => x.avisos.length).length), `${filas.reduce((s, x) => s + x.vencimiento.vencidos, 0)} · ${filas.reduce((s, x) => s + x.vencimiento.justos, 0)}`, `${filas.reduce((s, x) => s + x.arrumesFuera, 0)} de ${filas.reduce((s, x) => s + x.arrumes, 0)}`]],
  });
  const head = ['Orden', 'Fecha', 'Cliente', 'Destino', 'Origen', 'Empaques', 'Unds.', 'Kg', 'Vencimiento', 'Arrumes', 'Tiempo', 'Guía', 'Estado', 'Avisos'];
  const body = filas.map((x) => [x.orden, fmtFecha(x.fecha), x.cliente, x.destino ?? 'Al cliente', x.origenes.join(', '), String(x.empaques), String(x.unds), kg(x.kg), vencimientoTxt(x.vencimiento), x.arrumes ? `${x.arrumes}${x.arrumesFuera ? ` (${x.arrumesFuera} desc. ${dif(x.arrumesDifKg)})` : ''}` : '—', duracionMin(x.tiempos.minutos), x.guia ?? '—', ESTADO_REAL_DC[x.estadoReal].texto, x.avisos.map((a) => a.texto).join(' ')]);
  autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [head], body, columnStyles: { 2: { halign: 'left' }, 3: { halign: 'left' }, 13: { halign: 'left', cellWidth: 60 } } });
  pie(operario);
  return { doc, nombre: `Ordenes-Productos-${f.desde}-${f.hasta}.pdf` };
}

export function hojaListadoProductos(filas: FilaDCPosta[], f: FiltroDC, operario: string): HojaSacrificio {
  const cols = ['Orden', 'Tipo', 'Fecha', 'Cliente', 'NIT', 'Destino', 'Tiendas', 'Origen', 'Empaques', 'Unds.', 'Kg', 'Productos', 'Vencidos', 'Justos', 'Vida mín. (d)', 'Días desde empaque', 'Arrumes', 'Descuadrados', 'Dif. arrumes kg', 'Primera', 'Última', 'Minutos', 'Empaques/h', 'Espera (min)', 'Operarios', 'Guía', 'Estado', 'Avisos'];
  const columnas = cols.length;
  const h = constructorHoja(columnas);
  h.fila({ valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: columnas, bold: true });
  h.fila(h.lbl(titulo(f), { span: columnas, size: 13 }));
  h.vacia();
  h.fila(...cols.map((v) => h.lbl(v)));
  for (const x of filas) {
    h.fila(
      { valor: x.orden },
      { valor: x.tipo === 'OT' ? 'A proceso' : 'Despacho' },
      { valor: fmtFecha(x.fecha) },
      { valor: x.cliente, align: 'left' },
      { valor: x.clienteNit ?? '' },
      { valor: x.destino ?? 'Al cliente', align: 'left' },
      { valor: x.tiendas.join(', '), align: 'left' },
      { valor: x.origenes.join(', '), align: 'left' },
      { valor: x.empaques },
      { valor: x.unds },
      { valor: x.kg, fmt: '#,##0.00' },
      { valor: x.productos },
      { valor: x.vencimiento.vencidos },
      { valor: x.vencimiento.justos },
      { valor: x.vencimiento.vidaMin ?? '' },
      { valor: x.vencimiento.diasDesdeEmpaqueProm ?? '', fmt: '0.0' },
      { valor: x.arrumes },
      { valor: x.arrumesFuera },
      { valor: x.arrumesDifKg, fmt: '0.00' },
      { valor: hora(x.tiempos.primera) },
      { valor: hora(x.tiempos.ultima) },
      { valor: x.tiempos.minutos ?? '' },
      { valor: x.tiempos.empaquesHora ?? '', fmt: '0.0' },
      { valor: x.tiempos.esperaMin ?? '' },
      { valor: x.operarios },
      { valor: x.guia ?? '' },
      { valor: ESTADO_REAL_DC[x.estadoReal].texto },
      { valor: x.avisos.map((a) => a.texto).join(' '), align: 'left' },
    );
  }
  h.vacia();
  h.fila(h.lbl(`${filas.length} órdenes · ${filas.reduce((s, x) => s + x.empaques, 0)} empaques · ${filas.reduce((s, x) => s + x.unds, 0)} unds · ${kg(filas.reduce((s, x) => s + x.kg, 0), 2)} · ${filas.reduce((s, x) => s + x.vencimiento.vencidos, 0)} vencidos · ${filas.reduce((s, x) => s + x.arrumesFuera, 0)} arrumes descuadrados`, { span: columnas, align: 'left' }));
  h.pie(operario);
  return { nombre: `Ordenes-Productos-${f.desde}-${f.hasta}.xlsx`, pestana: 'Órdenes', anchos: cols.map((c) => (c === 'Cliente' || c === 'Destino' || c === 'Tiendas' ? 28 : c === 'Avisos' ? 60 : c === 'Origen' ? 16 : 11)), filas: h.filas, horizontal: true };
}
export const generarListadoProductosExcel = (filas: FilaDCPosta[], f: FiltroDC, operario: string) => escribirXlsx(hojaListadoProductos(filas, f, operario));

/** Resumen corto del listado para WhatsApp. */
export function textoWhatsAppProductos(filas: FilaDCPosta[], f: FiltroDC) {
  const l = [`*Despacho de productos · ${rangoTxt(f)}*${f.cliente ? ` · ${f.cliente}` : ''}`];
  l.push(`${filas.length} órdenes (${filas.filter((x) => x.tipo === 'DC').length} DC, ${filas.filter((x) => x.tipo === 'OT').length} OT a proceso) · ${filas.reduce((s, x) => s + x.empaques, 0)} empaques · ${filas.reduce((s, x) => s + x.unds, 0)} unds · ${kg(filas.reduce((s, x) => s + x.kg, 0))}`);
  const vencidos = filas.reduce((s, x) => s + x.vencimiento.vencidos, 0);
  const desc = filas.filter((x) => x.arrumesFuera);
  const sinGuia = filas.filter((x) => x.estadoReal === 'cerrada_sin_guia').length;
  if (vencidos || desc.length || sinGuia) l.push(`${vencidos ? `🔴 ${vencidos} empaques vencidos al despachar · ` : ''}${desc.length ? `⚠ ${desc.length} órdenes con arrumes descuadrados · ` : ''}${sinGuia ? `${sinGuia} cerradas sin guía` : ''}`.replace(/ · $/, ''));
  const conAviso = filas.filter((x) => x.avisos.some((a) => a.grave) || x.arrumesFuera);
  if (conAviso.length) {
    l.push('', '*Para revisar:*');
    for (const x of conAviso.slice(0, 10)) l.push(`• ${x.orden} ${x.cliente} · ${x.empaques} emp · ${kg(x.kg)}: ${x.avisos.map((a) => a.texto).join(' ')}`);
    if (conAviso.length > 10) l.push(`… y ${conAviso.length - 10} órdenes más`);
  }
  return l.join('\n');
}

/** Resumen corto de una orden para WhatsApp. */
export function textoWhatsAppDetallePosta(d: DetalleDCPosta, enlace: string) {
  const t = d.totales;
  const l = [`*${d.orden} · ${d.cliente.nombre}* · ${fmtFecha(d.fecha)} · ${ESTADO_REAL_DC[d.estadoReal].texto}`];
  l.push(`${t.empaques} empaques · ${t.unds} unds · ${kg(t.kg, 2)} · ${t.productos} productos${d.porOrigen.length ? ` · de ${d.porOrigen.map((o) => o.etiqueta).join(', ')}` : ''}`);
  l.push(`Destino: ${d.destino.nombre}${d.destino.ciudad ? ` · ${d.destino.ciudad}` : ''}${d.guia ? ` · guía ${d.guia.codigo}${d.guia.placa ? ` ${d.guia.placa}` : ''}` : d.tipo === 'DC' && d.cerrada ? ' · sin guía' : ''}`);
  if (d.arrumes.length) l.push(`Arrumes: ${d.arrumes.length} · ${d.arrumes.map((a) => `N.º ${a.numero ?? '?'} ${a.brutoKg != null ? `${dif(a.difKg)}${a.fuera ? ' ⚠' : ''}` : 'sin pesar'}`).join(', ')}`);
  if (d.tiempos.minutos != null) l.push(`Pistoleo: ${hora(d.tiempos.primera)}–${hora(d.tiempos.ultima)} · ${duracionMin(d.tiempos.minutos)}${d.tiempos.empaquesHora ? ` (${n1.format(d.tiempos.empaquesHora)} emp/h)` : ''} · ${d.personal.map((p) => p.nombre).join(', ')}`);
  if (d.avisos.length) l.push('', ...d.avisos.map((a) => `${a.grave ? '🔴' : '⚠'} ${a.texto}`));
  l.push('', enlace);
  return l.join('\n');
}
