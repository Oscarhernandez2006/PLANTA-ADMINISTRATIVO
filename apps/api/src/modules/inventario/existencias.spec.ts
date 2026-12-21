import { UserRole } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { existenciasProductos } from './existencias';
import { GeneralProductosService } from './general-productos.service';
import { GeneralBodegasService } from './general-bodegas.service';

jest.mock('../../common/producto-cliente', () => ({
  vistaPorCliente: jest.fn().mockResolvedValue((_cliente: string, producto: { codigo: string; nombre: string }) => producto),
}));
jest.mock('../../common/auth/modulos', () => ({ asegurarModulo: jest.fn() }));

describe('fechas de existencias', () => {
  it('refleja la fecha actual de la OC sin modificar empaque ni vencimiento', async () => {
    const cliente = { id: 'cliente', nit: null, concepto: 'Cliente' };
    const empaque = new Date('2026-12-18T00:00:00Z');
    const vencimiento = new Date('2027-01-02T00:00:00Z');
    const etiqueta = {
      id: 'etiqueta', codigo: 'A1', netoKg: 2, ref: null, fechaSacrificio: empaque,
      fechaEmpaque: empaque, fechaVencimiento: vencimiento,
      product: { id: 'producto', codigo: '1', nombre: 'Producto', categoria: null },
      bodega: { id: 'bodega', code: 1, nombre: 'Bodega', cliente },
      canastilla: { id: 'canastilla', numero: 1, codigo: 'C1', cerradaAt: empaque },
      conditioningOrder: { ocNumber: 27, processDate: empaque, cliente },
    };
    const prisma = {
      cliente: { findUnique: jest.fn().mockResolvedValue(cliente) },
      rotuladoEtiqueta: { findMany: jest.fn().mockResolvedValue([]) },
      acondicionamientoEtiqueta: { findMany: jest.fn().mockImplementation(async () => [etiqueta]) },
      postaReceiptItem: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const ctx = { userId: 'usuario', plantId: 'planta', role: UserRole.admin };
    const consultar = () => existenciasProductos(prisma as unknown as PrismaService, ctx);

    expect((await consultar())[0]).toMatchObject({ fechaProceso: empaque, fechaProduccion: empaque, fechaVencimiento: vencimiento });
    const nuevaFecha = new Date('2026-12-25T00:00:00Z');
    etiqueta.conditioningOrder.processDate = nuevaFecha;
    const existencias = await consultar();
    expect(existencias[0]).toMatchObject({ fechaProceso: nuevaFecha, fechaProduccion: empaque, fechaVencimiento: vencimiento });
    expect(prisma.acondicionamientoEtiqueta.findMany.mock.calls[0][0].select.conditioningOrder.select.processDate).toBe(true);

    const productos = new GeneralProductosService(prisma as unknown as PrismaService);
    productos['rotacion'] = jest.fn().mockResolvedValue(new Map());
    productos['fefo'] = jest.fn().mockResolvedValue(new Map());
    const resultado = await productos.ordenes(ctx, cliente.id, '1');
    expect(resultado.ordenes[0]).toMatchObject({ orden: 'OC27', fechaProceso: '2026-12-25', fechaProduccion: '2026-12-18', fechaVencimiento: '2027-01-02' });

    const bodegas = new GeneralBodegasService(prisma as unknown as PrismaService);
    expect(bodegas['porOrden'](existencias, '2026-12-21')[0]).toMatchObject({ fechaProceso: '2026-12-25', fechaProduccion: '2026-12-18', fechaVencimiento: '2027-01-02' });
  });
});
