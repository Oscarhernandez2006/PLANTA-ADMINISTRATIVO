import { calcularLote, calcularTotales, type AnimalLiq, type Tarifas } from './calculo';

const tarifas: Tarifas = { sacrificioAnimal: 70679, retomaAnimal: 30000, pielKg: 500, grasaKgAnimal: 7, grasaPrecioKg: 500, viscerasAnimal: 180000 };
const animal = (id: string, pie: number, caliente: number, frio: number, piel: number, frioEstimado = false): AnimalLiq => ({ id, turno: null, codigo: null, tipo: 'MACHO', pesoPieKg: pie, calienteKg: caliente, frioKg: frio, frioEstimado, pielKg: piel });
const animales = [animal('a', 520, 300, 294, 40), animal('b', 450, 250, 245, 35)];

describe('calculo de liquidación', () => {
  it('compra en finca: compra + gastos − recuperaciones, costo repartido por peso caliente', () => {
    const l = calcularLote({ base: 'finca', pesoFincaKg: 1000, precioKg: 8000, flete: 100000, comision: 0, otros: 0, animales }, tarifas);
    expect(l.compra).toBe(8_000_000);
    expect(l.gastos.total).toBe(2 * 70679 + 100000);
    expect(l.recuperaciones).toEqual({ retoma: 60000, piel: 37500, grasa: 7000, visceras: 360000, total: 464500 });
    expect(l.costo).toBe(8_000_000 + 241358 - 464500);
    expect(l.animales[0].costoCanal).toBeCloseTo((7_776_858 * 300) / 550, 6);
    expect(l.rendimiento).toBeCloseTo(0.55);
    expect(l.mermaViajeKg).toBe(30);
    expect(l.errores).toEqual([]);
  });

  it('compra en canal caliente: sin gastos de planta y la base es el peso caliente', () => {
    const l = calcularLote({ base: 'caliente', pesoFincaKg: null, precioKg: 15000, flete: 100000, comision: 5000, otros: 1, animales }, tarifas);
    expect(l.compra).toBe(550 * 15000);
    expect(l.gastos.total).toBe(0);
    expect(l.costo).toBe(550 * 15000 - 464500);
  });

  it('sin precio ni peso en finca no hay costo y la liquidación no está lista', () => {
    const l = calcularLote({ base: 'finca', pesoFincaKg: null, precioKg: null, flete: 0, comision: 0, otros: 0, animales }, tarifas);
    expect(l.costo).toBeNull();
    expect(l.errores).toEqual(['Digita el peso en finca.', 'Digita el precio por kg.']);
    expect(calcularTotales([l], true).listo).toBe(false);
  });

  it('el frío estimado exige confirmación para liquidar', () => {
    const l = calcularLote({ base: 'planta', pesoFincaKg: null, precioKg: 8000, flete: 0, comision: 0, otros: 0, animales: [animal('a', 520, 300, 294, 40, true)] }, tarifas);
    expect(calcularTotales([l], false).listo).toBe(false);
    expect(calcularTotales([l], true).listo).toBe(true);
    expect(calcularTotales([l], true).costo).toBe(l.costo);
  });
});
