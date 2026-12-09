import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DispatchOrderStatus, PickingStatus, type Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { asegurarAccion } from '../../common/auth/acciones';
import { verificarPinSupervisor } from '../../common/auth/supervisor-pin';
import { plantDateOnly } from '../../common/plant-date';
import { precintoDe } from '../informes/trazabilidad.service';

/* 07 Embalaje: 07.2 Consultar etiqueta (hoja de vida completa y eliminación del inventario, que
 * conserva la etiqueta marcada como eliminada) y 07.4 Etiquetas por vencer. */

export const MODULO_CONSULTAR_ETIQUETA = '/embalaje/consultar-etiqueta';
export const MODULO_ETIQUETAS_POR_VENCER = '/embalaje/etiquetas-por-vencer';
/** Días por defecto para considerar una etiqueta "por vencer". */
const DIAS_POR_VENCER = 3;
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
    const codigo = (codigoRaw ?? '').replace(/\s/g, '');
    if (!/^\d{4,12}$/.test(codigo)) throw new BadRequestException('Escanea o digita el código de barras de la etiqueta.');
    const piezaSelect = {
      id: true,
      codigo: true,
      pieza: true,
      netoKg: true,
      deletedAt: true,
      product: { select: { codigo: true, nombre: true } },
      deletedBy: { select: { fullName: true } },
    } as const;
    type Pieza = {
      id: string;
      codigo: string | null;
      pieza: number;
      netoKg: Prisma.Decimal;
      deletedAt: Date | null;
      product: { codigo: string; nombre: string };
      deletedBy: { fullName: string } | null;
    };
    const fila = (e: Pieza) => ({
      id: e.id,
      codigo: e.codigo,
      pieza: e.pieza,
      netoKg: Number(e.netoKg),
      productoCodigo: e.product.codigo,
      productoNombre: e.product.nombre,
      eliminada: !!e.deletedAt,
      eliminadaPor: e.deletedBy?.fullName ?? null,
    });
    const [des, acond, canastilla, canastillaAcond] = await Promise.all([
      this.prisma.rotuladoEtiqueta.findFirst({ where: { codigo, plantId: ctx.plantId }, select: piezaSelect }),
      this.prisma.acondicionamientoEtiqueta.findFirst({ where: { codigo, plantId: ctx.plantId }, select: piezaSelect }),
      this.prisma.rotuladoCanastilla.findFirst({
        where: { codigo, plantId: ctx.plantId },
        select: { numero: true, productId: true, productionOrder: { select: { opNumber: true } }, etiquetas: { select: piezaSelect, orderBy: { pieza: 'asc' } } },
      }),
      this.prisma.acondicionamientoCanastilla.findFirst({
        where: { codigo, plantId: ctx.plantId },
        select: { numero: true, productId: true, conditioningOrder: { select: { ocNumber: true } }, etiquetas: { select: piezaSelect, orderBy: { pieza: 'asc' } } },
      }),
    ]);
    if (des) return { tipo: 'pieza' as const, codigo, canastilla: null, piezas: [fila(des)] };
    if (acond) return { tipo: 'acondicionamiento' as const, codigo, canastilla: null, piezas: [fila(acond)] };
    const c = canastillaAcond ?? canastilla;
    if (!c) throw new NotFoundException(`No existe ninguna etiqueta ni canastilla con el código ${codigo}.`);
    const producto = await this.prisma.product.findUnique({ where: { id: c.productId }, select: { codigo: true, nombre: true } });
    return {
      tipo: 'canastilla' as const,
      codigo,
      canastilla: {
        numero: c.numero,
        orden: canastillaAcond ? `OC${canastillaAcond.conditioningOrder.ocNumber}` : `OP${canastilla!.productionOrder.opNumber}`,
        productoCodigo: producto?.codigo ?? '',
        productoNombre: producto?.nombre ?? '',
      },
      piezas: c.etiquetas.map(fila),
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
            select: { numero: true, codigo: true, netoKg: true, cerradaAt: true, cerradaById: true, traslado: { include: { transferOrder: { select: { otNumber: true } } } }, despacho: dcInclude },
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
          canastilla: { select: { numero: true, codigo: true, netoKg: true, cerradaAt: true, cerradaById: true, despacho: dcInclude } },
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
    const traslado = des ? (des.traslado ?? des.canastilla?.traslado ?? null) : null;
    const otNumber = traslado?.transferOrder.otNumber ?? null;
    const transformada = otNumber
      ? await this.prisma.conditioningOrder.findFirst({
          where: { plantId: ctx.plantId, deletedAt: null, transferOrder: { otNumber, plantId: ctx.plantId } },
          orderBy: { ocNumber: 'asc' },
          select: { ocNumber: true, status: true, createdAt: true, createdById: true },
        })
      : null;

    const [reimpresiones, movimientosBodega] = await Promise.all([
      des
        ? this.prisma.rotuladoReimpresion.findMany({ where: { plantId: ctx.plantId, productionOrderId: des.productionOrderId, etiquetaId: des.id }, select: { id: true, createdAt: true, userId: true, estacion: true } })
        : [],
      this.prisma.bodegaTransferItem.findMany({
        where: { ...(des ? { etiquetaId: des.id } : { acondEtiquetaId: e.id }), bodegaTransfer: { plantId: ctx.plantId } },
        select: { id: true, createdAt: true, bodegaTransfer: { select: { tbbNumber: true, createdById: true, origenBodega: { select: { nombre: true } }, destinoBodega: { select: { nombre: true } } } } },
      }),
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
    if (e.deletedAt) historial.push({ id: 'anulacion', accion: 'Eliminación de etiqueta', at: e.deletedAt, usuarioId: e.deletedById });
    for (const r of reimpresiones) historial.push({ id: r.id, accion: r.estacion ? `Reimpresión · ${r.estacion}` : 'Reimpresión de etiqueta', at: r.createdAt, usuarioId: r.userId });
    for (const m of movimientosBodega) {
      const { tbbNumber, origenBodega, destinoBodega, createdById } = m.bodegaTransfer;
      historial.push({ id: m.id, accion: `Traslado entre bodegas · TBB${tbbNumber} · ${origenBodega.nombre} → ${destinoBodega.nombre}`, at: m.createdAt, usuarioId: createdById });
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
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: [...ids] } }, select: { id: true, fullName: true } });
    const nombre = new Map(usuarios.map((u) => [u.id, u.fullName]));
    const quien = (uid: string) => nombre.get(uid) ?? '—';
    const ordenPieza = { canal: 0, cizq: 1, cder: 2 } as const;

    // Estado actual, en el mismo orden de prioridad que la estación.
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
              : { clave: 'disponible' as const, texto: 'Disponible en inventario' };

    return {
      tipo: des ? ('desposte' as const) : ('acondicionamiento' as const),
      estado,
      historial: historial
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
        canastilla: canastilla ? { numero: canastilla.numero, codigo: canastilla.codigo, netoKg: num(canastilla.netoKg) } : null,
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

  /**
   * Elimina una etiqueta del inventario con el PIN de un supervisor. No se borra: queda marcada
   * con quién y cuándo la eliminó y su hoja de vida se sigue consultando. Mismas reglas que la
   * estación: no si está en un despacho, trasladada a proceso o alistada en una pre-orden.
   */
  async eliminar(ctx: AuthContext, id: string, pin: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA);
    await asegurarAccion(this.prisma, ctx, MODULO_CONSULTAR_ETIQUETA, 'eliminar');
    const dcSel = { select: { canalDispatchOrder: { select: { dcNumber: true } } } } as const;
    const otSel = { select: { transferOrder: { select: { otNumber: true } } } } as const;
    const [des, acond] = await Promise.all([
      this.prisma.rotuladoEtiqueta.findFirst({
        where: { id, plantId: ctx.plantId },
        select: { id: true, codigo: true, deletedAt: true, traslado: otSel, despacho: dcSel, canastilla: { select: { id: true, codigo: true, cerradaAt: true, taraKg: true, traslado: otSel, despacho: dcSel } } },
      }),
      this.prisma.acondicionamientoEtiqueta.findFirst({
        where: { id, plantId: ctx.plantId },
        select: { id: true, codigo: true, deletedAt: true, despacho: dcSel, canastilla: { select: { id: true, codigo: true, cerradaAt: true, taraKg: true, despacho: dcSel } } },
      }),
    ]);
    const e = des ?? acond;
    if (!e) throw new NotFoundException('Etiqueta no encontrada.');
    if (e.deletedAt) throw new BadRequestException('La etiqueta ya fue eliminada.');
    const despacho = des ? (des.despacho ?? des.canastilla?.despacho) : (acond!.despacho ?? acond!.canastilla?.despacho);
    if (despacho) throw new BadRequestException(`La etiqueta está en el despacho DC${despacho.canalDispatchOrder.dcNumber}. Quítala del despacho antes de eliminarla.`);
    const traslado = des ? (des.traslado ?? des.canastilla?.traslado) : null;
    if (traslado) throw new BadRequestException(`La etiqueta ya se trasladó a proceso (OT${traslado.transferOrder.otNumber}): no se puede eliminar.`);
    const codigos = [e.codigo, e.canastilla?.codigo].filter((c): c is string => !!c);
    const enPicking = codigos.length
      ? await this.prisma.pickingItem.findFirst({ where: { codigo: { in: codigos }, picking: { plantId: ctx.plantId, status: PickingStatus.en_curso } }, select: { picking: { select: { ocNumero: true, tiendaNombre: true } } } })
      : null;
    if (enPicking) {
      const p = enPicking.picking;
      throw new BadRequestException(`La etiqueta está alistada en una pre-orden en curso${p.ocNumero ? ` (OC ${p.ocNumero})` : p.tiendaNombre ? ` (${p.tiendaNombre})` : ''}. Quítala de la pre-orden antes de eliminarla.`);
    }

    await verificarPinSupervisor(this.prisma, ctx.plantId, pin);
    const anulacion = { deletedAt: new Date(), deletedById: ctx.userId };
    await this.prisma.$transaction(async (tx) => {
      if (acond) {
        await tx.acondicionamientoEtiqueta.update({ where: { id: acond.id }, data: anulacion });
        const c = acond.canastilla?.cerradaAt ? acond.canastilla : null;
        if (!c) return;
        // La canastilla cerrada queda con los paquetes y el peso que le quedan.
        const resto = await tx.acondicionamientoEtiqueta.aggregate({ where: { canastillaId: c.id, deletedAt: null }, _count: { _all: true }, _sum: { netoKg: true } });
        const neto = Number(resto._sum.netoKg ?? 0);
        await tx.acondicionamientoCanastilla.update({ where: { id: c.id }, data: { unds: resto._count._all, netoKg: r2(neto), brutoKg: r2(neto + Number(c.taraKg ?? 0)) } });
        return;
      }
      await tx.rotuladoEtiqueta.update({ where: { id: des!.id }, data: anulacion });
      const c = des!.canastilla?.cerradaAt ? des!.canastilla : null;
      if (!c) return;
      const resto = await tx.rotuladoEtiqueta.aggregate({ where: { canastillaId: c.id, deletedAt: null }, _count: { _all: true }, _sum: { netoKg: true } });
      const neto = Number(resto._sum.netoKg ?? 0);
      await tx.rotuladoCanastilla.update({ where: { id: c.id }, data: { unds: resto._count._all, netoKg: r2(neto), brutoKg: r2(neto + Number(c.taraKg ?? 0)) } });
    });
    return { ok: true };
  }

  /**
   * 07.4 Etiquetas por vencer: etiquetas en inventario (no eliminadas, no despachadas ni
   * trasladadas a proceso) vencidas o que vencen dentro de `dias` días, por cliente opcional.
   */
  async porVencer(ctx: AuthContext, diasParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_ETIQUETAS_POR_VENCER);
    const dias = /^\d{1,3}$/.test(diasParam ?? '') ? Number(diasParam) : DIAS_POR_VENCER;
    const hoy = plantDateOnly();
    const limite = new Date(hoy.getTime() + dias * 86_400_000);
    const select = {
      id: true, codigo: true, pieza: true, netoKg: true, empaque: true, fechaEmpaque: true, fechaVencimiento: true, createdAt: true,
      product: { select: { codigo: true, nombre: true } },
      tienda: { select: { codigo: true, nombre: true, cliente: { select: { concepto: true } } } },
      bodega: { select: { code: true, nombre: true } },
    } as const;
    const enInventario = { deletedAt: null, despacho: null, fechaVencimiento: { not: null, lte: limite } } as const;
    const [des, acond] = await Promise.all([
      this.prisma.rotuladoEtiqueta.findMany({
        where: { plantId: ctx.plantId, ...enInventario, traslado: null, OR: [{ canastillaId: null }, { canastilla: { despacho: null, traslado: null } }] },
        select: { ...select, productionOrder: { select: { opNumber: true, cliente: { select: { concepto: true } } } }, canastilla: { select: { numero: true } } },
        orderBy: { fechaVencimiento: 'asc' },
      }),
      this.prisma.acondicionamientoEtiqueta.findMany({
        where: { plantId: ctx.plantId, ...enInventario, OR: [{ canastillaId: null }, { canastilla: { despacho: null } }] },
        select: { ...select, conditioningOrder: { select: { ocNumber: true, cliente: { select: { concepto: true } } } }, canastilla: { select: { numero: true } } },
        orderBy: { fechaVencimiento: 'asc' },
      }),
    ]);
    const diasHasta = (d: Date) => Math.round((d.getTime() - hoy.getTime()) / 86_400_000);
    const filas = [
      ...des.map((e) => ({ e, tipo: 'desposte' as const, lote: `OP${e.productionOrder.opNumber}`, cliente: e.productionOrder.cliente.concepto })),
      ...acond.map((e) => ({ e, tipo: 'acondicionamiento' as const, lote: `OC${e.conditioningOrder.ocNumber}`, cliente: e.conditioningOrder.cliente.concepto })),
    ]
      .map(({ e, tipo, lote, cliente: c }) => {
        const restan = diasHasta(e.fechaVencimiento!);
        return {
          id: e.id,
          tipo,
          codigo: e.codigo,
          lote,
          cliente: c,
          productoCodigo: e.product.codigo,
          productoNombre: e.product.nombre,
          tienda: `${e.tienda.codigo} - ${e.tienda.nombre}`,
          bodega: e.bodega ? `${e.bodega.code} - ${e.bodega.nombre}` : null,
          canastilla: e.canastilla?.numero ?? null,
          pieza: e.pieza,
          empaque: e.empaque,
          netoKg: Number(e.netoKg),
          fechaEmpaque: dia(e.fechaEmpaque),
          fechaVencimiento: dia(e.fechaVencimiento!),
          dias: restan,
          estado: restan < 0 ? ('vencida' as const) : ('por_vencer' as const),
        };
      })
      .sort((a, b) => a.fechaVencimiento.localeCompare(b.fechaVencimiento) || a.productoNombre.localeCompare(b.productoNombre));
    const clientes = [...new Set(filas.map((f) => f.cliente))].sort();
    const visibles = cliente ? filas.filter((f) => f.cliente === cliente) : filas;
    return {
      hoy: dia(hoy),
      dias,
      cliente: cliente ?? null,
      clientes,
      filas: visibles,
      totales: {
        etiquetas: visibles.length,
        vencidas: visibles.filter((f) => f.estado === 'vencida').length,
        porVencer: visibles.filter((f) => f.estado === 'por_vencer').length,
        kg: r2(visibles.reduce((s, f) => s + f.netoKg, 0)),
        kgVencidos: r2(visibles.filter((f) => f.estado === 'vencida').reduce((s, f) => s + f.netoKg, 0)),
      },
    };
  }
}
