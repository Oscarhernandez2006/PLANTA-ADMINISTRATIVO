import type { BaseCompra, LoteCalculado, Tarifas } from './calculo';

/*
 * Hoja CANAL del Excel de costos (COSTO RES): una fila por animal con las mismas columnas (A…CE)
 * y los mismos cálculos de las fórmulas de esa hoja, ya resueltos en valores. La lee el software
 * que sube la información a SIESA, por eso el orden y el contenido de cada columna no cambian.
 * Diferencias con la hoja manual: sacrificio por animal según la base de compra de su orden
 * (la compra en canal no lleva sacrificio) y "otros" del lote en BG (OTROS CONCEPTOS), incluido
 * en el costo (BD) para que el total sea el liquidado.
 */

export interface DestinoCanal {
  pieza: string;
  tipo: 'desposte' | 'frio' | 'caliente' | 'posta' | 'inventario';
  documento: string | null;
  cliente: string | null;
  ops: string[];
}

export interface EntradaHojaCanal {
  /** Código de la liquidación sin "LI-": 24-25-26. */
  lote: string;
  proveedor: string;
  nitProveedor: string | null;
  facturaProveedor: string | null;
  nitFlete: string | null;
  nitComisionista: string | null;
  tarifas: Tarifas;
  lotes: { reference: number; date: string; base: BaseCompra; flete: number; comision: number; otros: number; calculo: LoteCalculado }[];
  /** Por animal (id del evento): finca "código - nombre" y tipo de canal (NOVILLO, VACA…). */
  animal: Record<string, { finca: string | null; tipo: string }>;
  destinos: Record<string, DestinoCanal[]>;
}

export type FilaCanal = Record<string, string | number | null>;

/** WEEKNUM de Excel (semana que empieza el domingo; la del 1 de enero es la 1). */
export function semanaExcel(fecha: string) {
  const [y, m, d] = fecha.split('-').map(Number);
  const inicio = Date.UTC(y, 0, 1);
  const dia = Math.floor((Date.UTC(y, m - 1, d) - inicio) / 86_400_000);
  return Math.floor((dia + new Date(inicio).getUTCDay()) / 7) + 1;
}

const BU: Record<DestinoCanal['tipo'], string | null> = { desposte: 'DESPOSTE', frio: 'VENTA EN FRIO', posta: 'VENTA EN FRIO', caliente: 'VENTA EN CALIENTE', inventario: null };

/** REMISION (L): OD de traslado a proceso con su OP, la DC del despacho, o 1 si sigue en inventario. */
function remision(ds: DestinoCanal[]) {
  const docs = [...new Set(ds.filter((d) => d.documento).map((d) => (d.tipo === 'desposte' && d.ops.length ? `${d.documento} (${d.ops.join(', ')})` : d.documento!)))];
  return docs.length ? docs.join(' / ') : 1;
}

export function filasHojaCanal(e: EntradaHojaCanal): FilaCanal[] {
  // Mismo orden de la hoja: por lote y, dentro del lote, por gancho (número semanal del animal).
  const animales = [...e.lotes].sort((x, y) => x.reference - y.reference).flatMap((l) => [...l.calculo.animales].sort((x, y) => (x.codigo ?? '').localeCompare(y.codigo ?? '') || (x.turno ?? 0) - (y.turno ?? 0)).map((a) => ({ l, a })));
  const n = animales.length;
  const suma = (f: (x: (typeof animales)[number]) => number) => animales.reduce((s, x) => s + f(x), 0);
  const pesoBase = e.lotes.reduce((s, l) => s + (l.calculo.pesoBaseKg ?? 0), 0);
  const compra = e.lotes.reduce((s, l) => s + (l.calculo.compra ?? 0), 0);
  const precio = pesoBase > 0 ? compra / pesoBase : 0;
  const planta = e.lotes.reduce((s, l) => s + l.calculo.pesoPlantaKg, 0);
  const caliente = suma((x) => x.a.calienteKg);
  const frio = suma((x) => x.a.frioKg);
  const piel = suma((x) => x.a.pielKg);
  const flete = e.lotes.reduce((s, l) => s + l.calculo.gastos.flete, 0);
  const comision = e.lotes.reduce((s, l) => s + l.calculo.gastos.comision, 0);
  const otros = e.lotes.reduce((s, l) => s + l.calculo.gastos.otros, 0);
  const t = e.tarifas;
  const AN = caliente > 0 ? compra / caliente : 0;
  const porAnimal = (total: number) => (n ? total / n : 0);

  const filas = animales.map(({ l, a }) => {
    const C = String(l.reference);
    const H = a.codigo ? Number(a.codigo.slice(4)) : (a.turno ?? 0);
    const [y, m, d] = l.date.split('-').map(Number);
    const I = a.frioKg;
    const J = a.calienteKg;
    const AI = n ? pesoBase / n : 0;
    const AH = n ? planta / n : 0;
    const AK = J - I;
    const AL = J > 0 ? AK / J : null;
    const ds = e.destinos[a.id] ?? [];
    const principal = ds[0];
    const bu = principal ? BU[principal.tipo] : null;
    const AO = J * AN;
    const AQ = l.calculo.n ? l.calculo.gastos.sacrificio / l.calculo.n : 0;
    const AS = porAnimal(flete);
    const AU = porAnimal(comision);
    const BG = porAnimal(otros);
    const AY = porAnimal(piel) * t.pielKg;
    const BA = t.grasaKgAnimal * t.grasaPrecioKg;
    const BC = t.viscerasAnimal;
    const BD = AO + AQ + AS + AU + BG - t.retomaAnimal - AY - BA - BC;
    const venta = bu === 'VENTA EN FRIO' || bu === 'VENTA EN CALIENTE';
    const BX = bu === 'VENTA EN CALIENTE' ? J : I;
    const info = e.animal[a.id];
    return {
      fila: {
        A: e.lote,
        B: l.date,
        C,
        D: e.proveedor,
        E: info?.finca ?? null,
        F: info?.tipo ?? a.tipo,
        G: a.codigo ? Number(a.codigo) : null,
        H,
        I,
        J,
        K: a.pielKg,
        L: remision(ds),
        M: l.date.replace(/-/g, ''),
        N: e.nitProveedor,
        O: `${C}-${H}`,
        P: '3',
        Q: info?.tipo ?? a.tipo,
        R: e.lote,
        S: 1,
        T: y,
        U: m,
        V: d,
        W: semanaExcel(l.date),
        X: pesoBase,
        Y: precio,
        Z: n,
        AA: planta,
        AB: n,
        AC: null,
        AD: null,
        AE: precio,
        AF: precio * AI,
        AG: AI > 0 ? J / AI : null,
        AH,
        AI,
        AJ: AI - AH,
        AK,
        AL,
        AM: AL === 1 ? 'PPF' : 'OK',
        AN,
        AO,
        AP: e.facturaProveedor,
        AQ,
        AR: flete,
        AS,
        AT: e.nitFlete,
        AU,
        AV: e.nitComisionista,
        AW: t.retomaAnimal,
        AX: piel,
        AY,
        AZ: t.grasaKgAnimal,
        BA,
        BB: t.viscerasAnimal,
        BC,
        BD,
        BE: 0,
        BF: 0,
        BG: BG || null,
        BH: null,
        BI: 0,
        BJ: 0,
        BK: 0,
        BL: 0,
        BM: 0,
        BN: 0,
        BO: bu ? 0 : 1,
        BP: bu ? 0 : AL === 1 ? J : I,
        BQ: 0,
        BR: null,
        BS: null,
        BT: bu === 'DESPOSTE' ? 'DESPACHO DE M.P A PROCESO' : venta ? (principal?.cliente ?? null) : null,
        BU: bu,
        BV: null,
        BW: null,
        BX,
        BY: 0,
        BZ: venta ? null : 0,
        CA: null,
        CB: null,
        CC: null,
        CD: null,
        CE: null,
      } as FilaCanal,
      BD,
      I,
      J,
      bu,
      BX,
    };
  });

  // Costo por kg de la liquidación (BI, BJ) y lo que va a taller o a venta con ese costo.
  const totalBD = filas.reduce((s, f) => s + f.BD, 0);
  const BI = caliente > 0 ? totalBD / caliente : 0;
  const BJ = frio > 0 ? totalBD / frio : 0;
  return filas.map(({ fila, I, J, bu, BX }) => ({
    ...fila,
    BI,
    BJ,
    BK: bu === 'DESPOSTE' ? I * BJ : 0,
    BL: bu === 'DESPOSTE' ? J * BI : 0,
    BM: bu === 'VENTA EN FRIO' ? BX * BJ : bu === 'VENTA EN CALIENTE' ? J * BI : 0,
  }));
}
