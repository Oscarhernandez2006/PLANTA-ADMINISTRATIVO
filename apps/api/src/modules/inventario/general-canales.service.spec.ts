import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { GeneralCanalesService } from './general-canales.service';

describe('GeneralCanalesService · especie', () => {
  it('devuelve la especie de cada pieza y null para canales recibidas o sin clasificación', async () => {
    const cliente = { id: 'cliente', nit: null, concepto: 'CLIENTE' };
    const bodega = { id: 'bodega', code: 1, nombre: 'BODEGA', clienteId: cliente.id, cliente };
    const orden = { reference: 23, date: new Date('2026-12-09T00:00:00Z'), cliente: cliente.concepto };
    const pieza = (id: string, especie: string | null, sequence: number) => ({
      id, pieza: 'canal', pesoKg: 100, turno: sequence, bodega: bodega.nombre, cliente: null, cava: 'CAVA 1',
      evento: { sequence, canalTipo: 'canal_completa', canalAnimalTipo: especie, ordenBeneficio: orden },
    });
    const db = {
      appUser: { findUnique: jest.fn().mockResolvedValue({ active: true, accesoTotal: true, modulos: [] }) },
      cliente: { findUnique: jest.fn().mockResolvedValue(cliente) },
      bodega: { findMany: jest.fn().mockResolvedValue([bodega]) },
      canalPieza: { findMany: jest.fn().mockResolvedValue([pieza('p1', 'novillo', 1), pieza('p2', null, 2)]) },
      canalReceiptItem: { findMany: jest.fn().mockResolvedValue([{
        id: 'r1', codigo: 1, pesoKg: 90, cava: null, bodegaId: bodega.id, barcodeExterno: null,
        productoExterno: null, fechaBeneficio: null,
        receiptOrder: { receiptNumber: 5, processDate: orden.date, bodegaId: bodega.id, cliente: { concepto: cliente.concepto } },
      }]) },
    };
    const module = await Test.createTestingModule({ providers: [GeneralCanalesService, { provide: PrismaService, useValue: db }] }).compile();
    const service = module.get(GeneralCanalesService);
    const ctx = { plantId: 'planta', userId: 'usuario' } as AuthContext;

    const propias = await service.piezas(ctx, 'cliente', cliente.id, '10001', 'OB23');
    expect(propias.piezas.map((p) => [p.id, p.especie])).toEqual([['p1', 'NOVILLO'], ['p2', null]]);
    const recibidas = await service.piezas(ctx, 'cliente', cliente.id, 'RC', 'RC5');
    expect(recibidas.piezas[0].especie).toBeNull();
  });
});
