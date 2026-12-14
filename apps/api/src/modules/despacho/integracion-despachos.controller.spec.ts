import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../../prisma/prisma.service';
import { IntegracionDespachosController } from './integracion-despachos.controller';

describe('Integración de despachos', () => {
  const token = 'token-seguro-de-prueba-con-32-caracteres';
  const bearer = `Bearer ${token}`;
  const inicio = '2026-12-10T23:00:00-05:00';
  const fin = '2026-12-11T02:00:00-05:00';

  async function preparar(secret: string | undefined = token) {
    const findMany = jest.fn().mockResolvedValue([]);
    const module = await Test.createTestingModule({
      controllers: [IntegracionDespachosController],
      providers: [
        { provide: PrismaService, useValue: { canalDispatchOrder: { findMany } } },
        { provide: ConfigService, useValue: { get: () => secret } },
      ],
    }).compile();
    return { controller: module.get(IntegracionDespachosController), findMany };
  }

  it('rechaza tokens ausentes, errados o configuración insegura sin consultar datos', async () => {
    const { controller, findMany } = await preparar();
    await expect(controller.listar()).rejects.toThrow('Token inválido');
    await expect(controller.listar('Bearer incorrecto')).rejects.toThrow('Token inválido');
    const sinToken = await preparar('');
    await expect(sinToken.controller.listar(bearer)).rejects.toThrow('no configurada');
    expect(findMany).not.toHaveBeenCalled();
    expect(sinToken.findMany).not.toHaveBeenCalled();
  });

  it('consulta rangos que cruzan medianoche con fin exclusivo', async () => {
    const { controller, findMany } = await preparar();
    const result = await controller.listar(bearer, inicio, fin);
    expect(result.rango).toEqual({ desde: '2026-12-11T04:00:00.000Z', hasta: '2026-12-11T07:00:00.000Z', hastaExclusivo: true, campo: 'createdAt' });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { deletedAt: null, createdAt: { gte: new Date(result.rango.desde), lt: new Date(result.rango.hasta) } },
      take: 101,
    }));
  });

  it('protege la ruta HTTP y no permite almacenar la respuesta', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const module = await Test.createTestingModule({
      controllers: [IntegracionDespachosController],
      providers: [
        { provide: PrismaService, useValue: { canalDispatchOrder: { findMany } } },
        { provide: ConfigService, useValue: { get: () => token } },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    try {
      await request(app.getHttpServer()).get('/api/integraciones/v1/despachos').expect(401);
      const response = await request(app.getHttpServer()).get('/api/integraciones/v1/despachos')
        .set('Authorization', bearer).query({ desde: inicio, hasta: fin }).expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body.ordenes).toEqual([]);
      expect(findMany).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it('rechaza rangos incompletos, fechas inválidas y sin zona', async () => {
    const { controller, findMany } = await preparar();
    await expect(controller.listar(bearer, inicio)).rejects.toThrow();
    await expect(controller.listar(bearer, '2026-02-30T01:00:00-05:00', fin)).rejects.toThrow();
    await expect(controller.listar(bearer, '2026-12-10T23:00:00', fin)).rejects.toThrow();
    await expect(controller.listar(bearer, fin, inicio)).rejects.toThrow();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('mantiene separados los kilos pedidos de los despachados y entrega cursor', async () => {
    const { controller, findMany } = await preparar();
    const id = '00000000-0000-4000-8000-000000000001';
    const orden = {
      id, dcNumber: 1, registrationDate: new Date('2026-12-10T00:00:00Z'), processDate: new Date('2026-12-11T00:00:00Z'),
      cliente: { id: 'c', code: 1, concepto: 'CLIENTE', nit: null, direccion: null, ciudad: null, tiendas: [] },
      pickings: [{ id: 'p', lineas: [{ kgPedidos: '120.25', product: { codigo: '1', nombre: 'POSTA' } }] }],
      productos: [{ pickingId: 'p', netoKg: '110.50', unds: 2, product: { codigo: '1', nombre: 'POSTA' } }],
      items: [{ despachoKg: null, pesoCalienteKg: '90.20', canalPieza: { pieza: 'canal' } }],
      canalesRecibidas: [{ despachoKg: '80.50', pesoKg: '90', productoExterno: null }],
    };
    findMany.mockResolvedValue(Array.from({ length: 101 }, () => orden));
    const result = await controller.listar(bearer, inicio, fin);
    expect(result.ordenes).toHaveLength(100);
    expect(result.siguienteCursor).toBe(id);
    expect(result.ordenes[0]).toMatchObject({
      numeroOrden: 'DC1', fechaProceso: '2026-12-11',
      preordenes: [{ lineas: [{ kgPedidos: 120.25 }] }],
      productosDespachados: [{ netoKg: 110.5 }],
      canalesDespachadas: [{ kg: 90.2, producto: { codigo: '10001', nombre: 'CANAL COMPLETA DE RES' } }],
      canalesRecibidasDespachadas: [{ kg: 80.5 }],
    });
    await controller.listar(bearer, inicio, fin, id);
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: { id }, skip: 1 }));
  });
});
