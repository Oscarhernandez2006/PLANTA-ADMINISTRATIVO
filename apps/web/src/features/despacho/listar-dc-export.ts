import autoTable from 'jspdf-autotable';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { finalY, GRAY, iniciarPdf } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { duracionMin } from './informe-canal-fria-export';
import { TIPO_DESPACHO, type DetalleOrdenDC, type EstadoRealDC, type FilaOrdenDC, type FiltroOrdenes, type ListaOrdenesDC } from './ordenes-api';

/* Listar órdenes de despacho 2.0: listado en PDF y Excel con estado real, tiempos y guía; textos
 * cortos para WhatsApp ("despacho del día" y una orden). */

const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const kg = (n: number | null | undefined) => (n == null ? '—' : `${n1.format(n)} kg`);
const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '');
const fechaHoraLocal = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso)) : '');
const rangoTxt = (f: { desde: string; hasta: string }) => (f.desde === f.hasta ? fmtFecha(f.desde) : `${fmtFecha(f.desde)} al ${fmtFecha(f.hasta)}`);
const titulo = (f: FiltroOrdenes) => `ÓRDENES DE DESPACHO · ${rangoTxt(f).toUpperCase()}${f.tipo ? ` · ${TIPO_DESPACHO[f.tipo].label.toUpperCase()}` : ''}${f.cliente ? ` · ${f.cliente.toUpperCase()}` : ''}`;

export const ESTADO_REAL_ORDEN: Record<EstadoRealDC, { texto: string; clase: string; punto: string }> = {
  abierta_vacia: { texto: 'Abierta sin registros', clase: 'bg-muted text-muted-foreground', punto: 'bg-slate-400' },
  en_alistamiento: { texto: 'En alistamiento', clase: 'bg-sky-100 text-sky-800', punto: 'bg-sky-500' },
  alistada_sin_guia: { texto: 'Alistada sin guía', clase: 'bg-amber-100 text-amber-900', punto: 'bg-amber-500' },
  alistada: { texto: 'Alistada', clase: 'bg-emerald-100 text-emerald-800', punto: 'bg-emerald-500' },
  inactiva: { texto: 'Inactiva', clase: 'bg-muted text-muted-foreground', punto: 'bg-slate-400' },
};

export async function generarListadoOrdenesPdf(d: ListaOrdenesDC, filas: FilaOrdenDC[], f: FiltroOrdenes, operario: string) {
  const { doc, inicioY, base, cabecera, pie } = await iniciarPdf('landscape');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(f)]] });
  const pt = d.resumen.porTipo;
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    headStyles: cabecera,
    head: [['Órdenes', 'Caliente', 'Frío', 'Posta', 'Empaques', 'Kg', 'Abiertas', 'Sin guía', 'Con aviso', 'Anuladas', 'Alistamiento prom.']],
    body: [[String(filas.length), `${pt.caliente.ordenes} · ${kg(pt.caliente.kg)}`, `${pt.frio.ordenes} · ${kg(pt.frio.kg)}`, `${pt.posta.ordenes} · ${kg(pt.posta.kg)}`, String(filas.reduce((s, x) => s + x.empaques, 0)), kg(filas.reduce((s, x) => s + x.kg, 0)), String(filas.filter((x) => x.estadoReal === 'abierta_vacia' || x.estadoReal === 'en_alistamiento').length), String(filas.filter((x) => x.estadoReal === 'alistada_sin_guia').length), String(filas.filter((x) => x.avisos.length).length), String(d.resumen.anuladas), duracionMin(d.tiempos.alistamientoProm)]],
  });
  const head = ['DC', 'Tipo', 'Fecha', 'Cliente', 'Destino', 'Empaques', 'Kg', 'Creada', 'Primera', 'Última', 'Cerrada', 'Alistamiento', 'Guía', 'Placa', 'Estado', 'Avisos'];
  const body = filas.map((x) => [`DC${x.dc}`, TIPO_DESPACHO[x.tipo].corto, fmtFecha(x.fecha), x.cliente, x.destino ?? 'Al cliente', String(x.empaques), kg(x.kg), hora(x.creadaAt), hora(x.tiempos.primera), hora(x.tiempos.ultima), hora(x.cerradaAt), duracionMin(x.tiempos.minutosAlistamiento), x.guia ?? '—', x.guiaPlaca ?? '—', ESTADO_REAL_ORDEN[x.estadoReal].texto, x.avisos.map((a) => a.texto).join(' ')]);
  autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [head], body, columnStyles: { 3: { halign: 'left' }, 4: { halign: 'left' }, 15: { halign: 'left', cellWidth: 55 } } });
  if (d.anuladas.length) {
    autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [['DC anulada', 'Tipo', 'Fecha', 'Cliente', 'Creada', 'Anulada', 'Registros']], body: d.anuladas.map((a) => [`DC${a.dc}`, TIPO_DESPACHO[a.tipo].corto, fmtFecha(a.fecha), a.cliente, fechaHoraLocal(a.creadaAt), fechaHoraLocal(a.anuladaAt), String(a.registros)]), columnStyles: { 3: { halign: 'left' } } });
  }
  pie(operario);
  return { doc, nombre: `Ordenes-despacho-${f.desde}-${f.hasta}.pdf` };
}

export function hojaListadoOrdenes(d: ListaOrdenesDC, filas: FilaOrdenDC[], f: FiltroOrdenes, operario: string): HojaSacrificio {
  const cols = ['DC', 'Tipo', 'Fec. registro', 'Fec. proceso', 'Cliente', 'NIT', 'Destino', 'Canales', 'Recibidas', 'Productos', 'Unds.', 'Kg', 'Arrumes', 'Operarios', 'Creada por', 'Creada', 'Primera lectura', 'Última lectura', 'Cerrada', 'Espera (min)', 'Alistamiento (min)', 'Total (min)', 'Empaques/h', 'Guía', 'Placa', 'Conductor', 'Remisiones', 'Sin guía', 'Estado', 'Registro desfasado', 'Avisos'];
  const columnas = cols.length;
  const h = constructorHoja(columnas);
  const fh = fechaHoraLocal;
  h.fila({ valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: columnas, bold: true });
  h.fila(h.lbl(titulo(f), { span: columnas, size: 13 }));
  h.vacia();
  h.fila(...cols.map((v) => h.lbl(v)));
  for (const x of filas) {
    h.fila(
      { valor: `DC${x.dc}` },
      { valor: TIPO_DESPACHO[x.tipo].corto },
      { valor: fmtFecha(x.fechaRegistro) },
      { valor: fmtFecha(x.fecha) },
      { valor: x.cliente, align: 'left' },
      { valor: x.clienteNit ?? '' },
      { valor: x.destino ?? 'Al cliente', align: 'left' },
      { valor: x.canales },
      { valor: x.recibidas },
      { valor: x.productos },
      { valor: x.unds },
      { valor: x.kg, fmt: '#,##0.00' },
      { valor: x.arrumes },
      { valor: x.operarios },
      { valor: x.creadaPor, align: 'left' },
      { valor: fh(x.creadaAt) },
      { valor: fh(x.tiempos.primera) },
      { valor: fh(x.tiempos.ultima) },
      { valor: fh(x.cerradaAt) },
      { valor: x.tiempos.esperaMin ?? '' },
      { valor: x.tiempos.minutosAlistamiento ?? '' },
      { valor: x.tiempos.minutosTotal ?? '' },
      { valor: x.tiempos.empaquesHora ?? '', fmt: '0.0' },
      { valor: x.guia ?? '' },
      { valor: x.guiaPlaca ?? '' },
      { valor: x.guiaConductor ?? '', align: 'left' },
      { valor: x.remisiones },
      { valor: x.sinGuia },
      { valor: ESTADO_REAL_ORDEN[x.estadoReal].texto },
      { valor: x.registroDesfasado ? 'Sí' : '' },
      { valor: x.avisos.map((a) => a.texto).join(' '), align: 'left' },
    );
  }
  h.vacia();
  h.fila(h.lbl(`${filas.length} órdenes · ${filas.reduce((s, x) => s + x.empaques, 0)} empaques · ${kg(filas.reduce((s, x) => s + x.kg, 0))} · ${filas.filter((x) => x.estadoReal === 'alistada_sin_guia').length} alistadas sin guía · ${d.resumen.anuladas} anuladas`, { span: columnas, align: 'left' }));
  if (d.anuladas.length) {
    h.vacia();
    h.fila(h.lbl('ANULADAS EN EL RANGO', { span: columnas, align: 'left' }));
    h.fila(...['DC', 'Tipo', 'Fecha', 'Cliente', 'Creada por', 'Creada', 'Anulada', 'Registros'].map((v) => h.lbl(v)));
    for (const a of d.anuladas) h.fila({ valor: `DC${a.dc}` }, { valor: TIPO_DESPACHO[a.tipo].corto }, { valor: fmtFecha(a.fecha) }, { valor: a.cliente, align: 'left' }, { valor: a.creadaPor, align: 'left' }, { valor: fh(a.creadaAt) }, { valor: fh(a.anuladaAt) }, { valor: a.registros });
  }
  h.pie(operario);
  return { nombre: `Ordenes-despacho-${f.desde}-${f.hasta}.xlsx`, pestana: 'Órdenes', anchos: cols.map((c) => (c === 'Cliente' || c === 'Destino' || c === 'Creada por' || c === 'Conductor' ? 26 : c === 'Avisos' ? 60 : c.includes('lectura') || c === 'Creada' || c === 'Cerrada' ? 16 : 10)), filas: h.filas, horizontal: true };
}
export const generarListadoOrdenesExcel = (d: ListaOrdenesDC, filas: FilaOrdenDC[], f: FiltroOrdenes, operario: string) => escribirXlsx(hojaListadoOrdenes(d, filas, f, operario));

/** "Despacho del día" para WhatsApp: totales por tipo, abiertas, sin guía y avisos. */
export function textoWhatsAppOrdenes(d: ListaOrdenesDC, filas: FilaOrdenDC[], f: FiltroOrdenes) {
  const l = [`*Despacho · ${rangoTxt(f)}*${f.cliente ? ` · ${f.cliente}` : ''}${f.tipo ? ` · ${TIPO_DESPACHO[f.tipo].label}` : ''}`];
  const porTipo = (t: 'caliente' | 'frio' | 'posta') => {
    const xs = filas.filter((x) => x.tipo === t);
    return xs.length ? `${TIPO_DESPACHO[t].corto} ${xs.length} (${xs.reduce((s, x) => s + x.empaques, 0)} emp · ${kg(xs.reduce((s, x) => s + x.kg, 0))})` : null;
  };
  l.push(`${filas.length} órdenes · ${filas.reduce((s, x) => s + x.empaques, 0)} empaques · ${kg(filas.reduce((s, x) => s + x.kg, 0))}`, [porTipo('caliente'), porTipo('frio'), porTipo('posta')].filter(Boolean).join(' · '));
  const abiertas = filas.filter((x) => x.estadoReal === 'abierta_vacia' || x.estadoReal === 'en_alistamiento');
  const sinGuia = filas.filter((x) => x.estadoReal === 'alistada_sin_guia');
  if (abiertas.length) l.push('', `*Abiertas (${abiertas.length}):* ${abiertas.map((x) => `DC${x.dc} ${x.cliente}${x.empaques ? ` · ${x.empaques} emp` : ' · vacía'}`).join(', ')}`);
  if (sinGuia.length) l.push(`*Alistadas sin guía (${sinGuia.length}):* ${sinGuia.slice(0, 12).map((x) => `DC${x.dc} ${x.cliente}`).join(', ')}${sinGuia.length > 12 ? ` … y ${sinGuia.length - 12} más` : ''}`);
  const graves = filas.filter((x) => x.avisos.some((a) => a.grave));
  if (graves.length) {
    l.push('', '*Para revisar:*');
    for (const x of graves.slice(0, 8)) l.push(`• DC${x.dc} ${x.cliente}: ${x.avisos.filter((a) => a.grave).map((a) => a.texto).join(' ')}`);
  }
  if (d.anuladas.length && f.desde === f.hasta) l.push('', `${d.anuladas.length} DC anuladas: ${d.anuladas.map((a) => `DC${a.dc}`).join(', ')}`);
  return l.join('\n');
}

/** Resumen corto de una orden para WhatsApp. */
export function textoWhatsAppOrden(o: DetalleOrdenDC, enlace: string) {
  const t = TIPO_DESPACHO[o.tipo];
  const c = o.contenido;
  const l = [`*DC${o.dc} · ${t.label}* · ${o.cliente.concepto} · ${fmtFecha(o.fecha)} · ${ESTADO_REAL_ORDEN[o.estadoReal].texto}`];
  if (o.tipo === 'posta') l.push(`${c.productos.empaques} empaques · ${c.productos.unds} unds · ${kg(c.productos.kg)} · ${c.productos.productos} productos${c.productos.porOrigen.length ? ` · de ${c.productos.porOrigen.map((x) => x.origen).join(', ')}` : ''}${c.productos.arrumes.length ? ` · ${c.productos.arrumes.length} arrumes${c.productos.arrumesFuera ? ` (${c.productos.arrumesFuera} descuadrados ${c.productos.arrumesDifKg > 0 ? '+' : ''}${c.productos.arrumesDifKg} kg)` : ''}` : ''}`);
  else l.push(`${c.canales.piezas} piezas · ${c.canales.animales} animales · lotes ${c.canales.lotes.map((x) => `OB${x}`).join(', ') || '—'} · caliente ${kg(c.canales.calienteKg)}${c.canales.frioKg != null ? ` · frío ${kg(c.canales.frioKg)} · merma ${c.canales.mermaPct} %` : ''}${c.canales.recibidas ? ` · ${c.canales.recibidas} recibidas` : ''}`);
  l.push(`Destino: ${o.destino ?? 'Al cliente'}${o.guia ? ` · guía ${o.guia.codigo} ${o.guia.placa} ${o.guia.conductor}` : o.alistada ? ' · sin guía' : ''}`);
  if (o.tiempos.primera) l.push(`Alistamiento: ${hora(o.tiempos.primera)}–${hora(o.tiempos.ultima)} (${duracionMin(o.tiempos.minutosAlistamiento)})${o.cerradaAt ? ` · cerrada ${hora(o.cerradaAt)}` : ''} · ${o.personal.map((p) => p.nombre).join(', ')}`);
  if (o.avisos.length) l.push('', ...o.avisos.map((a) => `${a.grave ? '🔴' : '⚠'} ${a.texto}`));
  l.push('', enlace);
  return l.join('\n');
}
