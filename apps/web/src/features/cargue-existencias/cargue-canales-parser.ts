import ExcelJS from 'exceljs';

/** Una canal del reporte "Traslado de canales" de FrigoAPP. */
export interface FilaCargue {
  n: number;
  lote: string;
  fecha: string;
  codigo: string;
  turno: string;
  genero: string;
  barcode: string;
  tipo: string;
  calienteKg: number;
  frioKg: number;
}

export interface ReporteCargue {
  titulo: string | null;
  numero: string | null;
  fecha: string | null;
  cliente: string | null;
  operario: string | null;
  /** Totales que trae el reporte (para cuadrar contra las filas leídas). */
  totalPiezas: number | null;
  totalFrioKg: number | null;
  filas: FilaCargue[];
  /** Filas que no se pudieron leer (sin barcode o sin peso). */
  omitidas: number;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

/** "1,510.4" → 1510.4 · "93,40" → 93.4 · "93.40" → 93.4 */
export function numero(s: string | undefined): number {
  if (!s) return NaN;
  let t = s.replace(/[^\d.,-]/g, '');
  if (t.includes(',') && t.includes('.')) t = t.replace(/,/g, '');
  else if (t.includes(',')) t = t.replace(',', '.');
  return Number(t);
}

/** Fecha a YYYY-MM-DD (acepta 2026-12-09, 09/12/2026 y fechas de Excel). */
function fechaISO(s: string): string {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}

/** Interpreta la cuadrícula (filas × celdas de texto) del reporte. */
function interpretar(filas: string[][], textoCompleto: string): ReporteCargue {
  const N = filas.map((f) => f.map(norm));
  const titulo = filas.flat().find((c) => /REPORTE .*CANALES/i.test(c)) ?? null;
  const numeroReporte = (titulo ?? textoCompleto).match(/No\.?\s*(\d+)/i)?.[1] ?? null;

  let fecha: string | null = null;
  let cliente: string | null = null;
  const iFecha = N.findIndex((f) => f.some((c) => c.startsWith('FECHA DE TRASLADO') || c.startsWith('FECHA DE DESPACHO')));
  if (iFecha >= 0 && filas[iFecha + 1]) {
    const sig = filas[iFecha + 1].filter((c) => c.trim());
    fecha = fechaISO(sig[0] ?? '') || null;
    cliente = sig[1]?.trim() || null;
  }

  const iHead = N.findIndex((f) => f.includes('BARCODE'));
  if (iHead < 0) throw new Error('El archivo no tiene la tabla de canales (no se encontró la columna BARCODE).');
  const head = N[iHead];
  const col = (pred: (h: string) => boolean) => head.findIndex(pred);
  const c = {
    lote: col((h) => h === 'LOTE'),
    fecha: col((h) => h === 'FECHA'),
    codigo: col((h) => h === 'CODIGO'),
    turno: col((h) => h === 'TURNO'),
    genero: col((h) => h === 'GENERO'),
    barcode: col((h) => h === 'BARCODE'),
    tipo: col((h) => h === 'TIPO'),
    caliente: col((h) => h.startsWith('CALIENTE')),
    frio: col((h) => h.startsWith('FRIO')),
  };
  if (c.barcode < 0 || c.tipo < 0 || (c.frio < 0 && c.caliente < 0)) {
    throw new Error('La tabla de canales no tiene las columnas esperadas (BARCODE, TIPO, CALIENTE / FRÍO).');
  }

  const out: FilaCargue[] = [];
  let omitidas = 0;
  let totalPiezas: number | null = null;
  let totalFrioKg: number | null = null;
  for (let i = iHead + 1; i < filas.length; i++) {
    const f = filas[i];
    if (N[i].includes('PIEZAS')) {
      // Tabla de totales: PIEZAS | CALIENTE | FRÍO | PROMEDIO | MERMA
      const t = filas[i + 1] ?? [];
      const h = N[i];
      totalPiezas = numero(t[h.indexOf('PIEZAS')]);
      const iFrio = h.findIndex((x) => x.startsWith('FRIO'));
      totalFrioKg = iFrio >= 0 ? numero(t[iFrio]) : null;
      break;
    }
    // La fila de datos puede traer columnas extra al inicio (No.) que el encabezado no tiene.
    const off = Math.max(0, f.length - head.length);
    const v = (k: number) => (k >= 0 ? (f[k + off] ?? '').trim() : '');
    const barcode = v(c.barcode);
    const caliente = numero(v(c.caliente));
    const frio = c.frio >= 0 && numero(v(c.frio)) > 0 ? numero(v(c.frio)) : caliente;
    if (!barcode && !(frio > 0)) continue;
    if (!barcode || !(frio > 0)) {
      omitidas++;
      continue;
    }
    out.push({
      n: out.length + 1,
      lote: v(c.lote),
      fecha: fechaISO(v(c.fecha)),
      codigo: v(c.codigo),
      turno: v(c.turno),
      genero: v(c.genero),
      barcode: barcode.toUpperCase(),
      tipo: v(c.tipo).toUpperCase(),
      calienteKg: Number.isFinite(caliente) ? Math.round(caliente * 100) / 100 : 0,
      frioKg: Math.round(frio * 100) / 100,
    });
  }
  const operario = textoCompleto.match(/Operario:\s*([^|\n]+?)\s*\|/i)?.[1]?.trim() ?? null;
  return {
    titulo: titulo?.trim() ?? null,
    numero: numeroReporte,
    fecha,
    cliente,
    operario,
    totalPiezas: totalPiezas != null && Number.isFinite(totalPiezas) ? totalPiezas : null,
    totalFrioKg: totalFrioKg != null && Number.isFinite(totalFrioKg) ? totalFrioKg : null,
    filas: out,
    omitidas,
  };
}

/** Reporte exportado como HTML con extensión .xls (FrigoAPP). */
function leerHtml(texto: string): ReporteCargue {
  const doc = new DOMParser().parseFromString(texto, 'text/html');
  const filas = [...doc.querySelectorAll('tr')].map((tr) =>
    [...tr.querySelectorAll('th,td')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim()),
  );
  return interpretar(filas, doc.body?.textContent ?? texto);
}

async function leerXlsx(buffer: ArrayBuffer): Promise<ReporteCargue> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('El Excel no tiene hojas.');
  const filas: string[][] = [];
  const textos: string[] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const celdas: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, n) => {
      const v = cell.value;
      celdas[n - 1] = v instanceof Date ? v.toISOString().slice(0, 10) : String(cell.text ?? '');
    });
    const limpias = Array.from(celdas, (x) => x ?? '');
    filas.push(limpias);
    textos.push(limpias.join(' | '));
  });
  return interpretar(filas, textos.join('\n'));
}

/** Lee el archivo del reporte (HTML .xls de FrigoAPP o .xlsx). */
export async function leerReporteCanales(file: File): Promise<ReporteCargue> {
  const buffer = await file.arrayBuffer();
  const inicio = new TextDecoder('utf-8').decode(buffer.slice(0, 512)).trimStart();
  if (inicio.startsWith('<')) return leerHtml(new TextDecoder('utf-8').decode(buffer));
  const firma = new Uint8Array(buffer.slice(0, 4));
  if (firma[0] === 0x50 && firma[1] === 0x4b) return leerXlsx(buffer);
  throw new Error('Formato no soportado: usa el Excel exportado del reporte (.xls de FrigoAPP o .xlsx).');
}

/** ¿La pieza es media canal? (canal completa = 1 canal; media = 0,5). */
export const esMedia = (tipo: string | null | undefined) => /MEDIA/i.test(tipo ?? '');

export interface ResumenCanales {
  piezas: number;
  /** Canales equivalentes (media = 0,5). */
  canales: number;
  completas: number;
  /** Animales que vienen en medias canales. */
  animalesEnMedias: number;
  /** Medias sin su pareja en el archivo (barcode). */
  huerfanas: string[];
  /** Por número de fila: canal al que pertenece y, si es media, cuál de las dos. */
  porFila: Map<number, { canal: number; parte: string | null }>;
}

/**
 * Agrupa las piezas por animal (lote + código del sacrificio): una canal completa es un animal;
 * las dos medias del mismo animal forman una canal (se guardan como dos piezas con su barcode).
 */
export function resumirCanales(filas: { n: number; lote?: string | null; codigo?: string | null; barcode: string; tipo: string | null }[]): ResumenCanales {
  const grupos = new Map<string, typeof filas>();
  for (const f of filas) {
    const clave = f.codigo ? `${f.lote ?? ''}|${f.codigo}` : `bc|${f.barcode}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), f]);
  }
  const porFila = new Map<number, { canal: number; parte: string | null }>();
  let canal = 0;
  let completas = 0;
  let animalesEnMedias = 0;
  const huerfanas: string[] = [];
  for (const piezas of grupos.values()) {
    for (const p of piezas.filter((x) => !esMedia(x.tipo))) {
      canal++;
      completas++;
      porFila.set(p.n, { canal, parte: null });
    }
    const medias = piezas.filter((x) => esMedia(x.tipo));
    for (let i = 0; i < medias.length; i += 2) {
      canal++;
      const par = medias.slice(i, i + 2);
      if (par.length === 2) animalesEnMedias++;
      else huerfanas.push(par[0].barcode);
      par.forEach((m, k) => porFila.set(m.n, { canal, parte: par.length === 2 ? `${k + 1}/2` : '1/2' }));
    }
  }
  const canalesEq = Math.round(filas.reduce((s, f) => s + (esMedia(f.tipo) ? 0.5 : 1), 0) * 10) / 10;
  return { piezas: filas.length, canales: canalesEq, completas, animalesEnMedias, huerfanas, porFila };
}

/** Contenido de un archivo en base64 (sin prefijo). */
export function aBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
