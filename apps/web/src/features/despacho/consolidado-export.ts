import { constructorHoja, escribirXlsx, type Celda, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import type { ConsolidadoCanales, ConsolidadoProductos, DetalleDCPosta, ItemDCPosta, OrdenConsolidadoCanales, PiezaConsolidado } from './api';

/* Despacho → Informes: consolidados en Excel de TODAS las órdenes del filtro (fechas y cliente),
 * en dos presentaciones, como los "x fecha" de FrigoAPP:
 *  - Por remisión (icono X): cada orden por separado, con sus datos combinados, su TOTAL y un
 *    GRAN TOTAL al final.
 *  - Total (icono XT): una sola tabla plana, una fila por pieza/empaque con todos los datos.
 * Canal caliente y Canal fría: "REPORTE CONTROL MERMAS Y FRÍO" (pieza por pieza).
 * Productos: "REPORTE DESPACHO DE PRODUCTOS" (empaque por empaque).
 * El nombre del archivo lleva el rango de fechas filtrado. */

const KG = '#,##0.00';
const PESOS = '"$"#,##0.00';
/** Tarifa de frío por día: aún no hay tarifa en SIGPRO (FrigoAPP también la deja en 0). */
const TARIFA_DIA_FRIO = 0;

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
const r2 = (n: number) => Math.round(n * 100) / 100;
const rangoTexto = (r: { desde: string; hasta: string }) => (r.desde === r.hasta ? `DEL ${fmtFecha(r.desde)}` : `DEL ${fmtFecha(r.desde)} AL ${fmtFecha(r.hasta)}`);
const rangoArchivo = (r: { desde: string; hasta: string }) => (r.desde === r.hasta ? r.desde : `${r.desde}_al_${r.hasta}`);
const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

function encabezado(h: ReturnType<typeof constructorHoja>, cols: number, titulo: string, subtitulo: string) {
  const centro = cols - 6;
  h.fila({ valor: '', span: 3, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: centro, bold: true }, { valor: '', span: 3, rowSpan: 4 });
  h.fila({ valor: 'NIT. 830.505.537-2', span: centro, bold: true });
  h.fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: centro, bold: true });
  h.fila({ valor: 'MALAMBO - ATLÁNTICO', span: centro, bold: true });
  h.fila(h.lbl(titulo, { span: cols, size: 14 }));
  h.fila(h.lbl(subtitulo, { span: cols, size: 10 }));
  h.vacia();
}
const subtituloDe = (modo: 'remision' | 'total', cliente: string | null) => `${modo === 'remision' ? 'DETALLADO POR REMISIÓN' : 'INFORME TOTAL'}${cliente ? ` · CLIENTE: ${cliente}` : ' · TODOS LOS CLIENTES'}`;

/* ---------------------------------- Canales ---------------------------------- */

const COLS_CANAL = [
  'FECHA', 'HORA', 'No. ORDEN', 'CLIENTE', 'DESTINO', 'DIRECCIÓN', 'CIUDAD', 'LOTE', 'BENEFICIO', 'CÓDIGO', 'TURNO', 'BARCODE', 'PRODUCTO',
  'PESO\nCALIENTE(kg)', 'PESO\nFRÍO(kg)', 'MERMA\n(kg)', 'MERMA\n(%)', '$ DÍA/FRÍO', 'CANT.\n(DÍAS)', 'SUBTOTAL($)',
];
const ANCHOS_CANAL = [11, 9, 14, 26, 24, 16, 18, 9, 11, 11, 7, 13, 30, 11, 10, 9, 8, 11, 8, 12];
const COLS_ORDEN_CANAL = 7;
const COLS_ANTES_PESOS_CANAL = 13;

interface SumaCanal { piezas: number; calienteKg: number; frioKg: number; calienteConFrio: number; subtotal: number }
const sumaCanalVacia = (): SumaCanal => ({ piezas: 0, calienteKg: 0, frioKg: 0, calienteConFrio: 0, subtotal: 0 });
function sumarCanal(s: SumaCanal, p: PiezaConsolidado) {
  s.piezas++;
  s.calienteKg += p.calienteKg;
  if (p.frioKg != null) {
    s.frioKg += p.frioKg;
    s.calienteConFrio += p.calienteKg;
  }
  s.subtotal += p.dias * TARIFA_DIA_FRIO;
}

const celdasOrdenCanal = (o: OrdenConsolidadoCanales, primera: PiezaConsolidado | undefined, extra: Partial<Celda> = {}): Celda[] => [
  { valor: fmtFecha(o.fecha), ...extra },
  { valor: primera ? hora(primera.at) : '—', ...extra },
  { valor: o.orden, bold: true, ...extra },
  { valor: o.cliente, ...extra },
  { valor: o.destino, ...extra },
  { valor: o.direccion ?? '—', ...extra },
  { valor: o.ciudad ?? '—', ...extra },
];
const celdasPieza = (p: PiezaConsolidado): Celda[] => [
  { valor: p.lote },
  { valor: fmtFecha(p.fechaSacrificio) },
  { valor: p.codigo ?? '—' },
  { valor: p.turno == null ? '—' : String(p.turno).padStart(3, '0') },
  { valor: p.barcode ?? '—' },
  { valor: p.producto, align: 'left' },
  { valor: p.calienteKg, fmt: KG, align: 'right' },
  { valor: p.frioKg, fmt: KG, align: 'right' },
  { valor: p.mermaKg, fmt: KG, align: 'right' },
  { valor: p.mermaPct, fmt: '0.00', align: 'right' },
  { valor: TARIFA_DIA_FRIO, fmt: PESOS, align: 'right' },
  { valor: p.dias },
  { valor: p.dias * TARIFA_DIA_FRIO, fmt: PESOS, align: 'right' },
];
function celdasTotalCanal(etiqueta: string, s: SumaCanal, grande = false): Celda[] {
  const merma = s.calienteConFrio ? r2(s.calienteConFrio - s.frioKg) : null;
  const estilo = { bold: true, label: grande };
  return [
    { valor: etiqueta, span: COLS_ANTES_PESOS_CANAL, align: 'right', ...estilo },
    { valor: r2(s.calienteKg), fmt: KG, align: 'right', ...estilo },
    { valor: s.calienteConFrio ? r2(s.frioKg) : null, fmt: KG, align: 'right', ...estilo },
    { valor: merma, fmt: KG, align: 'right', ...estilo },
    { valor: merma == null ? null : r2((merma / s.calienteConFrio) * 100), fmt: '0.00', align: 'right', ...estilo },
    { valor: '', span: 2, ...estilo },
    { valor: r2(s.subtotal), fmt: PESOS, align: 'right', ...estilo },
  ];
}

const TITULO_CANAL = { caliente: 'REPORTE DESPACHO DE CANAL CALIENTE', frio: 'REPORTE CONTROL MERMAS Y FRÍO' } as const;

export function hojaConsolidadoCanales(r: ConsolidadoCanales, operario: string, modo: 'remision' | 'total'): HojaSacrificio {
  const cols = ANCHOS_CANAL.length;
  const h = constructorHoja(cols);
  encabezado(h, cols, `${TITULO_CANAL[r.tipo]} ${rangoTexto(r)}`, subtituloDe(modo, r.cliente));
  h.fila(...COLS_CANAL.map((c) => h.lbl(c)));
  const gran = sumaCanalVacia();
  for (const o of r.ordenes) {
    const n = o.piezas.length;
    if (modo === 'remision' && n === 0) h.fila(...celdasOrdenCanal(o, undefined), { valor: 'Sin piezas pistoleadas', span: cols - COLS_ORDEN_CANAL, align: 'left' });
    o.piezas.forEach((p, i) => {
      h.fila(...(modo === 'total' ? celdasOrdenCanal(o, p) : i === 0 ? celdasOrdenCanal(o, p, { rowSpan: n }) : []), ...celdasPieza(p));
      sumarCanal(gran, p);
    });
    if (modo === 'remision') h.fila(...celdasTotalCanal(`TOTAL ${o.orden} · ${plural(n, 'PIEZA', 'PIEZAS')}:`, o.piezas.reduce((s, p) => (sumarCanal(s, p), s), sumaCanalVacia())));
  }
  h.fila(...celdasTotalCanal(`${modo === 'remision' ? 'GRAN TOTAL' : 'TOTAL'} · ${plural(r.ordenes.length, 'ORDEN', 'ÓRDENES')} · ${plural(gran.piezas, 'PIEZA', 'PIEZAS')}:`, gran, true));
  h.pie(operario);
  const base = r.tipo === 'frio' ? 'reporte-mermas-frio' : 'reporte-despacho-canal-caliente';
  return { nombre: `${base}-${modo === 'remision' ? 'por-remision' : 'total'}_${rangoArchivo(r)}.xlsx`, anchos: ANCHOS_CANAL, filas: h.filas, pestana: modo === 'remision' ? 'Por remisión' : 'Total', horizontal: true };
}

/* --------------------------------- Productos --------------------------------- */

const COLS_PROD = ['FECHA', 'HORA', 'No. ORDEN', 'CLIENTE', 'DESTINO', 'DIRECCIÓN', 'CIUDAD', 'REFERENCIA', 'TIENDA', 'BARCODE', 'CÓDIGO', 'PRODUCTO', 'LOTE', 'UNDS.', 'BRUTO(kg)', 'TARA(kg)', 'NETO(kg)', 'ETIQUETA(kg)'];
const ANCHOS_PROD = [11, 9, 12, 26, 24, 16, 18, 12, 22, 13, 9, 34, 9, 7, 10, 9, 10, 11];
const COLS_ORDEN_PROD = 7;
const COLS_ANTES_UNDS = 13;

interface SumaProd { empaques: number; unds: number; brutoKg: number; taraKg: number; kg: number; etiquetaKg: number }
const sumaProdVacia = (): SumaProd => ({ empaques: 0, unds: 0, brutoKg: 0, taraKg: 0, kg: 0, etiquetaKg: 0 });
function sumarProd(s: SumaProd, i: ItemDCPosta) {
  s.empaques++;
  s.unds += i.unds;
  s.brutoKg += i.brutoKg;
  s.taraKg += i.taraKg;
  s.kg += i.kg;
  s.etiquetaKg += i.etiquetaKg;
}
const celdasOrdenProd = (o: DetalleDCPosta, primera: ItemDCPosta | undefined, extra: Partial<Celda> = {}): Celda[] => [
  { valor: fmtFecha(o.fecha), ...extra },
  { valor: primera ? hora(primera.at) : '—', ...extra },
  { valor: o.orden, bold: true, ...extra },
  { valor: o.cliente.nombre, ...extra },
  { valor: o.destino.nombre, ...extra },
  { valor: o.destino.direccion ?? '—', ...extra },
  { valor: o.destino.ciudad ?? '—', ...extra },
];
const celdasItem = (i: ItemDCPosta): Celda[] => [
  { valor: i.ref ?? '—' },
  { valor: i.tienda ?? '—', align: 'left' },
  { valor: i.codigo },
  { valor: i.productoCodigo },
  { valor: i.producto, align: 'left' },
  { valor: i.lote ?? '—' },
  { valor: i.unds },
  { valor: i.brutoKg, fmt: KG, align: 'right' },
  { valor: i.taraKg, fmt: KG, align: 'right' },
  { valor: i.kg, fmt: KG, align: 'right' },
  { valor: i.etiquetaKg, fmt: KG, align: 'right' },
];
function celdasTotalProd(etiqueta: string, s: SumaProd, grande = false): Celda[] {
  const estilo = { bold: true, label: grande };
  return [
    { valor: etiqueta, span: COLS_ANTES_UNDS, align: 'right', ...estilo },
    { valor: s.unds, ...estilo },
    { valor: r2(s.brutoKg), fmt: KG, align: 'right', ...estilo },
    { valor: r2(s.taraKg), fmt: KG, align: 'right', ...estilo },
    { valor: r2(s.kg), fmt: KG, align: 'right', ...estilo },
    { valor: r2(s.etiquetaKg), fmt: KG, align: 'right', ...estilo },
  ];
}

export function hojaConsolidadoProductos(r: ConsolidadoProductos, operario: string, modo: 'remision' | 'total'): HojaSacrificio {
  const cols = ANCHOS_PROD.length;
  const h = constructorHoja(cols);
  encabezado(h, cols, `REPORTE DESPACHO DE PRODUCTOS ${rangoTexto(r)}`, subtituloDe(modo, r.cliente));
  h.fila(...COLS_PROD.map((c) => h.lbl(c)));
  const gran = sumaProdVacia();
  for (const o of r.ordenes) {
    const n = o.items.length;
    if (modo === 'remision' && n === 0) h.fila(...celdasOrdenProd(o, undefined), { valor: 'Sin empaques pistoleados', span: cols - COLS_ORDEN_PROD, align: 'left' });
    o.items.forEach((it, i) => {
      h.fila(...(modo === 'total' ? celdasOrdenProd(o, it) : i === 0 ? celdasOrdenProd(o, it, { rowSpan: n }) : []), ...celdasItem(it));
      sumarProd(gran, it);
    });
    if (modo === 'remision') h.fila(...celdasTotalProd(`TOTAL ${o.orden} · ${plural(n, 'EMPAQUE', 'EMPAQUES')}:`, o.items.reduce((s, it) => (sumarProd(s, it), s), sumaProdVacia())));
  }
  h.fila(...celdasTotalProd(`${modo === 'remision' ? 'GRAN TOTAL' : 'TOTAL'} · ${plural(r.ordenes.length, 'ORDEN', 'ÓRDENES')} · ${plural(gran.empaques, 'EMPAQUE', 'EMPAQUES')}:`, gran, true));
  h.pie(operario);
  return { nombre: `reporte-despacho-productos-${modo === 'remision' ? 'por-remision' : 'total'}_${rangoArchivo(r)}.xlsx`, anchos: ANCHOS_PROD, filas: h.filas, pestana: modo === 'remision' ? 'Por remisión' : 'Total', horizontal: true };
}

export const generarConsolidadoCanalesExcel = (r: ConsolidadoCanales, operario: string, modo: 'remision' | 'total') => escribirXlsx(hojaConsolidadoCanales(r, operario, modo));
export const generarConsolidadoProductosExcel = (r: ConsolidadoProductos, operario: string, modo: 'remision' | 'total') => escribirXlsx(hojaConsolidadoProductos(r, operario, modo));
