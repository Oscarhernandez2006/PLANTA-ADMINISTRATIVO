import autoTable from 'jspdf-autotable';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { finalY, GRAY, iniciarPdf } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { DetalleDC, EstadoRealDC, FilaDC, FiltroDC, ListaDC, TipoCanalDC } from './api';
import { TIPOS_DC } from './api';

/* Informe canal fría / caliente 2.0: listado de órdenes (PDF y Excel) con estado real, días en
 * frío, merma real vs esperada y tiempos; y textos cortos para WhatsApp (listado y detalle). */

const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg = (n: number | null | undefined, dec = 1) => (n == null ? '—' : `${(dec === 2 ? n2 : n1).format(n)} kg`);
const pct = (n: number | null | undefined) => (n == null ? '—' : `${n2.format(n)} %`);

export const ESTADO_REAL_DC: Record<EstadoRealDC, { texto: string; clase: string; punto: string }> = {
  abierta_vacia: { texto: 'Abierta sin piezas', clase: 'bg-muted text-muted-foreground', punto: 'bg-slate-400' },
  en_pistoleo: { texto: 'En pistoleo', clase: 'bg-sky-100 text-sky-800', punto: 'bg-sky-500' },
  abierta: { texto: 'Abierta', clase: 'bg-amber-100 text-amber-900', punto: 'bg-amber-500' },
  cerrada_sin_guia: { texto: 'Cerrada sin guía', clase: 'bg-amber-100 text-amber-900', punto: 'bg-amber-500' },
  cerrada: { texto: 'Cerrada', clase: 'bg-emerald-100 text-emerald-800', punto: 'bg-emerald-500' },
  inactiva: { texto: 'Inactiva', clase: 'bg-muted text-muted-foreground', punto: 'bg-slate-400' },
};

/** Diferencia real − esperada en puntos; `null` si falta alguna. */
export const difMerma = (real: number | null, esperada: number | null) => (real == null || esperada == null ? null : Math.round((real - esperada) * 100) / 100);
export const duracionMin = (min: number | null | undefined) => (min == null ? '—' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`);

const rangoTxt = (f: FiltroDC) => (f.desde === f.hasta ? fmtFecha(f.desde) : `${fmtFecha(f.desde)} al ${fmtFecha(f.hasta)}`);
const titulo = (tipo: TipoCanalDC, f: FiltroDC) => `ÓRDENES DE DESPACHO · ${TIPOS_DC[tipo].nombre.toUpperCase()} · ${rangoTxt(f).toUpperCase()}${f.cliente ? ` · ${f.cliente.toUpperCase()}` : ''}`;

export async function generarListadoCanalesPdf(d: ListaDC, filas: FilaDC[], tipo: TipoCanalDC, f: FiltroDC, operario: string) {
  const { doc, inicioY, base, cabecera, pie } = await iniciarPdf('landscape');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(tipo, f)]] });
  const r = d.resumen;
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    headStyles: cabecera,
    head: [['Órdenes', 'DC · OD', 'Piezas', 'Caliente', 'Frío', 'Merma', 'Días en frío prom.', 'Abiertas', 'Con aviso']],
    body: [[String(filas.length), `${filas.filter((x) => x.clase === 'dc').length} · ${filas.filter((x) => x.clase === 'od').length}`, String(filas.reduce((s, x) => s + x.piezas, 0)), kg(filas.reduce((s, x) => s + x.calienteKg, 0)), kg(filas.reduce((s, x) => s + (x.frioKg ?? 0), 0)), pct(r.mermaPct), r.diasFrioProm == null ? '—' : n1.format(r.diasFrioProm), String(filas.filter((x) => x.estadoReal === 'en_pistoleo' || x.estadoReal === 'abierta_vacia').length), String(filas.filter((x) => x.avisos.length).length)]],
  });
  const frio = tipo === 'frio';
  const head = frio ? ['Orden', 'Fecha', 'Cliente', 'Destino', 'Piezas', 'Caliente', 'Frío', 'Merma', 'Esperada', 'Días', 'Tiempo', 'Guía', 'Estado', 'Avisos'] : ['Orden', 'Fecha', 'Cliente', 'Destino', 'Piezas', 'Caliente', 'Tiempo', 'Guía', 'Estado', 'Avisos'];
  const body = filas.map((x) =>
    frio
      ? [x.orden, fmtFecha(x.fecha), x.cliente, x.destino ?? 'Al cliente', String(x.piezas), kg(x.calienteKg), kg(x.frioKg), pct(x.mermaPct), pct(x.mermaEsperada), x.diasFrioProm == null ? '—' : n1.format(x.diasFrioProm), duracionMin(x.tiempos.minutos), x.guia ?? '—', ESTADO_REAL_DC[x.estadoReal].texto, x.avisos.map((a) => a.texto).join(' ')]
      : [x.orden, fmtFecha(x.fecha), x.cliente, x.destino ?? 'Al cliente', String(x.piezas), kg(x.calienteKg), duracionMin(x.tiempos.minutos), x.guia ?? '—', ESTADO_REAL_DC[x.estadoReal].texto, x.avisos.map((a) => a.texto).join(' ')],
  );
  autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [head], body, columnStyles: { 2: { halign: 'left' }, 3: { halign: 'left' }, [head.length - 1]: { halign: 'left', cellWidth: 60 } } });
  if (frio && d.curva.length) {
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      headStyles: cabecera,
      head: [['Curva de merma esperada (histórico de la planta)', ...d.curva.map((c) => c.etiqueta)]],
      body: [['Merma esperada · piezas', ...d.curva.map((c) => `${pct(c.esperada)} · ${c.piezas}`)]],
    });
  }
  pie(operario);
  return { doc, nombre: `Ordenes-${TIPOS_DC[tipo].nombre.replace(' ', '-')}-${f.desde}-${f.hasta}.pdf` };
}

export function hojaListadoCanales(d: ListaDC, filas: FilaDC[], tipo: TipoCanalDC, f: FiltroDC, operario: string): HojaSacrificio {
  const frio = tipo === 'frio';
  const cols = frio ? ['Orden', 'Tipo', 'Fecha', 'Cliente', 'NIT', 'Destino', 'Piezas', 'Recibidas', 'Caliente kg', 'Frío kg', 'Merma kg', 'Merma %', 'Esperada %', 'Dif. pt', 'Días frío prom.', 'Días máx.', 'Primera', 'Última', 'Minutos', 'Piezas/h', 'Operarios', 'Guía', 'Estado', 'Avisos'] : ['Orden', 'Fecha', 'Cliente', 'NIT', 'Destino', 'Piezas', 'Caliente kg', 'Primera', 'Última', 'Minutos', 'Piezas/h', 'Operarios', 'Guía', 'Estado', 'Avisos'];
  const columnas = cols.length;
  const h = constructorHoja(columnas);
  const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '');
  h.fila({ valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: columnas, bold: true });
  h.fila(h.lbl(titulo(tipo, f), { span: columnas, size: 13 }));
  h.vacia();
  h.fila(...cols.map((v) => h.lbl(v)));
  for (const x of filas) {
    const comunes = [{ valor: x.orden }, ...(frio ? [{ valor: x.clase === 'od' ? 'A proceso' : 'Canal fría' }] : []), { valor: fmtFecha(x.fecha) }, { valor: x.cliente, align: 'left' as const }, { valor: x.clienteNit ?? '' }, { valor: x.destino ?? 'Al cliente', align: 'left' as const }, { valor: x.piezas }];
    const tiempos = [{ valor: hora(x.tiempos.primera) }, { valor: hora(x.tiempos.ultima) }, { valor: x.tiempos.minutos ?? '' }, { valor: x.tiempos.piezasHora ?? '' }, { valor: x.operarios }, { valor: x.guia ?? '' }, { valor: ESTADO_REAL_DC[x.estadoReal].texto }, { valor: x.avisos.map((a) => a.texto).join(' '), align: 'left' as const }];
    if (frio) h.fila(...comunes, { valor: x.recibidas }, { valor: x.calienteKg, fmt: '#,##0.0' }, { valor: x.frioKg ?? '', fmt: '#,##0.0' }, { valor: x.mermaKg ?? '', fmt: '#,##0.0' }, { valor: x.mermaPct ?? '', fmt: '0.00' }, { valor: x.mermaEsperada ?? '', fmt: '0.00' }, { valor: difMerma(x.mermaPct, x.mermaEsperada) ?? '', fmt: '0.00' }, { valor: x.diasFrioProm ?? '', fmt: '0.0' }, { valor: x.diasFrioMax }, ...tiempos);
    else h.fila(...comunes, { valor: x.calienteKg, fmt: '#,##0.0' }, ...tiempos);
  }
  h.vacia();
  h.fila(h.lbl(`${filas.length} órdenes · ${filas.reduce((s, x) => s + x.piezas, 0)} piezas · caliente ${kg(filas.reduce((s, x) => s + x.calienteKg, 0))}${frio ? ` · frío ${kg(filas.reduce((s, x) => s + (x.frioKg ?? 0), 0))} · merma ${pct(d.resumen.mermaPct)}` : ''}`, { span: columnas, align: 'left' }));
  if (frio && d.enCava.length) {
    h.vacia();
    h.fila(h.lbl('EN CAVA SIN DESPACHAR (HOY)', { span: columnas, align: 'left' }));
    h.fila(...['Cliente', 'Cava', 'Piezas', 'Completas', 'Kg', 'Sacrificio desde', 'Sacrificio hasta', 'Días máx.', '> 4 días'].map((v) => h.lbl(v)));
    for (const c of d.enCava) h.fila({ valor: c.cliente, align: 'left' }, { valor: c.cava }, { valor: c.piezas }, { valor: c.completas }, { valor: c.kg, fmt: '#,##0.0' }, { valor: c.sacrificioMin ? fmtFecha(c.sacrificioMin) : '' }, { valor: c.sacrificioMax ? fmtFecha(c.sacrificioMax) : '' }, { valor: c.diasMax }, { valor: c.mas4Dias });
  }
  h.pie(operario);
  return { nombre: `Ordenes-${TIPOS_DC[tipo].nombre.replace(' ', '-')}-${f.desde}-${f.hasta}.xlsx`, pestana: 'Órdenes', anchos: cols.map((c) => (c === 'Cliente' || c === 'Destino' ? 28 : c === 'Avisos' ? 50 : 11)), filas: h.filas, horizontal: true };
}
export const generarListadoCanalesExcel = (d: ListaDC, filas: FilaDC[], tipo: TipoCanalDC, f: FiltroDC, operario: string) => escribirXlsx(hojaListadoCanales(d, filas, tipo, f, operario));

/** Resumen corto del listado para WhatsApp: totales, órdenes con aviso y canales viejas en cava. */
export function textoWhatsAppCanales(d: ListaDC, filas: FilaDC[], tipo: TipoCanalDC, f: FiltroDC) {
  const frio = tipo === 'frio';
  const l = [`*${TIPOS_DC[tipo].titulo} · ${rangoTxt(f)}*${f.cliente ? ` · ${f.cliente}` : ''}`];
  l.push(`${filas.length} órdenes (${filas.filter((x) => x.clase === 'dc').length} DC${frio ? `, ${filas.filter((x) => x.clase === 'od').length} OD a proceso` : ''}) · ${filas.reduce((s, x) => s + x.piezas, 0)} piezas · caliente ${kg(filas.reduce((s, x) => s + x.calienteKg, 0))}${frio ? ` · frío ${kg(filas.reduce((s, x) => s + (x.frioKg ?? 0), 0))} · merma ${pct(d.resumen.mermaPct)}${d.resumen.diasFrioProm != null ? ` · ${n1.format(d.resumen.diasFrioProm)} días en frío prom.` : ''}` : ''}`);
  const conAviso = filas.filter((x) => x.avisos.length);
  if (conAviso.length) {
    l.push('', '*Para revisar:*');
    for (const x of conAviso.slice(0, 10)) l.push(`• ${x.orden} ${x.cliente}${x.piezas ? ` · ${x.piezas} pz` : ''}: ${x.avisos.map((a) => a.texto).join(' ')}`);
    if (conAviso.length > 10) l.push(`… y ${conAviso.length - 10} órdenes más`);
  }
  if (frio) {
    const viejas = d.enCava.filter((c) => c.mas4Dias > 0);
    if (viejas.length) {
      l.push('', '*Canales con más de 4 días en cava:*');
      for (const c of viejas) l.push(`• ${c.cliente} · ${c.cava}: ${c.mas4Dias} de ${c.piezas} piezas (${kg(c.kg)}), la más vieja ${c.diasMax} días`);
    }
  }
  return l.join('\n');
}

/** Resumen corto de una orden para WhatsApp. */
export function textoWhatsAppDetalleDC(d: DetalleDC, enlace: string) {
  const t = d.totales;
  const nombre = d.orden ?? `DC${d.dc}`;
  const l = [`*${nombre} · ${d.cliente.nombre}* · ${fmtFecha(d.fecha)} · ${ESTADO_REAL_DC[d.estadoReal].texto}`];
  l.push(`${t.piezas} piezas · ${t.animales} animales · caliente ${kg(t.calienteKg)}${t.frioKg != null ? ` · frío ${kg(t.frioKg)} · merma ${pct(t.mermaPct)}${t.mermaEsperada != null ? ` (esperada ${pct(t.mermaEsperada)})` : ''}` : ''}${t.diasFrioProm != null ? ` · ${n1.format(t.diasFrioProm)} días en frío` : ''}`);
  if (d.lotes.length) l.push(`Lotes: ${d.lotes.map((x) => `OB${x}`).join(', ')} · sacrificio ${d.fechasSacrificio.map(fmtFecha).join(', ')}`);
  l.push(`Destino: ${d.destino.nombre}${d.destino.ciudad ? ` · ${d.destino.ciudad}` : ''}${d.guia ? ` · guía ${d.guia.codigo}${d.guia.placa ? ` ${d.guia.placa}` : ''}` : ' · sin guía'}`);
  if (d.tiempos.minutos != null) l.push(`Pistoleo: ${duracionMin(d.tiempos.minutos)}${d.tiempos.piezasHora ? ` (${n1.format(d.tiempos.piezasHora)} pz/h)` : ''} · ${d.personal.map((p) => p.nombre).join(', ')}`);
  if (d.avisos.length) l.push('', ...d.avisos.map((a) => `${a.grave ? '🔴' : '⚠'} ${a.texto}`));
  l.push('', enlace);
  return l.join('\n');
}
