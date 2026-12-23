/*
 * Cálculo de la liquidación de ganado (bovinos), igual que la app de liquidación que reemplaza:
 *   Costo = compra + gastos − recuperaciones
 *   compra         = peso de la base × precio por kg
 *   gastos         = animales × sacrificio + flete + comisión + otros (cero si se compra en canal)
 *   recuperaciones = animales × retoma + kg de piel × precio piel + animales × kg grasa × precio grasa + animales × vísceras
 * El costo se reparte entre las canales según su peso caliente.
 * Copia de apps/api/src/modules/liquidaciones/calculo.ts para ver el resultado mientras se digita;
 * el servidor recalcula al guardar y al liquidar. Si cambias una, cambia la otra.
 */

export const BASES = ['finca', 'planta', 'caliente', 'fria'] as const;
export type BaseCompra = (typeof BASES)[number];
export const NOMBRE_BASE: Record<BaseCompra, string> = { finca: 'Peso en finca', planta: 'Peso en planta', caliente: 'Canal caliente', fria: 'Canal fría' };

export interface Tarifas {
  sacrificioAnimal: number;
  retomaAnimal: number;
  pielKg: number;
  grasaKgAnimal: number;
  grasaPrecioKg: number;
  viscerasAnimal: number;
}

export interface AnimalLiq {
  id: string;
  turno: number | null;
  codigo: string | null;
  tipo: string;
  pesoPieKg: number;
  calienteKg: number;
  frioKg: number;
  /** Algún peso frío de sus piezas se estimó con la merma (la canal aún no tiene peso de despacho). */
  frioEstimado: boolean;
  pielKg: number;
}

export interface LoteLiq {
  base: BaseCompra;
  pesoFincaKg: number | null;
  precioKg: number | null;
  flete: number;
  comision: number;
  otros: number;
  animales: AnimalLiq[];
}

const suma = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const div = (a: number, b: number | null) => (b != null && b > 0 ? a / b : null);
/** Gastos de planta (sacrificio, flete, comisión, otros) solo aplican si se compra en pie. */
export const aplicanGastos = (base: BaseCompra) => base === 'finca' || base === 'planta';

/** Indicadores a partir de los totales (sirven para un lote o para toda la liquidación). */
function indicadores(t: { n: number; finca: number | null; planta: number; caliente: number; frio: number; pesoBase: number | null; costo: number | null }) {
  return {
    costoKgCaliente: t.costo != null ? div(t.costo, t.caliente) : null,
    costoKgFrio: t.costo != null ? div(t.costo, t.frio) : null,
    promedioCanal: t.costo != null ? div(t.costo, t.n) : null,
    rendimiento: div(t.caliente, t.pesoBase),
    rendimientoFinca: div(t.caliente, t.finca),
    rendimientoPlanta: div(t.caliente, t.planta),
    mermaViajeKg: t.finca && t.planta ? t.finca - t.planta : null,
    mermaViaje: t.finca && t.planta ? div(t.finca - t.planta, t.finca) : null,
    mermaFrioKg: t.caliente && t.frio ? t.caliente - t.frio : null,
    mermaFrio: t.frio ? div(t.caliente - t.frio, t.caliente) : null,
    promedioFincaKg: t.finca ? div(t.finca, t.n) : null,
    promedioPlantaKg: div(t.planta, t.n),
    promedioCalienteKg: div(t.caliente, t.n),
  };
}

export function calcularLote(l: LoteLiq, t: Tarifas) {
  const n = l.animales.length;
  const finca = l.pesoFincaKg != null && l.pesoFincaKg > 0 ? l.pesoFincaKg : null;
  const planta = suma(l.animales, (a) => a.pesoPieKg);
  const caliente = suma(l.animales, (a) => a.calienteKg);
  const frio = suma(l.animales, (a) => a.frioKg);
  const piel = suma(l.animales, (a) => a.pielKg);
  const pesoBase = { finca, planta: planta || null, caliente: caliente || null, fria: frio || null }[l.base];
  const precio = l.precioKg != null && l.precioKg > 0 ? l.precioKg : null;
  const compra = pesoBase != null && precio != null ? pesoBase * precio : null;

  const conGastos = aplicanGastos(l.base);
  const gastos = {
    sacrificio: conGastos ? n * t.sacrificioAnimal : 0,
    flete: conGastos ? l.flete : 0,
    comision: conGastos ? l.comision : 0,
    otros: conGastos ? l.otros : 0,
    total: 0,
  };
  gastos.total = gastos.sacrificio + gastos.flete + gastos.comision + gastos.otros;
  const recuperaciones = {
    retoma: n * t.retomaAnimal,
    piel: piel * t.pielKg,
    grasa: n * t.grasaKgAnimal * t.grasaPrecioKg,
    visceras: n * t.viscerasAnimal,
    total: 0,
  };
  recuperaciones.total = recuperaciones.retoma + recuperaciones.piel + recuperaciones.grasa + recuperaciones.visceras;
  const costo = compra != null ? compra + gastos.total - recuperaciones.total : null;

  const errores: string[] = [];
  if (!n) errores.push('La orden no tiene animales.');
  if (l.base === 'finca' && pesoBase == null) errores.push('Digita el peso en finca.');
  else if (pesoBase == null) errores.push(`Falta el peso de ${NOMBRE_BASE[l.base].toLowerCase()} para la base de compra.`);
  if (precio == null) errores.push('Digita el precio por kg.');
  if (l.animales.some((a) => !(a.calienteKg > 0))) errores.push('Hay animales sin peso en canal caliente.');

  return {
    n,
    pesoFincaKg: finca,
    pesoPlantaKg: planta,
    calienteKg: caliente,
    frioKg: frio,
    pielKg: piel,
    pesoBaseKg: pesoBase,
    precioKg: precio,
    compra,
    gastos,
    recuperaciones,
    costo,
    frioEstimados: l.animales.filter((a) => a.frioEstimado).length,
    ...indicadores({ n, finca, planta, caliente, frio, pesoBase, costo }),
    animales: l.animales.map((a) => {
      const costoCanal = costo != null && caliente > 0 && a.calienteKg > 0 ? (costo * a.calienteKg) / caliente : null;
      return { ...a, costoCanal, costoKgCaliente: costoCanal != null ? div(costoCanal, a.calienteKg) : null, costoKgFrio: costoCanal != null ? div(costoCanal, a.frioKg) : null, rendimiento: div(a.calienteKg, a.pesoPieKg) };
    }),
    errores,
  };
}

export type LoteCalculado = ReturnType<typeof calcularLote>;

/** Totales e indicadores de toda la liquidación, y lo que falta para poder liquidarla. */
export function calcularTotales(lotes: LoteCalculado[], aceptaFrioEstimado: boolean) {
  const s = (f: (l: LoteCalculado) => number) => suma(lotes, f);
  const n = s((l) => l.n);
  const completos = lotes.length > 0 && lotes.every((l) => l.costo != null);
  const finca = lotes.length > 0 && lotes.every((l) => l.pesoFincaKg != null) ? s((l) => l.pesoFincaKg ?? 0) : null;
  const planta = s((l) => l.pesoPlantaKg);
  const caliente = s((l) => l.calienteKg);
  const frio = s((l) => l.frioKg);
  const pesoBase = lotes.length > 0 && lotes.every((l) => l.pesoBaseKg != null) ? s((l) => l.pesoBaseKg ?? 0) : null;
  const costo = completos ? s((l) => l.costo ?? 0) : null;
  const frioEstimados = s((l) => l.frioEstimados);
  const errores: string[] = [];
  if (!lotes.length) errores.push('La liquidación no tiene órdenes.');
  if (frioEstimados && !aceptaFrioEstimado) errores.push(`${frioEstimados} canal(es) sin peso frío real: confirma el uso del frío estimado.`);
  return {
    lotes: lotes.length,
    n,
    pesoFincaKg: finca,
    pesoPlantaKg: planta,
    calienteKg: caliente,
    frioKg: frio,
    pielKg: s((l) => l.pielKg),
    pesoBaseKg: pesoBase,
    compra: completos ? s((l) => l.compra ?? 0) : null,
    gastos: s((l) => l.gastos.total),
    recuperaciones: s((l) => l.recuperaciones.total),
    costo,
    frioEstimados,
    ...indicadores({ n, finca, planta, caliente, frio, pesoBase, costo }),
    errores,
    listo: errores.length === 0 && lotes.every((l) => l.errores.length === 0),
  };
}

export type TotalesLiquidacion = ReturnType<typeof calcularTotales>;
