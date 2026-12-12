import logoUrl from '@/assets/logo-santacruz.png';
import type { DetalleSacrificio } from './api';
import { clienteTexto, conteoAnimales, guiasEncabezado, num, TIPOS_ANIMAL, tituloSacrificio } from './sacrificio-export';
import { codigoBarras, NOMBRE_PIEZA } from './sacrificio-medias-export';

/* Reportes de beneficio de animales en Excel (iconos "X" y segunda "P" del informe de sacrificio).
 * Cada reporte se arma primero como un modelo de hoja (filas de celdas con combinaciones y estilos)
 * que sirve tanto para la vista previa en pantalla como para escribir el .xlsx con ExcelJS, de modo
 * que ambas coincidan. */

export interface CeldaHoja {
  /** Columna inicial (base 0). La asigna el constructor de filas. */
  col: number;
  span: number;
  rowSpan: number;
  valor: string | number | null;
  /** Encabezado: negrilla con fondo gris. */
  label?: boolean;
  bold?: boolean;
  size?: number;
  align?: 'left' | 'center' | 'right';
  /** Formato numérico de Excel ('#,##0.0', '0.0'…); la vista previa toma de aquí los decimales. */
  fmt?: string;
  sinBorde?: boolean;
  /** Celda que lleva el logo de la empresa. */
  logo?: boolean;
  /** Alto mínimo de la fila en puntos (recuadros de texto libre). */
  alto?: number;
}

export interface HojaSacrificio {
  nombre: string;
  /** Ancho de cada columna en caracteres de Excel. */
  anchos: number[];
  filas: CeldaHoja[][];
  /** Nombre de la pestaña en Excel (por defecto "Reporte beneficio"). */
  pestana?: string;
  /** Hoja ancha: se imprime en horizontal. */
  horizontal?: boolean;
}

export type Celda = Partial<Omit<CeldaHoja, 'valor'>> & { valor: CeldaHoja['valor'] };

const formatOB = (n: number) => `OB${n}`;
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'America/Bogota' });
const ahora = () => new Date().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });

/** Decimales que implica un formato numérico de Excel ('#,##0.0' → 1). */
export const decimalesDe = (fmt?: string) => (fmt && fmt.includes('.') ? fmt.split('.')[1].length : 0);

export const LEYENDA_EXCEL = 'PEP(Peso En Pie), PEC(Peso En Caliente), RND(Rendimiento) PROM(Promedio).';

/** Constructor de hojas: asigna columnas de izquierda a derecha y respeta las cubiertas por rowSpan. */
export function constructorHoja(columnas: number) {
  const filas: CeldaHoja[][] = [];
  const ocupadas = new Map<number, Set<number>>();
  const ocupar = (fila: number, col: number) => {
    if (!ocupadas.has(fila)) ocupadas.set(fila, new Set());
    ocupadas.get(fila)!.add(col);
  };
  const fila = (...celdas: Celda[]) => {
    const idx = filas.length;
    const libres = ocupadas.get(idx) ?? new Set<number>();
    let col = 0;
    const completas: CeldaHoja[] = [];
    for (const c of celdas) {
      while (libres.has(col)) col++;
      const span = c.span ?? 1;
      const rowSpan = c.rowSpan ?? 1;
      completas.push({ ...c, col, span, rowSpan });
      for (let r = 1; r < rowSpan; r++) for (let k = col; k < col + span; k++) ocupar(idx + r, k);
      col += span;
    }
    filas.push(completas);
  };
  const vacia = () => filas.push([]);
  const lbl = (valor: string, extra: Partial<CeldaHoja> = {}): Celda => ({ valor, label: true, ...extra });

  /** Encabezado: logo | datos de la empresa | recuadro vacío, y el título del reporte. */
  const encabezado = (d: DetalleSacrificio) => {
    const centro = columnas - 6;
    fila({ valor: '', span: 3, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: centro, bold: true }, { valor: '', span: 3, rowSpan: 4 });
    fila({ valor: 'NIT. 830.505.537-2', span: centro, bold: true });
    fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: centro, bold: true });
    fila({ valor: 'MALAMBO - ATLÁNTICO', span: centro, bold: true });
    fila(lbl(tituloSacrificio(d), { span: columnas, size: 14 }));
  };
  const pie = (operario: string) => {
    vacia();
    const izq = Math.ceil(columnas / 2);
    fila(
      { valor: 'Elaboró: © SIGPRO · Grupo Santacruz, 2026', span: izq, bold: true, size: 8, align: 'left', sinBorde: true },
      { valor: `Operario: ${operario.toUpperCase()} | ${ahora()}`, span: columnas - izq, bold: true, size: 9, align: 'right', sinBorde: true },
    );
  };
  return { filas, fila, vacia, lbl, encabezado, pie };
}

const ANCHOS = [5, 20, 9, 7, 10, 10, 7, 9, 9, 9, 8, 16, 10, 14];

/** Modelo de la hoja del reporte de beneficio, con la información del Excel de FrigoAPP. */
export function hojaSacrificio(d: DetalleSacrificio, operario: string): HojaSacrificio {
  const n = ANCHOS.length;
  const { filas, fila, vacia, lbl, encabezado, pie } = constructorHoja(n);
  encabezado(d);

  fila(lbl('FECHA DE PROCESO', { span: 3 }), lbl('CLIENTE', { span: 11 }));
  fila({ valor: d.date, span: 3 }, { valor: clienteTexto(d), span: 11 });
  fila(lbl('GUÍAS DE MOVILIZACIÓN DE ANIMALES EN PIE', { span: n, size: 11 }));
  fila(lbl('No.', { span: 3 }), lbl('PROVEEDOR', { span: 7 }), lbl('PROCEDENCIA', { span: 4 }));
  for (const g of guiasEncabezado(d)) {
    fila({ valor: g.guia, span: 3 }, { valor: g.proveedor ?? '—', span: 7 }, { valor: g.procedencia ?? '—', span: 4 });
  }

  // Detalle por animal con encabezado agrupado.
  vacia();
  fila(lbl('No.', { rowSpan: 2 }), lbl('SACRIFICIO', { span: 3 }), lbl('ANIMAL', { span: 3 }), lbl('PESAJE', { span: 3 }), lbl('RND(%)', { rowSpan: 2 }), lbl('LOGÍSTICA', { span: 3 }));
  fila(...['GUÍA', 'HORA', 'REF.', 'TIPO', 'CÓDIGO', 'TURNO', 'PEP(kg)', 'PEC(kg)', 'PIEL(kg)', 'OBSERVACIÓN', 'UBICACIÓN', 'DESTINO'].map((t) => lbl(t)));
  for (const [i, a] of d.animales.entries()) {
    fila(
      { valor: i + 1 },
      { valor: a.guia ?? '—' },
      { valor: hora(a.stunnedAt) },
      { valor: a.referencia ?? '—' },
      { valor: a.tipo ?? '—' },
      { valor: a.codigo },
      { valor: a.turno },
      { valor: a.pepKg, fmt: '#,##0.0' },
      { valor: a.pecKg, fmt: '#,##0.0', bold: true },
      { valor: a.pielKg, fmt: '#,##0.0' },
      { valor: a.rendimiento, fmt: '0.0' },
      { valor: a.observacion ?? '' },
      { valor: a.ubicacion ?? '' },
      { valor: a.destino ?? '' },
    );
  }

  // Animales por sexo y tipo.
  vacia();
  const c = conteoAnimales(d);
  fila(lbl('ANIMALES', { span: n }));
  fila(lbl('SEXO', { span: 4 }), lbl('TIPO', { span: 10 }));
  const spansAnimales = [2, 2, 2, 2, 2, 2, 1, 1];
  fila(...['HEMBRAS', 'MACHOS', ...TIPOS_ANIMAL.map(([, t]) => t)].map((t, i) => lbl(t, { span: spansAnimales[i] })));
  fila(...[c.hembras, c.machos, ...TIPOS_ANIMAL.map(([t]) => c.tipos[t])].map((v, i) => ({ valor: v, span: spansAnimales[i], bold: true, size: 14 })));

  // Totales.
  vacia();
  const t = d.totales;
  fila(lbl('TOTALES', { span: n }));
  fila(...['ANIMALES', 'PEP(kg)', 'PIEL(kg)', 'SEBO(kg)', 'PEC(kg)', 'PROM(kg)', 'RND(%)'].map((v) => lbl(v, { span: 2 })));
  const totales: [number | null, string?][] = [
    [t.animales],
    [t.pepKg, '#,##0.0'],
    [t.pielKg, '#,##0.0'],
    [t.seboKg, '#,##0.0'],
    [t.pecKg, '#,##0.0'],
    [t.promedioKg, '#,##0.0'],
    [t.rendimiento, '0.0'],
  ];
  fila(...totales.map(([valor, fmt]) => ({ valor, fmt, span: 2, bold: true, size: 14 })));
  fila({ valor: LEYENDA_EXCEL, span: n, bold: true, align: 'left' });

  pie(operario);
  return { nombre: `infobeneficio-${formatOB(d.reference)}-${d.date}.xlsx`, anchos: ANCHOS, filas };
}

const ANCHOS_MEDIAS = [5, 20, 9, 6, 10, 7, 11, 11, 28, 8, 10, 8, 10];
const SEP = '----------';
/** Celda con un valor por pieza, apilados y separados por guiones (igual que el PDF). */
const apilado = (vals: (string | number | null | undefined)[]) => vals.map((v) => `${v ?? '—'}\n${SEP}`).join('\n');

/** Modelo de la hoja del reporte por medias canales: una fila por animal con las piezas apiladas. */
export function hojaSacrificioMedias(d: DetalleSacrificio, operario: string): HojaSacrificio {
  const n = ANCHOS_MEDIAS.length;
  const { filas, fila, vacia, lbl, encabezado, pie } = constructorHoja(n);
  encabezado(d);

  fila(lbl('FECHA', { span: 3 }), lbl('CLIENTE', { span: 10 }));
  fila({ valor: d.date, span: 3 }, { valor: clienteTexto(d), span: 10 });

  vacia();
  fila(lbl('No.', { rowSpan: 2 }), lbl('SACRIFICIO', { span: 3 }), lbl('ANIMAL', { span: 5 }), lbl('PESAJE', { span: 3 }), lbl('DESTINO', { rowSpan: 2 }));
  fila(...['GUÍA', 'HORA', 'REF.', 'CÓDIGO', 'TURNO', 'BARCODE', 'TIPO', 'PIEZA', 'PEP(kg)', 'PEC(kg)', 'PIEL(kg)'].map((t) => lbl(t)));
  for (const [i, a] of d.animales.entries()) {
    const piezas = a.piezas.length ? a.piezas : [null];
    fila(
      { valor: i + 1 },
      { valor: a.guia ?? '—' },
      { valor: hora(a.stunnedAt) },
      { valor: a.referencia ?? '—' },
      { valor: a.codigo },
      { valor: a.turno },
      { valor: apilado(piezas.map((p) => (p ? codigoBarras(d.reference, p.turno ?? a.turno, a.canalTipo, p.pieza) : null))) },
      { valor: apilado(piezas.map(() => a.tipo ?? null)) },
      { valor: apilado(piezas.map((p) => (p ? NOMBRE_PIEZA[p.pieza] : null))) },
      { valor: a.pepKg, fmt: '#,##0.0' },
      { valor: apilado(piezas.map((p) => (p ? num(p.pesoKg, 0) : null))), align: 'right' },
      { valor: a.pielKg, fmt: '#,##0.0' },
      { valor: apilado(piezas.map((p) => p?.destino ?? a.destino ?? null)) },
    );
  }

  const t = d.totales;
  const spansTot = [2, 2, 2, 2, 2, 2, 1];
  fila(lbl('TOTALES', { span: n }));
  fila(...['ANIMALES', 'PEP(kg)', 'PIEL(kg)', 'SEBO(kg)', 'PEC(kg)', 'PROM(kg)', 'RND(%)'].map((v, i) => lbl(v, { span: spansTot[i] })));
  const totales: [number | null, string?, boolean?][] = [
    [t.animales],
    [t.pepKg, '#,##0.0'],
    [t.pielKg, '#,##0.0'],
    [t.seboKg, '#,##0.0'],
    [t.pecKg, '#,##0', true],
    [t.promedioKg, '#,##0.0'],
    [t.rendimiento, '0.0'],
  ];
  fila(...totales.map(([valor, fmt, bold], i) => ({ valor, fmt, bold, span: spansTot[i] })));
  fila({ valor: LEYENDA_EXCEL, span: n, bold: true, align: 'left' });

  vacia();
  fila(lbl('OBSERVACIONES', { span: n }));
  fila({ valor: d.observaciones ?? '', span: n, align: 'left', alto: 54 });

  pie(operario);
  return { nombre: `infobeneficio-medias-canales-${formatOB(d.reference)}-${d.date}.xlsx`, anchos: ANCHOS_MEDIAS, filas };
}

const ANCHOS_DETALLADO = [5, 26, 9, 10, 10, 7, 9, 9, 9, 8, 16, 10, 10];
const ANCHOS_DETALLADO_COMPLETO = [5, 24, 9, 10, 10, 7, 9, 9, 9, 9, 8, 16, 10, 9, 22];
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Modelo del reporte de beneficio detallado (logística): PEC/PEF, merma y orden de despacho por
 * canal. Con `completo` agrega la piel al pesaje y, en logística, el cliente al que se despachó.
 */
export function hojaSacrificioDetallado(d: DetalleSacrificio, operario: string, completo = false): HojaSacrificio {
  const anchos = completo ? ANCHOS_DETALLADO_COMPLETO : ANCHOS_DETALLADO;
  const n = anchos.length;
  const { filas, fila, vacia, lbl, pie } = constructorHoja(n);
  // Columnas que sobran respecto a la versión corta, para repartir los encabezados combinados.
  const extra = n - ANCHOS_DETALLADO.length;

  // Encabezado con el título propio de este reporte.
  fila({ valor: '', span: 3, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: n - 6, bold: true }, { valor: '', span: 3, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: n - 6, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: n - 6, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: n - 6, bold: true });
  fila(lbl(`REPORTE BENEFICIO DE ANIMALES DETALLADO ORDEN/LOTE No. ${formatOB(d.reference)}`, { span: n, size: 14 }));

  fila(lbl('FECHA DE PROCESO', { span: 3 }), lbl('CLIENTE', { span: n - 3 }));
  fila({ valor: d.date, span: 3 }, { valor: clienteTexto(d), span: n - 3 });
  fila(lbl('GUÍAS DE MOVILIZACIÓN DE ANIMALES EN PIE', { span: n, size: 11 }));
  fila(lbl('No.', { span: 3 }), lbl('PROVEEDOR', { span: 6 + extra }), lbl('PROCEDENCIA', { span: 4 }));
  for (const g of guiasEncabezado(d)) {
    fila({ valor: g.guia, span: 3 }, { valor: g.proveedor ?? '—', span: 6 + extra }, { valor: g.procedencia ?? '—', span: 4 });
  }

  vacia();
  fila(
    lbl('No.', { rowSpan: 2 }),
    lbl('DESTINO', { rowSpan: 2 }),
    lbl('SACRIFICIO', { span: 4 }),
    lbl('PESAJE', { span: completo ? 3 : 2 }),
    lbl('MERMA', { span: 2 }),
    lbl('LOGÍSTICA', { span: completo ? 4 : 3 }),
  );
  fila(
    ...[
      'HORA',
      'TIPO',
      'CÓDIGO',
      'TURNO',
      ...(completo ? ['PIEL(kg)'] : []),
      'PEC(kg)',
      'PEF(kg)',
      'kg',
      '%',
      'OBSERVACIÓN',
      'UBICACIÓN',
      completo ? 'ORDEN' : 'OD',
      ...(completo ? ['CLIENTE'] : []),
    ].map((t) => lbl(t)),
  );
  const mermas: number[] = [];
  for (const [i, a] of d.animales.entries()) {
    const mermaPct = a.mermaFrioKg != null && a.pecKg ? r1((a.mermaFrioKg / a.pecKg) * 100) : null;
    if (mermaPct != null) mermas.push(mermaPct);
    fila(
      { valor: i + 1 },
      { valor: a.destino ?? d.cliente },
      { valor: hora(a.stunnedAt) },
      { valor: a.tipo ?? '—' },
      { valor: a.codigo },
      { valor: a.turno },
      ...(completo ? [{ valor: a.pielKg, fmt: '#,##0.0', bold: true } as Celda] : []),
      { valor: a.pecKg, fmt: '#,##0.0', bold: true },
      { valor: a.pecfKg, fmt: '#,##0.0' },
      { valor: a.mermaFrioKg, fmt: '#,##0.00' },
      { valor: mermaPct, fmt: '0.00' },
      { valor: a.observacion ?? '' },
      { valor: a.ubicacion ?? '' },
      { valor: a.ordenDespacho ?? '' },
      ...(completo ? [{ valor: a.clienteDespacho ?? 'SIN DESPACHAR' } as Celda] : []),
    );
  }

  vacia();
  const t = d.totales;
  const spansTot = completo ? [2, 2, 3, 3, 2, 3] : [2, 3, 3, 2, 3];
  const titulosTot = ['ANIMALES', ...(completo ? ['PIEL(kg)'] : []), 'PESO CALIENTE(kg)', 'PESO FRÍO(kg)', 'MERMA(kg)', 'PROMEDIO MERMA(%)'];
  fila(lbl('TOTALES', { span: n }));
  fila(...titulosTot.map((v, i) => lbl(v, { span: spansTot[i] })));
  const totales: [number | null, string?][] = [
    [t.animales],
    ...(completo ? ([[t.pielKg, '#,##0.0']] as [number | null, string?][]) : []),
    [t.pecKg, '#,##0.0'],
    [t.pecfKg, '#,##0.0'],
    [t.pecfKg ? r1(t.pecKg - t.pecfKg) : null, '#,##0.0'],
    [mermas.length ? r1(mermas.reduce((s, m) => s + m, 0) / mermas.length) : null, '0.0'],
  ];
  fila(...totales.map(([valor, fmt], i) => ({ valor, fmt, span: spansTot[i], bold: true, size: 14 })));
  fila({ valor: 'PEC(Peso En Caliente), PEF(Peso En Frío), MERMA(PEC − PEF).', span: n, bold: true, align: 'left' });

  pie(operario);
  return { nombre: `infobeneficio-detallado${completo ? '-completo' : ''}-${formatOB(d.reference)}-${d.date}.xlsx`, anchos, filas };
}

/** Escribe la hoja con ExcelJS y devuelve la URL del archivo (blob) listo para descargar. */
export async function escribirXlsx(hoja: HojaSacrificio) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(hoja.pestana ?? 'Reporte beneficio', {
    pageSetup: { paperSize: 9, orientation: hoja.horizontal ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  hoja.anchos.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const borde = { style: 'thin' as const };
  const gris = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF3F4F6' } };
  const logo = await fetch(logoUrl).then((r) => r.arrayBuffer()).catch(() => null);

  hoja.filas.forEach((celdas, i) => {
    const r1 = i + 1;
    let lineas = 1;
    for (const c of celdas) {
      const c1 = c.col + 1;
      const r2 = r1 + c.rowSpan - 1;
      const c2 = c.col + c.span;
      if (c.span > 1 || c.rowSpan > 1) ws.mergeCells(r1, c1, r2, c2);
      const celda = ws.getCell(r1, c1);
      celda.value = c.valor ?? '—';
      celda.alignment = { horizontal: c.align ?? 'center', vertical: 'middle', wrapText: true };
      celda.font = { bold: !!c.label || !!c.bold, size: c.size ?? 9 };
      if (c.label) celda.fill = gris;
      if (c.fmt && typeof c.valor === 'number') celda.numFmt = c.fmt;
      if (!c.sinBorde) {
        for (let r = r1; r <= r2; r++) for (let k = c1; k <= c2; k++) ws.getCell(r, k).border = { top: borde, left: borde, bottom: borde, right: borde };
      }
      if (c.logo && logo) {
        const id = wb.addImage({ buffer: logo, extension: 'png' });
        ws.addImage(id, { tl: { col: c.col + 0.4, row: i + 0.2 }, ext: { width: 110, height: 66 } });
      }
      if (typeof c.valor === 'string' && c.rowSpan === 1) lineas = Math.max(lineas, c.valor.split('\n').length);
      if (c.alto) ws.getRow(r1).height = Math.max(ws.getRow(r1).height ?? 0, c.alto);
    }
    // Las celdas apiladas (una línea por pieza) necesitan más alto que el de una línea.
    if (lineas > 1) ws.getRow(r1).height = Math.max(ws.getRow(r1).height ?? 0, lineas * 12);
  });

  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  return { url, nombre: hoja.nombre, hoja };
}

/** Reporte de beneficio de animales en Excel (icono "X"). */
export const generarSacrificioExcel = (d: DetalleSacrificio, operario: string) => escribirXlsx(hojaSacrificio(d, operario));

/** Reporte de beneficio por medias canales en Excel (segunda "P"). */
export const generarSacrificioMediasExcel = (d: DetalleSacrificio, operario: string) => escribirXlsx(hojaSacrificioMedias(d, operario));

/** Reporte de beneficio detallado con logística en Excel (tercera "P"). */
export const generarSacrificioDetalladoExcel = (d: DetalleSacrificio, operario: string) => escribirXlsx(hojaSacrificioDetallado(d, operario));

/** Reporte de beneficio detallado completo, con piel y cliente de despacho (icono de gráfica). */
export const generarSacrificioDetalladoCompletoExcel = (d: DetalleSacrificio, operario: string) => escribirXlsx(hojaSacrificioDetallado(d, operario, true));
