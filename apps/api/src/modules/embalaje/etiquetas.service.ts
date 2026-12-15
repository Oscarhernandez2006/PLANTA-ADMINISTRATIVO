import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, PickingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { verificarPinSupervisor } from '../../common/auth/supervisor-pin';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { idsFantasma, nombreVisible } from '../../common/fantasma';
import { precintoDe } from '../informes/trazabilidad.service';

/* 07 Embalaje: 07.2 Consultar etiqueta (hoja de vida completa y eliminación del inventario, que
 * conserva la etiqueta marcada como eliminada) y 07.4 Etiquetas por vencer. */

export const MODULO_CONSULTAR_ETIQUETA = '/embalaje/consultar-etiqueta';
export const MODULO_ETIQUETAS_POR_VENCER = '/embalaje/etiquetas-por-vencer';
export const MODULO_ETIQUETAS_PENDIENTES = '/embalaje/etiquetas-pendientes';
const r2 = (n: number) => Math.round(n * 100) / 100;

type GuiaNumero = { numero: number; codigo?: string | null };
/** Número de la guía de movilización (INVIMA-consecutivo-año) o GM{n} si aún no lo tiene. */
const codigoGuia = (g: GuiaNumero) => g.codigo ?? `GM${g.numero}`;
/** DC3-466BD-1-26 (remisión única) o DC3-466BD-1-26-T01 (remisión de la tienda N.º 1). */
const codigoRemision = (dcNumber: number, guia: GuiaNumero | null, tienda: number | null) =>
  [`DC${dcNumber}`, guia ? codigoGuia(guia) : null, tienda != null ? `T${String(tienda).padStart(2, '0')}` : null].filter(Boolean).join('-');

const dia = (d: Date) => d.toISOString().slice(0, 10);
const num = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d));

@Injectable()
export class EtiquetasService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Busca por el código de barras/QR una etiqueta de desposte, de acondicionamiento o una
   * canastilla; de la canastilla devuelve sus piezas para elegir cuál abrir.
   */
  async buscar(ctx: AuthContext, codigoRaw: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA);
    // Formatos: OP{orden}{estación}{pesada} / …C{n} (vigente) y 8 dígitos (anteriores).
    const digitado = (codigoRaw ?? '').replace(/\s/g, '').toUpperCase();
    if (!/^(?:\d{4,12}|O[PC]\d{1,7}[1-9]C?\d{1,4})$/.test(digitado)) throw new BadRequestException('Escanea o digita el código de barras de la etiqueta.');
    const codigo = await this.completarCodigo(ctx, digitado);
    // Despacho/traslado de la pieza o de su canastilla: la lista debe decir lo mismo que la hoja de vida.
    const salidaSelect = {
      despacho: { select: { canalDispatchOrder: { select: { dcNumber: true, status: true } } } },
      traslado: { select: { transferOrder: { select: { otNumber: true } } } },
    } as const;
    type Salida = {
      despacho: { canalDispatchOrder: { dcNumber: number; status: DispatchOrderStatus } } | null;
      traslado: { transferOrder: { otNumber: number } } | null;
    };
    const piezaSelect = {
      id: true,
      codigo: true,
      pieza: true,
      netoKg: true,
      deletedAt: true,
      product: { select: { codigo: true, nombre: true } },
      deletedBy: { select: { fullName: true, role: true } },
      ...salidaSelect,
    } as const;
    type Pieza = Salida & {
      id: string;
      codigo: string | null;
      pieza: number;
      netoKg: Prisma.Decimal;
      deletedAt: Date | null;
      product: { codigo: string; nombre: string };
      deletedBy: { fullName: string; role: string } | null;
    };
    const fila = (e: Pieza, k?: Salida | null) => {
      const despacho = e.despacho ?? k?.despacho ?? null;
      const traslado = e.traslado ?? k?.traslado ?? null;
      const dc = despacho?.canalDispatchOrder;
      return {
        id: e.id,
        codigo: e.codigo,
        pieza: e.pieza,
        netoKg: Number(e.netoKg),
        productoCodigo: e.product.codigo,
        productoNombre: e.product.nombre,
        eliminada: !!e.deletedAt,
        eliminadaPor: e.deletedBy ? nombreVisible(e.deletedBy, '') || null : null,
        /** Fuera del inventario por despacho u OT; null si sigue en inventario. */
        salida: e.deletedAt
          ? null
          : dc
            ? dc.status === DispatchOrderStatus.facturado
              ? { clave: 'despachada' as const, texto: `Despachada · DC${dc.dcNumber}` }
              : { clave: 'en_despacho' as const, texto: `En despacho · DC${dc.dcNumber}` }
            : traslado
              ? { clave: 'en_proceso' as const, texto: `En proceso · OT${traslado.transferOrder.otNumber}` }
              : null,
      };
    };
    const [des, acond, canastilla, canastillaAcond] = await Promise.all([
      this.prisma.rotuladoEtiqueta.findFirst({ where: { codigo, plantId: ctx.plantId }, select: { ...piezaSelect, canastillaId: true } }),
      this.prisma.acondicionamientoEtiqueta.findFirst({ where: { codigo, plantId: ctx.plantId }, select: { ...piezaSelect, canastillaId: true } }),
      this.prisma.rotuladoCanastilla.findFirst({
        where: { codigo, plantId: ctx.plantId },
        select: { id: true, numero: true, codigo: true, cerradaAt: true, productId: true, ...salidaSelect, productionOrder: { select: { opNumber: true } }, etiquetas: { select: piezaSelect, orderBy: { pieza: 'asc' } } },
      }),
      this.prisma.acondicionamientoCanastilla.findFirst({
        where: { codigo, plantId: ctx.plantId },
        select: { id: true, numero: true, codigo: true, cerradaAt: true, productId: true, ...salidaSelect, conditioningOrder: { select: { ocNumber: true } }, etiquetas: { select: piezaSelect, orderBy: { pieza: 'asc' } } },
      }),
    ]);
    // El inventario se maneja por canastilla: la etiqueta de un paquete muestra su canastilla
    // completa (con el paquete preseleccionado), igual que si se pistoleara la canastilla.
    if (des?.canastillaId || acond?.canastillaId) {
      const deAcond = !!acond?.canastillaId;
      const c = deAcond
        ? await this.prisma.acondicionamientoCanastilla.findUnique({ where: { id: acond!.canastillaId! }, select: { id: true, numero: true, codigo: true, cerradaAt: true, productId: true, ...salidaSelect, conditioningOrder: { select: { ocNumber: true } }, etiquetas: { select: piezaSelect, orderBy: { pieza: 'asc' } } } })
        : await this.prisma.rotuladoCanastilla.findUnique({ where: { id: des!.canastillaId! }, select: { id: true, numero: true, codigo: true, cerradaAt: true, productId: true, ...salidaSelect, productionOrder: { select: { opNumber: true } }, etiquetas: { select: piezaSelect, orderBy: { pieza: 'asc' } } } });
      if (c) return this.canastillaEncontrada(codigo, c, deAcond ? null : (c as { productionOrder: { opNumber: number } }).productionOrder.opNumber, deAcond ? (c as { conditioningOrder: { ocNumber: number } }).conditioningOrder.ocNumber : null, fila, (des ?? acond)!.id);
    }
    if (des) return { tipo: 'pieza' as const, codigo, canastilla: null, piezaId: des.id, piezas: [fila(des)] };
    if (acond) return { tipo: 'acondicionamiento' as const, codigo, canastilla: null, piezaId: acond.id, piezas: [fila(acond)] };
    const c = canastillaAcond ?? canastilla;
    if (!c) throw new NotFoundException(`No existe ninguna etiqueta ni canastilla con el código ${codigo}.`);
    return this.canastillaEncontrada(codigo, c, canastilla && !canastillaAcond ? canastilla.productionOrder.opNumber : null, canastillaAcond ? canastillaAcond.conditioningOrder.ocNumber : null, fila, null);
  }

  /**
   * Búsqueda 2.0 sin código: por orden (OP/OC), producto, tienda, fecha de empaque, número de
   * canastilla o precinto del animal (todas las piezas que salieron de esa canal). Devuelve hasta
   * 300 piezas con su estado resumido para elegir cuál abrir.
   */
  async buscarAvanzado(ctx: AuthContext, q: { orden?: string; producto?: string; tienda?: string; fecha?: string; canastilla?: string; precinto?: string; tipo?: string }) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA);
    const plantId = ctx.plantId;
    const orden = (q.orden ?? '').trim().toUpperCase();
    const mOrden = /^(OP|OC)?\s?(\d{1,7})$/.exec(orden);
    if (orden && !mOrden) throw new BadRequestException('La orden se escribe como OP11 u OC16.');
    const producto = (q.producto ?? '').trim();
    const tienda = (q.tienda ?? '').trim();
    const fecha = (q.fecha ?? '').trim();
    if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new BadRequestException('La fecha debe tener el formato AAAA-MM-DD.');
    const canastilla = (q.canastilla ?? '').trim();
    if (canastilla && !/^\d{1,6}$/.test(canastilla)) throw new BadRequestException('El número de canastilla es numérico.');
    const precinto = (q.precinto ?? '').trim().toUpperCase();
    if (precinto && !/^\d{1,7}-\d{1,5}[123][ID]?$/.test(precinto)) throw new BadRequestException('El precinto se escribe como 21-292I (lote-turno, lado).');
    if (!orden && !producto && !tienda && !fecha && !canastilla && !precinto) throw new BadRequestException('Escribe al menos un dato para buscar.');
    const tipo = q.tipo === 'desposte' || q.tipo === 'acondicionamiento' ? q.tipo : null;
    const numOrden = mOrden ? Number(mOrden[2]) : null;
    const prefijo = mOrden?.[1] ?? null;

    // Precinto: etiquetas de desposte que salieron de esa canal (por posición, como en la hoja de vida).
    let idsPrecinto: Set<string> | null = null;
    if (precinto) {
      const m = /^(\d+)-(\d+)([123])([ID])?$/.exec(precinto)!;
      const eventos = await this.prisma.$queryRaw<{ evento_id: string }[]>`
        select distinct e.id evento_id from orden_beneficio ob join orden_beneficio_evento e on e.orden_beneficio_id = ob.id
        left join canal_pieza cp on cp.orden_beneficio_evento_id = e.id
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null and ob.reference = ${Number(m[1])} and coalesce(cp.turno, e.sequence) = ${Number(m[2])}`;
      const eventoIds = new Set(eventos.map((x) => x.evento_id));
      if (!eventoIds.size) throw new NotFoundException(`No hay ningún animal con precinto ${precinto}.`);
      const ops = await this.prisma.$queryRaw<{ id: string }[]>`
        select distinct op.id from production_order op join dispatch_order_item i on i.dispatch_order_id = op.dispatch_order_id
        join canal_pieza cp on cp.id = i.canal_pieza_id where op.deleted_at is null and cp.orden_beneficio_evento_id = any(${[...eventoIds]}::uuid[])`;
      const etqs = ops.length ? await this.prisma.rotuladoEtiqueta.findMany({ where: { productionOrderId: { in: ops.map((o) => o.id) } }, select: { id: true } }) : [];
      const canalDe = await this.canalDeEtiquetas(etqs.map((e) => e.id));
      idsPrecinto = new Set([...canalDe.entries()].filter(([, c]) => eventoIds.has(c.eventoId)).map(([id]) => id));
      if (!idsPrecinto.size) return { filas: [], total: 0, truncado: false, precinto: { eventos: eventoIds.size, ops: ops.length } };
    }

    const like = (s: string) => `%${s.replace(/[%_]/g, '')}%`;
    const condComunes = (alias: string) => Prisma.sql`
      ${producto ? Prisma.sql`and (p.codigo ilike ${like(producto)} or p.nombre ilike ${like(producto)})` : Prisma.empty}
      ${tienda ? Prisma.sql`and (t.codigo ilike ${like(tienda)} or t.nombre ilike ${like(tienda)})` : Prisma.empty}
      ${fecha ? Prisma.sql`and ${Prisma.raw(alias)}.fecha_empaque = ${plantDateOnly(fecha)}::date` : Prisma.empty}
      ${canastilla ? Prisma.sql`and k.numero = ${Number(canastilla)}` : Prisma.empty}`;
    const des =
      tipo === 'acondicionamiento' || prefijo === 'OC'
        ? []
        : await this.prisma.$queryRaw<Record<string, unknown>[]>`
            select e.id, 'desposte' tipo, e.codigo, e.pieza, e.neto_kg, e.fecha_empaque, e.fecha_vencimiento, e.deleted_at, e.retoma, e.impresa, e.created_at,
                   p.codigo producto_codigo, p.nombre producto_nombre, t.codigo tienda_codigo, t.nombre tienda_nombre,
                   'OP' || op.op_number orden, k.numero canastilla, k.cerrada_at canastilla_cerrada,
                   exists (select 1 from dispatch_product_item d where d.etiqueta_id = e.id or (e.canastilla_id is not null and d.canastilla_id = e.canastilla_id)) despachada,
                   exists (select 1 from transfer_order_item x where x.etiqueta_id = e.id or (e.canastilla_id is not null and x.canastilla_id = e.canastilla_id)) en_ot
            from rotulado_etiqueta e join production_order op on op.id = e.production_order_id join product p on p.id = e.product_id join cliente_tienda t on t.id = e.tienda_id
            left join rotulado_canastilla k on k.id = e.canastilla_id
            where e.plant_id = ${plantId}::uuid ${numOrden != null ? Prisma.sql`and op.op_number = ${numOrden}` : Prisma.empty} ${condComunes('e')}
              ${idsPrecinto ? Prisma.sql`and e.id = any(${[...idsPrecinto]}::uuid[])` : Prisma.empty}
            order by e.created_at desc limit 301`;
    const acond =
      tipo === 'desposte' || prefijo === 'OP' || idsPrecinto
        ? []
        : await this.prisma.$queryRaw<Record<string, unknown>[]>`
            select e.id, 'acondicionamiento' tipo, e.codigo, e.pieza, e.neto_kg, e.fecha_empaque, e.fecha_vencimiento, e.deleted_at, e.retoma, e.impresa, e.created_at,
                   p.codigo producto_codigo, p.nombre producto_nombre, t.codigo tienda_codigo, t.nombre tienda_nombre,
                   'OC' || oc.oc_number orden, k.numero canastilla, k.cerrada_at canastilla_cerrada,
                   exists (select 1 from dispatch_product_item d where d.acond_etiqueta_id = e.id or (e.canastilla_id is not null and d.acond_canastilla_id = e.canastilla_id)) despachada,
                   exists (select 1 from transfer_order_item x where x.acond_etiqueta_id = e.id or (e.canastilla_id is not null and x.acond_canastilla_id = e.canastilla_id)) en_ot
            from acondicionamiento_etiqueta e join conditioning_order oc on oc.id = e.conditioning_order_id join product p on p.id = e.product_id join cliente_tienda t on t.id = e.tienda_id
            left join acondicionamiento_canastilla k on k.id = e.canastilla_id
            where e.plant_id = ${plantId}::uuid ${numOrden != null ? Prisma.sql`and oc.oc_number = ${numOrden}` : Prisma.empty} ${condComunes('e')}
            order by e.created_at desc limit 301`;
    const hoy = plantToday();
    const filas = [...des, ...acond]
      .map((r) => ({
        id: String(r.id),
        tipo: String(r.tipo) as 'desposte' | 'acondicionamiento',
        codigo: r.codigo ? String(r.codigo) : null,
        pieza: Number(r.pieza),
        netoKg: Number(r.neto_kg),
        productoCodigo: String(r.producto_codigo),
        productoNombre: String(r.producto_nombre),
        tienda: `${String(r.tienda_codigo)} - ${String(r.tienda_nombre)}`,
        orden: String(r.orden),
        canastilla: r.canastilla == null ? null : Number(r.canastilla),
        fechaEmpaque: dia(r.fecha_empaque as Date),
        createdAt: (r.created_at as Date).toISOString(),
        estado: r.deleted_at ? 'eliminada' : r.despachada ? 'despachada' : r.en_ot ? 'en_proceso' : r.canastilla == null || !r.canastilla_cerrada ? 'pendiente' : r.retoma ? 'retoma' : r.fecha_vencimiento && dia(r.fecha_vencimiento as Date) < hoy ? 'vencida' : 'disponible',
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { filas: filas.slice(0, 300), total: filas.length, truncado: filas.length > 300 };
  }

  /**
   * Completa un código digitado a mano al formato impreso: el consecutivo va con 4 dígitos
   * (OP41C3 → OP41C0003). Sin la C el corte orden/estación/consecutivo puede ser ambiguo
   * (OP4123 = OP4·1·0023 u OP41·2·0003), así que se prueban los cortes válidos y se toma el
   * único que existe; si existe más de uno o ninguno, se deja tal cual y la búsqueda lo dirá.
   */
  private async completarCodigo(ctx: AuthContext, codigo: string) {
    const m = /^(OP|OC)(\d+?)(C?)(\d{1,4})$/.exec(codigo);
    if (!m || /^(OP|OC)\d{1,7}[1-9]C?\d{4}$/.test(codigo)) return codigo;
    const prefijo = m[1];
    const cuerpo = codigo.slice(2);
    const candidatos = new Set<string>();
    if (cuerpo.includes('C')) {
      const [izq, n] = cuerpo.split('C');
      if (/^\d{2,8}$/.test(izq) && /^[1-9]$/.test(izq.slice(-1)) && /^\d{1,4}$/.test(n)) candidatos.add(`${prefijo}${izq}C${n.padStart(4, '0')}`);
    } else {
      // Consecutivo de 1 a 4 dígitos, estación 1-9 y lo que queda es la orden (sin cero inicial).
      for (let largo = 1; largo <= 4; largo++) {
        const orden = cuerpo.slice(0, -largo - 1);
        const estacion = cuerpo.slice(-largo - 1, -largo);
        const n = cuerpo.slice(-largo);
        if (/^[1-9]\d{0,6}$/.test(orden) && /^[1-9]$/.test(estacion)) candidatos.add(`${prefijo}${orden}${estacion}${n.padStart(4, '0')}`);
      }
    }
    if (!candidatos.size) return codigo;
    const existentes: string[] = [];
    for (const c of candidatos) {
      const [a, b, d, e] = await Promise.all([
        this.prisma.rotuladoEtiqueta.findFirst({ where: { codigo: c, plantId: ctx.plantId }, select: { id: true } }),
        this.prisma.rotuladoCanastilla.findFirst({ where: { codigo: c, plantId: ctx.plantId }, select: { id: true } }),
        this.prisma.acondicionamientoEtiqueta.findFirst({ where: { codigo: c, plantId: ctx.plantId }, select: { id: true } }),
        this.prisma.acondicionamientoCanastilla.findFirst({ where: { codigo: c, plantId: ctx.plantId }, select: { id: true } }),
      ]);
      if (a || b || d || e) existentes.push(c);
    }
    if (existentes.length > 1) throw new BadRequestException(`El código ${codigo} puede ser ${existentes.join(' o ')}: escríbelo completo, con los 4 dígitos del consecutivo.`);
    return existentes[0] ?? codigo;
  }

  private async canastillaEncontrada<P, R, S>(
    codigo: string,
    c: S & { id: string; numero: number; codigo: string | null; cerradaAt: Date | null; productId: string; etiquetas: P[] },
    opNumber: number | null,
    ocNumber: number | null,
    fila: (e: P, k: S) => R,
    piezaId: string | null,
  ) {
    const producto = await this.prisma.product.findUnique({ where: { id: c.productId }, select: { codigo: true, nombre: true } });
    return {
      tipo: 'canastilla' as const,
      codigo,
      canastilla: {
        id: c.id,
        codigo: c.codigo,
        numero: c.numero,
        cerrada: !!c.cerradaAt,
        orden: ocNumber != null ? `OC${ocNumber}` : `OP${opNumber ?? 0}`,
        productoCodigo: producto?.codigo ?? '',
        productoNombre: producto?.nombre ?? '',
      },
      piezaId,
      piezas: c.etiquetas.map((e) => fila(e, c)),
    };
  }

  /**
   * Canal de la que salió cada etiqueta de desposte. Las canales se despostan en el mismo orden en
   * que se pistolearon en la OD, y de cada canal salen `piezasPorCanal` piezas del producto
   * (Piezas Desposte del cliente): la etiqueta N del producto en la OP es de la canal ⌊(N-1)/piezas⌋+1.
   */
  private async canalDeEtiquetas(ids: string[]) {
    const res = new Map<string, { piezaId: string; eventoId: string; posicion: number; piezaEnCanal: number; piezasPorCanal: number; totalCanales: number }>();
    if (!ids.length) return res;
    const etqs = await this.prisma.rotuladoEtiqueta.findMany({
      where: { id: { in: ids } },
      select: { id: true, productionOrderId: true, productId: true, productionOrder: { select: { clienteId: true, dispatchOrderId: true } } },
    });
    const animalesPorOd = new Map<string, { piezaId: string; eventoId: string }[]>();
    const grupos = new Map<string, typeof etqs>();
    for (const x of etqs) {
      const k = `${x.productionOrderId}|${x.productId}`;
      grupos.set(k, [...(grupos.get(k) ?? []), x]);
    }
    for (const lista of grupos.values()) {
      const { productionOrderId, productId, productionOrder } = lista[0];
      const odId = productionOrder.dispatchOrderId;
      if (!animalesPorOd.has(odId)) {
        const items = await this.prisma.dispatchOrderItem.findMany({
          where: { dispatchOrderId: odId },
          orderBy: { createdAt: 'asc' },
          select: { canalPiezaId: true, canalPieza: { select: { eventoId: true } } },
        });
        // Media canal: las dos piezas del mismo animal cuentan como una sola canal.
        const vistos = new Set<string>();
        const animales: { piezaId: string; eventoId: string }[] = [];
        for (const i of items) {
          if (vistos.has(i.canalPieza.eventoId)) continue;
          vistos.add(i.canalPieza.eventoId);
          animales.push({ piezaId: i.canalPiezaId, eventoId: i.canalPieza.eventoId });
        }
        animalesPorOd.set(odId, animales);
      }
      const animales = animalesPorOd.get(odId)!;
      const [cp, orden] = await Promise.all([
        this.prisma.clienteProducto.findUnique({ where: { clienteId_productId: { clienteId: productionOrder.clienteId, productId } }, select: { piezasPorCanal: true } }),
        this.prisma.rotuladoEtiqueta.findMany({ where: { productionOrderId, productId, deletedAt: null }, orderBy: [{ createdAt: 'asc' }, { pieza: 'asc' }], select: { id: true } }),
      ]);
      const ppc = cp?.piezasPorCanal ?? 0;
      if (ppc <= 0) continue;
      for (const x of lista) {
        const n = orden.findIndex((o) => o.id === x.id);
        const idx = Math.floor(n / ppc);
        if (n < 0 || idx >= animales.length) continue;
        res.set(x.id, { ...animales[idx], posicion: idx + 1, piezaEnCanal: (n % ppc) + 1, piezasPorCanal: ppc, totalCanales: animales.length });
      }
    }
    return res;
  }

  /**
   * Hoja de vida de una etiqueta (desposte o acondicionamiento): etiqueta → OC → OT → etiquetas
   * de origen → OP → OD → canales despostadas (con su precinto, para abrir el animal), más
   * traslados, despacho, pre-orden, remisión, reimpresiones, TBB y eliminación.
   */
  async trazabilidad(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA);
    const guiaSelect = { select: { numero: true, codigo: true, fecha: true, tipoVehiculo: true, placa: true, conductor: true, cedula: true, observacion: true, createdById: true } } as const;
    const dcInclude = {
      include: {
        canalDispatchOrder: {
          select: {
            id: true, dcNumber: true, tipo: true, status: true, processDate: true, cerradaAt: true, updatedAt: true, createdById: true,
            cliente: { select: { concepto: true, nit: true, direccion: true, telefono: true, celular: true, ciudad: true } },
            puntoEnvio: { select: { razonSocial: true, nit: true, telefono: true, direccion: true, municipio: true, departamento: true } },
            guiaTransporte: guiaSelect,
          },
        },
        arrume: { select: { pesoBrutoKg: true, taraCanastillaKg: true, taraEstibaKg: true, createdAt: true, terminadoAt: true, createdById: true } },
        picking: { select: { id: true, tiendaCodigo: true, tiendaNombre: true, remisionNumero: true, guiaTransporte: guiaSelect } },
      },
    } as const;
    const [des, acond] = await Promise.all([
      this.prisma.rotuladoEtiqueta.findFirst({
        where: { id, plantId: ctx.plantId },
        include: {
          product: { select: { codigo: true, nombre: true } },
          tienda: { select: { codigo: true, nombre: true } },
          bodega: { select: { code: true, nombre: true } },
          canastilla: {
            select: { id: true, numero: true, codigo: true, netoKg: true, taraKg: true, brutoKg: true, unds: true, cerradaAt: true, cerradaById: true, tiendaId: true, tienda: { select: { codigo: true, nombre: true } }, traslado: { include: { transferOrder: { select: { otNumber: true } } } }, despacho: dcInclude, _count: { select: { etiquetas: { where: { deletedAt: null } } } } },
          },
          traslado: { include: { transferOrder: { select: { otNumber: true } } } },
          despacho: dcInclude,
        },
      }),
      this.prisma.acondicionamientoEtiqueta.findFirst({
        where: { id, plantId: ctx.plantId },
        include: {
          product: { select: { codigo: true, nombre: true } },
          tienda: { select: { codigo: true, nombre: true } },
          bodega: { select: { code: true, nombre: true } },
          despacho: dcInclude,
          traslado: { include: { transferOrder: { select: { otNumber: true } } } },
          canastilla: { select: { id: true, numero: true, codigo: true, netoKg: true, taraKg: true, brutoKg: true, unds: true, cerradaAt: true, cerradaById: true, tiendaId: true, tienda: { select: { codigo: true, nombre: true } }, traslado: { include: { transferOrder: { select: { otNumber: true } } } }, despacho: dcInclude, _count: { select: { etiquetas: { where: { deletedAt: null } } } } } },
          conditioningOrder: {
            include: {
              transferOrder: {
                include: {
                  items: {
                    orderBy: { createdAt: 'asc' },
                    include: {
                      product: { select: { codigo: true, nombre: true } },
                      etiqueta: { select: { productionOrderId: true, productionOrder: { select: { opNumber: true } } } },
                      canastilla: { select: { productionOrderId: true, productionOrder: { select: { opNumber: true } }, etiquetas: { where: { deletedAt: null }, select: { id: true, codigo: true } } } },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    ]);
    const e = des ?? acond;
    if (!e) throw new NotFoundException('Etiqueta no encontrada.');

    const oc = acond?.conditioningOrder ?? null;
    const etiquetasOrigen: { id: string; codigo: string | null }[] = des
      ? [{ id: des.id, codigo: des.codigo }]
      : (oc?.transferOrder.items ?? []).flatMap((i) => (i.etiquetaId ? [{ id: i.etiquetaId, codigo: i.codigo }] : (i.canastilla?.etiquetas ?? [])));
    const canalDe = await this.canalDeEtiquetas(etiquetasOrigen.map((x) => x.id));
    const opIds = des
      ? [des.productionOrderId]
      : [...new Set((oc?.transferOrder.items ?? []).map((i) => i.etiqueta?.productionOrderId ?? i.canastilla?.productionOrderId).filter((x): x is string => !!x))];
    const ops = await this.prisma.productionOrder.findMany({
      where: { id: { in: opIds } },
      orderBy: { opNumber: 'asc' },
      include: {
        dispatchOrder: {
          include: {
            items: {
              orderBy: { createdAt: 'asc' },
              include: {
                canalPieza: {
                  include: {
                    evento: {
                      select: {
                        id: true, sequence: true, canalTipo: true, canalAnimalTipo: true, conCola: true, expendio: true,
                        canalPiezas: { select: { id: true, pieza: true, pesoKg: true, turno: true } },
                        ordenBeneficio: { select: { reference: true, date: true, cliente: true, guias: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    // Proveedor de cada orden de beneficio por su guía en Peso en Camión.
    const obs = ops.flatMap((op) => op.dispatchOrder.items.map((i) => i.canalPieza.evento.ordenBeneficio));
    const guias = [...new Set(obs.flatMap((o) => o.guias.map((g) => g.trim())).filter(Boolean))];
    const camiones = guias.length
      ? await this.prisma.pesoCamion.findMany({ where: { plantId: ctx.plantId, deletedAt: null, guia: { in: guias } }, select: { guia: true, date: true, proveedor: true, procedencia: true } })
      : [];
    const camionDe = (o: (typeof obs)[number]) => camiones.find((c) => dia(c.date) === dia(o.date) && o.guias.some((g) => g.trim() === c.guia));

    const despacho = des ? (des.despacho ?? des.canastilla?.despacho ?? null) : (acond!.despacho ?? acond!.canastilla?.despacho ?? null);
    // Pre-orden (picking) en que se alistó: por el código pistoleado en despacho o el de la etiqueta.
    const pickingItem = despacho
      ? await this.prisma.pickingItem.findFirst({
          where: { codigo: { in: [...new Set([despacho.codigo, e.codigo].filter((c): c is string => !!c))] }, picking: { canalDispatchOrderId: despacho.canalDispatchOrderId } },
          orderBy: { createdAt: 'desc' },
          select: {
            codigo: true, tipo: true, createdAt: true, createdById: true,
            picking: { select: { ocNumero: true, tiendaCodigo: true, tiendaNombre: true, status: true, createdAt: true, createdById: true, asignadoAId: true, terminadoAt: true, terminadoById: true } },
          },
        })
      : null;
    // Re-acondicionamiento: un paquete acondicionado también puede estar en una OT.
    const traslado = des ? (des.traslado ?? des.canastilla?.traslado ?? null) : (acond!.traslado ?? acond!.canastilla?.traslado ?? null);
    const otNumber = traslado?.transferOrder.otNumber ?? null;
    const transformada = otNumber
      ? await this.prisma.conditioningOrder.findFirst({
          where: { plantId: ctx.plantId, deletedAt: null, transferOrder: { otNumber, plantId: ctx.plantId } },
          orderBy: { ocNumber: 'asc' },
          select: { ocNumber: true, status: true, createdAt: true, createdById: true },
        })
      : null;

    const [reimpresiones, reimpresionesAcond, movimientosBodega, inventarios, eliminacion, pickingEnCurso] = await Promise.all([
      des
        ? this.prisma.rotuladoReimpresion.findMany({ where: { plantId: ctx.plantId, productionOrderId: des.productionOrderId, OR: [{ etiquetaId: des.id }, ...(des.canastillaId ? [{ canastillaId: des.canastillaId }] : [])] }, select: { id: true, createdAt: true, userId: true, estacion: true, tipo: true } })
        : [],
      acond
        ? this.prisma.acondicionamientoReimpresion.findMany({ where: { plantId: ctx.plantId, OR: [{ etiquetaId: acond.id }, ...(acond.canastillaId ? [{ canastillaId: acond.canastillaId }] : [])] }, select: { id: true, createdAt: true, userId: true, estacion: true, tipo: true } })
        : [],
      this.prisma.bodegaTransferItem.findMany({
        where: { ...(des ? { etiquetaId: des.id } : { acondEtiquetaId: e.id }), bodegaTransfer: { plantId: ctx.plantId } },
        select: { id: true, createdAt: true, bodegaTransfer: { select: { tbbNumber: true, createdById: true, origenBodega: { select: { nombre: true } }, destinoBodega: { select: { nombre: true } } } } },
      }),
      // Inventarios físicos (OI) en que se punteó la canastilla de la pieza.
      e.canastillaId
        ? this.prisma.inventoryOrderItem.findMany({
            where: des ? { canastillaId: e.canastillaId } : { acondCanastillaId: e.canastillaId },
            select: { punteadaAt: true, punteadaById: true, inventoryOrder: { select: { oiNumber: true, status: true, createdAt: true, closedAt: true, createdById: true, bodega: { select: { nombre: true } }, productionOrder: { select: { opNumber: true } } } } },
            orderBy: { inventoryOrder: { oiNumber: 'asc' } },
          })
        : [],
      // Registro de la eliminación (2.0): motivo, quién pidió y qué supervisor autorizó.
      e.deletedAt ? this.prisma.etiquetaEliminacion.findFirst({ where: { etiquetaId: e.id, restauradaAt: null }, orderBy: { createdAt: 'desc' } }) : null,
      !e.deletedAt && e.codigo
        ? this.prisma.pickingItem.findFirst({ where: { codigo: { in: [e.codigo, ...(des?.canastilla?.codigo ? [des.canastilla.codigo] : []), ...(acond?.canastilla?.codigo ? [acond.canastilla.codigo] : [])] }, picking: { plantId: ctx.plantId, status: PickingStatus.en_curso } }, select: { picking: { select: { ocNumero: true, tiendaNombre: true } } } })
        : null,
    ]);

    const historial: { id: string; accion: string; at: Date; usuarioId: string | null }[] = [
      { id: 'rotulado', accion: des ? 'Etiquetado en desposte' : 'Etiquetado en acondicionamiento', at: e.createdAt, usuarioId: e.createdById },
    ];
    const canastilla = des?.canastilla ?? acond?.canastilla;
    if (canastilla?.cerradaAt) historial.push({ id: 'canastilla', accion: `Cierre de canastilla ${canastilla.numero}`, at: canastilla.cerradaAt, usuarioId: canastilla.cerradaById });
    const opDesposte = des ? ops.find((op) => op.id === des.productionOrderId) : undefined;
    if (opDesposte?.cerradaAt) historial.push({ id: 'cierre-op', accion: `Cierre de OP${opDesposte.opNumber}`, at: opDesposte.cerradaAt, usuarioId: opDesposte.cerradaById });
    if (traslado) historial.push({ id: 'traslado', accion: `Traslado a proceso · OT${traslado.transferOrder.otNumber}`, at: traslado.createdAt, usuarioId: traslado.createdById });
    if (transformada) historial.push({ id: 'acondicionamiento', accion: `Creación de orden de acondicionamiento · OC${transformada.ocNumber}`, at: transformada.createdAt, usuarioId: transformada.createdById });
    if (despacho) historial.push({ id: 'despacho', accion: `Registro en despacho · DC${despacho.canalDispatchOrder.dcNumber}`, at: despacho.createdAt, usuarioId: despacho.createdById });
    if (pickingItem) historial.push({ id: 'picking', accion: `Alistado en pre-orden${pickingItem.picking.ocNumero ? ` · OC ${pickingItem.picking.ocNumero}` : ''}`, at: pickingItem.createdAt, usuarioId: pickingItem.createdById });
    const dcCerrada = despacho?.canalDispatchOrder.status === DispatchOrderStatus.facturado ? despacho.canalDispatchOrder : null;
    // Remisión por tienda: la guía es la del camión de su pre-orden.
    const remisionTienda = despacho?.picking?.guiaTransporte ? despacho.picking : null;
    const guiaDespacho = remisionTienda?.guiaTransporte ?? despacho?.canalDispatchOrder.guiaTransporte ?? null;
    if (dcCerrada) historial.push({ id: 'cierre-dc', accion: `Cierre de despacho · ${codigoRemision(dcCerrada.dcNumber, guiaDespacho, remisionTienda?.remisionNumero ?? null)}`, at: dcCerrada.cerradaAt ?? dcCerrada.updatedAt, usuarioId: null });
    if (e.deletedAt) historial.push({ id: 'anulacion', accion: eliminacion ? `Eliminación de etiqueta · ${eliminacion.motivo}` : 'Eliminación de etiqueta', at: e.deletedAt, usuarioId: e.deletedById });
    for (const r of [...reimpresiones, ...reimpresionesAcond]) historial.push({ id: r.id, accion: `${r.tipo === 'canastilla' ? 'Reimpresión de etiqueta de canastilla' : 'Reimpresión de etiqueta'}${r.estacion ? ` · ${r.estacion}` : ''}`, at: r.createdAt, usuarioId: r.userId });
    for (const m of movimientosBodega) {
      const { tbbNumber, origenBodega, destinoBodega, createdById } = m.bodegaTransfer;
      historial.push({ id: m.id, accion: `Traslado entre bodegas · TBB${tbbNumber} · ${origenBodega.nombre} → ${destinoBodega.nombre}`, at: m.createdAt, usuarioId: createdById });
    }
    for (const i of inventarios) {
      const oi = i.inventoryOrder;
      historial.push({ id: `oi-${oi.oiNumber}`, accion: `${i.punteadaAt ? 'Punteada en inventario físico' : 'Incluida sin puntear en inventario físico'} · OI${oi.oiNumber}${oi.bodega ? ` · ${oi.bodega.nombre}` : oi.productionOrder ? ` · OP${oi.productionOrder.opNumber}` : ''}`, at: i.punteadaAt ?? oi.createdAt, usuarioId: i.punteadaById ?? oi.createdById });
    }

    const ids = new Set<string>([e.createdById]);
    historial.forEach((paso) => paso.usuarioId && ids.add(paso.usuarioId));
    ops.forEach((op) => ids.add(op.createdById));
    if (oc) ids.add(oc.createdById);
    if (traslado) ids.add(traslado.createdById);
    if (despacho) {
      ids.add(despacho.createdById);
      ids.add(despacho.canalDispatchOrder.createdById);
      if (despacho.arrume) ids.add(despacho.arrume.createdById);
      if (guiaDespacho) ids.add(guiaDespacho.createdById);
    }
    if (pickingItem) [pickingItem.picking.createdById, pickingItem.picking.asignadoAId, pickingItem.picking.terminadoById].forEach((u) => u && ids.add(u));
    if (eliminacion) [eliminacion.solicitoId, eliminacion.autorizoId].forEach((u) => u && ids.add(u));
    if (canastilla?.cerradaById) ids.add(canastilla.cerradaById);
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: [...ids] } }, select: { id: true, fullName: true, role: true } });
    // Regla fantasma: el desarrollador no aparece en la hoja de vida.
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);
    const quien = (uid: string) => nombre.get(uid) ?? '—';
    const ordenPieza = { canal: 0, cizq: 1, cder: 2 } as const;

    // Estado actual, en el mismo orden de prioridad que la estación; 2.0 distingue lo que
    // "disponible" escondía: pendiente (sin canastilla cerrada), retoma, vencida.
    const hoy = plantToday();
    const vencida = !!e.fechaVencimiento && dia(e.fechaVencimiento) < hoy;
    const pendiente = !canastilla || !canastilla.cerradaAt;
    const estado = e.deletedAt
      ? { clave: 'eliminada' as const, texto: 'Etiqueta eliminada' }
      : despacho && despacho.canalDispatchOrder.status === DispatchOrderStatus.facturado
        ? { clave: 'despachada' as const, texto: `Despachada · DC${despacho.canalDispatchOrder.dcNumber}` }
        : despacho
          ? { clave: 'en_despacho' as const, texto: `En despacho · DC${despacho.canalDispatchOrder.dcNumber}` }
          : transformada?.status === DispatchOrderStatus.facturado
            ? { clave: 'transformada' as const, texto: `Transformada · OC${transformada.ocNumber}` }
            : traslado
              ? { clave: 'en_proceso' as const, texto: `En proceso · OT${traslado.transferOrder.otNumber}` }
              : pendiente
                ? { clave: 'pendiente' as const, texto: canastilla ? `Pendiente · canastilla ${canastilla.numero} sin cerrar` : 'Pendiente · sin canastilla' }
                : e.retoma
                  ? { clave: 'retoma' as const, texto: 'En retoma (bodega 17)' }
                  : vencida
                    ? { clave: 'vencida' as const, texto: 'Vencida en inventario' }
                    : { clave: 'disponible' as const, texto: 'Disponible en inventario' };
    const situacion = {
      pendiente: !e.deletedAt && pendiente,
      retoma: e.retoma,
      vencida,
      diasVence: e.fechaVencimiento ? Math.round((Date.parse(dia(e.fechaVencimiento)) - Date.parse(hoy)) / 86_400_000) : null,
      enPreordenEnCurso: pickingEnCurso ? { ocNumero: pickingEnCurso.picking.ocNumero, tienda: pickingEnCurso.picking.tiendaNombre } : null,
      inventarios: inventarios.map((i) => ({ oi: i.inventoryOrder.oiNumber, estado: i.inventoryOrder.status, punteada: !!i.punteadaAt, punteadaAt: i.punteadaAt?.toISOString() ?? null, bodega: i.inventoryOrder.bodega?.nombre ?? null, cerradaAt: i.inventoryOrder.closedAt?.toISOString() ?? null })),
      reimpresiones: reimpresiones.length + reimpresionesAcond.length,
      noImpresa: !e.impresa,
      reprocesada: !!(traslado && acond),
    };

    const [hermanas, anomalias, impacto] = await Promise.all([this.hermanas(des ? 'desposte' : 'acondicionamiento', e, ocultos), this.anomalias(des ? 'desposte' : 'acondicionamiento', e, canastilla ?? null, reimpresiones.length + reimpresionesAcond.length), this.impactoEliminacion(des ? 'desposte' : 'acondicionamiento', e.id)]);

    return {
      tipo: des ? ('desposte' as const) : ('acondicionamiento' as const),
      estado,
      situacion,
      hermanas,
      anomalias,
      impacto,
      eliminacion: eliminacion
        ? { motivo: eliminacion.motivo, solicito: quien(eliminacion.solicitoId), autorizo: eliminacion.autorizoId ? quien(eliminacion.autorizoId) : null, impacto: eliminacion.impacto, at: eliminacion.createdAt.toISOString() }
        : null,
      // Se puede deshacer la eliminación mientras la canastilla no haya salido (despacho/OT) y la orden siga sin ser ajena.
      restaurable: !!e.deletedAt && !despacho && !traslado,
      historial: historial
        .filter((paso) => !(paso.usuarioId && ocultos.has(paso.usuarioId)))
        .sort((a, b) => a.at.getTime() - b.at.getTime())
        .map(({ usuarioId, ...paso }) => ({ ...paso, at: paso.at.toISOString(), operario: usuarioId ? (nombre.get(usuarioId) ?? null) : null })),
      origenes: etiquetasOrigen.flatMap((x) => {
        const c = canalDe.get(x.id);
        return c ? [{ etiquetaId: x.id, etiquetaCodigo: x.codigo, ...c }] : [];
      }),
      origenesSinCanal: etiquetasOrigen.filter((x) => !canalDe.has(x.id)).length,
      etiqueta: {
        id: e.id,
        codigo: e.codigo,
        productoCodigo: e.product.codigo,
        productoNombre: e.product.nombre,
        pieza: e.pieza,
        netoKg: Number(e.netoKg),
        brutoKg: Number(e.brutoKg),
        taraKg: Number(e.taraKg),
        tiendaCodigo: e.tienda.codigo,
        tiendaNombre: e.tienda.nombre,
        empaque: e.empaque,
        conservacion: e.conservacion,
        temperatura: e.temperatura,
        fechaSacrificio: dia(e.fechaSacrificio),
        fechaEmpaque: dia(e.fechaEmpaque),
        fechaVencimiento: e.fechaVencimiento ? dia(e.fechaVencimiento) : null,
        ref: e.ref,
        estacion: e.estacion,
        diseno: e.diseno,
        sobrante: des?.sobrante ?? false,
        bodega: e.bodega ? `${e.bodega.code} - ${e.bodega.nombre}` : null,
        anulada: !!e.deletedAt,
        anuladaAt: e.deletedAt?.toISOString() ?? null,
        anuladaPor: e.deletedById ? (nombre.get(e.deletedById) ?? null) : null,
        canastilla: canastilla ? { id: canastilla.id, numero: canastilla.numero, codigo: canastilla.codigo, netoKg: num(canastilla.netoKg), taraKg: num(canastilla.taraKg), brutoKg: num(canastilla.brutoKg), unds: canastilla.unds, piezas: canastilla._count.etiquetas, cerrada: !!canastilla.cerradaAt, cerradaAt: canastilla.cerradaAt?.toISOString() ?? null, cerradaPor: canastilla.cerradaById ? quien(canastilla.cerradaById) : null, tienda: `${canastilla.tienda.codigo} - ${canastilla.tienda.nombre}`, enDespacho: !!canastilla.despacho, enOT: !!canastilla.traslado } : null,
        operario: quien(e.createdById),
        createdAt: e.createdAt.toISOString(),
      },
      traslado: traslado
        ? { otNumber: traslado.transferOrder.otNumber, netoKg: Number(traslado.netoKg), at: traslado.createdAt.toISOString(), operario: quien(traslado.createdById), transformadoOc: transformada?.status === DispatchOrderStatus.facturado ? transformada.ocNumber : null }
        : null,
      despacho: despacho
        ? (() => {
            const dc = despacho.canalDispatchOrder;
            const c = dc.cliente;
            const p = dc.puntoEnvio;
            const g = guiaDespacho;
            const a = despacho.arrume;
            const pk = pickingItem?.picking;
            const cerrada = dc.status === DispatchOrderStatus.facturado;
            return {
              dcId: dc.id,
              dcNumber: dc.dcNumber,
              remisionCodigo: cerrada ? codigoRemision(dc.dcNumber, g, remisionTienda?.remisionNumero ?? null) : null,
              tiendaRemision: remisionTienda ? [remisionTienda.tiendaCodigo, remisionTienda.tiendaNombre].filter(Boolean).join(' - ') || null : null,
              tipo: dc.tipo,
              cerrada,
              processDate: dia(dc.processDate),
              cerradaAt: cerrada ? (dc.cerradaAt ?? dc.updatedAt).toISOString() : null,
              creadaPor: quien(dc.createdById),
              codigo: despacho.codigo,
              comoCanastilla: !!despacho.canastillaId,
              brutoKg: Number(despacho.pesoKg),
              taraKg: Number(despacho.taraKg),
              netoKg: Number(despacho.netoKg),
              at: despacho.createdAt.toISOString(),
              operario: quien(despacho.createdById),
              arrume: a
                ? { pesoBrutoKg: Number(a.pesoBrutoKg), taraCanastillaKg: Number(a.taraCanastillaKg), taraEstibaKg: Number(a.taraEstibaKg), at: a.createdAt.toISOString(), terminadoAt: a.terminadoAt?.toISOString() ?? null, operario: quien(a.createdById) }
                : null,
              preorden:
                pickingItem && pk
                  ? {
                      ocNumero: pk.ocNumero,
                      tienda: [pk.tiendaCodigo, pk.tiendaNombre].filter(Boolean).join(' - ') || null,
                      status: pk.status,
                      creadaPor: quien(pk.createdById),
                      creadaAt: pk.createdAt.toISOString(),
                      asignadoA: pk.asignadoAId ? quien(pk.asignadoAId) : null,
                      terminadoAt: pk.terminadoAt?.toISOString() ?? null,
                      terminadoPor: pk.terminadoById ? quien(pk.terminadoById) : null,
                      codigo: pickingItem.codigo,
                      alistadoPor: quien(pickingItem.createdById),
                      alistadoAt: pickingItem.createdAt.toISOString(),
                    }
                  : null,
              cliente: { razonSocial: c.concepto, nit: c.nit },
              destino: p
                ? { puntoEnvio: true, razonSocial: p.razonSocial, nit: p.nit, telefono: p.telefono, direccion: p.direccion, municipio: p.municipio, departamento: p.departamento }
                : { puntoEnvio: false, razonSocial: c.concepto, nit: c.nit, telefono: c.telefono ?? c.celular, direccion: c.direccion, municipio: c.ciudad, departamento: null as string | null },
              guia: g
                ? { numero: g.numero, codigo: codigoGuia(g), fecha: g.fecha ? dia(g.fecha) : null, tipoVehiculo: g.tipoVehiculo, placa: g.placa, conductor: g.conductor, cedula: g.cedula, observacion: g.observacion }
                : null,
            };
          })()
        : null,
      acondicionamiento: oc
        ? {
            ocNumber: oc.ocNumber,
            proceso: oc.proceso,
            processDate: dia(oc.processDate),
            status: oc.status,
            creadaPor: quien(oc.createdById),
            otNumber: oc.transferOrder.otNumber,
            otProcessDate: dia(oc.transferOrder.processDate),
            entradas: oc.transferOrder.items.map((i) => ({
              codigo: i.codigo,
              productoCodigo: i.product.codigo,
              productoNombre: i.product.nombre,
              unds: i.unds,
              netoKg: Number(i.netoKg),
              opNumber: i.etiqueta?.productionOrder.opNumber ?? i.canastilla?.productionOrder.opNumber ?? null,
            })),
          }
        : null,
      ordenesProduccion: ops.map((op) => ({
        opNumber: op.opNumber,
        processDate: dia(op.processDate),
        status: op.status,
        creadaPor: quien(op.createdById),
        odNumber: op.dispatchOrder.odNumber,
        odProcessDate: dia(op.dispatchOrder.processDate),
        canales: op.dispatchOrder.items.map((i) => {
          const ev = i.canalPieza.evento;
          const cam = camionDe(ev.ordenBeneficio);
          const turno = i.canalPieza.turno ?? ev.sequence;
          return {
            piezaId: i.canalPiezaId,
            reference: ev.ordenBeneficio.reference,
            obDate: dia(ev.ordenBeneficio.date),
            cliente: ev.ordenBeneficio.cliente,
            sequence: ev.sequence,
            turno,
            precinto: ev.canalTipo ? precintoDe(ev.ordenBeneficio.reference, turno, ev.canalTipo, i.canalPieza.pieza) : null,
            canalTipo: ev.canalTipo,
            canalAnimalTipo: ev.canalAnimalTipo,
            pieza: i.canalPieza.pieza,
            pesoCalienteKg: Number(i.pesoCalienteKg),
            pesoFrioKg: num(i.despachoKg),
            proveedor: cam?.proveedor ?? null,
            procedencia: cam?.procedencia ?? null,
            eventoId: ev.id,
            guias: ev.ordenBeneficio.guias,
            conCola: ev.conCola,
            expendio: ev.expendio,
            piezasAnimal: ev.canalPiezas
              .sort((a, b) => ordenPieza[a.pieza] - ordenPieza[b.pieza])
              .map((x) => ({
                id: x.id,
                pieza: x.pieza,
                pesoKg: Number(x.pesoKg),
                turno: x.turno,
                precinto: ev.canalTipo ? precintoDe(ev.ordenBeneficio.reference, x.turno ?? turno, ev.canalTipo, x.pieza) : null,
              })),
          };
        }),
      })),
    };
  }

  /* ───────────── 2.0: hermanas, anomalías, impacto ───────────── */

  /** Piezas del mismo producto en la misma orden (para navegar y comparar). */
  private async hermanas(tipo: 'desposte' | 'acondicionamiento', e: { id: string; productId: string; productionOrderId?: string; conditioningOrderId?: string }, ocultos: Set<string>) {
    void ocultos;
    const sel = { id: true, codigo: true, pieza: true, netoKg: true, deletedAt: true, impresa: true, createdAt: true, canastilla: { select: { numero: true, cerradaAt: true } } } as const;
    const filas =
      tipo === 'desposte'
        ? await this.prisma.rotuladoEtiqueta.findMany({ where: { productionOrderId: e.productionOrderId!, productId: e.productId }, select: sel, orderBy: [{ createdAt: 'asc' }, { pieza: 'asc' }] })
        : await this.prisma.acondicionamientoEtiqueta.findMany({ where: { conditioningOrderId: e.conditioningOrderId!, productId: e.productId }, select: sel, orderBy: [{ createdAt: 'asc' }, { pieza: 'asc' }] });
    const canalDe = tipo === 'desposte' ? await this.canalDeEtiquetas(filas.filter((f) => !f.deletedAt).map((f) => f.id)) : new Map();
    const vivas = filas.filter((f) => !f.deletedAt);
    const prom = vivas.length ? vivas.reduce((s, f) => s + Number(f.netoKg), 0) / vivas.length : 0;
    return {
      total: filas.length,
      eliminadas: filas.length - vivas.length,
      promedioKg: r2(prom),
      piezas: filas.map((f) => ({ id: f.id, codigo: f.codigo, pieza: f.pieza, netoKg: Number(f.netoKg), eliminada: !!f.deletedAt, impresa: f.impresa, canastilla: f.canastilla?.numero ?? null, canastillaCerrada: !!f.canastilla?.cerradaAt, canal: canalDe.get(f.id)?.posicion ?? null, actual: f.id === e.id, createdAt: f.createdAt.toISOString() })),
    };
  }

  /** Avisos sobre la etiqueta: peso atípico, vencimiento inconsistente, no impresa, reimpresa varias veces, tienda distinta a la de su canastilla. */
  private async anomalias(
    tipo: 'desposte' | 'acondicionamiento',
    e: { id: string; productId: string; netoKg: Prisma.Decimal; tiendaId: string; impresa: boolean; conservacion: string; fechaEmpaque: Date; fechaVencimiento: Date | null; productionOrderId?: string; conditioningOrderId?: string },
    canastilla: { tiendaId: string; numero: number } | null,
    reimpresiones: number,
  ) {
    const avisos: { texto: string; grave: boolean }[] = [];
    const [agg, orden] = await Promise.all([
      tipo === 'desposte'
        ? this.prisma.rotuladoEtiqueta.aggregate({ where: { productionOrderId: e.productionOrderId!, productId: e.productId, deletedAt: null }, _avg: { netoKg: true }, _count: { _all: true } })
        : this.prisma.acondicionamientoEtiqueta.aggregate({ where: { conditioningOrderId: e.conditioningOrderId!, productId: e.productId, deletedAt: null }, _avg: { netoKg: true }, _count: { _all: true } }),
      tipo === 'desposte' ? this.prisma.productionOrder.findUnique({ where: { id: e.productionOrderId! }, select: { clienteId: true } }) : this.prisma.conditioningOrder.findUnique({ where: { id: e.conditioningOrderId! }, select: { clienteId: true } }),
    ]);
    const prom = Number(agg._avg.netoKg ?? 0);
    const neto = Number(e.netoKg);
    if (agg._count._all >= 5 && prom > 0 && Math.abs(neto - prom) / prom > 0.4) avisos.push({ texto: `Peso atípico: ${neto.toFixed(2)} kg frente a ${prom.toFixed(2)} kg de promedio de las ${agg._count._all} piezas del producto en la orden.`, grave: Math.abs(neto - prom) / prom > 0.8 });
    if (orden) {
      const cp = await this.prisma.clienteProducto.findUnique({ where: { clienteId_productId: { clienteId: orden.clienteId, productId: e.productId } }, select: { refrigeradoDias: true, congeladoDias: true } });
      const dias = cp ? (e.conservacion.toLowerCase().startsWith('cong') ? cp.congeladoDias : cp.refrigeradoDias) : null;
      if (dias && e.fechaVencimiento) {
        const esperado = new Date(e.fechaEmpaque.getTime() + dias * 86_400_000);
        const dif = Math.round((e.fechaVencimiento.getTime() - esperado.getTime()) / 86_400_000);
        if (Math.abs(dif) > 1) avisos.push({ texto: `Vencimiento ${dia(e.fechaVencimiento)} no cuadra con la conservación (${e.conservacion}: ${dias} días desde el empaque → ${dia(esperado)}).`, grave: dif > 1 });
      }
    }
    if (!e.impresa) avisos.push({ texto: 'La etiqueta quedó registrada pero no se imprimió.', grave: false });
    if (reimpresiones > 1) avisos.push({ texto: `Reimpresa ${reimpresiones} veces: puede haber más de una etiqueta física con este código.`, grave: reimpresiones > 2 });
    if (canastilla && canastilla.tiendaId !== e.tiendaId) avisos.push({ texto: `La pieza es de otra tienda que su canastilla ${canastilla.numero}.`, grave: true });
    return avisos;
  }

  /** Qué pasa si se elimina: cómo queda la canastilla y el rendimiento de la orden. */
  private async impactoEliminacion(tipo: 'desposte' | 'acondicionamiento', etiquetaId: string) {
    const r =
      tipo === 'desposte'
        ? await this.prisma.$queryRaw<Record<string, unknown>[]>`
            select e.neto_kg, k.numero canastilla, k.cerrada_at,
              (select count(*) from rotulado_etiqueta x where x.canastilla_id = e.canastilla_id and x.deleted_at is null)::int k_piezas,
              (select coalesce(sum(x.neto_kg),0) from rotulado_etiqueta x where x.canastilla_id = e.canastilla_id and x.deleted_at is null)::float k_kg,
              (select coalesce(sum(x.neto_kg),0) from rotulado_etiqueta x where x.production_order_id = e.production_order_id and x.deleted_at is null)::float op_kg,
              (select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)),0) from production_order op join dispatch_order_item i on i.dispatch_order_id = op.dispatch_order_id where op.id = e.production_order_id)::float entrada_kg
            from rotulado_etiqueta e left join rotulado_canastilla k on k.id = e.canastilla_id where e.id = ${etiquetaId}::uuid`
        : await this.prisma.$queryRaw<Record<string, unknown>[]>`
            select e.neto_kg, k.numero canastilla, k.cerrada_at,
              (select count(*) from acondicionamiento_etiqueta x where x.canastilla_id = e.canastilla_id and x.deleted_at is null)::int k_piezas,
              (select coalesce(sum(x.neto_kg),0) from acondicionamiento_etiqueta x where x.canastilla_id = e.canastilla_id and x.deleted_at is null)::float k_kg,
              (select coalesce(sum(x.neto_kg),0) from acondicionamiento_etiqueta x where x.conditioning_order_id = e.conditioning_order_id and x.deleted_at is null)::float op_kg,
              (select coalesce(sum(i.neto_kg),0) from conditioning_order oc join transfer_order_item i on i.transfer_order_id = oc.transfer_order_id where oc.id = e.conditioning_order_id)::float entrada_kg
            from acondicionamiento_etiqueta e left join acondicionamiento_canastilla k on k.id = e.canastilla_id where e.id = ${etiquetaId}::uuid`;
    const x = r[0];
    if (!x) return null;
    const neto = Number(x.neto_kg);
    const entrada = Number(x.entrada_kg);
    const opKg = Number(x.op_kg);
    return {
      piezaKg: r2(neto),
      canastilla: x.canastilla == null ? null : { numero: Number(x.canastilla), cerrada: !!x.cerrada_at, piezas: Number(x.k_piezas), kg: r2(Number(x.k_kg)), piezasDespues: Math.max(0, Number(x.k_piezas) - 1), kgDespues: r2(Math.max(0, Number(x.k_kg) - neto)) },
      orden: { kgEtiquetado: r2(opKg), kgEntrada: r2(entrada), rendimiento: entrada > 0 ? r2((opKg / entrada) * 100) : null, rendimientoDespues: entrada > 0 ? r2(((opKg - neto) / entrada) * 100) : null },
    };
  }

  private textoImpacto(i: Awaited<ReturnType<EtiquetasService['impactoEliminacion']>>) {
    if (!i) return null;
    return [i.canastilla ? `canastilla ${i.canastilla.numero}: ${i.canastilla.piezas} → ${i.canastilla.piezasDespues} piezas · ${i.canastilla.kg} → ${i.canastilla.kgDespues} kg` : 'sin canastilla', i.orden.rendimiento != null ? `rendimiento ${i.orden.rendimiento} % → ${i.orden.rendimientoDespues} %` : null].filter(Boolean).join(' · ');
  }

  /**
   * Elimina una etiqueta del inventario con el PIN de un supervisor. No se borra: queda marcada
   * con quién y cuándo la eliminó y su hoja de vida se sigue consultando. Mismas reglas que la
   * estación: no si está en un despacho, trasladada a proceso o alistada en una pre-orden.
   * 2.0: motivo obligatorio y registro del supervisor que autorizó (`etiqueta_eliminacion`).
   */
  async eliminar(ctx: AuthContext, id: string, pin: string, motivo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA);
    await asegurarAccion(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA, 'eliminar');
    const e = await this.validarEliminable(ctx, id);
    const autorizoId = await verificarPinSupervisor(this.prisma, ctx.plantId, pin);
    const impacto = this.textoImpacto(await this.impactoEliminacion(e.acond ? 'acondicionamiento' : 'desposte', e.id));
    await this.anular(ctx, e);
    await this.registrarEliminacion(ctx, e, autorizoId, motivo, impacto);
    return { ok: true };
  }

  private registrarEliminacion(ctx: AuthContext, e: { id: string; codigo: string | null; acond: boolean; canastilla: { id: string } | null }, autorizoId: string | null, motivo: string, impacto: string | null) {
    return this.prisma.etiquetaEliminacion.create({ data: { plantId: ctx.plantId, tipo: e.acond ? 'acondicionamiento' : 'desposte', etiquetaId: e.id, canastillaId: e.canastilla?.id ?? null, codigo: e.codigo, motivo: motivo.trim(), impacto, solicitoId: ctx.userId, autorizoId } });
  }

  /** Elimina varias piezas elegidas de una canastilla (o sueltas) con un solo PIN y motivo. */
  async eliminarPiezas(ctx: AuthContext, ids: string[], pin: string, motivo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA);
    await asegurarAccion(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA, 'eliminar');
    const piezas = [];
    for (const id of [...new Set(ids)]) piezas.push(await this.validarEliminable(ctx, id));
    const autorizoId = await verificarPinSupervisor(this.prisma, ctx.plantId, pin);
    let eliminadas = 0;
    for (const e of piezas) {
      const impacto = this.textoImpacto(await this.impactoEliminacion(e.acond ? 'acondicionamiento' : 'desposte', e.id));
      await this.anular(ctx, e);
      await this.registrarEliminacion(ctx, e, autorizoId, motivo, impacto);
      eliminadas++;
    }
    return { ok: true, eliminadas };
  }

  /**
   * Deshace una eliminación (permiso `deshacer`): la pieza vuelve al inventario y la canastilla
   * cerrada recupera unds/neto/bruto. Solo mientras la canastilla no haya salido (despacho u OT).
   */
  async restaurar(ctx: AuthContext, id: string, motivo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA);
    await asegurarAccion(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA, 'deshacer');
    const sel = { id: true, codigo: true, deletedAt: true, netoKg: true, canastilla: { select: { id: true, numero: true, cerradaAt: true, taraKg: true, traslado: { select: { id: true } }, despacho: { select: { id: true } } } } } as const;
    const [des, acond] = await Promise.all([this.prisma.rotuladoEtiqueta.findFirst({ where: { id, plantId: ctx.plantId }, select: sel }), this.prisma.acondicionamientoEtiqueta.findFirst({ where: { id, plantId: ctx.plantId }, select: sel })]);
    const e = des ?? acond;
    if (!e) throw new NotFoundException('Etiqueta no encontrada.');
    if (!e.deletedAt) throw new BadRequestException('La etiqueta no está eliminada.');
    if (e.canastilla?.despacho || e.canastilla?.traslado) throw new BadRequestException(`La canastilla ${e.canastilla.numero} ya salió (despacho o traslado a proceso): la pieza no puede volver a ella.`);
    await this.prisma.$transaction(async (tx) => {
      const vuelta = { deletedAt: null, deletedById: null };
      const c = e.canastilla?.cerradaAt ? e.canastilla : null;
      if (acond) {
        await tx.acondicionamientoEtiqueta.update({ where: { id: e.id }, data: vuelta });
        if (c) {
          const resto = await tx.acondicionamientoEtiqueta.aggregate({ where: { canastillaId: c.id, deletedAt: null }, _count: { _all: true }, _sum: { netoKg: true } });
          const neto = Number(resto._sum.netoKg ?? 0);
          await tx.acondicionamientoCanastilla.update({ where: { id: c.id }, data: { unds: resto._count._all, netoKg: r2(neto), brutoKg: r2(neto + Number(c.taraKg ?? 0)) } });
        }
      } else {
        await tx.rotuladoEtiqueta.update({ where: { id: e.id }, data: vuelta });
        if (c) {
          const resto = await tx.rotuladoEtiqueta.aggregate({ where: { canastillaId: c.id, deletedAt: null }, _count: { _all: true }, _sum: { netoKg: true } });
          const neto = Number(resto._sum.netoKg ?? 0);
          await tx.rotuladoCanastilla.update({ where: { id: c.id }, data: { unds: resto._count._all, netoKg: r2(neto), brutoKg: r2(neto + Number(c.taraKg ?? 0)) } });
        }
      }
      await tx.etiquetaEliminacion.updateMany({ where: { etiquetaId: e.id, restauradaAt: null }, data: { restauradaAt: new Date(), restauradaById: ctx.userId, restauradaMotivo: motivo.trim() } });
    });
    return { ok: true };
  }

  /**
   * Elimina del inventario una canastilla completa (desposte o acondicionamiento) con todos sus
   * paquetes, con PIN de supervisor: el inventario se maneja por canastilla, así que al consultar
   * un paquete al vacío se elimina la canastilla donde va. Cada paquete queda marcado como las
   * etiquetas sueltas; la canastilla queda en cero.
   */
  async eliminarCanastilla(ctx: AuthContext, canastillaId: string, pin: string, motivo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA);
    await asegurarAccion(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA, 'eliminar');
    const sel = { id: true, numero: true, cerradaAt: true, taraKg: true, etiquetas: { where: { deletedAt: null }, select: { id: true } } } as const;
    const [des, acond] = await Promise.all([
      this.prisma.rotuladoCanastilla.findFirst({ where: { id: canastillaId, plantId: ctx.plantId }, select: sel }),
      this.prisma.acondicionamientoCanastilla.findFirst({ where: { id: canastillaId, plantId: ctx.plantId }, select: sel }),
    ]);
    const c = des ?? acond;
    if (!c) throw new NotFoundException('Canastilla no encontrada.');
    if (!c.etiquetas.length) throw new BadRequestException(`La canastilla ${c.numero} ya no tiene paquetes en inventario.`);
    // Las mismas reglas que una etiqueta suelta (despacho, traslado, pre-orden), paquete por paquete.
    const piezas = [];
    for (const e of c.etiquetas) piezas.push(await this.validarEliminable(ctx, e.id));
    const autorizoId = await verificarPinSupervisor(this.prisma, ctx.plantId, pin);
    const impactoCanastilla = `canastilla ${c.numero}: ${piezas.length} → 0 piezas (eliminación completa)`;
    const anulacion = { deletedAt: new Date(), deletedById: ctx.userId };
    const ids = piezas.map((p) => p.id);
    // Igual que al anular una pieza: la canastilla cerrada queda con lo que le resta (nada, solo la tara).
    const vacia = c.cerradaAt ? { unds: 0, netoKg: 0, brutoKg: r2(Number(c.taraKg ?? 0)) } : null;
    await this.prisma.$transaction(async (tx) => {
      if (acond) {
        await tx.acondicionamientoEtiqueta.updateMany({ where: { id: { in: ids } }, data: anulacion });
        if (vacia) await tx.acondicionamientoCanastilla.update({ where: { id: c.id }, data: vacia });
      } else {
        await tx.rotuladoEtiqueta.updateMany({ where: { id: { in: ids } }, data: anulacion });
        if (vacia) await tx.rotuladoCanastilla.update({ where: { id: c.id }, data: vacia });
      }
    });
    for (const e of piezas) await this.registrarEliminacion(ctx, e, autorizoId, motivo, impactoCanastilla);
    return { ok: true, eliminadas: ids.length };
  }

  /**
   * 07.5 Etiquetas pendientes 2.0: paquetes impresos que no quedaron en una canastilla cerrada
   * (sueltos o en canastilla abierta). No cuentan en inventario, no se despachan y no dejan cerrar la
   * orden. Por orden, con diagnóstico (edad, estación, operario, orden cerrada, canastilla abierta con
   * su capacidad) y sugerencia; además canastillas abiertas vacías e histórico de pendientes eliminados.
   */
  async pendientes(ctx: AuthContext) {
    await asegurarModulo(this.prisma, ctx, MODULO_ETIQUETAS_PENDIENTES);
    const plantId = ctx.plantId;
    const select = {
      id: true, codigo: true, pieza: true, netoKg: true, empaque: true, estacion: true, impresa: true, createdAt: true, fechaEmpaque: true, createdById: true, productId: true,
      product: { select: { codigo: true, nombre: true } },
      tienda: { select: { codigo: true, nombre: true } },
      canastilla: { select: { id: true, numero: true, estacion: true, createdAt: true } },
    } as const;
    const [des, acond, vaciasDes, vaciasAcond, histDes, histAcond] = await Promise.all([
      this.prisma.rotuladoEtiqueta.findMany({
        where: { plantId, deletedAt: null, despacho: null, traslado: null, OR: [{ canastillaId: null }, { canastilla: { cerradaAt: null } }] },
        select: { ...select, productionOrder: { select: { id: true, opNumber: true, status: true, clienteId: true, cliente: { select: { concepto: true } } } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.acondicionamientoEtiqueta.findMany({
        where: { plantId, deletedAt: null, despacho: null, traslado: null, OR: [{ canastillaId: null }, { canastilla: { cerradaAt: null } }] },
        select: { ...select, conditioningOrder: { select: { id: true, ocNumber: true, status: true, clienteId: true, cliente: { select: { concepto: true } } } } },
        orderBy: { createdAt: 'asc' },
      }),
      // Canastillas abiertas sin ninguna pieza viva: no son inventario, solo estorban en la estación.
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select k.id, k.numero, k.estacion, k.created_at, p.codigo producto_codigo, p.nombre producto_nombre, 'OP' || op.op_number orden, op.status::text estado, c.concepto cliente
        from rotulado_canastilla k join production_order op on op.id = k.production_order_id join product p on p.id = k.product_id join cliente c on c.id = op.cliente_id
        where k.plant_id = ${plantId}::uuid and k.cerrada_at is null and not exists (select 1 from rotulado_etiqueta e where e.canastilla_id = k.id and e.deleted_at is null)
          and not exists (select 1 from transfer_order_item x where x.canastilla_id = k.id) and not exists (select 1 from dispatch_product_item d where d.canastilla_id = k.id)
        order by k.created_at`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select k.id, k.numero, k.estacion, k.created_at, p.codigo producto_codigo, p.nombre producto_nombre, 'OC' || oc.oc_number orden, oc.status::text estado, c.concepto cliente
        from acondicionamiento_canastilla k join conditioning_order oc on oc.id = k.conditioning_order_id join product p on p.id = k.product_id join cliente c on c.id = oc.cliente_id
        where k.plant_id = ${plantId}::uuid and k.cerrada_at is null and not exists (select 1 from acondicionamiento_etiqueta e where e.canastilla_id = k.id and e.deleted_at is null)
          and not exists (select 1 from transfer_order_item x where x.acond_canastilla_id = k.id) and not exists (select 1 from dispatch_product_item d where d.acond_canastilla_id = k.id)
        order by k.created_at`,
      // Histórico 30 días: eliminadas que eran pendientes (sin canastilla cerrada al eliminarlas).
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select e.id, e.codigo, e.neto_kg, e.estacion, e.created_by, e.deleted_by, e.deleted_at, e.created_at, 'OP' || op.op_number orden, p.codigo producto_codigo, p.nombre producto_nombre, c.concepto cliente,
               (select motivo from etiqueta_eliminacion x where x.etiqueta_id = e.id order by x.created_at desc limit 1) motivo
        from rotulado_etiqueta e join production_order op on op.id = e.production_order_id join product p on p.id = e.product_id join cliente c on c.id = op.cliente_id left join rotulado_canastilla k on k.id = e.canastilla_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at > now() - interval '30 days' and (e.canastilla_id is null or k.cerrada_at is null or k.cerrada_at > e.deleted_at)`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select e.id, e.codigo, e.neto_kg, e.estacion, e.created_by, e.deleted_by, e.deleted_at, e.created_at, 'OC' || oc.oc_number orden, p.codigo producto_codigo, p.nombre producto_nombre, c.concepto cliente,
               (select motivo from etiqueta_eliminacion x where x.etiqueta_id = e.id order by x.created_at desc limit 1) motivo
        from acondicionamiento_etiqueta e join conditioning_order oc on oc.id = e.conditioning_order_id join product p on p.id = e.product_id join cliente c on c.id = oc.cliente_id left join acondicionamiento_canastilla k on k.id = e.canastilla_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at > now() - interval '30 days' and (e.canastilla_id is null or k.cerrada_at is null or k.cerrada_at > e.deleted_at)`,
    ]);
    // Capacidad (unds por caja) del producto para el cliente de la orden.
    const pares = [...new Set([...des.map((e) => `${e.productionOrder.clienteId}|${e.productId}`), ...acond.map((e) => `${e.conditioningOrder.clienteId}|${e.productId}`)])];
    const capacidades = pares.length ? await this.prisma.clienteProducto.findMany({ where: { OR: pares.map((k) => ({ clienteId: k.split('|')[0], productId: k.split('|')[1] })) }, select: { clienteId: true, productId: true, undsPorCaja: true } }) : [];
    const capacidad = new Map(capacidades.map((c) => [`${c.clienteId}|${c.productId}`, c.undsPorCaja]));
    // Nombres (regla fantasma).
    const ids = new Set<string>();
    des.forEach((e) => ids.add(e.createdById));
    acond.forEach((e) => ids.add(e.createdById));
    [...histDes, ...histAcond].forEach((h) => { if (h.created_by) ids.add(String(h.created_by)); if (h.deleted_by) ids.add(String(h.deleted_by)); });
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: [...ids] } }, select: { id: true, fullName: true, role: true } });
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);
    const ahora = Date.now();
    const horas = (d: Date) => Math.round(((ahora - d.getTime()) / 3_600_000) * 10) / 10;

    type Fila = { id: string; tipo: 'desposte' | 'acondicionamiento'; codigo: string | null; pieza: number; productoCodigo: string; productoNombre: string; tienda: string; empaque: string; netoKg: number; estacion: string | null; impresa: boolean; canastillaId: string | null; canastilla: number | null; usuario: string; fecha: string; horas: number };
    const filaDe = (e: (typeof des)[number] | (typeof acond)[number], tipo: Fila['tipo']): Fila => ({
      id: e.id, tipo, codigo: e.codigo, pieza: e.pieza, productoCodigo: e.product.codigo, productoNombre: e.product.nombre, tienda: `${e.tienda.codigo} - ${e.tienda.nombre}`, empaque: e.empaque, netoKg: Number(e.netoKg), estacion: e.estacion, impresa: e.impresa, canastillaId: e.canastilla?.id ?? null, canastilla: e.canastilla?.numero ?? null, usuario: nombre.get(e.createdById) ?? '—', fecha: e.createdAt.toISOString(), horas: horas(e.createdAt),
    });
    type Canast = { id: string; numero: number; productoCodigo: string; productoNombre: string; piezas: number; kg: number; capacidad: number | null; estacion: string | null; ultima: string; horas: number; sugerencia: string };
    type Orden = { ordenId: string; orden: string; tipo: Fila['tipo']; cliente: string; activa: boolean; estado: string; etiquetas: Fila[]; canastillas: Canast[]; capacidadDe: Map<string, number | null> };
    const ordenes = new Map<string, Orden>();
    const agregar = (cab: Omit<Orden, 'etiquetas' | 'canastillas' | 'capacidadDe'>, f: Fila, e: { productId: string; canastilla: { id: string; numero: number; estacion: string | null } | null }, clienteId: string) => {
      const o: Orden = ordenes.get(cab.orden) ?? { ...cab, etiquetas: [] as Fila[], canastillas: [] as Canast[], capacidadDe: new Map<string, number | null>() };
      o.etiquetas.push(f);
      if (e.canastilla) {
        let c = o.canastillas.find((x) => x.id === e.canastilla!.id);
        if (!c) {
          c = { id: e.canastilla.id, numero: e.canastilla.numero, productoCodigo: f.productoCodigo, productoNombre: f.productoNombre, piezas: 0, kg: 0, capacidad: capacidad.get(`${clienteId}|${e.productId}`) ?? null, estacion: e.canastilla.estacion, ultima: f.fecha, horas: f.horas, sugerencia: '' };
          o.canastillas.push(c);
        }
        c.piezas++;
        c.kg = r2(c.kg + f.netoKg);
        if (f.fecha > c.ultima) {
          c.ultima = f.fecha;
          c.horas = f.horas;
        }
      }
      ordenes.set(cab.orden, o);
    };
    for (const e of des) agregar({ ordenId: e.productionOrder.id, orden: `OP${e.productionOrder.opNumber}`, tipo: 'desposte', cliente: e.productionOrder.cliente.concepto, activa: e.productionOrder.status === DispatchOrderStatus.activo, estado: e.productionOrder.status }, filaDe(e, 'desposte'), e, e.productionOrder.clienteId);
    for (const e of acond) agregar({ ordenId: e.conditioningOrder.id, orden: `OC${e.conditioningOrder.ocNumber}`, tipo: 'acondicionamiento', cliente: e.conditioningOrder.cliente.concepto, activa: e.conditioningOrder.status === DispatchOrderStatus.activo, estado: e.conditioningOrder.status }, filaDe(e, 'acondicionamiento'), e, e.conditioningOrder.clienteId);
    const lista = [...ordenes.values()]
      .map(({ capacidadDe, ...o }) => {
        void capacidadDe;
        const sueltas = o.etiquetas.filter((e) => e.canastillaId == null);
        const canastillas = o.canastillas.map((c) => ({
          ...c,
          sugerencia: c.capacidad && c.piezas >= c.capacidad ? `Ya tiene ${c.piezas} de ${c.capacidad}: ciérrala.` : !o.activa ? 'La orden está cerrada: ciérrala aquí o reabre la orden para seguir llenándola.' : c.horas > 12 ? `Lleva ${Math.round(c.horas)} h sin movimiento: ciérrala${c.capacidad ? ` (${c.piezas} de ${c.capacidad})` : ''} o elimina las piezas.` : `En llenado${c.capacidad ? `: ${c.piezas} de ${c.capacidad}` : ''}.`,
        }));
        const mayorHoras = Math.max(0, ...o.etiquetas.map((e) => e.horas));
        const grave = !o.activa || mayorHoras > 24;
        const sugerencia = !o.activa
          ? `La ${o.orden} está cerrada con ${o.etiquetas.length} ${o.etiquetas.length === 1 ? 'pieza pendiente' : 'piezas pendientes'}: si el producto existe, reabre la orden (Editar) para encajarlo en canastillas${canastillas.length ? ' o cierra las canastillas aquí' : ''}; si no, elimínalas con motivo.`
          : sueltas.length && !canastillas.length
            ? `${sueltas.length} ${sueltas.length === 1 ? 'pieza suelta' : 'piezas sueltas'} (sin canastilla): en la estación se asignan a una canastilla al cerrarla; si ya no existen, elimínalas.`
            : canastillas.length && !sueltas.length
              ? `${canastillas.length} ${canastillas.length === 1 ? 'canastilla abierta' : 'canastillas abiertas'} con producto: ciérralas en la estación o aquí.`
              : `${sueltas.length} sueltas y ${canastillas.length} ${canastillas.length === 1 ? 'canastilla abierta' : 'canastillas abiertas'}.`;
        return { ...o, canastillas, unds: o.etiquetas.length, kg: r2(o.etiquetas.reduce((s, e) => s + e.netoKg, 0)), sinCanastilla: sueltas.length, canastillasAbiertas: canastillas.length, mayorHoras, grave, sugerencia, estaciones: [...new Set(o.etiquetas.map((e) => e.estacion).filter(Boolean))] as string[], operarios: [...new Set(o.etiquetas.map((e) => e.usuario).filter((u) => u !== '—'))] };
      })
      .sort((a, b) => Number(b.grave) - Number(a.grave) || b.mayorHoras - a.mayorHoras || a.orden.localeCompare(b.orden, 'es', { numeric: true }));
    const vaciaDe = (k: Record<string, unknown>, tipo: 'desposte' | 'acondicionamiento') => ({ id: String(k.id), tipo, orden: String(k.orden), ordenActiva: String(k.estado) === 'activo', cliente: String(k.cliente), numero: Number(k.numero), productoCodigo: String(k.producto_codigo), productoNombre: String(k.producto_nombre), estacion: k.estacion ? String(k.estacion) : null, creadaAt: (k.created_at as Date).toISOString(), horas: horas(k.created_at as Date) });
    const vacias = [...vaciasDes.map((k) => vaciaDe(k, 'desposte')), ...vaciasAcond.map((k) => vaciaDe(k, 'acondicionamiento'))].sort((a, b) => b.horas - a.horas);
    const historico = [...histDes.map((h) => ({ ...h, tipo: 'desposte' }) as Record<string, unknown>), ...histAcond.map((h) => ({ ...h, tipo: 'acondicionamiento' }) as Record<string, unknown>)]
      .filter((h) => !(h.deleted_by && ocultos.has(String(h.deleted_by))))
      .map((h) => ({ id: String(h.id), tipo: h.tipo as 'desposte' | 'acondicionamiento', codigo: h.codigo ? String(h.codigo) : null, orden: String(h.orden), cliente: String(h.cliente), productoCodigo: String(h.producto_codigo), productoNombre: String(h.producto_nombre), netoKg: Number(h.neto_kg), estacion: h.estacion ? String(h.estacion) : null, operario: nombre.get(String(h.created_by)) ?? '—', eliminadaPor: h.deleted_by ? (nombre.get(String(h.deleted_by)) ?? '—') : '—', motivo: h.motivo ? String(h.motivo) : null, creadaAt: (h.created_at as Date).toISOString(), eliminadaAt: (h.deleted_at as Date).toISOString() }))
      .sort((a, b) => b.eliminadaAt.localeCompare(a.eliminadaAt));
    const agrupa = <K extends string>(clave: (h: (typeof historico)[number]) => K) => {
      const m = new Map<K, { clave: K; etiquetas: number; kg: number }>();
      for (const h of historico) {
        const g = m.get(clave(h)) ?? { clave: clave(h), etiquetas: 0, kg: 0 };
        g.etiquetas++;
        g.kg = r2(g.kg + h.netoKg);
        m.set(clave(h), g);
      }
      return [...m.values()].sort((a, b) => b.etiquetas - a.etiquetas);
    };
    return {
      ordenes: lista,
      vacias,
      historico: { etiquetas: historico, porOrden: agrupa((h) => h.orden), porEstacion: agrupa((h) => h.estacion ?? '—'), porOperario: agrupa((h) => h.operario), totales: { etiquetas: historico.length, kg: r2(historico.reduce((s, h) => s + h.netoKg, 0)) } },
      totales: {
        ordenes: lista.length,
        etiquetas: lista.reduce((s, o) => s + o.unds, 0),
        kg: r2(lista.reduce((s, o) => s + o.kg, 0)),
        sueltas: lista.reduce((s, o) => s + o.sinCanastilla, 0),
        canastillasAbiertas: lista.reduce((s, o) => s + o.canastillasAbiertas, 0),
        ordenesCerradas: lista.filter((o) => !o.activa).length,
        mayorHoras: Math.max(0, ...lista.map((o) => o.mayorHoras)),
        vacias: vacias.length,
      },
    };
  }

  /** Resumen para el inicio: pendientes, kg, la más vieja y órdenes cerradas con pendientes. */
  async resumenPendientes(plantId: string) {
    const r = await this.prisma.$queryRaw<{ n: number; kg: number; horas: number; cerradas: number }[]>`
      with p as (
        select e.neto_kg, e.created_at, op.status::text estado from rotulado_etiqueta e left join rotulado_canastilla k on k.id = e.canastilla_id join production_order op on op.id = e.production_order_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at is null and (e.canastilla_id is null or k.cerrada_at is null)
          and not exists (select 1 from dispatch_product_item d where d.etiqueta_id = e.id) and not exists (select 1 from transfer_order_item x where x.etiqueta_id = e.id)
        union all
        select e.neto_kg, e.created_at, oc.status::text from acondicionamiento_etiqueta e left join acondicionamiento_canastilla k on k.id = e.canastilla_id join conditioning_order oc on oc.id = e.conditioning_order_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at is null and (e.canastilla_id is null or k.cerrada_at is null)
          and not exists (select 1 from dispatch_product_item d where d.acond_etiqueta_id = e.id) and not exists (select 1 from transfer_order_item x where x.acond_etiqueta_id = e.id))
      select count(*)::int n, coalesce(sum(neto_kg),0)::float kg, coalesce(max(extract(epoch from now() - created_at) / 3600), 0)::float horas, count(*) filter (where estado <> 'activo')::int cerradas from p`;
    const x = r[0];
    return { pendientes: Number(x?.n ?? 0), kg: r2(Number(x?.kg ?? 0)), mayorHoras: Math.round(Number(x?.horas ?? 0)), enOrdenesCerradas: Number(x?.cerradas ?? 0) };
  }

  /** Elimina varias etiquetas pendientes con un solo PIN y motivo (eliminación 2.0: quién pidió, quién autorizó). */
  async eliminarPendientes(ctx: AuthContext, ids: string[], pin: string, motivo: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_ETIQUETAS_PENDIENTES);
    await asegurarAccion(this.prisma, ctx, MODULO_ETIQUETAS_PENDIENTES, 'eliminar');
    const autorizoId = await verificarPinSupervisor(this.prisma, ctx.plantId, pin);
    let eliminadas = 0;
    const errores: { id: string; codigo: string | null; error: string }[] = [];
    for (const id of [...new Set(ids)]) {
      try {
        const e = await this.validarEliminable(ctx, id);
        if (e.canastilla?.cerradaAt) throw new BadRequestException('Está en una canastilla cerrada: ya no es pendiente.');
        await this.anular(ctx, e);
        await this.registrarEliminacion(ctx, e, autorizoId, motivo, 'pendiente (sin canastilla cerrada)');
        eliminadas++;
      } catch (err) {
        errores.push({ id, codigo: null, error: err instanceof Error ? (err as { message: string }).message : 'No se pudo eliminar.' });
      }
    }
    return { eliminadas, errores };
  }

  /**
   * Cierra una canastilla abierta con piezas desde el administrativo (permiso `cerrar` + PIN), con la
   * misma fórmula de la estación: unds = piezas, neto = suma, tara = la de sus piezas, bruto, diseño 2.
   */
  async cerrarCanastillaPendiente(ctx: AuthContext, canastillaId: string, pin: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_ETIQUETAS_PENDIENTES);
    await asegurarAccion(this.prisma, ctx, MODULO_ETIQUETAS_PENDIENTES, 'cerrar');
    const [des, acond] = await Promise.all([
      this.prisma.rotuladoCanastilla.findFirst({ where: { id: canastillaId, plantId: ctx.plantId }, select: { id: true, numero: true, cerradaAt: true, etiquetas: { where: { deletedAt: null }, select: { netoKg: true, taraKg: true }, orderBy: { createdAt: 'desc' } } } }),
      this.prisma.acondicionamientoCanastilla.findFirst({ where: { id: canastillaId, plantId: ctx.plantId }, select: { id: true, numero: true, cerradaAt: true, etiquetas: { where: { deletedAt: null }, select: { netoKg: true, taraKg: true }, orderBy: { createdAt: 'desc' } } } }),
    ]);
    const c = des ?? acond;
    if (!c) throw new NotFoundException('Canastilla no encontrada.');
    if (c.cerradaAt) throw new BadRequestException(`La canastilla ${c.numero} ya está cerrada.`);
    if (!c.etiquetas.length) throw new BadRequestException(`La canastilla ${c.numero} está vacía: no hay nada que cerrar (límpiala).`);
    await verificarPinSupervisor(this.prisma, ctx.plantId, pin);
    const neto = r2(c.etiquetas.reduce((s, p) => s + Number(p.netoKg), 0));
    const tara = Number(c.etiquetas[0].taraKg);
    const data = { unds: c.etiquetas.length, netoKg: neto, taraKg: tara, brutoKg: r2(neto + tara), cerradaAt: new Date(), cerradaById: ctx.userId, diseno: 2 };
    if (des) await this.prisma.rotuladoCanastilla.update({ where: { id: c.id }, data });
    else await this.prisma.acondicionamientoCanastilla.update({ where: { id: c.id }, data });
    return { ok: true, numero: c.numero, unds: data.unds, netoKg: neto, brutoKg: data.brutoKg };
  }

  /** Borra canastillas abiertas vacías (sin piezas vivas ni uso en inventario / OT / despacho): solo estorban en la estación. */
  async limpiarCanastillasVacias(ctx: AuthContext, ids: string[], pin: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_ETIQUETAS_PENDIENTES);
    await asegurarAccion(this.prisma, ctx, MODULO_ETIQUETAS_PENDIENTES, 'eliminar');
    await verificarPinSupervisor(this.prisma, ctx.plantId, pin);
    let borradas = 0;
    const errores: { id: string; error: string }[] = [];
    for (const id of [...new Set(ids)]) {
      try {
        const [des, acond] = await Promise.all([
          this.prisma.rotuladoCanastilla.findFirst({ where: { id, plantId: ctx.plantId }, select: { id: true, numero: true, cerradaAt: true, _count: { select: { etiquetas: true, inventarios: true } }, traslado: { select: { id: true } }, despacho: { select: { id: true } } } }),
          this.prisma.acondicionamientoCanastilla.findFirst({ where: { id, plantId: ctx.plantId }, select: { id: true, numero: true, cerradaAt: true, _count: { select: { etiquetas: true, inventarios: true } }, traslado: { select: { id: true } }, despacho: { select: { id: true } } } }),
        ]);
        const c = des ?? acond;
        if (!c) throw new NotFoundException('Canastilla no encontrada.');
        if (c.cerradaAt) throw new BadRequestException(`La canastilla ${c.numero} está cerrada.`);
        // Con etiquetas (aunque estén eliminadas) se conserva: es trazabilidad.
        if (c._count.etiquetas || c._count.inventarios || c.traslado || c.despacho) throw new BadRequestException(`La canastilla ${c.numero} tiene historia (etiquetas, inventario, OT o despacho): no se borra.`);
        if (des) await this.prisma.rotuladoCanastilla.delete({ where: { id } });
        else await this.prisma.acondicionamientoCanastilla.delete({ where: { id } });
        borradas++;
      } catch (err) {
        errores.push({ id, error: err instanceof Error ? (err as { message: string }).message : 'No se pudo borrar.' });
      }
    }
    return { borradas, errores };
  }

  private async validarEliminable(ctx: AuthContext, id: string) {
    const dcSel = { select: { canalDispatchOrder: { select: { dcNumber: true } } } } as const;
    const otSel = { select: { transferOrder: { select: { otNumber: true } } } } as const;
    const [des, acond] = await Promise.all([
      this.prisma.rotuladoEtiqueta.findFirst({
        where: { id, plantId: ctx.plantId },
        select: { id: true, codigo: true, deletedAt: true, traslado: otSel, despacho: dcSel, canastilla: { select: { id: true, codigo: true, cerradaAt: true, taraKg: true, traslado: otSel, despacho: dcSel } } },
      }),
      this.prisma.acondicionamientoEtiqueta.findFirst({
        where: { id, plantId: ctx.plantId },
        select: { id: true, codigo: true, deletedAt: true, traslado: otSel, despacho: dcSel, canastilla: { select: { id: true, codigo: true, cerradaAt: true, taraKg: true, traslado: otSel, despacho: dcSel } } },
      }),
    ]);
    const e = des ?? acond;
    if (!e) throw new NotFoundException('Etiqueta no encontrada.');
    if (e.deletedAt) throw new BadRequestException('La etiqueta ya fue eliminada.');
    const despacho = des ? (des.despacho ?? des.canastilla?.despacho) : (acond!.despacho ?? acond!.canastilla?.despacho);
    if (despacho) throw new BadRequestException(`La etiqueta está en el despacho DC${despacho.canalDispatchOrder.dcNumber}. Quítala del despacho antes de eliminarla.`);
    const traslado = e.traslado ?? e.canastilla?.traslado;
    if (traslado) throw new BadRequestException(`La etiqueta ya se trasladó a proceso (OT${traslado.transferOrder.otNumber}): no se puede eliminar.`);
    const codigos = [e.codigo, e.canastilla?.codigo].filter((c): c is string => !!c);
    const enPicking = codigos.length
      ? await this.prisma.pickingItem.findFirst({ where: { codigo: { in: codigos }, picking: { plantId: ctx.plantId, status: PickingStatus.en_curso } }, select: { picking: { select: { ocNumero: true, tiendaNombre: true } } } })
      : null;
    if (enPicking) {
      const p = enPicking.picking;
      throw new BadRequestException(`La etiqueta está alistada en una pre-orden en curso${p.ocNumero ? ` (OC ${p.ocNumero})` : p.tiendaNombre ? ` (${p.tiendaNombre})` : ''}. Quítala de la pre-orden antes de eliminarla.`);
    }

    return { id: e.id, codigo: e.codigo, acond: !!acond, canastilla: e.canastilla ? { id: e.canastilla.id, cerradaAt: e.canastilla.cerradaAt, taraKg: e.canastilla.taraKg } : null };
  }

  /** Marca la etiqueta como eliminada y, si estaba en canastilla cerrada, recalcula unds/neto/bruto de la canastilla. */
  private async anular(ctx: AuthContext, e: { id: string; acond: boolean; canastilla: { id: string; cerradaAt: Date | null; taraKg: Prisma.Decimal | null } | null }) {
    const anulacion = { deletedAt: new Date(), deletedById: ctx.userId };
    await this.prisma.$transaction(async (tx) => {
      const c = e.canastilla?.cerradaAt ? e.canastilla : null;
      if (e.acond) {
        await tx.acondicionamientoEtiqueta.update({ where: { id: e.id }, data: anulacion });
        if (!c) return;
        // La canastilla cerrada queda con los paquetes y el peso que le quedan.
        const resto = await tx.acondicionamientoEtiqueta.aggregate({ where: { canastillaId: c.id, deletedAt: null }, _count: { _all: true }, _sum: { netoKg: true } });
        const neto = Number(resto._sum.netoKg ?? 0);
        await tx.acondicionamientoCanastilla.update({ where: { id: c.id }, data: { unds: resto._count._all, netoKg: r2(neto), brutoKg: r2(neto + Number(c.taraKg ?? 0)) } });
        return;
      }
      await tx.rotuladoEtiqueta.update({ where: { id: e.id }, data: anulacion });
      if (!c) return;
      const resto = await tx.rotuladoEtiqueta.aggregate({ where: { canastillaId: c.id, deletedAt: null }, _count: { _all: true }, _sum: { netoKg: true } });
      const neto = Number(resto._sum.netoKg ?? 0);
      await tx.rotuladoCanastilla.update({ where: { id: c.id }, data: { unds: resto._count._all, netoKg: r2(neto), brutoKg: r2(neto + Number(c.taraKg ?? 0)) } });
    });
  }


  /**
   * 07.4 Etiquetas por vencer 2.0: todo el inventario (no eliminadas, no despachadas ni en OT) con
   * vida útil, tramo de vencimiento, bodega, canastilla (pendiente si está abierta), retoma y la
   * regla de vencimiento del cliente; además lo que no se veía (sin fecha, fecha ≠ regla), el control
   * FEFO (despachadas con poca vida y "salió lo nuevo habiendo viejo") y la proyección por día.
   */
  async porVencer(ctx: AuthContext, diasParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_ETIQUETAS_POR_VENCER);
    const dias = /^\d{1,3}$/.test(diasParam ?? '') ? Number(diasParam) : 15;
    const plantId = ctx.plantId;
    const hoy = plantToday();
    const hoyMs = Date.parse(hoy);
    const limite = new Date(hoyMs + dias * 86_400_000);
    // Inventario = en planta: no eliminada, ni ella ni su canastilla en despacho o en OT.
    const inventario = (alias: string, dci: string, tci: string) => Prisma.sql`
      ${Prisma.raw(alias)}.deleted_at is null
      and not exists (select 1 from dispatch_product_item d where d.${Prisma.raw(dci)}_id = ${Prisma.raw(alias)}.id or (${Prisma.raw(alias)}.canastilla_id is not null and d.${Prisma.raw(dci.replace('etiqueta', 'canastilla'))}_id = ${Prisma.raw(alias)}.canastilla_id))
      and not exists (select 1 from transfer_order_item x where x.${Prisma.raw(tci)}_id = ${Prisma.raw(alias)}.id or (${Prisma.raw(alias)}.canastilla_id is not null and x.${Prisma.raw(tci.replace('etiqueta', 'canastilla'))}_id = ${Prisma.raw(alias)}.canastilla_id))`;
    const sel = (tipo: 'desposte' | 'acondicionamiento') => {
      const et = tipo === 'desposte' ? 'rotulado_etiqueta' : 'acondicionamiento_etiqueta';
      const kt = tipo === 'desposte' ? 'rotulado_canastilla' : 'acondicionamiento_canastilla';
      const ot = tipo === 'desposte' ? 'production_order' : 'conditioning_order';
      const fk = tipo === 'desposte' ? 'production_order_id' : 'conditioning_order_id';
      const num = tipo === 'desposte' ? 'op_number' : 'oc_number';
      const pref = tipo === 'desposte' ? 'OP' : 'OC';
      const dci = tipo === 'desposte' ? 'etiqueta' : 'acond_etiqueta';
      return Prisma.sql`
        select e.id, ${tipo} tipo, e.codigo, e.pieza, e.neto_kg, e.empaque, e.conservacion, e.retoma, e.fecha_empaque, e.fecha_vencimiento, e.created_at,
               p.codigo producto_codigo, p.nombre producto_nombre, p.categoria,
               t.codigo tienda_codigo, t.nombre tienda_nombre,
               b.code bodega_code, b.nombre bodega_nombre,
               k.id canastilla_id, k.numero canastilla, k.cerrada_at canastilla_cerrada,
               ${Prisma.raw(`'${pref}' || o.${num}`)} lote, c.concepto cliente, c.id cliente_id,
               case when e.conservacion ilike 'cong%' then cp.congelado_dias else cp.refrigerado_dias end dias_regla
        from ${Prisma.raw(et)} e
        join product p on p.id = e.product_id
        join cliente_tienda t on t.id = e.tienda_id
        join ${Prisma.raw(ot)} o on o.id = e.${Prisma.raw(fk)}
        join cliente c on c.id = o.cliente_id
        left join bodega b on b.id = e.bodega_id
        left join ${Prisma.raw(kt)} k on k.id = e.canastilla_id
        left join cliente_producto cp on cp.product_id = e.product_id and cp.cliente_id = o.cliente_id
        where e.plant_id = ${plantId}::uuid and ${inventario('e', dci, dci)}
          and (e.fecha_vencimiento is null or e.fecha_vencimiento <= ${limite}::date
               or e.fecha_vencimiento <> e.fecha_empaque + (case when e.conservacion ilike 'cong%' then cp.congelado_dias else cp.refrigerado_dias end))`;
    };
    const [des, acond, salieron, minInventario] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>(sel('desposte')),
      this.prisma.$queryRaw<Record<string, unknown>[]>(sel('acondicionamiento')),
      // FEFO: despachadas en los últimos 30 días que salieron vencidas o con ≤ 2 días de vida.
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select e.id, e.codigo, e.neto_kg, e.fecha_vencimiento, d.created_at despachada_at, dc.dc_number, c.concepto cliente, p.codigo producto_codigo, p.nombre producto_nombre, e.product_id, 'desposte' tipo
        from rotulado_etiqueta e join dispatch_product_item d on d.etiqueta_id = e.id or (e.canastilla_id is not null and d.canastilla_id = e.canastilla_id)
        join canal_dispatch_order dc on dc.id = d.canal_dispatch_order_id join cliente c on c.id = dc.cliente_id join product p on p.id = e.product_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at is null and d.created_at > now() - interval '30 days' and e.fecha_vencimiento is not null and e.fecha_vencimiento <= d.created_at::date + 2
        union all
        select e.id, e.codigo, e.neto_kg, e.fecha_vencimiento, d.created_at, dc.dc_number, c.concepto, p.codigo, p.nombre, e.product_id, 'acondicionamiento'
        from acondicionamiento_etiqueta e join dispatch_product_item d on d.acond_etiqueta_id = e.id or (e.canastilla_id is not null and d.acond_canastilla_id = e.canastilla_id)
        join canal_dispatch_order dc on dc.id = d.canal_dispatch_order_id join cliente c on c.id = dc.cliente_id join product p on p.id = e.product_id
        where e.plant_id = ${plantId}::uuid and e.deleted_at is null and d.created_at > now() - interval '30 days' and e.fecha_vencimiento is not null and e.fecha_vencimiento <= d.created_at::date + 2
        order by despachada_at desc limit 300`,
      // FEFO roto: por producto, la fecha de vencimiento más antigua que sigue en inventario vs lo despachado los últimos 15 días con fecha posterior.
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        with inv as (
          select e.product_id, min(e.fecha_vencimiento) venc_min, count(*)::int piezas
          from rotulado_etiqueta e where e.plant_id = ${plantId}::uuid and ${inventario('e', 'etiqueta', 'etiqueta')} and e.fecha_vencimiento is not null and e.canastilla_id is not null
            and exists (select 1 from rotulado_canastilla k where k.id = e.canastilla_id and k.cerrada_at is not null)
          group by e.product_id),
        desp as (
          select e.product_id, count(*)::int piezas, min(e.fecha_vencimiento) venc_min_desp, max(d.created_at) ultima
          from rotulado_etiqueta e join dispatch_product_item d on d.etiqueta_id = e.id or (e.canastilla_id is not null and d.canastilla_id = e.canastilla_id)
          where e.plant_id = ${plantId}::uuid and e.deleted_at is null and d.created_at > now() - interval '15 days' and e.fecha_vencimiento is not null
          group by e.product_id)
        select p.codigo producto_codigo, p.nombre producto_nombre, inv.venc_min, inv.piezas piezas_inventario, desp.piezas piezas_despachadas, desp.venc_min_desp, desp.ultima
        from inv join desp on desp.product_id = inv.product_id join product p on p.id = inv.product_id
        where inv.venc_min < desp.venc_min_desp order by inv.venc_min`,
    ]);
    const diasHasta = (d: Date | null) => (d ? Math.round((Date.parse(dia(d)) - hoyMs) / 86_400_000) : null);
    const tramoDe = (dv: number | null): 'sin_fecha' | 'vencida' | 'hoy' | 'd1_3' | 'd4_7' | 'd8_15' | 'mas' => (dv == null ? 'sin_fecha' : dv < 0 ? 'vencida' : dv === 0 ? 'hoy' : dv <= 3 ? 'd1_3' : dv <= 7 ? 'd4_7' : dv <= 15 ? 'd8_15' : 'mas');
    const filas = [...des, ...acond].map((r) => {
      const fv = (r.fecha_vencimiento as Date | null) ?? null;
      const fe = r.fecha_empaque as Date;
      const dv = diasHasta(fv);
      const edad = Math.round((hoyMs - Date.parse(dia(fe))) / 86_400_000);
      const vidaTotal = fv ? Math.max(1, Math.round((Date.parse(dia(fv)) - Date.parse(dia(fe))) / 86_400_000)) : null;
      const diasRegla = r.dias_regla == null ? null : Number(r.dias_regla);
      const esperado = diasRegla != null ? dia(new Date(Date.parse(dia(fe)) + diasRegla * 86_400_000)) : null;
      const pendiente = r.canastilla_id == null || !r.canastilla_cerrada;
      return {
        id: String(r.id),
        tipo: String(r.tipo) as 'desposte' | 'acondicionamiento',
        codigo: r.codigo ? String(r.codigo) : null,
        lote: String(r.lote),
        cliente: String(r.cliente),
        productoCodigo: String(r.producto_codigo),
        productoNombre: String(r.producto_nombre),
        categoria: r.categoria ? String(r.categoria) : null,
        tienda: `${String(r.tienda_codigo)} - ${String(r.tienda_nombre)}`,
        bodega: r.bodega_code ? `${String(r.bodega_code)} - ${String(r.bodega_nombre)}` : null,
        canastillaId: r.canastilla_id ? String(r.canastilla_id) : null,
        canastilla: r.canastilla == null ? null : Number(r.canastilla),
        pendiente,
        retoma: !!r.retoma,
        pieza: Number(r.pieza),
        empaque: String(r.empaque),
        conservacion: String(r.conservacion),
        netoKg: Number(r.neto_kg),
        fechaEmpaque: dia(fe),
        fechaVencimiento: fv ? dia(fv) : null,
        dias: dv,
        tramo: tramoDe(dv),
        edadDias: edad,
        vidaPct: vidaTotal ? Math.min(100, Math.max(0, Math.round((edad / vidaTotal) * 100))) : null,
        vencimientoEsperado: esperado,
        reglaDistinta: !!(esperado && fv && esperado !== dia(fv)),
        sinRegla: diasRegla == null,
        estado: dv == null ? ('sin_fecha' as const) : dv < 0 ? ('vencida' as const) : ('por_vencer' as const),
      };
    });
    // Lo que entra en la lista principal: vencidas o que vencen dentro de `dias`. Lo demás va a sus pestañas.
    const enRango = filas.filter((f) => f.dias != null && f.dias <= dias).sort((a, b) => (a.fechaVencimiento ?? '').localeCompare(b.fechaVencimiento ?? '') || a.productoNombre.localeCompare(b.productoNombre) || (a.canastilla ?? 0) - (b.canastilla ?? 0));
    const sinFecha = filas.filter((f) => f.dias == null);
    const reglaDistinta = filas.filter((f) => f.reglaDistinta);
    const visibles = cliente ? enRango.filter((f) => f.cliente === cliente) : enRango;
    const suma = (xs: { netoKg: number }[]) => r2(xs.reduce((s, f) => s + f.netoKg, 0));
    const tramo = (t: (typeof filas)[number]['tramo']) => ({ etiquetas: visibles.filter((f) => f.tramo === t).length, kg: suma(visibles.filter((f) => f.tramo === t)), canastillas: new Set(visibles.filter((f) => f.tramo === t).map((f) => f.canastillaId)).size });
    // Proyección: kg que vencen por día dentro del rango (por cliente si se filtró).
    const porDia = new Map<string, { fecha: string; etiquetas: number; kg: number; productos: Map<string, { producto: string; etiquetas: number; kg: number }> }>();
    for (const f of visibles) {
      if (!f.fechaVencimiento) continue;
      const d = porDia.get(f.fechaVencimiento) ?? { fecha: f.fechaVencimiento, etiquetas: 0, kg: 0, productos: new Map() };
      d.etiquetas++;
      d.kg += f.netoKg;
      const p = d.productos.get(f.productoCodigo) ?? { producto: `${f.productoCodigo} - ${f.productoNombre}`, etiquetas: 0, kg: 0 };
      p.etiquetas++;
      p.kg += f.netoKg;
      d.productos.set(f.productoCodigo, p);
      porDia.set(f.fechaVencimiento, d);
    }
    const proyeccion = [...porDia.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((d) => ({ fecha: d.fecha, dias: Math.round((Date.parse(d.fecha) - hoyMs) / 86_400_000), etiquetas: d.etiquetas, kg: r2(d.kg), productos: [...d.productos.values()].sort((a, b) => b.kg - a.kg).slice(0, 6).map((p) => ({ ...p, kg: r2(p.kg) })) }));
    // Resumen por cliente (para avisarles): vencidas y ≤ 3 días.
    const porCliente = new Map<string, { cliente: string; etiquetas: number; kg: number; vencidas: number; kgVencidos: number; tresDias: number; kgTresDias: number; bodegas: Set<string> }>();
    for (const f of enRango) {
      const c = porCliente.get(f.cliente) ?? { cliente: f.cliente, etiquetas: 0, kg: 0, vencidas: 0, kgVencidos: 0, tresDias: 0, kgTresDias: 0, bodegas: new Set<string>() };
      c.etiquetas++;
      c.kg += f.netoKg;
      if (f.dias != null && f.dias < 0) {
        c.vencidas++;
        c.kgVencidos += f.netoKg;
      } else if (f.dias != null && f.dias <= 3) {
        c.tresDias++;
        c.kgTresDias += f.netoKg;
      }
      if (f.bodega) c.bodegas.add(f.bodega);
      porCliente.set(f.cliente, c);
    }
    return {
      hoy,
      dias,
      cliente: cliente ?? null,
      clientes: [...new Set(filas.map((f) => f.cliente))].sort(),
      bodegas: [...new Set(filas.map((f) => f.bodega ?? 'SIN BODEGA'))].sort(),
      filas: visibles,
      tramos: { vencida: tramo('vencida'), hoy: tramo('hoy'), d1_3: tramo('d1_3'), d4_7: tramo('d4_7'), d8_15: tramo('d8_15'), mas: tramo('mas') },
      sinFecha: cliente ? sinFecha.filter((f) => f.cliente === cliente) : sinFecha,
      reglaDistinta: cliente ? reglaDistinta.filter((f) => f.cliente === cliente) : reglaDistinta,
      fefo: {
        salieronJustas: salieron.map((s) => ({ id: String(s.id), tipo: String(s.tipo), codigo: s.codigo ? String(s.codigo) : null, productoCodigo: String(s.producto_codigo), productoNombre: String(s.producto_nombre), netoKg: Number(s.neto_kg), dc: Number(s.dc_number), cliente: String(s.cliente), despachadaAt: (s.despachada_at as Date).toISOString(), fechaVencimiento: dia(s.fecha_vencimiento as Date), diasAlSalir: Math.round((Date.parse(dia(s.fecha_vencimiento as Date)) - Date.parse(dia(s.despachada_at as Date))) / 86_400_000) })),
        roto: minInventario.map((m) => ({ productoCodigo: String(m.producto_codigo), productoNombre: String(m.producto_nombre), vencMinInventario: dia(m.venc_min as Date), piezasInventario: Number(m.piezas_inventario), piezasDespachadas: Number(m.piezas_despachadas), vencMinDespachado: dia(m.venc_min_desp as Date), ultimaSalida: (m.ultima as Date).toISOString() })),
      },
      proyeccion,
      porCliente: [...porCliente.values()].map((c) => ({ ...c, kg: r2(c.kg), kgVencidos: r2(c.kgVencidos), kgTresDias: r2(c.kgTresDias), bodegas: [...c.bodegas].sort() })).sort((a, b) => b.vencidas - a.vencidas || b.tresDias - a.tresDias || b.kg - a.kg),
      totales: {
        etiquetas: visibles.length,
        vencidas: visibles.filter((f) => f.estado === 'vencida').length,
        porVencer: visibles.filter((f) => f.estado === 'por_vencer').length,
        kg: suma(visibles),
        kgVencidos: suma(visibles.filter((f) => f.estado === 'vencida')),
        canastillas: new Set(visibles.map((f) => f.canastillaId).filter(Boolean)).size,
        sinFecha: sinFecha.length,
        reglaDistinta: reglaDistinta.length,
        pendientes: visibles.filter((f) => f.pendiente).length,
        retoma: visibles.filter((f) => f.retoma).length,
      },
    };
  }

  /** Resumen para el inicio: vencidas y ≤ 3 días en inventario (sin exigir el módulo del informe). */
  async resumenVencimientos(plantId: string) {
    const filas = await this.prisma.$queryRaw<{ tipo: string; dv: number; n: number; kg: number }[]>`
      select 'desposte' tipo, (e.fecha_vencimiento - current_date)::int dv, count(*)::int n, coalesce(sum(e.neto_kg),0)::float kg
      from rotulado_etiqueta e join rotulado_canastilla k on k.id = e.canastilla_id
      where e.plant_id = ${plantId}::uuid and e.deleted_at is null and k.cerrada_at is not null and e.fecha_vencimiento <= current_date + 3
        and not exists (select 1 from dispatch_product_item d where d.etiqueta_id = e.id or d.canastilla_id = e.canastilla_id)
        and not exists (select 1 from transfer_order_item x where x.etiqueta_id = e.id or x.canastilla_id = e.canastilla_id)
      group by 1, 2
      union all
      select 'acondicionamiento', (e.fecha_vencimiento - current_date)::int, count(*)::int, coalesce(sum(e.neto_kg),0)::float
      from acondicionamiento_etiqueta e join acondicionamiento_canastilla k on k.id = e.canastilla_id
      where e.plant_id = ${plantId}::uuid and e.deleted_at is null and k.cerrada_at is not null and e.fecha_vencimiento <= current_date + 3
        and not exists (select 1 from dispatch_product_item d where d.acond_etiqueta_id = e.id or d.acond_canastilla_id = e.canastilla_id)
        and not exists (select 1 from transfer_order_item x where x.acond_etiqueta_id = e.id or x.acond_canastilla_id = e.canastilla_id)
      group by 1, 2`;
    const venc = filas.filter((f) => f.dv < 0);
    const tres = filas.filter((f) => f.dv >= 0);
    const sum = (xs: typeof filas, k: 'n' | 'kg') => r2(xs.reduce((s, f) => s + Number(f[k]), 0));
    return { vencidas: sum(venc, 'n'), kgVencidos: sum(venc, 'kg'), tresDias: sum(tres, 'n'), kgTresDias: sum(tres, 'kg') };
  }
}
