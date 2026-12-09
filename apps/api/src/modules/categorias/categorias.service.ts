import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';

export const MODULO_CATEGORIAS = '/configuracion/categorias';

/*
 * Configuración → 12. Categorías de producto (FrigoAPP: código + categoría). Los productos guardan
 * el NOMBRE de la categoría en `Product.categoria` (así lo comparan la estación y los informes),
 * por eso renombrar una categoría actualiza ese texto en sus productos. Código y nombre son
 * únicos por planta. Eliminar: sin productos se borra; con productos se inactiva.
 */

const mayus = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toUpperCase() : value);
const CODIGO = /^[A-Za-z0-9-]{1,10}$/;

export class CrearCategoriaDto {
  @Transform(mayus)
  @IsString()
  @Matches(CODIGO, { message: 'El código: números o letras, hasta 10 caracteres.' })
  codigo!: string;

  @Transform(mayus)
  @IsString()
  @MinLength(3, { message: 'Escribe el nombre de la categoría.' })
  @MaxLength(80)
  nombre!: string;
}

export class EditarCategoriaDto {
  @IsOptional()
  @Transform(mayus)
  @IsString()
  @Matches(CODIGO, { message: 'El código: números o letras, hasta 10 caracteres.' })
  codigo?: string;

  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MinLength(3, { message: 'Escribe el nombre de la categoría.' })
  @MaxLength(80)
  nombre?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

const select = { id: true, codigo: true, nombre: true, active: true, createdAt: true, updatedAt: true } as const;
const ordenCodigo = (a: { codigo: string }, b: { codigo: string }) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true });

function duplicada(err: unknown, dto: { codigo?: string; nombre?: string }) {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) return null;
  const campos = String((err.meta as { target?: unknown } | undefined)?.target ?? '');
  return new ConflictException(campos.includes('codigo') ? `Ya existe una categoría con el código ${dto.codigo}.` : `Ya existe la categoría ${dto.nombre}.`);
}

@Injectable()
export class CategoriasService {
  constructor(private readonly prisma: PrismaService) {}

  /** Todas las categorías de la planta con cuántos productos tiene cada una (por nombre). */
  async listar(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_CATEGORIAS);
    const [cats, conteo] = await Promise.all([
      this.prisma.productCategory.findMany({ where: { plantId: ctx.plantId }, select }),
      this.prisma.product.groupBy({ by: ['categoria'], where: { plantId: ctx.plantId }, _count: { _all: true } }),
    ]);
    const productos = new Map(conteo.map((c) => [c.categoria ?? '', c._count._all]));
    const nombres = new Set(cats.map((c) => c.nombre));
    // Nombres que tienen productos pero no están registrados como categoría (datos antiguos).
    const huerfanas = conteo.filter((c) => c.categoria && !nombres.has(c.categoria)).map((c) => ({ nombre: c.categoria as string, productos: c._count._all }));
    return {
      categorias: cats.sort(ordenCodigo).map((c) => ({ ...c, creadaAt: c.createdAt.toISOString(), actualizadaAt: c.updatedAt.toISOString(), productos: productos.get(c.nombre) ?? 0 })),
      sinCategoria: productos.get('') ?? 0,
      huerfanas,
    };
  }

  async crear(ctx: AuthContext, dto: CrearCategoriaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CATEGORIAS);
    try {
      const c = await this.prisma.productCategory.create({ data: { plantId: ctx.plantId, codigo: dto.codigo, nombre: dto.nombre }, select });
      // Si ya había productos con ese nombre (categoría antigua sin registrar) quedan cobijados.
      const productos = await this.prisma.product.count({ where: { plantId: ctx.plantId, categoria: c.nombre } });
      return { ...c, creadaAt: c.createdAt.toISOString(), actualizadaAt: c.updatedAt.toISOString(), productos };
    } catch (err) {
      throw duplicada(err, dto) ?? err;
    }
  }

  /** Cambia código, nombre o estado. El nombre nuevo se escribe en los productos de la categoría. */
  async editar(ctx: AuthContext, id: string, dto: EditarCategoriaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CATEGORIAS);
    const actual = await this.prisma.productCategory.findFirst({ where: { id, plantId: ctx.plantId }, select: { id: true, nombre: true } });
    if (!actual) throw new NotFoundException('Categoría no encontrada.');
    const renombrar = dto.nombre !== undefined && dto.nombre !== actual.nombre;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const c = await tx.productCategory.update({ where: { id }, data: { ...(dto.codigo !== undefined ? { codigo: dto.codigo } : {}), ...(renombrar ? { nombre: dto.nombre } : {}), ...(dto.active !== undefined ? { active: dto.active } : {}) }, select });
        let renombrados = 0;
        if (renombrar) renombrados = (await tx.product.updateMany({ where: { plantId: ctx.plantId, categoria: actual.nombre }, data: { categoria: dto.nombre } })).count;
        const productos = await tx.product.count({ where: { plantId: ctx.plantId, categoria: c.nombre } });
        return { ...c, creadaAt: c.createdAt.toISOString(), actualizadaAt: c.updatedAt.toISOString(), productos, renombrados };
      });
    } catch (err) {
      throw duplicada(err, dto) ?? err;
    }
  }

  /** Sin productos se borra; con productos se inactiva (los productos conservan el nombre). */
  async eliminar(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CATEGORIAS);
    const c = await this.prisma.productCategory.findFirst({ where: { id, plantId: ctx.plantId }, select: { id: true, nombre: true, active: true } });
    if (!c) throw new NotFoundException('Categoría no encontrada.');
    const productos = await this.prisma.product.count({ where: { plantId: ctx.plantId, categoria: c.nombre } });
    if (productos > 0) {
      if (!c.active) throw new BadRequestException(`${c.nombre} ya está inactiva y tiene ${productos} productos: no se puede borrar.`);
      await this.prisma.productCategory.update({ where: { id }, data: { active: false } });
      return { accion: 'inactivada' as const, nombre: c.nombre, productos };
    }
    await this.prisma.productCategory.delete({ where: { id } });
    return { accion: 'eliminada' as const, nombre: c.nombre, productos: 0 };
  }
}
