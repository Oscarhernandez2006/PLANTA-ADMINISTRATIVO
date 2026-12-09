/* Informe desposte e Informe acondicionamiento comparten vistas e informes: cambia la orden
 * (OP / OC), la orden de traslado de M.P. a sala (OD canales / OT postas), los títulos y la ruta.
 * El API devuelve las mismas formas con `tipo`; `op` y `od` son los números de la orden y de la
 * orden de traslado en ambos casos. */

export type TipoInforme = 'desposte' | 'acondicionamiento';

export interface ConfigTipo {
  tipo: TipoInforme;
  ruta: string;
  api: string;
  titulo: string;
  tituloLista: string;
  orden: 'OP' | 'OC';
  traslado: 'OD' | 'OT';
  /** Qué entra a sala por la orden de traslado. */
  materiaPrima: string;
  entradaCorta: string;
  reporte: string;
  /** Fecha de proceso de la orden, como la nombra el reporte. */
  fechaProceso: string;
  /** Solo desposte reparte canales por tienda antes de rotular (el clip). */
  preparacion: boolean;
}

export const TIPOS: Record<TipoInforme, ConfigTipo> = {
  desposte: {
    tipo: 'desposte',
    ruta: '/orden-produccion/informe-desposte',
    api: 'desposte',
    titulo: 'Informe desposte',
    tituloLista: 'Lista de órdenes de producción (desposte) y traslado de M.P. (canales) a sala',
    orden: 'OP',
    traslado: 'OD',
    materiaPrima: 'canales',
    entradaCorta: 'Canales',
    reporte: 'REPORTE DESPOSTE',
    fechaProceso: 'desposte',
    preparacion: true,
  },
  acondicionamiento: {
    tipo: 'acondicionamiento',
    ruta: '/orden-produccion/informe-acondicionamiento',
    api: 'acondicionamiento',
    titulo: 'Informe acondicionamiento',
    tituloLista: 'Lista de órdenes de producción (acondicionamiento) y traslado de M.P. (postas) a sala',
    orden: 'OC',
    traslado: 'OT',
    materiaPrima: 'postas',
    entradaCorta: 'Piezas',
    reporte: 'REPORTE ACONDICIONAMIENTO',
    fechaProceso: 'acondicionamiento',
    preparacion: false,
  },
};

type ConOrden = { tipo: TipoInforme; op: number; od: number };

export const cfg = (r: { tipo: TipoInforme }) => TIPOS[r.tipo];
/** "OP3" / "OC12": la orden, que también es el lote. */
export const lote = (r: ConOrden) => `${TIPOS[r.tipo].orden}${r.op}`;
/** "OD3" / "OT12": la orden de traslado de M.P. a sala. */
export const trasladoNo = (r: ConOrden) => `${TIPOS[r.tipo].traslado}${r.od}`;
/** "OP3-OD3" / "OC12-OT12". */
export const consecutivo = (r: ConOrden) => `${lote(r)}-${trasladoNo(r)}`;
