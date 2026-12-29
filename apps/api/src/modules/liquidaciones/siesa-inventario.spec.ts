import { canalesSiesa, cuerposSiesa } from './siesa-inventario';

describe('carga de canales a SIESA', () => {
  const filas = [
    { O: '100-1', F: 'NOVILLA', I: 222.004, BD: 4064629.2234 },
    { O: '100-2', F: 'VACA', I: 218.5, BD: 3998550 },
    { O: '100-3', F: 'BUFALO', I: 200, BD: 3000000 },
  ];

  it('toma lote, referencia por tipo, peso en frío y costo total de la hoja CANAL', () => {
    expect(canalesSiesa(filas)).toEqual([
      { lote: '100-1', tipo: 'NOVILLA', referencia: '01980', pesoKg: 222, costoTotal: 4064629.22 },
      { lote: '100-2', tipo: 'VACA', referencia: '01983', pesoKg: 218.5, costoTotal: 3998550 },
      { lote: '100-3', tipo: 'BUFALO', referencia: null, pesoKg: 200, costoTotal: 3000000 },
    ]);
  });

  it('usa el gancho del animal como lote cuando se conoce', () => {
    const ganchos: Record<string, string> = { '100-1': '100-91' };
    expect(canalesSiesa(filas.slice(0, 2), (f) => ganchos[String(f.O)] ?? null).map((c) => c.lote)).toEqual(['100-91', '100-2']);
  });

  it('arma los cuerpos de cargue-lotes y canal-vacuno con la fecha AAAAMMDD', () => {
    const c = cuerposSiesa(canalesSiesa(filas.slice(0, 1)), { empresa: 4, co: '301', bodega: '30101', fecha: '2026-12-29' }, true);
    expect(c.lotes).toEqual({ empresa: 4, fecha: '20261229', solo_validar: true, lotes: [{ lote: '100-1', referencia: '01980' }] });
    expect(c.canales).toEqual({
      empresa: 4,
      fecha: '20261229',
      co: '301',
      bodega: '30101',
      solo_validar: true,
      movimientos: [{ lote: '100-1', referencia: '01980', peso_kg: 222, costo_total: 4064629.22 }],
    });
  });
});
