import { calcularLote, calcularTotales, type AnimalLiq, type Tarifas } from './calculo';
import { filasHojaCanal, semanaExcel } from './hoja-canal';

const tarifas: Tarifas = { sacrificioAnimal: 70679, retomaAnimal: 30000, pielKg: 500, grasaKgAnimal: 7, grasaPrecioKg: 500, viscerasAnimal: 180000 };
const animal = (id: string, codigo: string, pie: number, caliente: number, frio: number, piel: number): AnimalLiq => ({ id, turno: 1, codigo, tipo: 'MACHO', pesoPieKg: pie, calienteKg: caliente, frioKg: frio, frioEstimado: false, pielKg: piel });

describe('hoja CANAL', () => {
  it('semana como WEEKNUM de Excel', () => {
    expect(semanaExcel('2026-12-01')).toBe(49);
    expect(semanaExcel('2026-01-01')).toBe(1);
    expect(semanaExcel('2026-01-04')).toBe(2);
  });

  it('una fila por animal; el costo (BD) suma lo liquidado y cada destino va en su columna', () => {
    const l1 = calcularLote({ base: 'finca', pesoFincaKg: 1000, precioKg: 8000, flete: 90000, comision: 0, otros: 30000, animales: [animal('a', '26490012', 520, 300, 294, 40), animal('b', '26490013', 450, 250, 245, 35)] }, tarifas);
    const l2 = calcularLote({ base: 'caliente', pesoFincaKg: null, precioKg: 16000, flete: 0, comision: 0, otros: 0, animales: [animal('c', '26490020', 480, 270, 264.6, 38)] }, tarifas);
    const filas = filasHojaCanal({
      lote: '24-25',
      proveedor: '1067912406 - MIGUEL ROSA',
      nitProveedor: '901916192',
      facturaProveedor: 'PRG-327',
      nitFlete: null,
      nitComisionista: null,
      tarifas,
      lotes: [
        { reference: 24, date: '2026-12-01', base: 'finca', flete: 90000, comision: 0, otros: 30000, calculo: l1 },
        { reference: 25, date: '2026-12-01', base: 'caliente', flete: 0, comision: 0, otros: 0, calculo: l2 },
      ],
      animal: { a: { finca: '00213 - BELLAVISTA', tipo: 'NOVILLO' }, b: { finca: '00213 - BELLAVISTA', tipo: 'NOVILLA' }, c: { finca: null, tipo: 'VACA' } },
      destinos: {
        a: [{ pieza: 'canal', tipo: 'desposte', documento: 'OD14', cliente: 'ALMACENES EXITO S.A.', ops: ['OP13'] }],
        b: [{ pieza: 'canal', tipo: 'frio', documento: 'DC76', cliente: 'CARNES SANTACRUZ', ops: [] }],
        c: [{ pieza: 'canal', tipo: 'inventario', documento: null, cliente: null, ops: [] }],
      },
    });
    const total = calcularTotales([l1, l2], true);
    expect(filas).toHaveLength(3);
    expect(filas.reduce((s, f) => s + Number(f.BD), 0)).toBeCloseTo(total.costo!, 4);
    expect(filas.reduce((s, f) => s + Number(f.AO), 0)).toBeCloseTo(total.compra!, 4);
    expect(filas[0]).toMatchObject({ A: '24-25', R: '24-25', C: '24', G: 26490012, H: 12, O: '24-12', L: 'OD14 (OP13)', M: '20261201', W: 49, BU: 'DESPOSTE', BT: 'DESPACHO DE M.P A PROCESO', AQ: 70679, F: 'NOVILLO', E: '00213 - BELLAVISTA', AP: 'PRG-327', N: '901916192' });
    expect(filas[1]).toMatchObject({ L: 'DC76', BU: 'VENTA EN FRIO', BT: 'CARNES SANTACRUZ', BO: 0 });
    // Comprada en canal: sin sacrificio; sigue en inventario: REMISION 1 y cuenta en inventario.
    expect(filas[2]).toMatchObject({ AQ: 0, L: 1, BU: null, BO: 1, BP: 264.6 });
    expect(filas[0].BK).toBeCloseTo(294 * Number(filas[0].BJ), 6);
  });
});
