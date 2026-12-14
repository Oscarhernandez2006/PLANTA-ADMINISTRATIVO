import autoTable from 'jspdf-autotable';
import { finalY, GRAY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { TIPO_EXISTENCIA, type ComparacionInv, type InventarioAFecha, type KardexInv, type NivelClientes, type NivelEmpaques, type NivelOrdenes, type NivelProductos, type ResumenInv } from './api';

/* "Reporte de inventario por producto" de FrigoAPP (PDF y Excel): el producto (código, categoría,
 * nombre) y su existencia orden por orden (cliente, fecha de proceso, orden, kg), con totales. Aquí
 * sale para el cliente desde el que se consulta y suma piezas y fechas de vencimiento. */

const fmtFecha = (f: string | null) => {
  if (!f) return '—';
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const pad = (n: number, total: number) => String(n).padStart(Math.max(2, String(total).length), '0');
const titulo = (r: NivelOrdenes) => `REPORTE DE INVENTARIO POR PRODUCTO · ${r.producto.nombre}`;
const clienteTexto = (r: NivelOrdenes) => `${r.cliente.nit ? `${r.cliente.nit} - ` : ''}${r.cliente.concepto}`;
const fechaHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(iso));

export async function generarInventarioProductoPdf(r: NivelOrdenes, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const n = r.ordenes.length;
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(r)]] });
  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 60 } },
    body: [
      [{ content: 'CÓDIGO', styles: lbl }, { content: 'CATEGORÍA', styles: lbl }, { content: 'PRODUCTO', styles: lbl }],
      [r.producto.codigo, r.producto.categoria ?? '—', r.producto.nombre],
      [{ content: 'CLIENTE', styles: lbl }, { content: 'EXISTENCIA AL', styles: lbl, colSpan: 1 }, { content: 'BODEGAS', styles: lbl }],
      [clienteTexto(r), fechaHora(r.generadoAt), [...new Set(r.ordenes.flatMap((o) => o.bodegas))].join(', ') || '—'],
    ],
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [[{ content: 'INVENTARIO', colSpan: 8 }], ['No.', 'CLIENTE', 'FEC. PROCESO', 'N. ORDEN', 'PIEZAS', 'FEC. SACRIFICIO', 'FEC. VENCIMIENTO', 'CANT. (kg)']],
    columnStyles: { 0: { cellWidth: 10 }, 1: { halign: 'left' }, 2: { cellWidth: 22 }, 3: { cellWidth: 20, fontStyle: 'bold' }, 4: { cellWidth: 16 }, 5: { cellWidth: 26 }, 6: { cellWidth: 28 }, 7: { cellWidth: 22, halign: 'right' } },
    body: r.ordenes.map((o, k) => [pad(k + 1, n), r.cliente.concepto, fmtFecha(o.fechaProduccion), o.orden, String(o.unidades), fmtFecha(o.fechaSacrificio), fmtFecha(o.fechaVencimiento), num(o.kg, 2)]),
  });
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    body: [
      [{ content: 'TOTALES', colSpan: 3, styles: { ...lbl, fontSize: 9 } }],
      [{ content: 'ÓRDENES', styles: lbl }, { content: 'PIEZAS', styles: lbl }, { content: 'TOTAL (kg)', styles: lbl }],
      [{ content: String(r.totales.ordenes), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: String(r.totales.unidades), styles: { fontStyle: 'bold', fontSize: 10 } }, { content: num(r.totales.kg, 2), styles: { fontStyle: 'bold', fontSize: 10 } }],
    ],
  });
  autoTable(doc, { ...base, startY: finalY(doc) + 3, body: [[{ content: 'OBSERVACIONES', styles: lbl }], [{ content: '', styles: { minCellHeight: 14 } }]] });
  pie(operario);
  return { doc, nombre: `inventario-producto-${r.producto.codigo}.pdf` };
}

const ANCHOS = [6, 34, 14, 12, 10, 16, 18, 14];

export function hojaInventarioProducto(r: NivelOrdenes, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const { filas, fila, vacia, lbl, pie } = h;
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
  fila(lbl(titulo(r), { span: cols, size: 14 }));
  fila(lbl('CÓDIGO', { span: 2 }), lbl('CATEGORÍA', { span: 3 }), lbl('PRODUCTO', { span: 3 }));
  fila({ valor: r.producto.codigo, span: 2 }, { valor: r.producto.categoria ?? '—', span: 3 }, { valor: r.producto.nombre, span: 3 });
  fila(lbl('CLIENTE', { span: 4 }), lbl('EXISTENCIA AL', { span: 4 }));
  fila({ valor: clienteTexto(r), span: 4 }, { valor: fechaHora(r.generadoAt), span: 4 });
  vacia();
  fila(lbl('INVENTARIO', { span: cols }));
  fila(lbl('No.'), lbl('CLIENTE'), lbl('FEC. PROCESO'), lbl('N. ORDEN'), lbl('PIEZAS'), lbl('FEC. SACRIFICIO'), lbl('FEC. VENCIMIENTO'), lbl('CANT. (kg)'));
  const n = r.ordenes.length;
  r.ordenes.forEach((o, k) => fila({ valor: pad(k + 1, n) }, { valor: r.cliente.concepto, align: 'left' }, { valor: fmtFecha(o.fechaProduccion) }, { valor: o.orden, bold: true }, { valor: o.unidades }, { valor: fmtFecha(o.fechaSacrificio) }, { valor: fmtFecha(o.fechaVencimiento) }, { valor: o.kg, fmt: '#,##0.00' }));
  vacia();
  fila(lbl('TOTALES', { span: cols }));
  fila(lbl('ÓRDENES', { span: 2 }), lbl('PIEZAS', { span: 3 }), lbl('TOTAL (kg)', { span: 3 }));
  fila({ valor: r.totales.ordenes, span: 2, bold: true, size: 12 }, { valor: r.totales.unidades, span: 3, bold: true, size: 12 }, { valor: r.totales.kg, fmt: '#,##0.00', span: 3, bold: true, size: 12 });
  fila(lbl('OBSERVACIONES', { span: cols }));
  fila({ valor: '', span: cols, align: 'left', alto: 40 });
  pie(operario);
  return { nombre: `inventario-producto-${r.producto.codigo}.xlsx`, anchos: ANCHOS, filas };
}

export const generarInventarioProductoExcel = (r: NivelOrdenes, operario: string) => escribirXlsx(hojaInventarioProducto(r, operario));

/* ── 2.0: exportación genérica por nivel (clientes, productos, órdenes, canastillas, kardex,
 * a una fecha, comparación) y textos para WhatsApp. ── */

type Align = 'left' | 'center' | 'right';
export interface ColumnaTabla {
  titulo: string;
  /** Ancho en caracteres de Excel; en PDF se reparte proporcional. */
  ancho: number;
  align?: Align;
  /** Formato numérico de Excel; los valores numéricos van como número. */
  fmt?: string;
}
export type CeldaTabla = string | number | null;
export interface TablaExport {
  titulo: string;
  /** Líneas de contexto bajo el título (cliente, fecha, filtros). */
  contexto: string[];
  /** Tarjetas de resumen (etiqueta → valor). */
  resumen?: [string, string][];
  columnas: ColumnaTabla[];
  filas: CeldaTabla[][];
  totales?: CeldaTabla[];
  nombre: string;
  pestana?: string;
  horizontal?: boolean;
}

const kg1 = (n: number) => `${n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
const kgTxt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ent = (n: number) => n.toLocaleString('es-CO');
const soloFecha = (iso: string | null) => (iso ? fmtFecha(iso.slice(0, 10)) : '—');
const celdaTxt = (c: CeldaTabla, col: ColumnaTabla) => (c == null ? '—' : typeof c === 'number' ? (col.fmt ? num(c, (col.fmt.split('.')[1] ?? '').length) : ent(c)) : c);

export async function generarTablaPdf(t: TablaExport, operario: string) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf(t.horizontal ? 'landscape' : 'portrait');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[t.titulo]] });
  autoTable(doc, { ...base, startY: finalY(doc), styles: { ...base.styles, halign: 'left' }, body: t.contexto.map((c) => [c]) });
  if (t.resumen?.length) {
    const r = t.resumen;
    const porFila = Math.min(6, r.length);
    const body: unknown[][] = [];
    for (let i = 0; i < r.length; i += porFila) {
      const grupo = r.slice(i, i + porFila);
      body.push(grupo.map(([k]) => ({ content: k, styles: lbl })), grupo.map(([, v]) => ({ content: v, styles: { fontStyle: 'bold' } })));
    }
    autoTable(doc, { ...base, startY: finalY(doc) + 2, body: body as never });
  }
  const anchoTotal = t.columnas.reduce((s, c) => s + c.ancho, 0);
  const util = (t.horizontal ? 277 : 190) - 0;
  const columnStyles: Record<number, Record<string, unknown>> = {};
  t.columnas.forEach((c, k) => (columnStyles[k] = { cellWidth: Math.max(8, (c.ancho / anchoTotal) * util), halign: c.align ?? (c.fmt ? 'right' : 'center') }));
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    headStyles: cabecera,
    showHead: 'everyPage',
    head: [t.columnas.map((c) => c.titulo)],
    columnStyles: columnStyles as never,
    body: t.filas.map((f) => f.map((c, k) => celdaTxt(c, t.columnas[k]))),
    foot: t.totales ? [t.totales.map((c, k) => celdaTxt(c, t.columnas[k]))] : undefined,
    footStyles: { fontStyle: 'bold', fillColor: GRAY, textColor: 20 },
  });
  pie(operario);
  return { doc, nombre: `${t.nombre}.pdf` };
}

export function hojaTabla(t: TablaExport, operario: string): HojaSacrificio {
  const cols = Math.max(t.columnas.length, 4);
  const h = constructorHoja(cols);
  h.fila({ valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols, bold: true });
  h.fila(h.lbl(t.titulo, { span: cols, size: 13 }));
  for (const c of t.contexto) h.fila({ valor: c, span: cols, align: 'left' });
  if (t.resumen?.length) {
    h.vacia();
    const porFila = Math.min(cols, t.resumen.length);
    const span = Math.floor(cols / porFila);
    for (let i = 0; i < t.resumen.length; i += porFila) {
      const grupo = t.resumen.slice(i, i + porFila);
      h.fila(...grupo.map(([k]) => h.lbl(k, { span })));
      h.fila(...grupo.map(([, v]) => ({ valor: v, span, bold: true })));
    }
  }
  h.vacia();
  h.fila(...t.columnas.map((c) => h.lbl(c.titulo)));
  for (const f of t.filas) h.fila(...f.map((c, k) => ({ valor: c ?? '', align: t.columnas[k].align ?? (t.columnas[k].fmt ? 'right' : 'center'), fmt: typeof c === 'number' ? t.columnas[k].fmt : undefined })) as Parameters<typeof h.fila>);
  if (t.totales) h.fila(...t.totales.map((c, k) => ({ valor: c ?? '', bold: true, align: t.columnas[k].align ?? (t.columnas[k].fmt ? 'right' : 'center'), fmt: typeof c === 'number' ? t.columnas[k].fmt : undefined })) as Parameters<typeof h.fila>);
  h.pie(operario);
  const anchos = t.columnas.map((c) => c.ancho);
  while (anchos.length < cols) anchos.push(10);
  return { nombre: `${t.nombre}.xlsx`, pestana: t.pestana ?? 'Inventario', anchos, filas: h.filas, horizontal: t.horizontal };
}
export const generarTablaExcel = (t: TablaExport, operario: string) => escribirXlsx(hojaTabla(t, operario));

const KG = '#,##0.00';
const resumenCeldas = (r: ResumenInv): [string, string][] => [
  ['Kg', kgTxt(r.kg)],
  ['Piezas', ent(r.unidades)],
  ['Canastillas', ent(r.canastillas)],
  ['Vencidas', `${ent(r.vencidas.unidades)} · ${kg1(r.vencidas.kg)}`],
  ['Por vencer (≤ 3 d)', `${ent(r.porVencer.unidades)} · ${kg1(r.porVencer.kg)}`],
  ['Sin fecha', `${ent(r.sinFecha.unidades)} · ${kg1(r.sinFecha.kg)}`],
  ['Edad prom. / máx.', `${r.edadProm ?? '—'} / ${r.edadMax ?? '—'} d`],
  ['> 15 días', `${ent(r.viejas.unidades)} · ${kg1(r.viejas.kg)}`],
  ['Desposte', kg1(r.tipos.desposte.kg)],
  ['Acondicionamiento', kg1(r.tipos.acondicionamiento.kg)],
  ['Recibo posta', kg1(r.tipos.posta.kg)],
  ['Próximo vencimiento', soloFecha(r.proximoVencimiento)],
];
const existenciaAl = (iso: string) => `Existencia al ${fechaHora(iso)}`;
const clienteDe = (c: { nit: string | null; concepto: string }) => `Cliente: ${c.nit ? `${c.nit} - ` : ''}${c.concepto}`;

export function tablaClientes(d: NivelClientes, filas = d.clientes): TablaExport {
  return {
    titulo: 'INVENTARIO GENERAL DE PRODUCTOS · POR CLIENTE',
    contexto: [existenciaAl(d.generadoAt)],
    resumen: resumenCeldas(d.resumen),
    columnas: [{ titulo: 'No.', ancho: 5 }, { titulo: 'Cliente', ancho: 36, align: 'left' }, { titulo: 'Productos', ancho: 10 }, { titulo: 'Piezas', ancho: 10 }, { titulo: 'Kg', ancho: 14, fmt: KG }, { titulo: 'Canast.', ancho: 9 }, { titulo: 'Bodegas', ancho: 30, align: 'left' }, { titulo: 'Vencidas kg', ancho: 12, fmt: KG }, { titulo: 'Por vencer kg', ancho: 12, fmt: KG }, { titulo: 'Sin fecha kg', ancho: 12, fmt: KG }, { titulo: '> 15 d kg', ancho: 12, fmt: KG }, { titulo: 'Edad prom.', ancho: 9 }, { titulo: 'Edad máx.', ancho: 9 }, { titulo: 'Próx. venc.', ancho: 12 }],
    filas: filas.map((c, k) => [pad(k + 1, filas.length), `${c.nit ? `${c.nit} - ` : ''}${c.cliente}`, c.productos, c.unidades, c.kg, c.canastillas, c.bodegas.map((b) => `${b.bodega} (${kg1(b.kg)})`).join(', '), c.vencidas.kg, c.porVencer.kg, c.sinFecha.kg, c.viejas.kg, c.edadProm, c.edadMax, soloFecha(c.proximoVencimiento)]),
    totales: ['', `Totales · ${filas.length} clientes`, filas.reduce((s, c) => s + c.productos, 0), filas.reduce((s, c) => s + c.unidades, 0), filas.reduce((s, c) => s + c.kg, 0), filas.reduce((s, c) => s + c.canastillas, 0), '', filas.reduce((s, c) => s + c.vencidas.kg, 0), filas.reduce((s, c) => s + c.porVencer.kg, 0), filas.reduce((s, c) => s + c.sinFecha.kg, 0), filas.reduce((s, c) => s + c.viejas.kg, 0), '', '', ''],
    nombre: `inventario-clientes-${d.fecha}`,
    pestana: 'Clientes',
    horizontal: true,
  };
}

export function tablaProductos(d: NivelProductos, filas = d.productos): TablaExport {
  return {
    titulo: 'INVENTARIO GENERAL DE PRODUCTOS · POR PRODUCTO',
    contexto: [clienteDe(d.cliente), existenciaAl(d.generadoAt)],
    resumen: resumenCeldas(d.resumen),
    columnas: [{ titulo: 'No.', ancho: 5 }, { titulo: 'Código', ancho: 9 }, { titulo: 'Producto', ancho: 34, align: 'left' }, { titulo: 'Órdenes', ancho: 8 }, { titulo: 'Piezas', ancho: 9 }, { titulo: 'Kg', ancho: 12, fmt: KG }, { titulo: 'Canast.', ancho: 8 }, { titulo: 'Bodegas', ancho: 28, align: 'left' }, { titulo: 'Vencidas kg', ancho: 11, fmt: KG }, { titulo: 'Por vencer kg', ancho: 11, fmt: KG }, { titulo: 'Próx. venc.', ancho: 11 }, { titulo: 'Edad prom.', ancho: 8 }, { titulo: 'Edad máx.', ancho: 8 }, { titulo: 'Salida 7 d kg', ancho: 11, fmt: KG }, { titulo: 'Cobertura d', ancho: 9 }, { titulo: 'Últ. salida', ancho: 11 }, { titulo: 'Avisos', ancho: 36, align: 'left' }],
    filas: filas.map((p, k) => [pad(k + 1, filas.length), p.codigo, p.producto, p.ordenes, p.unidades, p.kg, p.canastillas, p.porBodega.map((b) => `${b.bodega} (${kg1(b.kg)})`).join(', '), p.vencidasKg, p.porVencerKg, soloFecha(p.proximoVencimiento), p.edadProm, p.edadMax, p.salida7Kg, p.cobertura, soloFecha(p.ultimaSalida), p.avisos.map((a) => a.texto).join(' · ')]),
    totales: ['', '', `Totales · ${filas.length} productos`, filas.reduce((s, p) => s + p.ordenes, 0), filas.reduce((s, p) => s + p.unidades, 0), filas.reduce((s, p) => s + p.kg, 0), filas.reduce((s, p) => s + p.canastillas, 0), '', filas.reduce((s, p) => s + p.vencidasKg, 0), filas.reduce((s, p) => s + p.porVencerKg, 0), '', '', '', filas.reduce((s, p) => s + p.salida7Kg, 0), '', '', ''],
    nombre: `inventario-${d.cliente.concepto.replace(/\s+/g, '-')}-${d.fecha}`,
    pestana: 'Productos',
    horizontal: true,
  };
}

export function tablaOrdenes(d: NivelOrdenes, filas = d.ordenes): TablaExport {
  return {
    titulo: `INVENTARIO POR ORDEN · ${d.producto.codigo} - ${d.producto.nombre}`,
    contexto: [clienteDe(d.cliente), existenciaAl(d.generadoAt), `Rotación 7 días: ${kg1(d.rotacion.salida7Kg)} (${ent(d.rotacion.salida7Unds)} pzas) · cobertura ${d.rotacion.cobertura ?? '—'} d · última salida ${soloFecha(d.rotacion.ultimaSalida)} · última entrada ${soloFecha(d.rotacion.ultimaEntrada)}`],
    resumen: resumenCeldas(d.resumen),
    columnas: [{ titulo: 'FEFO', ancho: 6 }, { titulo: 'Orden', ancho: 12 }, { titulo: 'Origen', ancho: 16 }, { titulo: 'Cliente orden', ancho: 24, align: 'left' }, { titulo: 'Bodegas', ancho: 26, align: 'left' }, { titulo: 'Piezas', ancho: 8 }, { titulo: 'Kg', ancho: 12, fmt: KG }, { titulo: 'Canast.', ancho: 8 }, { titulo: 'F. sacrificio', ancho: 11 }, { titulo: 'F. producción', ancho: 11 }, { titulo: 'F. vencimiento', ancho: 11 }, { titulo: 'Días', ancho: 6 }, { titulo: 'Edad prom.', ancho: 8 }, { titulo: 'Estado', ancho: 14 }],
    filas: filas.map((o) => [o.fefo, o.orden, TIPO_EXISTENCIA[o.tipo], o.ordenCliente + (o.otroCliente ? ' (otro cliente)' : ''), o.porBodega.map((b) => `${b.bodega} (${kg1(b.kg)})`).join(', '), o.unidades, o.kg, o.canastillas, fmtFecha(o.fechaSacrificio), fmtFecha(o.fechaProduccion), fmtFecha(o.fechaVencimiento), o.dias, o.edadProm, o.dias == null ? 'Sin fecha' : o.dias < 0 ? 'Vencida' : o.dias <= 3 ? 'Por vencer' : 'Vigente']),
    totales: ['', `Totales · ${filas.length} órdenes`, '', '', '', filas.reduce((s, o) => s + o.unidades, 0), filas.reduce((s, o) => s + o.kg, 0), filas.reduce((s, o) => s + o.canastillas, 0), '', '', '', '', '', ''],
    nombre: `inventario-ordenes-${d.producto.codigo}-${d.fecha}`,
    pestana: 'Órdenes',
    horizontal: true,
  };
}

export function tablaEmpaques(d: NivelEmpaques, filas = d.empaques): TablaExport {
  return {
    titulo: `CANASTILLAS EN EXISTENCIA · ${d.orden} · ${d.producto.codigo} - ${d.producto.nombre}`,
    contexto: [clienteDe(d.cliente), existenciaAl(d.generadoAt)],
    resumen: resumenCeldas(d.resumen),
    columnas: [{ titulo: 'FEFO', ancho: 6 }, { titulo: 'Barcode canastilla', ancho: 20 }, { titulo: 'Origen', ancho: 16 }, { titulo: 'Bodega', ancho: 26, align: 'left' }, { titulo: 'Piezas', ancho: 8 }, { titulo: 'Kg', ancho: 12, fmt: KG }, { titulo: 'Entró a bodega', ancho: 16 }, { titulo: 'Edad d', ancho: 7 }, { titulo: 'F. vencimiento', ancho: 12 }, { titulo: 'Días', ancho: 6 }, { titulo: 'Recorrido TBB', ancho: 40, align: 'left' }],
    filas: filas.map((e) => [e.fefo, e.codigo ?? '—', TIPO_EXISTENCIA[e.tipo], e.bodega, e.unidades, e.kg, !e.entradaAt ? '—' : e.tipo === 'posta' ? soloFecha(e.entradaAt) : fechaHora(e.entradaAt), e.edad, fmtFecha(e.fechaVencimiento), e.dias, e.recorrido.map((r) => `TBB${r.tbb} ${soloFecha(r.fecha)}: ${r.origen} → ${r.destino}`).join(' · ') || '—']),
    totales: ['', `Totales · ${filas.length} canastillas`, '', '', filas.reduce((s, e) => s + e.unidades, 0), filas.reduce((s, e) => s + e.kg, 0), '', '', '', '', ''],
    nombre: `inventario-canastillas-${d.orden}-${d.producto.codigo}`,
    pestana: 'Canastillas',
    horizontal: true,
  };
}

export const CLASE_MOV: Record<KardexInv['movimientos'][number]['clase'], string> = { entrada: 'Entrada', despacho: 'Despacho', proceso: 'Proceso', eliminacion: 'Eliminación', tbb: 'Traslado' };

export function tablaKardex(k: KardexInv, producto?: string): TablaExport {
  return {
    titulo: `KARDEX DE INVENTARIO · ${producto ?? 'TODOS LOS PRODUCTOS'} · ÚLTIMOS ${k.dias} DÍAS`,
    contexto: [clienteDe(k.cliente), `Generado ${fechaHora(k.generadoAt)}`, 'El saldo por día se reconstruye hacia atrás desde la existencia actual (estimado).'],
    resumen: [
      ['Entradas', kg1(k.totales.entradasKg)],
      ['Despachos', kg1(k.totales.despachoKg)],
      ['A proceso', kg1(k.totales.procesoKg)],
      ['Eliminado', kg1(k.totales.eliminadoKg)],
      ['Traslados', kg1(k.totales.tbbKg)],
      ['Movimientos', ent(k.totales.movimientos)],
    ],
    columnas: [{ titulo: 'Fecha', ancho: 16 }, { titulo: 'Clase', ancho: 12 }, { titulo: 'Producto', ancho: 32, align: 'left' }, { titulo: 'Piezas', ancho: 8 }, { titulo: 'Kg', ancho: 12, fmt: KG }, { titulo: 'Referencia', ancho: 14 }, { titulo: 'Detalle', ancho: 40, align: 'left' }],
    filas: k.movimientos.map((m) => [fechaHora(m.fecha), CLASE_MOV[m.clase], `${m.productoCodigo} - ${m.producto}`, m.unidades, m.clase === 'entrada' ? m.kg : -m.kg, m.referencia, m.detalle]),
    totales: [`${k.movimientos.length} movimientos`, '', '', k.movimientos.reduce((s, m) => s + m.unidades, 0), k.totales.entradasKg - k.totales.despachoKg - k.totales.procesoKg - k.totales.eliminadoKg, '', ''],
    nombre: `kardex-${k.cliente.concepto.replace(/\s+/g, '-')}-${k.codigo ?? 'todos'}-${k.fecha}`,
    pestana: 'Kardex',
    horizontal: true,
  };
}

export function tablaAFecha(a: InventarioAFecha): TablaExport {
  return {
    titulo: `INVENTARIO AL CIERRE DEL ${fmtFecha(a.fecha)}`,
    contexto: [clienteDe(a.cliente), 'Reconstruido con las entradas y salidas registradas hasta las 23:59 de ese día.'],
    columnas: [{ titulo: 'No.', ancho: 5 }, { titulo: 'Código', ancho: 9 }, { titulo: 'Producto', ancho: 40, align: 'left' }, { titulo: 'Piezas', ancho: 10 }, { titulo: 'Kg', ancho: 14, fmt: KG }],
    filas: a.productos.map((p, k) => [pad(k + 1, a.productos.length), p.codigo, p.producto, p.unidades, p.kg]),
    totales: ['', '', `Totales · ${a.totales.productos} productos`, a.totales.unidades, a.totales.kg],
    nombre: `inventario-${a.cliente.concepto.replace(/\s+/g, '-')}-al-${a.fecha}`,
    pestana: `Al ${a.fecha}`,
  };
}

export function tablaComparar(c: ComparacionInv): TablaExport {
  return {
    titulo: `COMPARACIÓN DE INVENTARIO · ${fmtFecha(c.fechaA)} vs ${fmtFecha(c.fechaB)}`,
    contexto: [clienteDe(c.cliente), 'Existencia al cierre de cada día; la diferencia es B − A.'],
    resumen: [
      [`Kg al ${fmtFecha(c.fechaA)}`, kgTxt(c.totales.a.kg)],
      [`Kg al ${fmtFecha(c.fechaB)}`, kgTxt(c.totales.b.kg)],
      ['Diferencia kg', kgTxt(c.totales.difKg)],
      ['Diferencia piezas', ent(c.totales.difUnidades)],
    ],
    columnas: [{ titulo: 'Código', ancho: 9 }, { titulo: 'Producto', ancho: 38, align: 'left' }, { titulo: `Pzas ${c.fechaA}`, ancho: 10 }, { titulo: `Kg ${c.fechaA}`, ancho: 13, fmt: KG }, { titulo: `Pzas ${c.fechaB}`, ancho: 10 }, { titulo: `Kg ${c.fechaB}`, ancho: 13, fmt: KG }, { titulo: 'Dif. pzas', ancho: 10 }, { titulo: 'Dif. kg', ancho: 13, fmt: KG }],
    filas: c.filas.map((f) => [f.codigo, f.producto, f.a.unidades, f.a.kg, f.b.unidades, f.b.kg, f.difUnidades, f.difKg]),
    totales: ['', `Totales · ${c.filas.length} productos`, c.totales.a.unidades, c.totales.a.kg, c.totales.b.unidades, c.totales.b.kg, c.totales.difUnidades, c.totales.difKg],
    nombre: `comparacion-inventario-${c.fechaA}-${c.fechaB}`,
    pestana: 'Comparación',
    horizontal: true,
  };
}

/** Resumen corto del inventario de todos los clientes para WhatsApp. */
export function textoWhatsAppClientes(d: NivelClientes) {
  const r = d.resumen;
  const lineas = [`*Inventario de productos · ${fechaHora(d.generadoAt)}*`, `Total: ${kg1(r.kg)} · ${ent(r.unidades)} pzas · ${ent(r.canastillas)} canastillas · ${d.clientes.length} clientes`];
  if (r.vencidas.kg) lineas.push(`🔴 Vencidas: ${kg1(r.vencidas.kg)} (${ent(r.vencidas.unidades)} pzas)`);
  if (r.porVencer.kg) lineas.push(`🟠 Vencen en ≤ ${d.diasPorVencer} d: ${kg1(r.porVencer.kg)} (${ent(r.porVencer.unidades)} pzas)`);
  if (r.viejas.kg) lineas.push(`⏳ > ${d.diasViejo} días en bodega: ${kg1(r.viejas.kg)}`);
  if (r.sinFecha.kg) lineas.push(`⚠ Sin fecha de vencimiento: ${kg1(r.sinFecha.kg)}`);
  lineas.push('', '*Por cliente:*');
  for (const c of d.clientes.slice(0, 15)) lineas.push(`• ${c.cliente}: ${kg1(c.kg)} · ${ent(c.unidades)} pzas${c.vencidas.kg ? ` · 🔴 ${kg1(c.vencidas.kg)}` : ''}${c.porVencer.kg ? ` · 🟠 ${kg1(c.porVencer.kg)}` : ''}`);
  if (d.clientes.length > 15) lineas.push(`… y ${d.clientes.length - 15} clientes más`);
  return lineas.join('\n');
}

/** Inventario del día de un cliente para WhatsApp: totales, alertas y productos con más kg o en riesgo. */
export function textoWhatsAppProductos(d: NivelProductos, filas = d.productos) {
  const r = d.resumen;
  const lineas = [`*Inventario ${d.cliente.concepto} · ${fechaHora(d.generadoAt)}*`, `Total: ${kg1(r.kg)} · ${ent(r.unidades)} pzas · ${ent(r.canastillas)} canastillas · ${filas.length} productos · ${r.bodegas} bodega(s)`];
  if (r.vencidas.kg) lineas.push(`🔴 Vencidas: ${kg1(r.vencidas.kg)} (${ent(r.vencidas.unidades)} pzas)`);
  if (r.porVencer.kg) lineas.push(`🟠 Vencen en ≤ ${d.diasPorVencer} d: ${kg1(r.porVencer.kg)} (${ent(r.porVencer.unidades)} pzas)`);
  if (r.viejas.kg) lineas.push(`⏳ > ${d.diasViejo} días en bodega: ${kg1(r.viejas.kg)} · edad máx. ${r.edadMax} d`);
  if (r.sinFecha.kg) lineas.push(`⚠ Sin fecha de vencimiento: ${kg1(r.sinFecha.kg)}`);
  const riesgo = filas.filter((p) => p.vencidasKg > 0 || p.porVencerKg > 0);
  if (riesgo.length) {
    lineas.push('', '*En riesgo (vencidas / por vencer):*');
    for (const p of riesgo.slice(0, 12)) lineas.push(`• ${p.codigo} ${p.producto}: ${p.vencidasKg ? `🔴 ${kg1(p.vencidasKg)} ` : ''}${p.porVencerKg ? `🟠 ${kg1(p.porVencerKg)} ` : ''}· vence ${soloFecha(p.proximoVencimiento)} · ${p.bodegas.join(', ')}`);
    if (riesgo.length > 12) lineas.push(`… y ${riesgo.length - 12} productos más`);
  }
  const sinSalida = filas.filter((p) => p.sinSalida7);
  if (sinSalida.length) lineas.push('', `🛑 Sin salida en 7 días: ${sinSalida.length} producto(s) · ${kg1(sinSalida.reduce((s, p) => s + p.kg, 0))}`);
  const fefo = filas.filter((p) => p.fefoRoto > 0);
  if (fefo.length) lineas.push(`⚠ FEFO roto en ${fefo.length} producto(s): ${fefo.slice(0, 3).map((p) => p.producto).join(', ')}`);
  lineas.push('', '*Mayor existencia:*');
  for (const p of [...filas].sort((a, b) => b.kg - a.kg).slice(0, 8)) lineas.push(`• ${p.codigo} ${p.producto}: ${kg1(p.kg)} · ${ent(p.unidades)} pzas · cobertura ${p.cobertura ?? '—'} d`);
  return lineas.join('\n');
}
