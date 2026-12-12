import type { InformeMermaFrio, OrdenMermaFrio, PiezaMermaFrio } from './api';
import { constructorHoja, escribirXlsx, type Celda, type HojaSacrificio } from './sacrificio-excel';

/* Informe desposte → "REPORTE CONTROL MERMAS Y FRÍO" de FrigoAPP con todas las órdenes del filtro
 * (las canales que cada OD trasladó a la sala, pieza por pieza) en un solo Excel:
 *  - Por remisión: cada OP-OD por separado (sus datos combinados), con su TOTAL y GRAN TOTAL.
 *  - Total: una sola tabla plana, una fila por canal con todos los datos, y el total general.
 * El nombre del archivo lleva el rango de fechas filtrado. */

const COLUMNAS = [
  'FECHA', 'HORA', 'No. ORDEN', 'CLIENTE', 'DESTINO', 'DIRECCIÓN', 'CIUDAD', 'LOTE', 'BENEFICIO', 'CÓDIGO', 'TURNO', 'BARCODE', 'PRODUCTO',
  'PESO\nCALIENTE(kg)', 'PESO\nFRÍO(kg)', 'MERMA\n(kg)', 'MERMA\n(%)', '$ DÍA/FRÍO', 'CANT.\n(DÍAS)', 'SUBTOTAL($)',
];
const ANCHOS = [11, 9, 13, 26, 24, 16, 18, 9, 11, 11, 7, 13, 30, 11, 10, 9, 8, 11, 8, 12];
/** Columnas de la orden (de FECHA a CIUDAD): en el reporte por remisión van combinadas. */
const COLS_ORDEN = 7;
/** Columnas antes de los pesos (las que cubre la etiqueta de los totales). */
const COLS_ANTES_PESOS = 13;

// Destino de la OD: la sala de proceso de la planta (igual que FrigoAPP).
const DESTINO = 'DESPACHO DE M.P A PROCESO';
const DIRECCION = 'SALA DE PROCESO';
const CIUDAD = 'MALAMBO / ATLÁNTICO';
/** Tarifa de frío por día: aún no hay tarifa en SIGPRO (FrigoAPP también la deja en 0). */
const TARIFA_DIA_FRIO = 0;

const KG = '#,##0.00';
const PESOS = '"$"#,##0.00';

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Rango para el título y el nombre del archivo. */
const rangoTexto = (r: InformeMermaFrio) => (r.desde === r.hasta ? `DEL ${fmtFecha(r.desde)}` : `DEL ${fmtFecha(r.desde)} AL ${fmtFecha(r.hasta)}`);
const rangoArchivo = (r: InformeMermaFrio) => (r.desde === r.hasta ? r.desde : `${r.desde}_al_${r.hasta}`);

interface Suma {
  canales: number;
  calienteKg: number;
  frioKg: number;
  /** Caliente de las piezas que ya tienen peso en frío (base de la merma). */
  calienteConFrio: number;
  subtotal: number;
}
const sumaVacia = (): Suma => ({ canales: 0, calienteKg: 0, frioKg: 0, calienteConFrio: 0, subtotal: 0 });
function sumar(s: Suma, p: PiezaMermaFrio) {
  s.canales++;
  s.calienteKg += p.calienteKg;
  if (p.frioKg != null) {
    s.frioKg += p.frioKg;
    s.calienteConFrio += p.calienteKg;
  }
  s.subtotal += p.dias * TARIFA_DIA_FRIO;
}
const totalesOrden = (o: OrdenMermaFrio) => o.piezas.reduce((s, p) => (sumar(s, p), s), sumaVacia());

/** Celdas de la orden (FECHA … CIUDAD). */
const celdasOrden = (o: OrdenMermaFrio, primera: PiezaMermaFrio | undefined, extra: Partial<Celda> = {}): Celda[] => [
  { valor: fmtFecha(o.fecha), ...extra },
  { valor: primera ? hora(primera.at) : '—', ...extra },
  { valor: o.orden, bold: true, ...extra },
  { valor: o.cliente, ...extra },
  { valor: DESTINO, ...extra },
  { valor: DIRECCION, ...extra },
  { valor: CIUDAD, ...extra },
];

/** Celdas de la pieza (LOTE … SUBTOTAL). */
const celdasPieza = (p: PiezaMermaFrio): Celda[] => [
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

/** Fila de totales: etiqueta sobre las columnas de datos y las sumas bajo los pesos. */
function celdasTotal(etiqueta: string, s: Suma, grande = false): Celda[] {
  const merma = s.calienteConFrio ? r2(s.calienteConFrio - s.frioKg) : null;
  const estilo = { bold: true, label: grande };
  return [
    { valor: etiqueta, span: COLS_ANTES_PESOS, align: 'right', ...estilo },
    { valor: r2(s.calienteKg), fmt: KG, align: 'right', ...estilo },
    { valor: s.calienteConFrio ? r2(s.frioKg) : null, fmt: KG, align: 'right', ...estilo },
    { valor: merma, fmt: KG, align: 'right', ...estilo },
    { valor: merma == null ? null : r2((merma / s.calienteConFrio) * 100), fmt: '0.00', align: 'right', ...estilo },
    { valor: '', span: 2, ...estilo },
    { valor: r2(s.subtotal), fmt: PESOS, align: 'right', ...estilo },
  ];
}

function inicioHoja(r: InformeMermaFrio, subtitulo: string) {
  const cols = ANCHOS.length;
  const h = constructorHoja(cols);
  const centro = cols - 6;
  h.fila({ valor: '', span: 3, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: centro, bold: true }, { valor: '', span: 3, rowSpan: 4 });
  h.fila({ valor: 'NIT. 830.505.537-2', span: centro, bold: true });
  h.fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: centro, bold: true });
  h.fila({ valor: 'MALAMBO - ATLÁNTICO', span: centro, bold: true });
  h.fila(h.lbl(`REPORTE CONTROL MERMAS Y FRÍO ${rangoTexto(r)}`, { span: cols, size: 14 }));
  h.fila(h.lbl(`${subtitulo}${r.cliente ? ` · CLIENTE: ${r.cliente}` : ' · TODOS LOS CLIENTES'}`, { span: cols, size: 10 }));
  h.vacia();
  h.fila(...COLUMNAS.map((c) => h.lbl(c)));
  return h;
}

/** Por remisión: cada OP-OD con sus datos combinados, su TOTAL y el GRAN TOTAL al final. */
export function hojaMermaFrioPorRemision(r: InformeMermaFrio, operario: string): HojaSacrificio {
  const h = inicioHoja(r, 'DETALLADO POR REMISIÓN (OP-OD)');
  const gran = sumaVacia();
  for (const o of r.ordenes) {
    const n = o.piezas.length;
    if (n === 0) {
      h.fila(...celdasOrden(o, undefined), { valor: 'Sin canales trasladadas a sala', span: ANCHOS.length - COLS_ORDEN, align: 'left' });
    }
    o.piezas.forEach((p, i) => {
      h.fila(...(i === 0 ? celdasOrden(o, p, { rowSpan: n }) : []), ...celdasPieza(p));
      sumar(gran, p);
    });
    h.fila(...celdasTotal(`TOTAL ${o.orden} · ${n} ${n === 1 ? 'CANAL' : 'CANALES'}:`, totalesOrden(o)));
  }
  h.fila(...celdasTotal(`GRAN TOTAL · ${r.ordenes.length} ${r.ordenes.length === 1 ? 'ORDEN' : 'ÓRDENES'} · ${gran.canales} CANALES:`, gran, true));
  h.pie(operario);
  return { nombre: `reporte-mermas-frio-por-remision_${rangoArchivo(r)}.xlsx`, anchos: ANCHOS, filas: h.filas, pestana: 'Por remisión', horizontal: true };
}

/** Total: una fila por canal con todos los datos de su orden repetidos, y el total general. */
export function hojaMermaFrioTotal(r: InformeMermaFrio, operario: string): HojaSacrificio {
  const h = inicioHoja(r, 'INFORME TOTAL');
  const gran = sumaVacia();
  for (const o of r.ordenes) {
    for (const p of o.piezas) {
      h.fila(...celdasOrden(o, p), ...celdasPieza(p));
      sumar(gran, p);
    }
  }
  h.fila(...celdasTotal(`TOTAL · ${r.ordenes.length} ${r.ordenes.length === 1 ? 'ORDEN' : 'ÓRDENES'} · ${gran.canales} CANALES:`, gran, true));
  h.pie(operario);
  return { nombre: `reporte-mermas-frio-total_${rangoArchivo(r)}.xlsx`, anchos: ANCHOS, filas: h.filas, pestana: 'Total', horizontal: true };
}

export const generarMermaFrioPorRemisionExcel = (r: InformeMermaFrio, operario: string) => escribirXlsx(hojaMermaFrioPorRemision(r, operario));
export const generarMermaFrioTotalExcel = (r: InformeMermaFrio, operario: string) => escribirXlsx(hojaMermaFrioTotal(r, operario));
