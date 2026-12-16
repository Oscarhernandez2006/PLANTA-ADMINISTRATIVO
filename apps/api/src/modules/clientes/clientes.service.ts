import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import type { CrearClienteDto, CrearPuntoEnvioDto, CrearTiendaDto, EditarClienteDto, EditarPuntoEnvioDto, EditarTiendaDto } from './clientes.dto';

export const MODULO_CLIENTES = '/configuracion/clientes';

/*
 * Configuración → 10. Proveedores / Clientes: clientes, sus tiendas (15. Tiendas de FrigoAPP) y
 * sus puntos de envío (las "sedes"). Mismas reglas que la estación (PLANTA `cliente/*`): la razón
 * social es única y va en mayúsculas; cada cliente nace con una bodega con su nombre; al
 * renombrarlo se actualizan los registros que lo guardan como texto (pesajes, OB, bodega y las
 * canales que lo tienen como dueño); la tienda tiene código y nombre únicos por cliente y al
 * cambiar el código se arrastran los pickings; el punto de envío es único por razón social.
 * Eliminar: si no tiene registros ni movimientos se borra; si los tiene, se inactiva.
 */

const clienteSelect = { id: true, code: true, concepto: true, nit: true, direccion: true, telefono: true, ciudad: true, contacto: true, correo: true, celular: true, active: true, createdAt: true, updatedAt: true } as const;
const tiendaSelect = { id: true, codigo: true, nombre: true, direccion: true, ciudad: true, active: true, cliente: { select: { id: true, nit: true, concepto: true } } } as const;
const puntoSelect = { id: true, razonSocial: true, nit: true, telefono: true, direccion: true, municipio: true, departamento: true, active: true, cliente: { select: { id: true, nit: true, concepto: true } } } as const;
const CONTACTO = ['nit', 'direccion', 'telefono', 'ciudad', 'contacto', 'correo', 'celular'] as const;

const p2002 = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
const p2003 = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2003' || err.code === 'P2014');

@Injectable()
export class ClientesService {
  constructor(private readonly prisma: PrismaService) {}

  /* ── Clientes ── */

  /** Lista completa (activos e inactivos) con cuántas tiendas, puntos de envío y bodegas tiene cada uno. */
  async listar(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const rows = await this.prisma.cliente.findMany({
      orderBy: { concepto: 'asc' },
      select: { ...clienteSelect, _count: { select: { tiendas: { where: { active: true } }, puntosEnvio: { where: { active: true } }, bodegas: { where: { active: true } } } } },
    });
    return rows.map(({ _count, ...c }) => ({ ...c, creadaAt: c.createdAt.toISOString(), actualizadaAt: c.updatedAt.toISOString(), tiendas: _count.tiendas, puntosEnvio: _count.puntosEnvio, bodegas: _count.bodegas }));
  }

  /** Registros y movimientos del cliente (para saber si se puede borrar y para mostrarlo en la ficha). */
  private async movimientos(c: { id: string; concepto: string }) {
    const vivas = { where: { deletedAt: null } } as const;
    const [r, pesoCamion, pesoPie, ob, canales, etiquetas, acond] = await Promise.all([
      this.prisma.cliente.findUnique({
        where: { id: c.id },
        select: { _count: { select: { ordenesDespacho: vivas, ordenesProduccion: vivas, ordenesTraslado: vivas, ordenesAcondicionamiento: vivas, ordenesDespachoCanales: vivas, recibosCanales: vivas, recibosPosta: vivas, trasladosBodega: true, productos: true, tiendas: true, puntosEnvio: true, bodegas: true, preciosListas: true, tarifasProceso: true, reglasCorte: true, plus: true } } },
      }),
      this.prisma.pesoCamion.count({ where: { cliente: c.concepto } }),
      this.prisma.pesoEnPie.count({ where: { cliente: c.concepto } }),
      this.prisma.ordenBeneficio.count({ where: { cliente: c.concepto } }),
      this.prisma.canalPieza.count({ where: { OR: [{ cliente: c.concepto }, { cliente: null, evento: { ordenBeneficio: { cliente: c.concepto } } }] } }),
      this.prisma.rotuladoEtiqueta.count({ where: { bodega: { clienteId: c.id } } }),
      this.prisma.acondicionamientoEtiqueta.count({ where: { bodega: { clienteId: c.id } } }),
    ]);
    const n = r!._count;
    const ordenes = n.ordenesDespacho + n.ordenesProduccion + n.ordenesTraslado + n.ordenesAcondicionamiento + n.ordenesDespachoCanales + n.recibosCanales + n.recibosPosta + n.trasladosBodega;
    const beneficio = pesoCamion + pesoPie + ob + canales;
    const inventario = etiquetas + acond;
    const configuracion = n.productos + n.preciosListas + n.tarifasProceso + n.reglasCorte + n.plus;
    return { ordenes, beneficio, inventario, configuracion, tiendas: n.tiendas, puntosEnvio: n.puntosEnvio, bodegas: n.bodegas, total: ordenes + beneficio + inventario + configuracion };
  }

  async ficha(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const c = await this.prisma.cliente.findUnique({
      where: { id },
      select: {
        ...clienteSelect,
        tiendas: { orderBy: { codigo: 'asc' }, select: { id: true, codigo: true, nombre: true, direccion: true, ciudad: true, active: true } },
        puntosEnvio: { orderBy: { razonSocial: 'asc' }, select: { id: true, razonSocial: true, nit: true, telefono: true, direccion: true, municipio: true, departamento: true, active: true } },
        bodegas: { orderBy: { code: 'asc' }, select: { id: true, code: true, nombre: true, active: true, predeterminada: true } },
      },
    });
    if (!c) throw new NotFoundException('Cliente no encontrado.');
    const mov = await this.movimientos(c);
    return { ...c, creadaAt: c.createdAt.toISOString(), actualizadaAt: c.updatedAt.toISOString(), movimientos: mov, eliminable: mov.total === 0 };
  }

  /**
   * Marca (o desmarca) la bodega predeterminada del cliente: la que sale escogida en Canal
   * caliente y en el etiquetado de desposte y acondicionamiento. A lo sumo una por cliente y activa.
   */
  async bodegaPredeterminada(ctx: AuthContext, clienteId: string, bodegaId: string, predeterminada: boolean) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const b = await this.prisma.bodega.findFirst({ where: { id: bodegaId, clienteId }, select: { id: true, active: true } });
    if (!b) throw new NotFoundException('La bodega no es de este cliente.');
    if (predeterminada && !b.active) throw new BadRequestException('Una bodega inactiva no puede ser la predeterminada.');
    await this.prisma.$transaction(async (tx) => {
      await tx.bodega.updateMany({ where: { clienteId, predeterminada: true, ...(predeterminada ? { id: { not: bodegaId } } : {}) }, data: { predeterminada: false } });
      if (predeterminada) await tx.bodega.update({ where: { id: bodegaId }, data: { predeterminada: true } });
    });
    return this.prisma.bodega.findMany({ where: { clienteId }, orderBy: { code: 'asc' }, select: { id: true, code: true, nombre: true, active: true, predeterminada: true } });
  }

  private contacto(dto: Partial<Record<(typeof CONTACTO)[number], string | null | undefined>>) {
    const data: Partial<Record<(typeof CONTACTO)[number], string | null>> = {};
    for (const k of CONTACTO) if (dto[k] !== undefined) data[k] = dto[k] || null;
    return data;
  }

  /** Alta: razón social única; nace con su bodega del mismo nombre (como en la estación). */
  async crear(ctx: AuthContext, dto: CrearClienteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    if (dto.nit) {
      const otro = await this.prisma.cliente.findFirst({ where: { nit: dto.nit }, select: { concepto: true } });
      if (otro) throw new ConflictException(`El NIT/CC ${dto.nit} ya está registrado (${otro.concepto}).`);
    }
    try {
      const c = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('bodega:code'))`;
        const code = ((await tx.bodega.aggregate({ _max: { code: true } }))._max.code ?? 0) + 1;
        return tx.cliente.create({ data: { concepto: dto.concepto, ...this.contacto(dto), active: dto.active ?? true, bodegas: { create: { nombre: dto.concepto, code } } }, select: { ...clienteSelect, bodegas: { select: { code: true, nombre: true } } } });
      });
      return { ...c, creadaAt: c.createdAt.toISOString(), actualizadaAt: c.updatedAt.toISOString() };
    } catch (err) {
      if (p2002(err)) throw new ConflictException(`Ya existe el cliente ${dto.concepto}.`);
      throw err;
    }
  }

  /** Edita datos y estado. Si cambia la razón social se actualiza donde se guarda como texto. */
  async editar(ctx: AuthContext, id: string, dto: EditarClienteDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const actual = await this.prisma.cliente.findUnique({ where: { id }, select: { id: true, concepto: true, nit: true } });
    if (!actual) throw new NotFoundException('Cliente no encontrado.');
    const concepto = dto.concepto && dto.concepto !== actual.concepto ? dto.concepto : undefined;
    if (dto.nit && dto.nit !== actual.nit) {
      const otro = await this.prisma.cliente.findFirst({ where: { nit: dto.nit, id: { not: id } }, select: { concepto: true } });
      if (otro) throw new ConflictException(`El NIT/CC ${dto.nit} ya está registrado (${otro.concepto}).`);
    }
    try {
      const c = await this.prisma.$transaction(async (tx) => {
        const c = await tx.cliente.update({ where: { id }, data: { ...this.contacto(dto), ...(concepto ? { concepto } : {}), ...(dto.active !== undefined ? { active: dto.active } : {}) }, select: clienteSelect });
        if (concepto) {
          const where = { cliente: actual.concepto };
          const data = { cliente: concepto };
          await tx.pesoCamion.updateMany({ where, data });
          await tx.pesoEnPie.updateMany({ where, data });
          await tx.ordenBeneficio.updateMany({ where, data });
          // Canales cuyo dueño quedó escrito con el nombre viejo (traslados entre clientes).
          await tx.canalPieza.updateMany({ where, data });
          await tx.bodega.updateMany({ where: { clienteId: id, nombre: actual.concepto }, data: { nombre: concepto } });
          // Las canales se ubican por el nombre de la bodega: siguen la bodega renombrada.
          await tx.canalPieza.updateMany({ where: { bodega: actual.concepto, OR: [{ cliente: concepto }, { cliente: null, evento: { ordenBeneficio: { cliente: concepto } } }] }, data: { bodega: concepto } });
        }
        return c;
      });
      return { ...c, creadaAt: c.createdAt.toISOString(), actualizadaAt: c.updatedAt.toISOString(), renombrado: !!concepto };
    } catch (err) {
      if (p2002(err)) throw new ConflictException(`Ya existe el cliente ${dto.concepto}.`);
      throw err;
    }
  }

  /** Sin registros ni movimientos se borra (con sus tiendas, puntos y bodegas vacías); si los tiene, se inactiva. */
  async eliminar(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const c = await this.prisma.cliente.findUnique({ where: { id }, select: { id: true, concepto: true, active: true } });
    if (!c) throw new NotFoundException('Cliente no encontrado.');
    const mov = await this.movimientos(c);
    if (mov.total > 0) {
      if (!c.active) throw new BadRequestException(`${c.concepto} ya está inactivo y tiene movimientos: no se puede borrar.`);
      await this.prisma.cliente.update({ where: { id }, data: { active: false } });
      return { accion: 'inactivado' as const, concepto: c.concepto, movimientos: mov };
    }
    try {
      await this.prisma.cliente.delete({ where: { id } });
      return { accion: 'eliminado' as const, concepto: c.concepto, movimientos: mov };
    } catch (err) {
      if (p2003(err)) {
        await this.prisma.cliente.update({ where: { id }, data: { active: false } });
        return { accion: 'inactivado' as const, concepto: c.concepto, movimientos: mov };
      }
      throw err;
    }
  }

  /* ── Tiendas ── */

  async tiendas(ctx: AuthContext, clienteId?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const rows = await this.prisma.clienteTienda.findMany({ where: clienteId ? { clienteId } : {}, orderBy: [{ cliente: { concepto: 'asc' } }, { codigo: 'asc' }], select: { ...tiendaSelect, _count: { select: { etiquetas: true, etiquetasAcondicionamiento: true, canastillas: true, ordenesProduccion: true, despachos: true } } } });
    return rows.map(({ _count, ...t }) => ({ ...t, codigoCompleto: `${t.cliente.nit ?? t.cliente.concepto}-${t.codigo}`, uso: _count.etiquetas + _count.etiquetasAcondicionamiento + _count.canastillas + _count.ordenesProduccion + _count.despachos }));
  }

  async siguienteCodigoTienda(ctx: AuthContext, clienteId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const rows = await this.prisma.clienteTienda.findMany({ where: { clienteId }, select: { codigo: true } });
    const max = rows.reduce((m, r) => (/^\d+$/.test(r.codigo) ? Math.max(m, Number(r.codigo)) : m), 0);
    return { siguiente: String(max + 1).padStart(2, '0') };
  }

  private tiendaDuplicada(err: unknown, dto: { codigo?: string; nombre?: string }) {
    if (!p2002(err)) return null;
    const campos = String(((err as Prisma.PrismaClientKnownRequestError).meta as { target?: unknown } | undefined)?.target ?? '');
    return new ConflictException(campos.includes('codigo') ? `El cliente ya tiene una tienda con el código ${dto.codigo}.` : `El cliente ya tiene una tienda llamada ${dto.nombre}.`);
  }

  async crearTienda(ctx: AuthContext, dto: CrearTiendaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const c = await this.prisma.cliente.findFirst({ where: { id: dto.clienteId, active: true }, select: { id: true } });
    if (!c) throw new BadRequestException('El cliente no existe o está inactivo.');
    try {
      return await this.prisma.clienteTienda.create({ data: { clienteId: dto.clienteId, codigo: dto.codigo, nombre: dto.nombre, direccion: dto.direccion || null, ciudad: dto.ciudad || null }, select: tiendaSelect });
    } catch (err) {
      throw this.tiendaDuplicada(err, dto) ?? err;
    }
  }

  /** Al cambiar el código se arrastran los pickings y los ítems de traslado que lo guardan como texto. */
  async editarTienda(ctx: AuthContext, id: string, dto: EditarTiendaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${id}:tienda-codigo`}))`;
        const t = await tx.clienteTienda.findUnique({ where: { id }, select: { id: true, clienteId: true, codigo: true, nombre: true } });
        if (!t) throw new NotFoundException('Tienda no encontrada.');
        const r = await tx.clienteTienda.update({ where: { id }, data: { ...(dto.codigo !== undefined ? { codigo: dto.codigo } : {}), ...(dto.nombre !== undefined ? { nombre: dto.nombre } : {}), ...(dto.direccion !== undefined ? { direccion: dto.direccion || null } : {}), ...(dto.ciudad !== undefined ? { ciudad: dto.ciudad || null } : {}), ...(dto.active !== undefined ? { active: dto.active } : {}) }, select: tiendaSelect });
        if (dto.codigo !== undefined && dto.codigo !== t.codigo) {
          await tx.picking.updateMany({ where: { tiendaCodigo: t.codigo, tiendaNombre: { equals: t.nombre, mode: 'insensitive' }, OR: [{ canalDispatchOrder: { clienteId: t.clienteId } }, { transferOrder: { clienteId: t.clienteId } }] }, data: { tiendaCodigo: dto.codigo } });
          await tx.bodegaTransferItem.updateMany({ where: { tiendaCodigo: t.codigo, OR: [{ etiqueta: { tiendaId: id } }, { acondEtiqueta: { tiendaId: id } }] }, data: { tiendaCodigo: dto.codigo } });
        }
        return r;
      });
    } catch (err) {
      throw this.tiendaDuplicada(err, dto) ?? err;
    }
  }

  /** Sin etiquetas, canastillas, órdenes ni despachos se borra; si los tiene, se inactiva. */
  async eliminarTienda(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const t = await this.prisma.clienteTienda.findUnique({ where: { id }, select: { id: true, codigo: true, nombre: true, active: true, _count: { select: { etiquetas: true, etiquetasAcondicionamiento: true, canastillas: true, canastillasAcond: true, ordenesProduccion: true, despachos: true } } } });
    if (!t) throw new NotFoundException('Tienda no encontrada.');
    const uso = Object.values(t._count).reduce((s, n) => s + n, 0);
    if (uso > 0) {
      if (!t.active) throw new BadRequestException(`La tienda ${t.nombre} ya está inactiva y tiene registros: no se puede borrar.`);
      await this.prisma.clienteTienda.update({ where: { id }, data: { active: false } });
      return { accion: 'inactivada' as const, nombre: t.nombre, uso };
    }
    try {
      await this.prisma.clienteTienda.delete({ where: { id } });
      return { accion: 'eliminada' as const, nombre: t.nombre, uso };
    } catch (err) {
      if (p2003(err)) {
        await this.prisma.clienteTienda.update({ where: { id }, data: { active: false } });
        return { accion: 'inactivada' as const, nombre: t.nombre, uso };
      }
      throw err;
    }
  }

  /* ── Puntos de envío ── */

  async puntosEnvio(ctx: AuthContext, clienteId?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const rows = await this.prisma.puntoEnvio.findMany({ where: clienteId ? { clienteId } : {}, orderBy: [{ cliente: { concepto: 'asc' } }, { razonSocial: 'asc' }], select: { ...puntoSelect, _count: { select: { despachos: true } } } });
    return rows.map(({ _count, ...p }) => ({ ...p, despachos: _count.despachos }));
  }

  async crearPuntoEnvio(ctx: AuthContext, dto: CrearPuntoEnvioDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const c = await this.prisma.cliente.findFirst({ where: { id: dto.clienteId, active: true }, select: { id: true } });
    if (!c) throw new BadRequestException('El cliente no existe o está inactivo.');
    try {
      return await this.prisma.puntoEnvio.create({ data: { clienteId: dto.clienteId, razonSocial: dto.razonSocial, nit: dto.nit || null, telefono: dto.telefono || null, direccion: dto.direccion || null, municipio: dto.municipio || null, departamento: dto.departamento || null }, select: puntoSelect });
    } catch (err) {
      if (p2002(err)) throw new ConflictException(`El cliente ya tiene el punto de envío ${dto.razonSocial}.`);
      throw err;
    }
  }

  async editarPuntoEnvio(ctx: AuthContext, id: string, dto: EditarPuntoEnvioDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const p = await this.prisma.puntoEnvio.findUnique({ where: { id }, select: { id: true } });
    if (!p) throw new NotFoundException('Punto de envío no encontrado.');
    const campos = ['nit', 'telefono', 'direccion', 'municipio', 'departamento'] as const;
    try {
      return await this.prisma.puntoEnvio.update({ where: { id }, data: { ...(dto.razonSocial !== undefined ? { razonSocial: dto.razonSocial } : {}), ...Object.fromEntries(campos.filter((k) => dto[k] !== undefined).map((k) => [k, dto[k] || null])), ...(dto.active !== undefined ? { active: dto.active } : {}) }, select: puntoSelect });
    } catch (err) {
      if (p2002(err)) throw new ConflictException(`El cliente ya tiene el punto de envío ${dto.razonSocial}.`);
      throw err;
    }
  }

  /** Sin despachos se borra; con despachos se inactiva (la guía de transporte ya salió con sus datos). */
  async eliminarPuntoEnvio(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CLIENTES);
    const p = await this.prisma.puntoEnvio.findUnique({ where: { id }, select: { id: true, razonSocial: true, active: true, _count: { select: { despachos: true } } } });
    if (!p) throw new NotFoundException('Punto de envío no encontrado.');
    if (p._count.despachos > 0) {
      if (!p.active) throw new BadRequestException(`${p.razonSocial} ya está inactivo y tiene despachos: no se puede borrar.`);
      await this.prisma.puntoEnvio.update({ where: { id }, data: { active: false } });
      return { accion: 'inactivado' as const, razonSocial: p.razonSocial, despachos: p._count.despachos };
    }
    await this.prisma.puntoEnvio.delete({ where: { id } });
    return { accion: 'eliminado' as const, razonSocial: p.razonSocial, despachos: 0 };
  }
}
