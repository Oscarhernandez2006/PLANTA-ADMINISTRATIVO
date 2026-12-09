import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

export const MODULO_PIEZAS_DESPOSTE = '/configuracion/piezas-desposte';
export const MODULO_CONSERVACION = '/configuracion/conservacion';

/*
 * Configuración → 16. Piezas desposte y 16. Conservación (FrigoAPP). Las dos son vistas de la
 * misma asignación cliente ↔ producto (`ClienteProducto`): Piezas desposte edita piezas por canal
 * y unidades por caja; Conservación edita REF/PLU/SKU, caducidad y temperatura refrigerado y
 * congelado. Asignar un producto desde cualquiera de las dos crea la fila con los valores por
 * defecto de la otra. El tipo (MATERIA PRIMA, EN PROCESO, TERMINADO, SUBPRODUCTO) sale de la
 * categoría del producto y se puede cambiar. Mismas reglas que la estación (PLANTA `conservacion`).
 */

export const TIPOS = ['MATERIA PRIMA', 'EN PROCESO', 'TERMINADO', 'SUBPRODUCTO'] as const;
const limpio = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : value);

class DatosDto {
  @IsOptional()
  @IsIn(TIPOS, { message: 'Tipo no válido.' })
  tipo?: (typeof TIPOS)[number];

  @IsOptional()
  @Transform(vacioANull)
  @Transform(limpio)
  @IsString()
  @MaxLength(60)
  refPluSku?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  refrigeradoDias?: number;

  @IsOptional()
  @Transform(limpio)
  @IsString()
  @MaxLength(40)
  refrigeradoTemp?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  congeladoDias?: number;

  @IsOptional()
  @Transform(limpio)
  @IsString()
  @MaxLength(40)
  congeladoTemp?: string;

  @IsOptional()
  @IsInt()
  @Min(1, { message: 'Piezas por canal: mínimo 1.' })
  @Max(999)
  piezasPorCanal?: number;

  @IsOptional()
  @IsInt()
  @Min(1, { message: 'Unidades por caja: mínimo 1.' })
  @Max(9999)
  undsPorCaja?: number;
}

export class AsignarProductoDto extends DatosDto {
  @IsUUID('4', { message: 'Selecciona el producto.' })
  productId!: string;
}

export class EditarAsignacionDto extends DatosDto {}

/** Refrigerado sin caducidad (la etiqueta vencería el mismo día) o congelado que dura menos que refrigerado. */
const alerta = (p: { refrigeradoDias: number; congeladoDias: number }) => p.refrigeradoDias === 0 || (p.congeladoDias > 0 && p.congeladoDias < p.refrigeradoDias);

function tipoPorCategoria(categoria: string | null): (typeof TIPOS)[number] {
  switch (categoria) {
    case 'PRODUCTO EN PROCESO':
      return 'EN PROCESO';
    case 'RES SUBPRODUCTOS':
      return 'SUBPRODUCTO';
    case 'RES PRODUCTOS TERMINADOS':
      return 'TERMINADO';
    default:
      return 'MATERIA PRIMA';
  }
}

const asignacionSelect = { tipo: true, refPluSku: true, plu: true, refrigeradoDias: true, refrigeradoTemp: true, congeladoDias: true, congeladoTemp: true, piezasPorCanal: true, undsPorCaja: true, createdAt: true, product: { select: { id: true, codigo: true, nombre: true, categoria: true, active: true } } } as const;
const ordenCodigo = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

@Injectable()
export class ClienteProductoService {
  constructor(private readonly prisma: PrismaService) {}

  /** Basta con tener cualquiera de los dos módulos (son dos vistas de la misma información). */
  private async asegurar(ctx: AuthContext) {
    const yo = await this.prisma.appUser.findUnique({ where: { id: ctx.userId }, select: { accesoTotal: true, modulos: true, active: true } });
    if (!yo?.active || !(yo.accesoTotal || yo.modulos.includes(MODULO_PIEZAS_DESPOSTE) || yo.modulos.includes(MODULO_CONSERVACION))) {
      throw new ForbiddenException({ statusCode: 403, message: 'No tienes acceso a este módulo. Solicita que te lo activen en Configuración → Permisos.', permiso: { modulo: MODULO_CONSERVACION } });
    }
  }

  /** Clientes activos con cuántos productos tienen asignados y cuántos con alerta de conservación. */
  async clientes(ctx: AuthContext) {
    await this.asegurar(ctx);
    const [clientes, filas] = await Promise.all([
      this.prisma.cliente.findMany({ where: { active: true }, select: { id: true, concepto: true, nit: true }, orderBy: { concepto: 'asc' } }),
      this.prisma.clienteProducto.findMany({ where: { product: { plantId: ctx.plantId } }, select: { clienteId: true, refrigeradoDias: true, congeladoDias: true } }),
    ]);
    const productos = new Map<string, number>();
    const alertas = new Map<string, number>();
    for (const f of filas) {
      productos.set(f.clienteId, (productos.get(f.clienteId) ?? 0) + 1);
      if (alerta(f)) alertas.set(f.clienteId, (alertas.get(f.clienteId) ?? 0) + 1);
    }
    return clientes.map((c) => ({ ...c, productos: productos.get(c.id) ?? 0, alertas: alertas.get(c.id) ?? 0 }));
  }

  /** Productos asignados al cliente y los disponibles para asignar (activos, con su tipo sugerido). */
  async productos(ctx: AuthContext, clienteId: string) {
    await this.asegurar(ctx);
    const cliente = await this.prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true, concepto: true, nit: true, active: true } });
    if (!cliente) throw new NotFoundException('Cliente no encontrado.');
    const [asignados, todos] = await Promise.all([
      this.prisma.clienteProducto.findMany({ where: { clienteId, product: { plantId: ctx.plantId } }, select: asignacionSelect }),
      this.prisma.product.findMany({ where: { plantId: ctx.plantId, active: true }, select: { id: true, codigo: true, nombre: true, categoria: true } }),
    ]);
    const usados = new Set(asignados.map((a) => a.product.id));
    return {
      cliente,
      productos: asignados
        .map(({ product, createdAt, ...a }) => ({ ...a, ...product, productId: product.id, asignadoAt: createdAt.toISOString(), alerta: alerta(a) }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || ordenCodigo(a.codigo, b.codigo)),
      disponibles: todos
        .filter((p) => !usados.has(p.id))
        .map((p) => ({ ...p, tipoSugerido: tipoPorCategoria(p.categoria) }))
        .sort((a, b) => ordenCodigo(a.codigo, b.codigo)),
    };
  }

  private datos(dto: DatosDto) {
    const d: Prisma.ClienteProductoUncheckedUpdateInput = {};
    if (dto.tipo !== undefined) d.tipo = dto.tipo;
    if (dto.refPluSku !== undefined) d.refPluSku = dto.refPluSku || null;
    if (dto.refrigeradoDias !== undefined) d.refrigeradoDias = dto.refrigeradoDias;
    if (dto.refrigeradoTemp !== undefined) d.refrigeradoTemp = dto.refrigeradoTemp || '0°C A 4°C';
    if (dto.congeladoDias !== undefined) d.congeladoDias = dto.congeladoDias;
    if (dto.congeladoTemp !== undefined) d.congeladoTemp = dto.congeladoTemp || '-18°C A -25°C';
    if (dto.piezasPorCanal !== undefined) d.piezasPorCanal = dto.piezasPorCanal;
    if (dto.undsPorCaja !== undefined) d.undsPorCaja = dto.undsPorCaja;
    return d;
  }

  async asignar(ctx: AuthContext, clienteId: string, dto: AsignarProductoDto) {
    await this.asegurar(ctx);
    const cliente = await this.prisma.cliente.findFirst({ where: { id: clienteId, active: true }, select: { id: true } });
    if (!cliente) throw new BadRequestException('El cliente no existe o está inactivo.');
    const product = await this.prisma.product.findFirst({ where: { id: dto.productId, plantId: ctx.plantId, active: true }, select: { id: true, categoria: true } });
    if (!product) throw new BadRequestException('El producto no existe o está inactivo.');
    try {
      const { productId: _p, ...resto } = dto;
      const r = await this.prisma.clienteProducto.create({ data: { ...(this.datos(resto) as Omit<Prisma.ClienteProductoUncheckedCreateInput, 'clienteId' | 'productId'>), clienteId, productId: product.id, tipo: dto.tipo ?? tipoPorCategoria(product.categoria) }, select: asignacionSelect });
      return this.salida(r);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException('Este cliente ya tiene ese producto asignado.');
      throw err;
    }
  }

  async editar(ctx: AuthContext, clienteId: string, productId: string, dto: EditarAsignacionDto) {
    await this.asegurar(ctx);
    const existe = await this.prisma.clienteProducto.findFirst({ where: { clienteId, productId, product: { plantId: ctx.plantId } }, select: { clienteId: true } });
    if (!existe) throw new NotFoundException('El producto no está asignado a este cliente.');
    const r = await this.prisma.clienteProducto.update({ where: { clienteId_productId: { clienteId, productId } }, data: this.datos(dto), select: asignacionSelect });
    return this.salida(r);
  }

  /** Quita la asignación. Las etiquetas ya impresas conservan sus datos. */
  async quitar(ctx: AuthContext, clienteId: string, productId: string) {
    await this.asegurar(ctx);
    const r = await this.prisma.clienteProducto.deleteMany({ where: { clienteId, productId, product: { plantId: ctx.plantId } } });
    if (!r.count) throw new NotFoundException('El producto no está asignado a este cliente.');
    return { ok: true };
  }

  private salida(r: Prisma.ClienteProductoGetPayload<{ select: typeof asignacionSelect }>) {
    const { product, createdAt, ...a } = r;
    return { ...a, ...product, productId: product.id, asignadoAt: createdAt.toISOString(), alerta: alerta(a) };
  }
}

/** Configuración → 16. Piezas desposte / 16. Conservación: asignación cliente ↔ producto. */
@UseGuards(JwtAuthGuard)
@Controller('configuracion/cliente-producto')
export class ClienteProductoController {
  constructor(private readonly service: ClienteProductoService) {}

  @Get('clientes')
  clientes(@CurrentUser() user: AuthContext) {
    return this.service.clientes(user);
  }

  @Get('clientes/:clienteId/productos')
  productos(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string) {
    return this.service.productos(user, clienteId);
  }

  @Post('clientes/:clienteId/productos')
  asignar(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Body() dto: AsignarProductoDto) {
    return this.service.asignar(user, clienteId, dto);
  }

  @Patch('clientes/:clienteId/productos/:productId')
  editar(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Param('productId', ParseUUIDPipe) productId: string, @Body() dto: EditarAsignacionDto) {
    return this.service.editar(user, clienteId, productId, dto);
  }

  @Delete('clientes/:clienteId/productos/:productId')
  quitar(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.service.quitar(user, clienteId, productId);
  }
}

@Module({ controllers: [ClienteProductoController], providers: [ClienteProductoService] })
export class ClienteProductoModule {}
