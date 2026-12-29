import { createHash } from 'node:crypto';
import type { FilaCanal } from './hoja-canal';

/*
 * Carga de una liquidación al inventario de SIESA (API de consulta del grupo):
 *   1. POST {url}/cargue-lotes   → crea un lote por canal ("OB-número del animal").
 *   2. POST {url}/canal-vacuno   → entra cada canal a la bodega con su peso en frío y su costo total.
 * Cada envío lleva Idempotency-Key derivada del contenido: reintentar lo mismo no duplica en SIESA.
 */

export const SIESA_URL_DEFECTO = 'https://apiconsulta.grupo-santacruz.com/inventario';
export const SIESA_DESTINO_DEFECTO = { empresa: 3, co: '301', bodega: '30101' };

/** Referencia del ítem en SIESA por tipo de canal (sin cero adelante: así existen en SIESA). */
export const REFERENCIA_CANAL: Record<string, string> = {
  NOVILLA: '1980',
  NOVILLO: '1981',
  TORO: '1982',
  VACA: '1983',
};

export interface DestinoSiesa {
  empresa: number;
  co: string;
  bodega: string;
  /** AAAA-MM-DD. */
  fecha: string;
}

export interface CanalSiesa {
  lote: string;
  tipo: string;
  referencia: string | null;
  pesoKg: number;
  costoTotal: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

/**
 * Una línea por canal (animal) de la hoja CANAL: lote, tipo, referencia, peso en frío y costo total.
 * El lote es el gancho del animal ("OB-turno del día", p. ej. 41-91); `ganchoDe` lo da por fila y, si
 * no lo conoce, se usa la columna O de la hoja.
 */
export function canalesSiesa(filas: FilaCanal[], ganchoDe: (f: FilaCanal) => string | null = () => null): CanalSiesa[] {
  return filas.map((f) => {
    const tipo = String(f.F ?? '').trim().toUpperCase();
    return {
      lote: ganchoDe(f) ?? String(f.O),
      tipo,
      referencia: REFERENCIA_CANAL[sinTildes(tipo)] ?? null,
      pesoKg: r2(Number(f.I ?? 0)),
      costoTotal: r2(Number(f.BD ?? 0)),
    };
  });
}

export function cuerposSiesa(canales: CanalSiesa[], d: DestinoSiesa, soloValidar: boolean) {
  const fecha = d.fecha.replace(/-/g, '');
  return {
    lotes: { empresa: d.empresa, fecha, solo_validar: soloValidar, lotes: canales.map((c) => ({ lote: c.lote, referencia: c.referencia })) },
    canales: {
      empresa: d.empresa,
      fecha,
      co: d.co,
      bodega: d.bodega,
      solo_validar: soloValidar,
      movimientos: canales.map((c) => ({ lote: c.lote, referencia: c.referencia, peso_kg: c.pesoKg, costo_total: c.costoTotal })),
    },
  };
}

export type RespuestaSiesa = { ok: boolean; mensaje: string; cuerpo: Record<string, unknown> };

/** Mensaje legible de la respuesta (mensaje, error, errores por línea…). */
function mensajeDe(cuerpo: Record<string, unknown>, texto: string, status: number) {
  const partes: string[] = [];
  for (const k of ['mensaje', 'message', 'error', 'detail', 'detalle']) {
    const v = cuerpo[k];
    if (typeof v === 'string' && v.trim()) partes.push(v.trim());
    else if (Array.isArray(v)) partes.push(v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' · '));
  }
  const errores = cuerpo.errores ?? cuerpo.errors;
  if (Array.isArray(errores) && errores.length) partes.push(errores.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' · '));
  return partes.join(' — ') || texto.slice(0, 300) || `HTTP ${status}`;
}

export async function enviarSiesa(url: string, token: string, servicio: 'cargue-lotes' | 'canal-vacuno', clave: string, cuerpo: object): Promise<RespuestaSiesa> {
  const json = JSON.stringify(cuerpo);
  const huella = createHash('sha256').update(json).digest('hex').slice(0, 16);
  const respuesta = await fetch(`${url.replace(/\/+$/, '')}/${servicio}?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `${clave}-${huella}` },
    body: json,
    signal: AbortSignal.timeout(60_000),
  });
  const texto = await respuesta.text();
  let c: Record<string, unknown> = {};
  try {
    c = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    /* respuesta sin JSON */
  }
  return { ok: respuesta.ok && c.ok !== false, mensaje: mensajeDe(c, texto, respuesta.status), cuerpo: c };
}
