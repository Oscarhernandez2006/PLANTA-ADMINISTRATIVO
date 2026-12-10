import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { GuiasTransporteService } from './guias-transporte.service';

describe('Remisión administrativa de canales', () => {
  const ctx = { plantId: 'planta', userId: 'usuario' } as AuthContext;
  const fecha = new Date('2026-12-09T00:00:00Z');
  const pieza = (especie: string | null, kg: number) => ({
    pesoCalienteKg: kg, despachoKg: null,
    canalPieza: { pieza: 'canal', evento: { canalAnimalTipo: especie, ordenBeneficio: { reference: 23, date: fecha } } },
  });

  async function servicio() {
    const dc = {
      id: 'dc', dcNumber: 1, tipo: 'frio', processDate: fecha, cerradaAt: fecha, updatedAt: fecha, clienteId: 'c',
      tienda: null, cliente: { concepto: 'CLIENTE', nit: null }, puntoEnvio: null, createdBy: { fullName: 'OPERARIO' },
    };
    const db = {
      appUser: { findUnique: jest.fn().mockResolvedValue({ active: true, accesoTotal: true, modulos: [] }) },
      canalDispatchOrder: { findFirst: jest.fn().mockResolvedValueOnce({ guiaTransporte: null }).mockResolvedValueOnce(dc) },
      canalDispatchOrderItem: { findMany: jest.fn().mockResolvedValue([pieza('novillo', 100), pieza('vaca', 200), pieza('novillo', 150), pieza(null, 90)]) },
      canalReceiptItem: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const module = await Test.createTestingModule({ providers: [GuiasTransporteService, { provide: PrismaService, useValue: db }] }).compile();
    return { db, service: module.get(GuiasTransporteService) };
  }

  it('consolida por especie sin mezclar animales del mismo lote y permite remisión sin guía', async () => {
    const { db, service } = await servicio();
    const r = await service.documentoRemisionCanales(ctx, 'dc');
    expect(r.codigo).toBe('DC1');
    expect(r.items.map((i) => [i.especie, i.unds, i.kg])).toEqual([['NOVILLO', 2, 250], ['VACA', 1, 200], [null, 1, 90]]);
    expect(db.canalDispatchOrder.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ id: 'dc', plantId: 'planta', status: 'facturado', deletedAt: null }),
    }));
  });

  it('rechaza órdenes inexistentes, de otra planta o no alistadas', async () => {
    const { db, service } = await servicio();
    db.canalDispatchOrder.findFirst.mockReset().mockResolvedValue(null);
    await expect(service.documentoRemisionCanales(ctx, 'dc')).rejects.toThrow('no existe');
    expect(db.canalDispatchOrderItem.findMany).not.toHaveBeenCalled();
  });

  it('exige acceso al listado de despachos', async () => {
    const { db, service } = await servicio();
    db.appUser.findUnique.mockResolvedValue({ active: true, accesoTotal: false, modulos: [] });
    await expect(service.documentoRemisionCanales(ctx, 'dc')).rejects.toThrow();
    expect(db.canalDispatchOrder.findFirst).not.toHaveBeenCalled();
  });
});
