import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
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

/*
 * Productos por cliente: la misma asignación `ClienteProducto` de Conservación / Piezas desposte,
 * vista desde el catálogo. Aquí se define cómo ve el cliente cada producto: su PLU (código propio
 * que imprimen las etiquetas ZPL y los informes del cliente; vacío = código global) y el nombre
 * con que lo conoce (`refPluSku`; vacío = nombre global).
 */
const pluLimpio = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

class DatosClienteDto {
  @IsOptional()
  @Transform(pluLimpio)
  @IsString()
  @Matches(/^[A-Z0-9.-]{0,30}$/i, { message: 'El PLU: números o letras, hasta 30 caracteres.' })
  plu?: string | null;

  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MaxLength(60, { message: 'El nombre para el cliente: hasta 60 caracteres.' })
  nombreCliente?: string | null;
}

export class CrearProductoClienteDto extends CrearProductoDto {
  /** Si viene, el producto nuevo queda asignado a este cliente con su PLU y nombre. */
  @IsOptional()
  @IsUUID('4')
  clienteId?: string;

  @IsOptional()
  @Transform(pluLimpio)
  @IsString()
  @Matches(/^[A-Z0-9.-]{0,30}$/i, { message: 'El PLU: números o letras, hasta 30 caracteres.' })
  plu?: string | null;

  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MaxLength(60, { message: 'El nombre para el cliente: hasta 60 caracteres.' })
  nombreCliente?: string | null;
}

class ItemAgregarDto extends DatosClienteDto {
  @IsUUID('4')
  productId!: string;
}

export class AgregarProductosClienteDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos un producto.' })
  @ValidateNested({ each: true })
  @Type(() => ItemAgregarDto)
  items!: ItemAgregarDto[];
}

export class EditarProductoClienteDto extends DatosClienteDto {}

const select = { id: true, codigo: true, nombre: true, categoria: true, active: true, createdAt: true } as const;
const usoSelect = { rotuladoEtiquetas: true, acondicionamientoEtiquetas: true, postaReceiptItems: true, transferItems: true, dispatchProductItems: true, pickingItems: true, pickingLineas: true, clientes: true, clientePlus: true, precios: true, reglasCorte: true, rotuladoConsecutivos: true, rotuladoConsecutivosEstacion: true } as const;
const ordenCodigo = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

/** Tipo de conservación sugerido por la categoría (misma regla que la estación). */
function tipoPorCategoria(categoria: string | null) {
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
      .map(({ _count, ...p }) => ({ ...p, creadoAt: p.createdAt.toISOString(), etiquetas: _count.rotuladoEtiquetas + _count.acondicionamientoEtiquetas, uso: Object.values(_count).reduce((s, n) => s + n, 0), clientes: _count.clientes }))
      .sort((a, b) => (orden.get(a.categoria ?? '') ?? 999) - (orden.get(b.categoria ?? '') ?? 999) || (a.categoria ?? '').localeCompare(b.categoria ?? '') || ordenCodigo(a.codigo, b.codigo));
    return { categorias, productos };
  }

  /** Clientes activos con cuántos productos tienen y cuántos de ellos con PLU propio. */
  async clientes(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    const [clientes, filas] = await Promise.all([
      this.prisma.cliente.findMany({ where: { active: true }, select: { id: true, concepto: true, nit: true }, orderBy: { concepto: 'asc' } }),
      this.prisma.clienteProducto.groupBy({ by: ['clienteId'], where: { product: { plantId: ctx.plantId } }, _count: { _all: true, plu: true } }),
    ]);
    const porCliente = new Map(filas.map((f) => [f.clienteId, f._count]));
    return clientes.map((c) => ({ ...c, productos: porCliente.get(c.id)?._all ?? 0, conPlu: porCliente.get(c.id)?.plu ?? 0 }));
  }

  /** Productos del cliente con su PLU y nombre propio, y el catálogo disponible para agregarle. */
  async porCliente(ctx: AuthContext, clienteId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    const cliente = await this.prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true, concepto: true, nit: true, active: true } });
    if (!cliente) throw new NotFoundException('Cliente no encontrado.');
    const [categorias, asignados, catalogo, etiquetas] = await Promise.all([
      this.categorias(ctx.plantId),
      this.prisma.clienteProducto.findMany({ where: { clienteId, product: { plantId: ctx.plantId } }, select: { plu: true, refPluSku: true, tipo: true, createdAt: true, product: { select } } }),
      this.prisma.product.findMany({ where: { plantId: ctx.plantId, active: true }, select: { id: true, codigo: true, nombre: true, categoria: true } }),
      // Etiquetas impresas para este cliente (desposte + acondicionamiento) por producto.
      Promise.all([
        this.prisma.rotuladoEtiqueta.groupBy({ by: ['productId'], where: { plantId: ctx.plantId, deletedAt: null, productionOrder: { clienteId } }, _count: { _all: true } }),
        this.prisma.acondicionamientoEtiqueta.groupBy({ by: ['productId'], where: { plantId: ctx.plantId, deletedAt: null, conditioningOrder: { clienteId } }, _count: { _all: true } }),
      ]),
    ]);
    const impresas = new Map<string, number>();
    for (const g of [...etiquetas[0], ...etiquetas[1]]) impresas.set(g.productId, (impresas.get(g.productId) ?? 0) + g._count._all);
    const orden = new Map(categorias.map((c, i) => [c.nombre, i]));
    const usados = new Set(asignados.map((a) => a.product.id));
    return {
      cliente,
      categorias,
      productos: asignados
        .map(({ product: p, createdAt, refPluSku, ...a }) => ({ ...p, creadoAt: p.createdAt.toISOString(), plu: a.plu, nombreCliente: refPluSku, tipo: a.tipo, asignadoAt: createdAt.toISOString(), etiquetas: impresas.get(p.id) ?? 0 }))
        .sort((a, b) => (orden.get(a.categoria ?? '') ?? 999) - (orden.get(b.categoria ?? '') ?? 999) || (a.categoria ?? '').localeCompare(b.categoria ?? '') || ordenCodigo(a.codigo, b.codigo)),
      disponibles: catalogo.filter((p) => !usados.has(p.id)).sort((a, b) => ordenCodigo(a.codigo, b.codigo)),
    };
  }

  /** Agrega al cliente productos del catálogo (con PLU y nombre opcionales). Los que ya tenía se omiten. */
  async agregarACliente(ctx: AuthContext, clienteId: string, dto: AgregarProductosClienteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    await this.clienteActivo(clienteId);
    const ids = [...new Set(dto.items.map((i) => i.productId))];
    const productos = await this.prisma.product.findMany({ where: { id: { in: ids }, plantId: ctx.plantId, active: true }, select: { id: true, categoria: true } });
    if (productos.length !== ids.length) throw new BadRequestException('Alguno de los productos no existe o está inactivo.');
    await this.validarPlus(clienteId, dto.items.map((i) => ({ productId: i.productId, plu: i.plu })));
    const categoria = new Map(productos.map((p) => [p.id, p.categoria]));
    const r = await this.prisma.clienteProducto.createMany({
      data: dto.items.map((i) => ({ clienteId, productId: i.productId, tipo: tipoPorCategoria(categoria.get(i.productId) ?? null), plu: i.plu || null, refPluSku: i.nombreCliente || null })),
      skipDuplicates: true,
    });
    return { agregados: r.count, omitidos: dto.items.length - r.count };
  }

  /** Cambia el PLU o el nombre con que el cliente ve el producto. */
  async editarDeCliente(ctx: AuthContext, clienteId: string, productId: string, dto: EditarProductoClienteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    const existe = await this.prisma.clienteProducto.findFirst({ where: { clienteId, productId, product: { plantId: ctx.plantId } }, select: { clienteId: true } });
    if (!existe) throw new NotFoundException('El producto no está asignado a este cliente.');
    if (dto.plu !== undefined) await this.validarPlus(clienteId, [{ productId, plu: dto.plu }]);
    const r = await this.prisma.clienteProducto.update({
      where: { clienteId_productId: { clienteId, productId } },
      data: { ...(dto.plu !== undefined ? { plu: dto.plu || null } : {}), ...(dto.nombreCliente !== undefined ? { refPluSku: dto.nombreCliente || null } : {}) },
      select: { plu: true, refPluSku: true, product: { select: { codigo: true, nombre: true } } },
    });
    return { plu: r.plu, nombreCliente: r.refPluSku, codigo: r.product.codigo, nombre: r.product.nombre };
  }

  /** Quita el producto del cliente (las etiquetas ya impresas no cambian). */
  async quitarDeCliente(ctx: AuthContext, clienteId: string, productId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    const r = await this.prisma.clienteProducto.deleteMany({ where: { clienteId, productId, product: { plantId: ctx.plantId } } });
    if (!r.count) throw new NotFoundException('El producto no está asignado a este cliente.');
    return { ok: true };
  }

  private async clienteActivo(clienteId: string) {
    const c = await this.prisma.cliente.findFirst({ where: { id: clienteId, active: true }, select: { id: true } });
    if (!c) throw new BadRequestException('El cliente no existe o está inactivo.');
  }

  /** Un PLU identifica un solo producto dentro del cliente. */
  private async validarPlus(clienteId: string, items: { productId: string; plu?: string | null }[]) {
    const conPlu = items.filter((i) => i.plu);
    if (!conPlu.length) return;
    const vistos = new Map<string, string>();
    for (const i of conPlu) {
      const otro = vistos.get(i.plu!);
      if (otro && otro !== i.productId) throw new BadRequestException(`El PLU ${i.plu} está repetido en la selección.`);
      vistos.set(i.plu!, i.productId);
    }
    const repetidos = await this.prisma.clienteProducto.findMany({ where: { clienteId, plu: { in: [...vistos.keys()] }, productId: { notIn: conPlu.map((i) => i.productId) } }, select: { plu: true, product: { select: { codigo: true, nombre: true } } } });
    if (repetidos.length) throw new ConflictException(`El PLU ${repetidos[0].plu} ya lo tiene ${repetidos[0].product.codigo} - ${repetidos[0].product.nombre} en este cliente.`);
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

  async crear(ctx: AuthContext, dto: CrearProductoClienteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_PRODUCTOS);
    await this.validarCategoria(ctx.plantId, dto.categoria);
    if (dto.clienteId) {
      await this.clienteActivo(dto.clienteId);
      await this.validarPlus(dto.clienteId, [{ productId: '', plu: dto.plu }]);
    }
    try {
      const p = await this.prisma.product.create({
        data: {
          plantId: ctx.plantId,
          codigo: dto.codigo,
          nombre: dto.nombre,
          categoria: dto.categoria,
          ...(dto.clienteId ? { clientes: { create: { clienteId: dto.clienteId, tipo: tipoPorCategoria(dto.categoria), plu: dto.plu || null, refPluSku: dto.nombreCliente || null } } } : {}),
        },
        select,
      });
      return { ...p, creadoAt: p.createdAt.toISOString(), etiquetas: 0, uso: dto.clienteId ? 1 : 0, clientes: dto.clienteId ? 1 : 0 };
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
    return { ...resto, creadoAt: r.createdAt.toISOString(), etiquetas: _count.rotuladoEtiquetas + _count.acondicionamientoEtiquetas, uso: Object.values(_count).reduce((s, n) => s + n, 0), clientes: _count.clientes };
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

  @Get('clientes')
  clientes(@CurrentUser() user: AuthContext) {
    return this.service.clientes(user);
  }

  @Get('clientes/:clienteId')
  porCliente(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string) {
    return this.service.porCliente(user, clienteId);
  }

  @Post('clientes/:clienteId')
  agregarACliente(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Body() dto: AgregarProductosClienteDto) {
    return this.service.agregarACliente(user, clienteId, dto);
  }

  @Patch('clientes/:clienteId/:productId')
  editarDeCliente(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Param('productId', ParseUUIDPipe) productId: string, @Body() dto: EditarProductoClienteDto) {
    return this.service.editarDeCliente(user, clienteId, productId, dto);
  }

  @Delete('clientes/:clienteId/:productId')
  quitarDeCliente(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.service.quitarDeCliente(user, clienteId, productId);
  }

  @Get('siguiente-codigo')
  siguienteCodigo(@CurrentUser() user: AuthContext, @Query('categoria', ParseUUIDPipe) categoria: string) {
    return this.service.siguienteCodigo(user, categoria);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearProductoClienteDto) {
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
