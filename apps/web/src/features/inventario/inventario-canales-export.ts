import autoTable from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { NOMBRE_TRAMO, type CanalesAFecha, type ComparacionCanales, type KardexCanales, type NivelGruposCanales, type NivelOrdenesCanales, type NivelPiezasCanales, type NivelProductosCanales, type ResumenCanales } from './canales-api';
import type { TablaExport } from './inventario-producto-export';

/* "Reporte de inventario por bodega / por cliente" de canales (FrigoAPP): una fila por orden de
 * sacrificio y tipo de pieza (orden, código, pieza, especies del animal, unidades, kg, fecha de sacrificio, días,
 * estado en color), totales (órdenes, unidades, kg) y observaciones. PDF y Excel iguales. */

const fmtFecha = (f: string | null) => {
  if (!f) return '—';
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const fechaHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(iso));
const titulo = (r: NivelProductosCanales) => `REPORTE DE INVENTARIO DE CANALES POR ${r.modo === 'cliente' ? 'CLIENTE' : 'BODEGA'}`;
const grupoTexto = (r: NivelProductosCanales) => (r.modo === 'cliente' ? `${r.grupo.nit ? `${r.grupo.nit} - ` : ''}${r.grupo.nombre}` : `${r.grupo.nombre} · ${r.grupo.cliente.concepto}`);
const colorEstado = (dias: number | null): [number, number, number] => (dias == null ? [229, 231, 235] : dias <= 3 ? [34, 197, 94] : dias <= 7 ? [245, 158, 11] : [220, 38, 38]);
const estadoTexto = (dias: number | null) => (dias == null ? 'Sin fecha' : dias <= 3 ? 'Fresca' : dias <= 7 ? 'Revisar' : 'Antigua');

export async function generarInventarioCanalesPdf(r: NivelProductosCanales, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(r)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    body: [
      [{ content: r.modo === 'cliente' ? 'CLIENTE' : 'BODEGA', styles: lbl }, { content: 'EXISTENCIA AL', styles: lbl }],
      [grupoTexto(r), fechaHora(r.generadoAt)],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [
      [{ content: 'No.', rowSpan: 2 }, { content: 'SACRIFICIO', colSpan: 6 }, { content: 'PIEZA', colSpan: 3 }],
      ['ORDEN No.', 'CÓDIGO', 'PIEZAS', 'ESPECIES', 'UNIDADES', 'CANT. (kg)', 'FEC. SACRIFICIO', 'DÍAS', 'ESTADO'],
    ],
    columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 18, fontStyle: 'bold' }, 2: { cellWidth: 16 }, 3: { halign: 'left' }, 4: { cellWidth: 40, halign: 'left', fontSize: 7 }, 5: { cellWidth: 18 }, 6: { cellWidth: 20, halign: 'right' }, 7: { cellWidth: 24 }, 8: { cellWidth: 12 }, 9: { cellWidth: 16 } },
    body: r.detalle.map((o, k) => [String(k + 1), o.orden, o.codigo, o.producto, o.especiesTexto || '—', String(o.unidades), num(o.kg, 2), fmtFecha(o.fechaSacrificio), o.dias == null ? '—' : String(o.dias), { content: '', styles: { fillColor: colorEstado(o.dias) } }]),
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    body: [
      [{ content: 'TOTALES', colSpan: 3, styles: { ...lbl, fontSize: 9 } }],
      [{ content: 'ÓRDENES', styles: lbl }, { content: 'UNIDADES', styles: lbl }, { content: 'TOTAL (kg)', styles: lbl }],
      [{ content: String(r.totales.ordenes), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: String(r.totales.unidades), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: num(r.totales.kg, 1), styles: { fontStyle: 'bold', fontSize: 10 } }],
    ],
  });
  autoTable(doc, { ...base, startY: finalY(doc) + 3, body: [[{ content: 'OBSERVACIONES', styles: lbl }], [{ content: '', styles: { minCellHeight: 14 } }]] });
  pie(operario);
  return { doc, nombre: `inventario-canales-${r.modo}-${r.grupo.code ?? r.grupo.nombre.replace(/\s+/g, '-').toLowerCase()}.pdf` };
}

const ANCHOS = [6, 12, 10, 30, 28, 12, 14, 16, 8, 12];

export function hojaInventarioCanales(r: NivelProductosCanales, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, vacia, lbl, pie } = h;
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
  fila(lbl(titulo(r), { span: cols, size: 14 }));
  fila(lbl(r.modo === 'cliente' ? 'CLIENTE' : 'BODEGA', { span: 7 }), lbl('EXISTENCIA AL', { span: 3 }));
  fila({ valor: grupoTexto(r), span: 7 }, { valor: fechaHora(r.generadoAt), span: 3 });
  vacia();
  fila(lbl('No.'), lbl('SACRIFICIO', { span: 6 }), lbl('PIEZA', { span: 3 }));
  fila(lbl(''), lbl('ORDEN No.'), lbl('CÓDIGO'), lbl('PIEZAS'), lbl('ESPECIES'), lbl('UNIDADES'), lbl('CANT. (kg)'), lbl('FEC. SACRIFICIO'), lbl('DÍAS'), lbl('ESTADO'));
  r.detalle.forEach((o, k) => fila({ valor: k + 1 }, { valor: o.orden, bold: true }, { valor: o.codigo }, { valor: o.producto, align: 'left' }, { valor: o.especiesTexto || '—', align: 'left' }, { valor: o.unidades }, { valor: o.kg, fmt: '#,##0.00' }, { valor: fmtFecha(o.fechaSacrificio) }, { valor: o.dias ?? '—' }, { valor: estadoTexto(o.dias) }));
  vacia();
  fila(lbl('TOTALES', { span: cols }));
  fila(lbl('ÓRDENES', { span: 3 }), lbl('UNIDADES', { span: 3 }), lbl('TOTAL (kg)', { span: 4 }));
  fila({ valor: r.totales.ordenes, span: 3, bold: true, size: 12 }, { valor: r.totales.unidades, span: 3, bold: true, size: 12 }, { valor: r.totales.kg, fmt: '#,##0.0', span: 4, bold: true, size: 12 });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
  return { nombre: `inventario-canales-${r.modo}-${r.grupo.code ?? r.grupo.nombre.replace(/\s+/g, '-').toLowerCase()}.xlsx`, anchos: ANCHOS, filas };
}

export const generarInventarioCanalesExcel = (r: NivelProductosCanales, operario: string) => escribirXlsx(hojaInventarioCanales(r, operario));

/* ── 2.0: tablas genéricas por nivel (clientes/bodegas, tipos, órdenes, piezas, kardex, a una
 * fecha, comparación) para `generarTablaPdf` / `generarTablaExcel`, y textos para WhatsApp. ── */

const KG = '#,##0.0';
const pad = (n: number, total: number) => String(n).padStart(Math.max(2, String(total).length), '0');
const kg1 = (n: number) => `${n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
const ent = (n: number) => n.toLocaleString('es-CO');
const soloFecha = (iso: string | null) => (iso ? fmtFecha(iso.slice(0, 10)) : '—');
const ORIGEN_TXT: Record<'canal' | 'recibida', string> = { canal: 'Beneficio', recibida: 'Recibo de canales' };
const grupoDe = (r: { modo: 'cliente' | 'bodega'; grupo: { nit: string | null; nombre: string; cliente: { concepto: string } } }) => (r.modo === 'cliente' ? `Cliente: ${r.grupo.nit ? `${r.grupo.nit} - ` : ''}${r.grupo.nombre}` : `Bodega: ${r.grupo.nombre} · ${r.grupo.cliente.concepto}`);
const existenciaAl = (iso: string) => `Existencia al ${fechaHora(iso)}`;
const resumenCeldas = (r: ResumenCanales): [string, string][] => [
  ['Piezas', ent(r.piezas)],
  ['Kg caliente', kg1(r.kg)],
  ['Kg frío estimado', kg1(r.kgFrio)],
  ['Canales equiv.', String(r.canalesEq)],
  [`Fresca (≤ ${r.diasFresca} d)`, `${ent(r.antiguedad.fresca.piezas)} · ${kg1(r.antiguedad.fresca.kg)}`],
  [`Revisar (${r.diasFresca + 1}–${r.diasAntigua} d)`, `${ent(r.antiguedad.revisar.piezas)} · ${kg1(r.antiguedad.revisar.kg)}`],
  [`Antigua (> ${r.diasAntigua} d)`, `${ent(r.antiguedad.antigua.piezas)} · ${kg1(r.antiguedad.antigua.kg)}`],
  ['Edad prom. / máx.', `${r.edadProm ?? '—'} / ${r.edadMax ?? '—'} d`],
  ['Beneficio', `${ent(r.origen.canal.piezas)} · ${kg1(r.origen.canal.kg)}`],
  ['Recibidas', `${ent(r.origen.recibida.piezas)} · ${kg1(r.origen.recibida.kg)}`],
  ['Otro expendio', `${ent(r.comprometidas.piezas)} · ${kg1(r.comprometidas.kg)}`],
  ['Con observaciones', ent(r.conObservaciones.piezas)],
];

export function tablaGruposCanales(d: NivelGruposCanales, filas = d.grupos): TablaExport {
  const porCliente = d.modo === 'cliente';
  return {
    titulo: `INVENTARIO DE CANALES · POR ${porCliente ? 'CLIENTE' : 'BODEGA'}`,
    contexto: [existenciaAl(d.generadoAt)],
    resumen: resumenCeldas(d.resumen),
    columnas: [{ titulo: 'No.', ancho: 5 }, { titulo: porCliente ? 'Cliente' : 'Bodega', ancho: 34, align: 'left' }, ...(porCliente ? [] : [{ titulo: 'Cliente', ancho: 26, align: 'left' as const }]), { titulo: 'Piezas', ancho: 9 }, { titulo: 'Kg', ancho: 12, fmt: KG }, { titulo: 'Kg frío est.', ancho: 12, fmt: KG }, { titulo: 'Canales eq.', ancho: 9 }, { titulo: 'Fresca', ancho: 8 }, { titulo: 'Revisar', ancho: 8 }, { titulo: 'Antigua', ancho: 8 }, { titulo: 'Edad prom./máx.', ancho: 12 }, { titulo: 'Cavas', ancho: 34, align: 'left' }, { titulo: 'Otro expendio', ancho: 10 }, { titulo: 'Sin cava', ancho: 8 }, { titulo: 'Avisos', ancho: 40, align: 'left' }],
    filas: filas.map((g, k) => [pad(k + 1, filas.length), porCliente ? `${g.nit ? `${g.nit} - ` : ''}${g.nombre}` : `${g.code} - ${g.nombre}`, ...(porCliente ? [] : [g.cliente]), g.unidades, g.kg, g.kgFrio, g.canalesEq, g.antiguedad.fresca.piezas, g.antiguedad.revisar.piezas, g.antiguedad.antigua.piezas, `${g.edadProm ?? '—'} / ${g.edadMax ?? '—'}`, g.cavas.map((c) => `${c.cava} (${c.piezas})`).join(', '), g.comprometidas.piezas, g.sinCava, g.avisos.map((a) => a.texto).join(' · ')]),
    totales: ['', `Totales · ${filas.length}`, ...(porCliente ? [] : ['']), filas.reduce((s, g) => s + g.unidades, 0), filas.reduce((s, g) => s + g.kg, 0), filas.reduce((s, g) => s + g.kgFrio, 0), filas.reduce((s, g) => s + g.canalesEq, 0), filas.reduce((s, g) => s + g.antiguedad.fresca.piezas, 0), filas.reduce((s, g) => s + g.antiguedad.revisar.piezas, 0), filas.reduce((s, g) => s + g.antiguedad.antigua.piezas, 0), '', '', filas.reduce((s, g) => s + g.comprometidas.piezas, 0), filas.reduce((s, g) => s + g.sinCava, 0), ''],
    nombre: `inventario-canales-${d.modo}-${d.fecha}`,
    pestana: porCliente ? 'Clientes' : 'Bodegas',
    horizontal: true,
  };
}

export function tablaProductosCanales(d: NivelProductosCanales, filas = d.productos): TablaExport {
  return {
    titulo: 'INVENTARIO DE CANALES · POR TIPO DE PIEZA',
    contexto: [grupoDe(d), existenciaAl(d.generadoAt), `Rotación 7 días: entraron ${ent(d.rotacion.entrada7.piezas)} (${kg1(d.rotacion.entrada7.kg)}) · a proceso ${ent(d.rotacion.proceso7.piezas)} · despacho ${ent(d.rotacion.despacho7.piezas)} · cobertura ${d.rotacion.cobertura ?? '—'} d`],
    resumen: resumenCeldas(d.resumen),
    columnas: [{ titulo: 'Código', ancho: 8 }, { titulo: 'Tipo de pieza', ancho: 30, align: 'left' }, { titulo: 'Órdenes', ancho: 8 }, { titulo: 'Piezas', ancho: 8 }, { titulo: 'Kg', ancho: 12, fmt: KG }, { titulo: 'Kg frío est.', ancho: 12, fmt: KG }, { titulo: 'Fresca', ancho: 8 }, { titulo: 'Revisar', ancho: 8 }, { titulo: 'Antigua', ancho: 8 }, { titulo: 'Sacrificio más antiguo', ancho: 12 }, { titulo: 'Edad prom.', ancho: 8 }, { titulo: 'Cavas', ancho: 30, align: 'left' }, { titulo: 'Especies', ancho: 30, align: 'left' }, { titulo: 'Salida 7 d (proc./desp.)', ancho: 14 }, { titulo: 'Cobertura d', ancho: 9 }, { titulo: 'Avisos', ancho: 40, align: 'left' }],
    filas: filas.map((p) => [p.codigo, p.producto, p.ordenes, p.unidades, p.kg, p.kgFrio, p.antiguedad.fresca.piezas, p.antiguedad.revisar.piezas, p.antiguedad.antigua.piezas, fmtFecha(p.sacrificioMasAntiguo), p.edadProm, p.cavas.map((c) => `${c.cava} (${c.piezas})`).join(', '), p.especies.map((e) => `${e.piezas} ${e.especie}`).join(' · '), `${p.rotacion.proceso7.piezas} / ${p.rotacion.despacho7.piezas}`, p.rotacion.cobertura, p.avisos.map((a) => a.texto).join(' · ')]),
    totales: ['', `Totales · ${filas.length} tipos`, filas.reduce((s, p) => s + p.ordenes, 0), filas.reduce((s, p) => s + p.unidades, 0), filas.reduce((s, p) => s + p.kg, 0), filas.reduce((s, p) => s + p.kgFrio, 0), filas.reduce((s, p) => s + p.antiguedad.fresca.piezas, 0), filas.reduce((s, p) => s + p.antiguedad.revisar.piezas, 0), filas.reduce((s, p) => s + p.antiguedad.antigua.piezas, 0), '', '', '', '', '', '', ''],
    nombre: `inventario-canales-${d.grupo.nombre.replace(/\s+/g, '-')}-${d.fecha}`,
    pestana: 'Tipos de pieza',
    horizontal: true,
  };
}

export function tablaOrdenesCanales(d: NivelOrdenesCanales | NivelProductosCanales, filas: NivelOrdenesCanales['ordenes'], producto?: { codigo: string; nombre: string }): TablaExport {
  return {
    titulo: `INVENTARIO DE CANALES · POR ORDEN${producto ? ` · ${producto.codigo} - ${producto.nombre}` : ''}`,
    contexto: [grupoDe(d), existenciaAl(d.generadoAt), 'FIFO: orden de salida sugerido (sacrificio más antiguo primero).'],
    resumen: resumenCeldas(d.resumen),
    columnas: [{ titulo: 'FIFO', ancho: 6 }, { titulo: 'Orden', ancho: 9 }, { titulo: 'Origen', ancho: 16 }, { titulo: 'Tipo de pieza', ancho: 26, align: 'left' }, { titulo: 'Sacrificio para', ancho: 24, align: 'left' }, { titulo: 'Bodegas / cavas', ancho: 30, align: 'left' }, { titulo: 'Especies', ancho: 30, align: 'left' }, { titulo: 'Piezas', ancho: 8 }, { titulo: 'Kg', ancho: 12, fmt: KG }, { titulo: 'Kg frío est.', ancho: 12, fmt: KG }, { titulo: 'F. sacrificio', ancho: 11 }, { titulo: 'Días', ancho: 6 }, { titulo: 'Estado', ancho: 10 }, { titulo: 'Otro expendio', ancho: 10 }, { titulo: 'Obs.', ancho: 6 }, { titulo: 'Huérfanas', ancho: 8 }],
    filas: filas.map((o) => [o.fifo, o.orden, ORIGEN_TXT[o.tipo], `${o.codigo} - ${o.producto}`, o.ordenCliente + (o.otroCliente ? ' (otro cliente)' : ''), `${o.bodegas.join(', ')}${o.cavas.length ? ` · ${o.porCava.map((c) => `${c.cava} (${c.piezas})`).join(', ')}` : ''}`, o.especiesTexto || '—', o.unidades, o.kg, o.kgFrio, fmtFecha(o.fechaSacrificio), o.dias, NOMBRE_TRAMO[o.tramo], o.comprometidas.piezas, o.conObservaciones.piezas, o.huerfanas]),
    totales: ['', `Totales · ${filas.length} órdenes`, '', '', '', '', '', filas.reduce((s, o) => s + o.unidades, 0), filas.reduce((s, o) => s + o.kg, 0), filas.reduce((s, o) => s + o.kgFrio, 0), '', '', '', filas.reduce((s, o) => s + o.comprometidas.piezas, 0), filas.reduce((s, o) => s + o.conObservaciones.piezas, 0), filas.reduce((s, o) => s + o.huerfanas, 0)],
    nombre: `inventario-canales-ordenes-${producto?.codigo ?? 'todas'}-${d.fecha}`,
    pestana: 'Órdenes',
    horizontal: true,
  };
}

export function tablaPiezasCanales(d: NivelPiezasCanales, filas = d.piezas): TablaExport {
  return {
    titulo: `PIEZAS EN EXISTENCIA · ${d.orden} · ${d.producto.codigo} - ${d.producto.nombre}`,
    contexto: [grupoDe(d), `Sacrificio para: ${d.ordenCliente ?? '—'}`, existenciaAl(d.generadoAt)],
    resumen: resumenCeldas(d.resumen),
    columnas: [{ titulo: 'FIFO', ancho: 6 }, { titulo: 'Precinto · barcode', ancho: 16 }, { titulo: 'Turno', ancho: 7 }, { titulo: 'Especie', ancho: 10 }, { titulo: 'Bodega', ancho: 24, align: 'left' }, { titulo: 'Cava', ancho: 12 }, { titulo: 'Kg', ancho: 10, fmt: KG }, { titulo: 'Kg frío est.', ancho: 10, fmt: KG }, { titulo: 'F. sacrificio', ancho: 11 }, { titulo: 'Días', ancho: 6 }, { titulo: 'Horas en cava', ancho: 8 }, { titulo: 'Estado', ancho: 10 }, { titulo: 'Destino', ancho: 14 }, { titulo: 'Observaciones', ancho: 22, align: 'left' }, { titulo: 'Huérfana', ancho: 30, align: 'left' }, { titulo: 'Recorrido TBB', ancho: 30, align: 'left' }],
    filas: filas.map((p) => [p.fifo, p.codigo, p.turno, p.especie ?? '—', `${p.bodega.code} - ${p.bodega.nombre}`, p.cava ?? '—', p.kg, p.kgFrio, fmtFecha(p.fechaSacrificio), p.dias, p.horas, NOMBRE_TRAMO[p.tramo], p.destino ? `${p.destino}${p.comprometida ? ' (otro expendio)' : ''}` : '—', p.observaciones ?? '', p.huerfana ?? '', p.recorrido.map((r) => `TBB${r.tbb} ${soloFecha(r.fecha)}: ${r.origen} → ${r.destino}`).join(' · ')]),
    totales: ['', `Totales · ${ent(filas.reduce((s, p) => s + (p.unidad ?? 1), 0))} piezas`, '', '', '', '', filas.reduce((s, p) => s + p.kg, 0), filas.reduce((s, p) => s + p.kgFrio, 0), '', '', '', '', '', '', '', ''],
    nombre: `inventario-canales-piezas-${d.orden}-${d.producto.codigo}`,
    pestana: 'Piezas',
    horizontal: true,
  };
}

export const CLASE_MOV_CANAL: Record<KardexCanales['movimientos'][number]['clase'], string> = { entrada: 'Pesaje', recibo: 'Recibo', proceso: 'A proceso', despacho: 'Despacho', tbb: 'Traslado bodega', cava: 'Cambio de cava' };

export function tablaKardexCanales(k: KardexCanales, producto?: string): TablaExport {
  return {
    titulo: `KARDEX DE CANALES · ${producto ?? 'TODOS LOS TIPOS'} · ÚLTIMOS ${k.dias} DÍAS`,
    contexto: [grupoDe(k), `Generado ${fechaHora(k.generadoAt)}`, 'El saldo por día se reconstruye hacia atrás desde la existencia actual (estimado).'],
    resumen: [
      ['Entradas', `${ent(k.totales.entradas)} · ${kg1(k.totales.entradasKg)}`],
      ['A proceso', `${ent(k.totales.proceso)} · ${kg1(k.totales.procesoKg)}`],
      ['Despacho', `${ent(k.totales.despacho)} · ${kg1(k.totales.despachoKg)}`],
      ['Traslados bodega', kg1(k.totales.tbbKg)],
      ['Cambios de cava', ent(k.totales.cava)],
      ['Movimientos', ent(k.totales.movimientos)],
    ],
    columnas: [{ titulo: 'Fecha', ancho: 16 }, { titulo: 'Clase', ancho: 14 }, { titulo: 'Tipo de pieza', ancho: 30, align: 'left' }, { titulo: 'Piezas', ancho: 8 }, { titulo: 'Kg', ancho: 12, fmt: KG }, { titulo: 'Referencia', ancho: 10 }, { titulo: 'Detalle', ancho: 44, align: 'left' }],
    filas: k.movimientos.map((m) => [fechaHora(m.fecha), CLASE_MOV_CANAL[m.clase], `${m.codigo} - ${m.producto}`, m.unidades, m.clase === 'entrada' || m.clase === 'recibo' ? m.kg : m.clase === 'proceso' || m.clase === 'despacho' ? -m.kg : m.kg, m.referencia, m.detalle]),
    totales: [`${k.movimientos.length} movimientos`, '', '', '', k.totales.entradasKg - k.totales.procesoKg - k.totales.despachoKg, '', ''],
    nombre: `kardex-canales-${k.grupo.nombre.replace(/\s+/g, '-')}-${k.codigo ?? 'todos'}-${k.fecha}`,
    pestana: 'Kardex',
    horizontal: true,
  };
}

export function tablaAFechaCanales(a: CanalesAFecha, modo: 'cliente' | 'bodega'): TablaExport {
  return {
    titulo: `CANALES EN EXISTENCIA AL CIERRE DEL ${fmtFecha(a.fecha)}`,
    contexto: [grupoDe({ modo, grupo: a.grupo }), 'Reconstruido con pesajes, recibos y salidas registradas hasta las 23:59 de ese día (dueño/bodega actual).'],
    columnas: [{ titulo: 'Código', ancho: 8 }, { titulo: 'Tipo de pieza', ancho: 40, align: 'left' }, { titulo: 'Piezas', ancho: 10 }, { titulo: 'Kg', ancho: 14, fmt: KG }],
    filas: a.productos.map((p) => [p.codigo, p.producto, p.piezas, p.kg]),
    totales: ['', `Totales · ${a.totales.productos} tipos`, a.totales.piezas, a.totales.kg],
    nombre: `canales-${a.grupo.nombre.replace(/\s+/g, '-')}-al-${a.fecha}`,
    pestana: `Al ${a.fecha}`,
  };
}

export function tablaCompararCanales(c: ComparacionCanales, modo: 'cliente' | 'bodega'): TablaExport {
  return {
    titulo: `COMPARACIÓN DE CANALES · ${fmtFecha(c.fechaA)} vs ${fmtFecha(c.fechaB)}`,
    contexto: [grupoDe({ modo, grupo: c.grupo }), 'Existencia al cierre de cada día; la diferencia es B − A.'],
    resumen: [
      [`Piezas al ${fmtFecha(c.fechaA)}`, `${ent(c.totales.a.piezas)} · ${kg1(c.totales.a.kg)}`],
      [`Piezas al ${fmtFecha(c.fechaB)}`, `${ent(c.totales.b.piezas)} · ${kg1(c.totales.b.kg)}`],
      ['Diferencia', `${c.totales.difPiezas > 0 ? '+' : ''}${ent(c.totales.difPiezas)} · ${kg1(c.totales.difKg)}`],
    ],
    columnas: [{ titulo: 'Código', ancho: 8 }, { titulo: 'Tipo de pieza', ancho: 34, align: 'left' }, { titulo: `Pzas ${c.fechaA}`, ancho: 10 }, { titulo: `Kg ${c.fechaA}`, ancho: 13, fmt: KG }, { titulo: `Pzas ${c.fechaB}`, ancho: 10 }, { titulo: `Kg ${c.fechaB}`, ancho: 13, fmt: KG }, { titulo: 'Dif. pzas', ancho: 10 }, { titulo: 'Dif. kg', ancho: 13, fmt: KG }],
    filas: c.filas.map((f) => [f.codigo, f.producto, f.a.piezas, f.a.kg, f.b.piezas, f.b.kg, f.difPiezas, f.difKg]),
    totales: ['', 'Totales', c.totales.a.piezas, c.totales.a.kg, c.totales.b.piezas, c.totales.b.kg, c.totales.difPiezas, c.totales.difKg],
    nombre: `comparacion-canales-${c.fechaA}-${c.fechaB}`,
    pestana: 'Comparación',
    horizontal: true,
  };
}

/** Resumen corto del inventario de canales (todos los clientes / bodegas) para WhatsApp. */
export function textoWhatsAppGruposCanales(d: NivelGruposCanales) {
  const r = d.resumen;
  const lineas = [`*Inventario de canales · ${fechaHora(d.generadoAt)}*`, `${ent(r.piezas)} piezas (${r.canalesEq} canales eq.) · ${kg1(r.kg)} caliente ≈ ${kg1(r.kgFrio)} en frío`];
  lineas.push(`🟢 Frescas ≤ ${r.diasFresca} d: ${ent(r.antiguedad.fresca.piezas)} · 🟠 Revisar: ${ent(r.antiguedad.revisar.piezas)} · 🔴 Antiguas > ${r.diasAntigua} d: ${ent(r.antiguedad.antigua.piezas)}${r.edadMax != null ? ` · más antigua ${r.edadMax} d` : ''}`);
  if (r.cavas.length) lineas.push(`Cavas: ${r.cavas.map((c) => `${c.cava} ${c.piezas}`).join(' · ')}`);
  if (d.incidencias.sinCava.length) lineas.push(`⚠ ${d.incidencias.sinCava.length} pieza(s) pesadas sin cava (${d.incidencias.sinCava.map((p) => p.codigo).slice(0, 8).join(', ')}${d.incidencias.sinCava.length > 8 ? '…' : ''})`);
  if (d.incidencias.huerfanas) lineas.push(`⚠ ${d.incidencias.huerfanas} media(s) canal huérfanas`);
  if (r.comprometidas.piezas) lineas.push(`➡ ${ent(r.comprometidas.piezas)} piezas marcadas para otro expendio (${kg1(r.comprometidas.kg)})`);
  lineas.push('', `*Por ${d.modo}:*`);
  for (const g of d.grupos) lineas.push(`• ${g.nombre}: ${ent(g.unidades)} pzas · ${kg1(g.kg)}${g.antiguedad.antigua.piezas ? ` · 🔴 ${g.antiguedad.antigua.piezas} antiguas` : ''}${g.sinCava ? ` · ⚠ ${g.sinCava} sin cava` : ''}`);
  return lineas.join('\n');
}

/** Inventario de canales del cliente / bodega para WhatsApp: totales, antigüedad, cavas, rotación, incidencias. */
export function textoWhatsAppProductosCanales(d: NivelProductosCanales) {
  const r = d.resumen;
  const rot = d.rotacion;
  const lineas = [`*Canales ${d.grupo.nombre} · ${fechaHora(d.generadoAt)}*`, `${ent(r.piezas)} piezas (${r.canalesEq} canales eq.) · ${kg1(r.kg)} caliente ≈ ${kg1(r.kgFrio)} en frío`];
  lineas.push(`🟢 Frescas: ${ent(r.antiguedad.fresca.piezas)} · 🟠 Revisar: ${ent(r.antiguedad.revisar.piezas)} · 🔴 Antiguas: ${ent(r.antiguedad.antigua.piezas)} · sacrificio más antiguo ${fmtFecha(r.sacrificioMasAntiguo)}`);
  if (r.cavas.length) lineas.push(`Cavas: ${r.cavas.map((c) => `${c.cava} ${c.piezas} (${kg1(c.kg)})`).join(' · ')}`);
  if (r.especies.length) lineas.push(`Especies: ${r.especies.map((e) => `${e.piezas} ${e.especie}`).join(' · ')}`);
  lineas.push(`Rotación 7 d: entraron ${ent(rot.entrada7.piezas)} · a proceso ${ent(rot.proceso7.piezas)} · despacho ${ent(rot.despacho7.piezas)} · cobertura ${rot.cobertura ?? '—'} d${rot.fifoRoto ? ` · ⚠ FIFO roto ${rot.fifoRoto}` : ''}`);
  if (d.incidencias.sinCava.length) lineas.push(`⚠ ${d.incidencias.sinCava.length} pieza(s) pesadas sin cava: ${d.incidencias.sinCava.map((p) => `${p.codigo} (${p.dias} d)`).slice(0, 8).join(', ')}`);
  if (d.incidencias.huerfanas) lineas.push(`⚠ ${d.incidencias.huerfanas} media(s) canal huérfanas`);
  if (r.comprometidas.piezas) lineas.push(`➡ ${ent(r.comprometidas.piezas)} piezas para otro expendio: ${r.destinos.map((x) => `${x.destino} ${x.piezas}`).join(' · ')}`);
  if (r.conObservaciones.piezas) lineas.push(`📝 ${ent(r.conObservaciones.piezas)} piezas con observaciones de calidad`);
  lineas.push('', '*Por orden (FIFO):*');
  for (const o of [...d.detalle].sort((a, b) => a.fifo - b.fifo).slice(0, 14)) lineas.push(`• ${o.orden} ${o.codigo}: ${ent(o.unidades)} pzas · ${kg1(o.kg)} · ${fmtFecha(o.fechaSacrificio)} (${o.dias ?? '—'} d) · ${o.cavas.join(', ') || o.bodegas.join(', ')}`);
  if (d.detalle.length > 14) lineas.push(`… y ${d.detalle.length - 14} órdenes más`);
  return lineas.join('\n');
}
