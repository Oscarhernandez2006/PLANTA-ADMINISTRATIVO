import { UserRole } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { InformeDesposteService } from '../informes/informe-desposte.service';
import type { InformeAcondicionamientoService } from '../informes/informe-acondicionamiento.service';
import { OrdenesProduccionService } from './ordenes-produccion.service';

jest.mock('../../common/op-bitacora', () => ({ anotarOP: jest.fn() }));

describe('fechas de órdenes de producción', () => {
  const ctx = { userId: 'usuario', plantId: 'planta', role: UserRole.admin };
  const prisma = {
    appUser: { findUnique: jest.fn() },
    cliente: { findFirst: jest.fn() },
    transferOrder: { aggregate: jest.fn(), create: jest.fn() },
    conditioningOrder: { aggregate: jest.fn(), create: jest.fn() },
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const service = new OrdenesProduccionService(
    prisma as unknown as PrismaService,
    {} as InformeDesposteService,
    {} as InformeAcondicionamientoService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-12-18T15:00:00Z'));
    prisma.appUser.findUnique.mockResolvedValue({ active: true, accesoTotal: true, modulos: [] });
    prisma.cliente.findFirst.mockResolvedValue({ id: 'cliente', concepto: 'Cliente' });
    prisma.transferOrder.aggregate.mockResolvedValue({ _max: { otNumber: 0 } });
    prisma.transferOrder.create.mockResolvedValue({ id: 'ot', otNumber: 1 });
    prisma.conditioningOrder.aggregate.mockResolvedValue({ _max: { ocNumber: 0 } });
    prisma.conditioningOrder.create.mockResolvedValue({ id: 'oc', ocNumber: 1 });
    prisma.$transaction.mockImplementation(async (fn) => fn(prisma));
  });

  afterEach(() => jest.useRealTimers());

  it('crea la OC y su OT para una fecha posterior, también en lote', async () => {
    const dto = { servicio: 'acondicionamiento' as const, clienteId: 'cliente', processDate: '2026-12-25', confirmado: true };
    const result = await service.crear(ctx, dto);
    expect(result.fecha).toBe('2026-12-25');
    expect(prisma.transferOrder.create.mock.calls[0][0].data.processDate.toISOString()).toBe('2026-12-25T00:00:00.000Z');
    expect(prisma.conditioningOrder.create.mock.calls[0][0].data.processDate.toISOString()).toBe('2026-12-25T00:00:00.000Z');
    const lote = await service.crearLote(ctx, [dto]);
    expect(lote.errores).toEqual([]);
    expect(lote.creadas[0].fecha).toBe('2026-12-25');
  });

  it('rechaza fechas pasadas al crear OC y conserva el límite de desposte', async () => {
    await expect(service.crear(ctx, { servicio: 'acondicionamiento', processDate: '2026-12-17' })).rejects.toThrow('anterior a hoy');
    await expect(service.crear(ctx, { servicio: 'desposte', processDate: '2026-12-20' })).rejects.toThrow('hoy o mañana');
  });

  it('permite editar OC a futuro sin eliminar los límites anteriores ni el motivo con etiquetas', async () => {
    const registro = new Date('2026-12-17T00:00:00Z');
    await expect(service['validarFechaProceso'](ctx, '2026-12-25', registro, 0, {}, 'acondicionamiento')).resolves.toBeUndefined();
    await expect(service['validarFechaProceso'](ctx, '2026-12-15', registro, 0, {}, 'acondicionamiento')).rejects.toThrow('anterior al día previo');
    await expect(service['validarFechaProceso'](ctx, '2026-12-25', registro, 0, {}, 'desposte')).rejects.toThrow('un día antes o después');
    await expect(service['validarFechaProceso'](ctx, '2026-12-25', registro, 1, {}, 'acondicionamiento')).rejects.toThrow('motivo');
    await expect(service['validarFechaProceso'](ctx, '2026-12-25', registro, 1, { motivo: 'Programación' }, 'acondicionamiento')).resolves.toBeUndefined();
  });
});
