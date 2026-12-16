import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';

export const MODULO_BODEGAS = '/inventario/bodegas';

/*
 * 08B Inventario → 01.8 Bodegas: las bodegas de cada cliente (código único en planta, nombre
 * único por cliente). Misma tabla y reglas que la estación (PLANTA `cliente/bodega.service`).
 * Las canales propias guardan la bodega por su nombre (`canal_pieza.bodega`): al renombrar una
 * bodega se actualizan en la misma transacción las canales que están en ella, para que no queden
 * "sin ubicar". La bodega no se cambia de cliente: el dueño de lo que tiene adentro es él.
 */

const mayus = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toUpperCase() : value);

export class CrearBodegaDto {
  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId!: string;

  @Transform(mayus)
  @IsString()
  @MinLength(2, { message: 'Escribe el nombre de la bodega.' })
  @MaxLength(120)
  nombre!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El código debe ser un número entero.' })
  @Min(1)
  @Max(999999)
  code?: number;
}

export class EditarBodegaDto {
  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MinLength(2, { message: 'Escribe el nombre de la bodega.' })
  @MaxLength(120)
  nombre?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

const bodegaSelect = { id: true, code: true, nombre: true, active: true, createdAt: true, updatedAt: true, cliente: { select: { id: true, nit: true, concepto: true, active: true } } } as const;
type BodegaRow = Prisma.BodegaGetPayload<{ select: typeof bodegaSelect }>;

function duplicado(err: unknown, nombre?: string, code?: number) {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const campos = String((err.meta as { target?: unknown } | undefined)?.target ?? '');
    if (campos.includes('code')) return new ConflictException(code != null ? `El código ${code} ya lo tiene otra bodega; usa otro.` : 'Otro usuario registró una bodega al mismo tiempo; intenta de nuevo.');
    return new ConflictException(`El cliente ya tiene una bodega llamada ${nombre}.`);
  }
  return null;
}

@Injectable()
export class BodegasService {
  constructor(private readonly prisma: PrismaService) {}

  private dto(b: BodegaRow, uso?: { etiquetas: number; canales: number }) {
    return { id: b.id, code: b.code, nombre: b.nombre, active: b.active, creadaAt: b.createdAt.toISOString(), actualizadaAt: b.updatedAt.toISOString(), cliente: { id: b.cliente.id, nit: b.cliente.nit, concepto: b.cliente.concepto, active: b.cliente.active }, uso: uso ?? null };
  }

  /** Todas las bodegas (o las de un cliente) con cuánto tienen en existencia, y los clientes activos para el filtro y el alta. */
  async listar(ctx: AuthContext, clienteId?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_BODEGAS);
    const [bodegas, clientes, etiquetas, acond, canales, siguiente] = await Promise.all([
      this.prisma.bodega.findMany({ where: clienteId ? { clienteId } : {}, orderBy: [{ cliente: { concepto: 'asc' } }, { code: 'asc' }], select: bodegaSelect }),
      this.prisma.cliente.findMany({ where: { active: true }, orderBy: { concepto: 'asc' }, select: { id: true, nit: true, concepto: true, _count: { select: { bodegas: true } } } }),
      this.prisma.rotuladoEtiqueta.groupBy({ by: ['bodegaId'], where: { plantId: ctx.plantId, deletedAt: null, bodegaId: { not: null }, despacho: { is: null }, traslado: { is: null } }, _count: { _all: true } }),
      this.prisma.acondicionamientoEtiqueta.groupBy({ by: ['bodegaId'], where: { plantId: ctx.plantId, deletedAt: null, bodegaId: { not: null }, despacho: { is: null } }, _count: { _all: true } }),
      this.prisma.$queryRaw<{ bodega: string; cliente: string; n: number }[]>`
        select p.bodega, coalesce(p.cliente, o.cliente) cliente, count(*)::int n
        from canal_pieza p
        join orden_beneficio_evento e on e.id = p.orden_beneficio_evento_id
        join orden_beneficio o on o.id = e.orden_beneficio_id
        where o.plant_id = ${ctx.plantId}::uuid and o.deleted_at is null and p.bodega is not null and p.cava is not null
          and not exists (select 1 from dispatch_order_item d where d.canal_pieza_id = p.id)
          and not exists (select 1 from canal_dispatch_order_item d where d.canal_pieza_id = p.id)
        group by p.bodega, coalesce(p.cliente, o.cliente)`,
      this.prisma.bodega.aggregate({ _max: { code: true } }),
    ]);
    const et = new Map<string, number>();
    for (const g of [...etiquetas, ...acond]) if (g.bodegaId) et.set(g.bodegaId, (et.get(g.bodegaId) ?? 0) + g._count._all);
    // Canales propias: están en la bodega de su nombre y su dueño es el cliente del último traslado o el de la OB.
    const can = new Map(canales.map((g) => [`${g.bodega}|${g.cliente}`, Number(g.n)]));
    const canalesDe = (b: BodegaRow) => can.get(`${b.nombre}|${b.cliente.concepto}`) ?? 0;
    return {
      siguienteCodigo: (siguiente._max.code ?? 0) + 1,
      clientes: clientes.map((c) => ({ id: c.id, nit: c.nit, concepto: c.concepto, bodegas: c._count.bodegas })),
      bodegas: bodegas.map((b) => this.dto(b, { etiquetas: et.get(b.id) ?? 0, canales: canalesDe(b) })),
    };
  }

  async crear(ctx: AuthContext, dto: CrearBodegaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_BODEGAS);
    const cliente = await this.prisma.cliente.findFirst({ where: { id: dto.clienteId, active: true }, select: { id: true } });
    if (!cliente) throw new BadRequestException('El cliente no existe o está inactivo.');
    try {
      const b = await this.prisma.$transaction(async (tx) => {
        // Serializa los consecutivos para que dos usuarios no tomen el mismo código.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('bodega:code'))`;
        const code = dto.code ?? ((await tx.bodega.aggregate({ _max: { code: true } }))._max.code ?? 0) + 1;
        return tx.bodega.create({ data: { clienteId: dto.clienteId, nombre: dto.nombre, code }, select: bodegaSelect });
      });
      return this.dto(b);
    } catch (err) {
      throw duplicado(err, dto.nombre, dto.code) ?? err;
    }
  }

  /** Nombre y estado. Al renombrar, las canales que están en la bodega siguen con ella. */
  async editar(ctx: AuthContext, id: string, dto: EditarBodegaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_BODEGAS);
    const b = await this.prisma.bodega.findUnique({ where: { id }, select: bodegaSelect });
    if (!b) throw new NotFoundException('Bodega no encontrada.');
    const nombre = dto.nombre !== undefined && dto.nombre !== b.nombre ? dto.nombre : undefined;
    try {
      const r = await this.prisma.$transaction(async (tx) => {
        let canales = 0;
        if (nombre) {
          // Otra bodega de otro cliente puede tener el nombre viejo: solo se mueven las canales de este dueño.
          const upd = await tx.canalPieza.updateMany({
            where: { bodega: b.nombre, evento: { ordenBeneficio: { plantId: ctx.plantId } }, OR: [{ cliente: b.cliente.concepto }, { cliente: null, evento: { ordenBeneficio: { cliente: b.cliente.concepto } } }] },
            data: { bodega: nombre },
          });
          canales = upd.count;
        }
        const bodega = await tx.bodega.update({ where: { id }, data: { ...(nombre ? { nombre } : {}), ...(dto.active !== undefined ? { active: dto.active } : {}), ...(dto.active === false ? { predeterminada: false } : {}) }, select: bodegaSelect });
        return { bodega, canales };
      });
      return { ...this.dto(r.bodega), canalesRenombradas: r.canales };
    } catch (err) {
      throw duplicado(err, dto.nombre) ?? err;
    }
  }
}
