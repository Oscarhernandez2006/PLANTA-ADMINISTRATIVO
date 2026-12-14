import { BadRequestException, Controller, Get, Header, Headers, Query, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import { plantToday } from '../../common/plant-date';
import { PrismaService } from '../../prisma/prisma.service';
import { PRODUCTO_PIEZA } from './producto-canal';

const LIMITE = 100;
const MAX_RANGO_MS = 31 * 24 * 60 * 60 * 1000;

function instante(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) throw new BadRequestException('Las fechas deben incluir hora y zona horaria ISO 8601.');
  const [, year, month, day, hour, minute, second = '0', zone] = match;
  const calendar = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const offset = zone === 'Z' ? [0, 0] : zone.slice(1).split(':').map(Number);
  const date = new Date(value);
  if (calendar.getUTCFullYear() !== Number(year) || calendar.getUTCMonth() !== Number(month) - 1 ||
      calendar.getUTCDate() !== Number(day) || Number(hour) > 23 || Number(minute) > 59 ||
      Number(second) > 59 || offset[0] > 23 || offset[1] > 59 || Number.isNaN(date.getTime())) {
    throw new BadRequestException('Fecha u hora inválida.');
  }
  return date;
}

@Controller('integraciones/v1/despachos')
export class IntegracionDespachosController {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async listar(
    @Headers('authorization') authorization?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('cursor') cursor?: string,
  ) {
    const token = this.config.get<string>('SIGROUTE_API_TOKEN');
    if (!token || token.length < 32) throw new ServiceUnavailableException('Integración no configurada.');
    const recibido = /^Bearer ([^\s]+)$/.exec(authorization ?? '')?.[1];
    const hash = (value: string) => createHash('sha256').update(value).digest();
    if (!recibido || !timingSafeEqual(hash(recibido), hash(token))) throw new UnauthorizedException('Token inválido.');
    if ((desde == null) !== (hasta == null)) throw new BadRequestException('Indique desde y hasta juntos.');
    const hoy = plantToday();
    const inicio = instante(desde ?? `${hoy}T00:00:00-05:00`);
    const fin = hasta ? instante(hasta) : new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
    if (fin <= inicio || fin.getTime() - inicio.getTime() > MAX_RANGO_MS) {
      throw new BadRequestException('El rango debe ser positivo y no exceder 31 días.');
    }
    if (cursor && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor)) {
      throw new BadRequestException('Cursor inválido.');
    }
    const ordenes = await this.prisma.canalDispatchOrder.findMany({
      where: { deletedAt: null, createdAt: { gte: inicio, lt: fin } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: LIMITE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, dcNumber: true, tipo: true, status: true, registrationDate: true, processDate: true,
        createdAt: true, updatedAt: true, cerradaAt: true,
        plant: { select: { id: true, code: true, legalName: true } },
        cliente: { select: { id: true, code: true, concepto: true, nit: true, direccion: true, ciudad: true, tiendas: { select: { codigo: true, nombre: true, direccion: true, ciudad: true } } } },
        tienda: { select: { id: true, codigo: true, nombre: true, direccion: true, ciudad: true } },
        puntoEnvio: { select: { id: true, razonSocial: true, nit: true, direccion: true, municipio: true, departamento: true } },
        pickings: { select: {
          id: true, ocNumero: true, tiendaCodigo: true, tiendaNombre: true, remisionNumero: true, status: true,
          lineas: { select: { plu: true, productoCliente: true, kgPedidos: true, product: { select: { codigo: true, nombre: true } } } },
        } },
        productos: { select: { pickingId: true, unds: true, netoKg: true, product: { select: { codigo: true, nombre: true } } } },
        items: { select: { pesoCalienteKg: true, despachoKg: true, canalPieza: { select: { pieza: true } } } },
        canalesRecibidas: { select: { pesoKg: true, despachoKg: true, productoExterno: true } },
      },
    });
    const hayMas = ordenes.length > LIMITE;
    const pagina = ordenes.slice(0, LIMITE);
    return {
      rango: { desde: inicio.toISOString(), hasta: fin.toISOString(), hastaExclusivo: true, campo: 'createdAt' },
      siguienteCursor: hayMas ? pagina[pagina.length - 1].id : null,
      ordenes: pagina.map(({ items, canalesRecibidas, productos, pickings, registrationDate, processDate, cliente, ...orden }) => ({
        ...orden,
        cliente: { id: cliente.id, code: cliente.code, concepto: cliente.concepto, nit: cliente.nit, direccion: cliente.direccion, ciudad: cliente.ciudad },
        numeroOrden: `DC${orden.dcNumber}`,
        fechaRegistro: registrationDate.toISOString().slice(0, 10),
        fechaProceso: processDate.toISOString().slice(0, 10),
        preordenes: pickings.map(({ lineas, ...picking }) => ({
          ...picking,
          destino: cliente.tiendas.find((tienda) => tienda.codigo === picking.tiendaCodigo) ?? null,
          lineas: lineas.map(({ kgPedidos, ...linea }) => ({ ...linea, kgPedidos: Number(kgPedidos) })),
        })),
        productosDespachados: productos.map(({ netoKg, ...producto }) => ({ ...producto, netoKg: Number(netoKg) })),
        canalesDespachadas: items.map((item) => ({ producto: PRODUCTO_PIEZA[item.canalPieza.pieza], kg: Number(item.despachoKg ?? item.pesoCalienteKg) })),
        canalesRecibidasDespachadas: canalesRecibidas.map((item) => ({ producto: item.productoExterno, kg: Number(item.despachoKg ?? item.pesoKg) })),
      })),
    };
  }
}
