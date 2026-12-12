import autoTable from 'jspdf-autotable';
import type { FilaSacrificio, InformeSacrificio } from './api';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from './sacrificio-excel';
import { finalY, GRAY, iniciarPdf, num } from './sacrificio-export';

/* Informe sacrificio (lista): cálculos del panel (totales, serie por día, ranking de proveedores y
 * fincas) y exportación de la lista a Excel y PDF con el resumen del periodo. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const r1 = (n: number) => Math.round(n * 10) / 10;

export function totalesLista(filas: FilaSacrificio[]) {
  const t = filas.reduce(
    (a, f) => ({ ordenes: a.ordenes + 1, animales: a.animales + f.animales, sacrificados: a.sacrificados + f.sacrificados, piezas: a.piezas + f.piezas, kgPie: a.kgPie + f.kgPie, kgCanal: a.kgCanal + f.kgCanal, kgPiel: a.kgPiel + f.kgPiel }),
    { ordenes: 0, animales: 0, sacrificados: 0, piezas: 0, kgPie: 0, kgCanal: 0, kgPiel: 0 },
  );
  // Rendimiento solo con las órdenes que tienen peso en pie y canal.
  const conAmbos = filas.filter((f) => f.kgPie > 0 && f.kgCanal > 0);
  const pie = conAmbos.reduce((s, f) => s + f.kgPie, 0);
  const canal = conAmbos.reduce((s, f) => s + f.kgCanal, 0);
  return { ...t, rendimiento: pie > 0 ? (canal / pie) * 100 : null };
}

/** Una fila por día de proceso (de la más antigua a la más reciente). */
export function serieDiaria(filas: FilaSacrificio[]) {
  const m = new Map<string, { fecha: string; ordenes: number; reses: number; kgPie: number; kgCanal: number; pieRnd: number; canalRnd: number }>();
  for (const f of filas) {
    const d = m.get(f.fecha) ?? { fecha: f.fecha, ordenes: 0, reses: 0, kgPie: 0, kgCanal: 0, pieRnd: 0, canalRnd: 0 };
    d.ordenes++;
    d.reses += f.sacrificados;
    d.kgPie += f.kgPie;
    d.kgCanal += f.kgCanal;
    if (f.kgPie > 0 && f.kgCanal > 0) {
      d.pieRnd += f.kgPie;
      d.canalRnd += f.kgCanal;
    }
    m.set(f.fecha, d);
  }
  return [...m.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((d) => ({ fecha: d.fecha, ordenes: d.ordenes, reses: d.reses, kgPie: d.kgPie, kgCanal: d.kgCanal, rendimiento: d.pieRnd > 0 ? r1((d.canalRnd / d.pieRnd) * 100) : null }));
}

/** Proveedor · finca, ordenados por rendimiento (mayor primero). */
export function rankingProveedores(filas: FilaSacrificio[]) {
  const m = new Map<string, { proveedor: string; finca: string | null; ordenes: number; reses: number; kgPie: number; kgCanal: number; pieRnd: number; canalRnd: number }>();
  for (const f of filas) {
    if (!f.proveedor) continue;
    const k = `${f.proveedor}|${f.procedencia ?? ''}`;
    const r = m.get(k) ?? { proveedor: f.proveedor, finca: f.procedencia, ordenes: 0, reses: 0, kgPie: 0, kgCanal: 0, pieRnd: 0, canalRnd: 0 };
    r.ordenes++;
    r.reses += f.sacrificados;
    r.kgPie += f.kgPie;
    r.kgCanal += f.kgCanal;
    if (f.kgPie > 0 && f.kgCanal > 0) {
      r.pieRnd += f.kgPie;
      r.canalRnd += f.kgCanal;
    }
    m.set(k, r);
  }
  return [...m.values()]
    .map((r) => ({ proveedor: r.proveedor, finca: r.finca, ordenes: r.ordenes, reses: r.reses, pepProm: r.reses ? r.kgPie / r.reses : null, pecProm: r.reses ? r.kgCanal / r.reses : null, rendimiento: r.pieRnd > 0 ? r1((r.canalRnd / r.pieRnd) * 100) : null }))
    .sort((a, b) => (b.rendimiento ?? -1) - (a.rendimiento ?? -1) || b.reses - a.reses);
}

const ESTADO: Record<string, string> = { activo: 'ACTIVA', procesado: 'PROCESADA', anulado: 'ANULADA' };
const ANCHOS = [8, 11, 24, 26, 18, 20, 9, 11, 9, 12, 12, 9, 11];
const titulo = (r: InformeSacrificio) => `INFORME DE SACRIFICIO DEL ${fmtFecha(r.desde)} AL ${fmtFecha(r.hasta)}${r.cliente ? ` · ${r.cliente}` : ''}`;
const nombreArchivo = (r: InformeSacrificio, ext: string) => `informe-sacrificio_${r.desde === r.hasta ? r.desde : `${r.desde}_al_${r.hasta}`}.${ext}`;

/** Lista de órdenes como hoja (vista previa y .xlsx): resumen del periodo, ranking y tabla. */
export function hojaListaSacrificio(r: InformeSacrificio, operario: string): HojaSacrificio {
  const cols = ANCHOS.length;
  const { filas, fila, vacia, lbl, pie } = constructorHoja(cols);
  const centro = cols - 6;
  fila({ valor: '', span: 3, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: centro, bold: true }, { valor: '', span: 3, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: centro, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: centro, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: centro, bold: true });
  fila(lbl(titulo(r), { span: cols, size: 13 }));

  const t = totalesLista(r.filas);
  const a = r.anterior;
  vacia();
  fila(lbl('RESUMEN DEL PERIODO', { span: cols, size: 11 }));
  fila(lbl('', { span: 1 }), lbl('ÓRDENES', { span: 2 }), lbl('RESES', { span: 2 }), lbl('TOTAL PESO PIE (kg)', { span: 2 }), lbl('TOTAL PESO CANAL (kg)', { span: 2 }), lbl('PIEL (kg)', { span: 2 }), lbl('RENDIMIENTO (%)', { span: 2 }));
  fila(lbl('Periodo'), { valor: t.ordenes, span: 2 }, { valor: t.sacrificados, span: 2 }, { valor: t.kgPie, fmt: '#,##0.0', span: 2 }, { valor: t.kgCanal, fmt: '#,##0.0', span: 2 }, { valor: t.kgPiel, fmt: '#,##0.0', span: 2 }, { valor: t.rendimiento, fmt: '0.0', span: 2, bold: true });
  fila(lbl('Anterior'), { valor: a.ordenes, span: 2 }, { valor: a.reses, span: 2 }, { valor: a.kgPie, fmt: '#,##0.0', span: 2 }, { valor: a.kgCanal, fmt: '#,##0.0', span: 2 }, { valor: a.kgPiel, fmt: '#,##0.0', span: 2 }, { valor: a.rendimiento, fmt: '0.0', span: 2 });
  fila({ valor: `Periodo anterior: ${fmtFecha(a.desde)} al ${fmtFecha(a.hasta)}`, span: cols, align: 'left', size: 8, sinBorde: true });

  const rk = rankingProveedores(r.filas);
  if (rk.length) {
    vacia();
    fila(lbl('RANKING DE PROVEEDORES Y FINCAS', { span: cols, size: 11 }));
    fila(lbl('#'), lbl('PROVEEDOR', { span: 3 }), lbl('FINCA', { span: 3 }), lbl('ÓRDENES'), lbl('RESES'), lbl('PIE PROM. (kg)'), lbl('CANAL PROM. (kg)'), lbl('REND. (%)', { span: 2 }));
    rk.forEach((x, i) => fila({ valor: i + 1 }, { valor: x.proveedor, span: 3, align: 'left' }, { valor: x.finca ?? '—', span: 3, align: 'left' }, { valor: x.ordenes }, { valor: x.reses }, { valor: x.pepProm, fmt: '#,##0.0' }, { valor: x.pecProm, fmt: '#,##0.0' }, { valor: x.rendimiento, fmt: '0.0', span: 2, bold: true }));
  }

  vacia();
  fila(lbl('ÓRDENES DE BENEFICIO', { span: cols, size: 11 }));
  fila(...['OB No.', 'FECHA', 'CLIENTE', 'PROVEEDOR', 'PROCEDENCIA', 'GUÍA', 'N.º ANIMALES', 'N.º SACRIFICADOS', 'N.º CANALES', 'TOTAL PESO PIE (kg)', 'TOTAL PESO CANAL (kg)', 'REND. (%)', 'ESTADO'].map((h) => lbl(h)));
  for (const f of r.filas) {
    fila({ valor: `OB${f.ob}` }, { valor: fmtFecha(f.fecha) }, { valor: f.cliente, align: 'left' }, { valor: f.proveedor ?? '—', align: 'left' }, { valor: f.procedencia ?? '—', align: 'left' }, { valor: f.guias.join('\n') || '—' }, { valor: f.animales }, { valor: f.sacrificados }, { valor: f.piezas }, { valor: f.kgPie, fmt: '#,##0.0' }, { valor: f.kgCanal, fmt: '#,##0.0' }, { valor: f.rendimiento, fmt: '0.0' }, { valor: ESTADO[f.estado] ?? f.estado.toUpperCase() });
  }
  fila(lbl(`TOTAL · ${t.ordenes} ${t.ordenes === 1 ? 'ORDEN' : 'ÓRDENES'}`, { span: 6, align: 'right' }), { valor: t.animales, bold: true }, { valor: t.sacrificados, bold: true }, { valor: t.piezas, bold: true }, { valor: t.kgPie, fmt: '#,##0.0', bold: true }, { valor: t.kgCanal, fmt: '#,##0.0', bold: true }, { valor: t.rendimiento, fmt: '0.0', bold: true }, { valor: '' });
  pie(operario);
  return { nombre: nombreArchivo(r, 'xlsx'), anchos: ANCHOS, filas, pestana: 'Informe sacrificio', horizontal: true };
}

export const generarListaSacrificioExcel = (r: InformeSacrificio, operario: string) => escribirXlsx(hojaListaSacrificio(r, operario));

export async function generarListaSacrificioPdf(r: InformeSacrificio, operario: string) {
  const { doc, base, lbl, cabecera, pie, inicioY } = await iniciarPdf('landscape');
  const negrita = { fontStyle: 'bold' as const };
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 10, fontStyle: 'bold', fillColor: GRAY }, body: [[titulo(r)]] });
  const t = totalesLista(r.filas);
  const a = r.anterior;
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    head: [['', 'ÓRDENES', 'RESES', 'TOTAL PESO PIE (kg)', 'TOTAL PESO CANAL (kg)', 'PIEL (kg)', 'RENDIMIENTO (%)']],
    headStyles: cabecera,
    body: [
      [{ content: 'Periodo', styles: lbl }, String(t.ordenes), String(t.sacrificados), num(t.kgPie), num(t.kgCanal), num(t.kgPiel), { content: num(t.rendimiento), styles: negrita }],
      [{ content: `Anterior (${fmtFecha(a.desde)} – ${fmtFecha(a.hasta)})`, styles: lbl }, String(a.ordenes), String(a.reses), num(a.kgPie), num(a.kgCanal), num(a.kgPiel), num(a.rendimiento)],
    ],
  });
  const rk = rankingProveedores(r.filas);
  if (rk.length) {
    autoTable(doc, {
      ...base,
      startY: finalY(doc) + 3,
      head: [[{ content: 'RANKING DE PROVEEDORES Y FINCAS', colSpan: 8 }], ['#', 'PROVEEDOR', 'FINCA', 'ÓRDENES', 'RESES', 'PIE PROM. (kg)', 'CANAL PROM. (kg)', 'REND. (%)']],
      headStyles: cabecera,
      columnStyles: { 1: { halign: 'left' }, 2: { halign: 'left' } },
      body: rk.map((x, i) => [String(i + 1), x.proveedor, x.finca ?? '—', String(x.ordenes), String(x.reses), num(x.pepProm), num(x.pecProm), { content: num(x.rendimiento), styles: negrita }]),
    });
  }
  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    showHead: 'everyPage',
    headStyles: cabecera,
    styles: { ...base.styles, fontSize: 6.5, cellPadding: 0.7 },
    head: [[{ content: 'ÓRDENES DE BENEFICIO', colSpan: 13 }], ['OB No.', 'FECHA', 'CLIENTE', 'PROVEEDOR', 'PROCEDENCIA', 'GUÍA', 'N.º ANIM.', 'N.º SACRIF.', 'N.º CANALES', 'PESO PIE (kg)', 'PESO CANAL (kg)', 'REND. (%)', 'ESTADO']],
    columnStyles: { 2: { halign: 'left' }, 3: { halign: 'left' }, 4: { halign: 'left' } },
    body: [
      ...r.filas.map((f) => [`OB${f.ob}`, fmtFecha(f.fecha), f.cliente, f.proveedor ?? '—', f.procedencia ?? '—', f.guias.join('\n') || '—', String(f.animales), String(f.sacrificados), String(f.piezas), num(f.kgPie), num(f.kgCanal), num(f.rendimiento), ESTADO[f.estado] ?? f.estado.toUpperCase()]),
      [{ content: `TOTAL · ${t.ordenes} ${t.ordenes === 1 ? 'ORDEN' : 'ÓRDENES'}`, colSpan: 6, styles: { ...lbl, halign: 'right' } }, { content: String(t.animales), styles: negrita }, { content: String(t.sacrificados), styles: negrita }, { content: String(t.piezas), styles: negrita }, { content: num(t.kgPie), styles: negrita }, { content: num(t.kgCanal), styles: negrita }, { content: num(t.rendimiento), styles: negrita }, ''],
    ],
  });
  pie(operario);
  return { url: URL.createObjectURL(doc.output('blob')), nombre: nombreArchivo(r, 'pdf') };
}
