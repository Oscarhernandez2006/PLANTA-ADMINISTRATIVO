import type { Cell, Style } from 'exceljs';
import plantillaUrl from './plantilla-canal.xlsx?url';
import { api } from '@/lib/api';

/*
 * Excel "CANAL" de una liquidación: la misma hoja CANAL del archivo de costos (COSTO RES), con
 * sus títulos, parámetros, formatos y columnas A…CE, llena con una fila por animal. La plantilla
 * (plantilla-canal.xlsx) es la hoja original sin datos; la fila 8 trae el formato de cada columna.
 * Lo lee el software que sube la información a SIESA: no cambiar columnas ni títulos.
 */

interface HojaCanal {
  archivo: string;
  parametros: Record<string, number>;
  filas: Record<string, string | number | null>[];
}

const FILA_DATOS = 8;
const columna = (direccion: string) => direccion.replace(/\d+/g, '');

export async function descargarHojaCanal(liquidacionId: string) {
  const [{ data }, plantilla, { default: ExcelJS }] = await Promise.all([api.get<HojaCanal>(`/liquidaciones/${liquidacionId}/canal`), fetch(plantillaUrl).then((r) => r.arrayBuffer()), import('exceljs')]);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(plantilla);
  const ws = wb.getWorksheet('CANAL');
  if (!ws) throw new Error('La plantilla no tiene la hoja CANAL.');

  for (const [celda, valor] of Object.entries(data.parametros)) ws.getCell(celda).value = valor;

  // Formato de cada columna tomado de la fila 8 de la plantilla.
  const estilos = new Map<string, Partial<Style>>();
  ws.getRow(FILA_DATOS).eachCell({ includeEmpty: true }, (c: Cell) => estilos.set(columna(c.address), JSON.parse(JSON.stringify(c.style ?? {}))));
  const alto = ws.getRow(FILA_DATOS).height;

  data.filas.forEach((f, i) => {
    const r = FILA_DATOS + i;
    for (const [col, valor] of Object.entries(f)) {
      const c = ws.getCell(`${col}${r}`);
      const estilo = estilos.get(col);
      if (estilo) c.style = JSON.parse(JSON.stringify(estilo));
      // Fecha de sacrificio como fecha de Excel (medianoche UTC para que no cambie de día).
      c.value = col === 'B' && typeof valor === 'string' ? new Date(`${valor}T00:00:00Z`) : valor;
    }
    if (alto) ws.getRow(r).height = alto;
  });
  const ultima = FILA_DATOS + Math.max(data.filas.length, 1) - 1;
  ws.autoFilter = `A7:CE${ultima}`;
  // Lista de destinos (BU) como en la hoja original: DESPOSTE, VENTA EN FRIO, INVENTARIO, VENTA EN CALIENTE.
  (ws as unknown as { dataValidations: { add: (rango: string, regla: object) => void } }).dataValidations.add(`BU${FILA_DATOS}:BU${ultima}`, { type: 'list', allowBlank: true, formulae: ['$BU$2:$BU$5'], showInputMessage: true, showErrorMessage: true, errorTitle: 'PALABRA NO EXISTE', error: 'ERROR DE FRASE', promptTitle: 'CONCEPTO ANIMALES', prompt: 'CONCEPTO REMISION DE CERDOS' });

  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = data.archivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return data.filas.length;
}
