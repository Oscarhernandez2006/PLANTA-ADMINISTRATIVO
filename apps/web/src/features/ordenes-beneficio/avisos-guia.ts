import type { GuiaCandidata } from './api';
import { fmtFecha } from './campos';

/* Avisos antes de abrir o cambiar la guía de una orden (no bloquean; informan). */

export type GuiaConCliente = GuiaCandidata & { cliente: string; tarifa: number | null; clave: string };

export function avisosGuia(g: GuiaConCliente, cantidad: number, hoy: string): { texto: string; nivel: 'aviso' | 'info' }[] {
  const out: { texto: string; nivel: 'aviso' | 'info' }[] = [];
  const diaPesaje = g.pesadoHasta?.slice(0, 10) ?? g.fechaCamion;
  if (diaPesaje && hoy && diaPesaje !== hoy) out.push({ texto: `Pesada otro día (${fmtFecha(diaPesaje)}): la orden queda con su fecha y el histórico tomará el peso en pie de esos animales.`, nivel: 'aviso' });
  if (g.tipoPesaje !== 'individual') out.push({ texto: g.tipoPesaje === 'promediado' ? 'Pesada por lote: el peso en pie de cada animal es el promedio del lote (el rendimiento individual saldrá plano).' : 'Parte de los animales se pesaron por lote (peso promediado).', nivel: 'info' });
  if (g.sinCorral > 0) out.push({ texto: `${g.sinCorral} ${g.sinCorral === 1 ? 'animal sin corral' : 'animales sin corral'} en Peso en Pie.`, nivel: 'aviso' });
  if (g.tarifa == null) out.push({ texto: `${g.cliente} no tiene tarifa de sacrificio en la hoja TARIFAS: el histórico quedará con tarifa 0.`, nivel: 'aviso' });
  if (cantidad >= 1 && cantidad < g.disponibles) out.push({ texto: `Quedarán ${g.disponibles - cantidad} animales de la guía para otra orden.`, nivel: 'info' });
  return out;
}
