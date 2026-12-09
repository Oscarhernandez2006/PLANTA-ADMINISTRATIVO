import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

export const MODULO_PRODUCTOS = '/configuracion/productos';

/*
 * Configuración → 13. Productos (FrigoAPP: categoría, código, producto). El código es único por
 * planta y NO se cambia después de creado: va en los códigos de barras de las etiquetas, en los
 * precios y en las reglas de corte. Por convención empieza por el código de la categoría
 * (11 → 11000, 11001…), así que al registrar se propone el siguiente libre de la categoría.
 * La categoría se guarda por nombre en `Product.categoria` (lo que comparan la estación y los
 * informes). Eliminar: sin registros se borra; con registros se inactiva.
 */

const mayus = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toUpperCase() : value);

export class CrearProductoDto {
  @Transform(mayus)
  @IsString()
  @MinLength(3, { message: 'Escribe el nombre de la categoría.' })
  categoria!: string;

  @Transform(mayus)
  @IsString()
  @Matches(/^[A-Z0-9-]{1,20}$/i, { message: 'El código: números o letras, hasta 20 caracteres.' })
  codigo!: string;

  @Transform(mayus)
  @IsString()
  @MinLength(2, { message: 'Escribe el nombre del producto.' })
  @MaxLength(160)
  nombre!: string;
}

export class EditarProductoDto {
  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MinLength(3, { message: 'Escribe el nombre de la categoría.' })
  categoria?: string;

  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MinLength(2, { message: 'Escribe el nombre del producto.' })
  @MaxLength(160)
  nombre?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

const select = { id: true, codigo: true, nombre: true, categoria: true, active: true, createdAt: true } as const;
const usoSelect = { rotuladoEtiquetas: true, acondicionamientoEtiquetas: true, postaReceiptItems: true, transferItems: true, dispatchProductItems: true, pickingItems: true, pickingLineas: true, clientes: true, clientePlus: true, precios: true, reglasCorte: true, rotuladoConsecutivos: true, rotuladoConsecutivosEstacion: true } as const;
const ordenCodigo = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

@Injectable()
export class ProductosService {
  constructor(private readonly prisma: PrismaService) {}

  private async categorias(plantId: string) {
    const cats = await this.prisma.productCategory.findMany({ where: { plantId }, select: { id: true, codigo: true, nombre: true, active: true } });
    return cats.sort((a, b) => ordenCodigo(a.codigo, b.codigo));
  }

  /** Todos los productos de la planta (activos e inactivos) con la cantidad de registros que los usan. */
  async listar(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    const [categorias, rows] = await Promise.all([
      this.categorias(ctx.plantId),
      this.prisma.product.findMany({ where: { plantId: ctx.plantId }, select: { ...select, _count: { select: usoSelect } } }),
    ]);
    const orden = new Map(categorias.map((c, i) => [c.nombre, i]));
    const productos = rows
      .map(({ _count, ...p }) => ({ ...p, creadoAt: p.createdAt.toISOString(), etiquetas: _count.rotuladoEtiquetas + _count.acondicionamientoEtiquetas, uso: Object.values(_count).reduce((s, n) => s + n, 0) }))
      .sort((a, b) => (orden.get(a.categoria ?? '') ?? 999) - (orden.get(b.categoria ?? '') ?? 999) || (a.categoria ?? '').localeCompare(b.categoria ?? '') || ordenCodigo(a.codigo, b.codigo));
    return { categorias, productos };
  }

  /** Siguiente código libre de la categoría: el mayor numérico que empiece por su código + 1 (o <código>001). */
  async siguienteCodigo(ctx: AuthContext, categoriaId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    const cat = await this.prisma.productCategory.findFirst({ where: { id: categoriaId, plantId: ctx.plantId }, select: { codigo: true, nombre: true } });
    if (!cat) throw new NotFoundException('Categoría no encontrada.');
    const prefijo = cat.codigo.replace(/\D/g, '');
    // "0 - PRODUCTO EN PROCESO" agrupa productos de cualquier familia: no hay consecutivo propio.
    if (!prefijo || /^0+$/.test(prefijo)) return { siguiente: '' };
    const rows = await this.prisma.product.findMany({ where: { plantId: ctx.plantId, codigo: { startsWith: prefijo } }, select: { codigo: true } });
    const numericos = rows.map((r) => r.codigo).filter((c) => /^\d+$/.test(c) && c.length >= prefijo.length + 3);
    const max = numericos.reduce((m, c) => (Number(c) > Number(m) ? c : m), '');
    return { siguiente: max ? String(Number(max) + 1).padStart(max.length, '0') : `${prefijo}001` };
  }

  async crear(ctx: AuthContext, dto: CrearProductoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    await this.validarCategoria(ctx.plantId, dto.categoria);
    try {
      const p = await this.prisma.product.create({ data: { plantId: ctx.plantId, codigo: dto.codigo, nombre: dto.nombre, categoria: dto.categoria }, select });
      return { ...p, creadoAt: p.createdAt.toISOString(), etiquetas: 0, uso: 0 };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const otro = await this.prisma.product.findFirst({ where: { plantId: ctx.plantId, codigo: dto.codigo }, select: { nombre: true } });
        throw new ConflictException(`El código ${dto.codigo} ya lo tiene ${otro?.nombre ?? 'otro producto'}.`);
      }
      throw err;
    }
  }

  /** Cambia categoría, nombre o estado. El código no se edita. */
  async editar(ctx: AuthContext, id: string, dto: EditarProductoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    const p = await this.prisma.product.findFirst({ where: { id, plantId: ctx.plantId }, select: { id: true } });
    if (!p) throw new NotFoundException('Producto no encontrado.');
    if (dto.categoria !== undefined) await this.validarCategoria(ctx.plantId, dto.categoria);
    const r = await this.prisma.product.update({ where: { id }, data: { ...(dto.categoria !== undefined ? { categoria: dto.categoria } : {}), ...(dto.nombre !== undefined ? { nombre: dto.nombre } : {}), ...(dto.active !== undefined ? { active: dto.active } : {}) }, select: { ...select, _count: { select: usoSelect } } });
    const { _count, ...resto } = r;
    return { ...resto, creadoAt: r.createdAt.toISOString(), etiquetas: _count.rotuladoEtiquetas + _count.acondicionamientoEtiquetas, uso: Object.values(_count).reduce((s, n) => s + n, 0) };
  }

  /** Sin etiquetas, órdenes, precios ni clientes se borra; con registros se inactiva. */
  async eliminar(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    const p = await this.prisma.product.findFirst({ where: { id, plantId: ctx.plantId }, select: { id: true, codigo: true, nombre: true, active: true, _count: { select: usoSelect } } });
    if (!p) throw new NotFoundException('Producto no encontrado.');
    const uso = Object.values(p._count).reduce((s, n) => s + n, 0);
    if (uso > 0) {
      if (!p.active) throw new BadRequestException(`${p.codigo} - ${p.nombre} ya está inactivo y tiene registros: no se puede borrar.`);
      await this.prisma.product.update({ where: { id }, data: { active: false } });
      return { accion: 'inactivado' as const, codigo: p.codigo, nombre: p.nombre, uso };
    }
    try {
      await this.prisma.product.delete({ where: { id } });
      return { accion: 'eliminado' as const, codigo: p.codigo, nombre: p.nombre, uso: 0 };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2003' || err.code === 'P2014')) {
        await this.prisma.product.update({ where: { id }, data: { active: false } });
        return { accion: 'inactivado' as const, codigo: p.codigo, nombre: p.nombre, uso };
      }
      throw err;
    }
  }

  private async validarCategoria(plantId: string, nombre: string) {
    const cat = await this.prisma.productCategory.findFirst({ where: { plantId, nombre }, select: { active: true } });
    if (!cat) throw new BadRequestException(`La categoría ${nombre} no está registrada. Créala en Configuración → Categorías.`);
    if (!cat.active) throw new BadRequestException(`La categoría ${nombre} está inactiva.`);
  }
}

/** Configuración → 13. Productos: listar, siguiente código por categoría, registrar, editar, eliminar/inactivar. */
@UseGuards(JwtAuthGuard)
@Controller('configuracion/productos')
export class ProductosController {
  constructor(private readonly service: ProductosService) {}

  @Get()
  listar(@CurrentUser() user: AuthContext) {
    return this.service.listar(user);
  }

  @Get('siguiente-codigo')
  siguienteCodigo(@CurrentUser() user: AuthContext, @Query('categoria', ParseUUIDPipe) categoria: string) {
    return this.service.siguienteCodigo(user, categoria);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearProductoDto) {
    return this.service.crear(user, dto);
  }

  @Patch(':id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarProductoDto) {
    return this.service.editar(user, id, dto);
  }

  @Delete(':id')
  eliminar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.eliminar(user, id);
  }
}

@Module({ controllers: [ProductosController], providers: [ProductosService] })
export class ProductosModule {}
