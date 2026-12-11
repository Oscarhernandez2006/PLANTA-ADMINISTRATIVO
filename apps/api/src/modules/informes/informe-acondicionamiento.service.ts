import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';

export const MODULO_INFORME_ACONDICIONAMIENTO = '/orden-produccion/informe-acondicionamiento';

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
const d = (x: Date) => x.toISOString().slice(0, 10);

/**
 * 01.6 Informe acondicionamiento: lo mismo que el Informe desposte pero para las órdenes de
 * acondicionamiento (OC) con su orden de traslado de M.P. (postas) a sala (OT). Devuelve las
 * mismas formas que el desposte (con `tipo: 'acondicionamiento'`, `op` = OC y `od` = OT) para
 * que la web reutilice las mismas vistas e informes.
 */
@Injectable()
export class InformeAcondicionamientoService {
  constructor(private readonly prisma: PrismaService) {}

  async lista(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_ACONDICIONAMIENTO);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const plantId = ctx.plantId;
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;
    const [filas, clientes] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select oc.id, oc.oc_number, oc.process_date, oc.status::text status, oc.proceso::text proceso, ot.ot_number, c.concepto cliente,
               (select coalesce(sum(i.unds), 0) from transfer_order_item i where i.transfer_order_id = ot.id)::int piezas,
               (select coalesce(sum(i.neto_kg), 0) from transfer_order_item i where i.transfer_order_id = ot.id)::float kg_entrada,
               (select count(*) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::int etiquetas,
               (select coalesce(sum(e.neto_kg), 0) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::float kg_etiquetado,
               (select count(distinct e.product_id) from acondicionamiento_etiqueta e where e.conditioning_order_id = oc.id and e.deleted_at is null)::int productos
        from conditioning_order oc
        join transfer_order ot on ot.id = oc.transfer_order_id
        join cliente c on c.id = oc.cliente_id
        where oc.plant_id = ${plantId}::uuid and oc.deleted_at is null
          and oc.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
        order by oc.process_date desc, oc.oc_number desc`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct c.concepto cliente from conditioning_order oc join cliente c on c.id = oc.cliente_id where oc.plant_id = ${plantId}::uuid and oc.deleted_at is null order by 1`,
    ]);
    return {
      tipo: 'acondicionamiento' as const,
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: clientes.map((c) => c.cliente),
      filas: filas.map((f) => {
        const kgEntrada = num(f.kg_entrada);
        const kgEtiquetado = num(f.kg_etiquetado);
        return {
          id: String(f.id),
          op: num(f.oc_number),
          od: num(f.ot_number),
          cliente: String(f.cliente),
          proceso: String(f.proceso),
          fecha: (f.process_date as Date).toISOString().slice(0, 10),
          cerrada: String(f.status) !== 'activo',
          estado: String(f.status),
          // En acondicionamiento la M.P. son postas: `canales` = piezas que entraron por la OT.
          canales: num(f.piezas),
          kgEntrada,
          etiquetas: num(f.etiquetas),
          productos: num(f.productos),
          kgEtiquetado,
          rendimiento: kgEntrada > 0 && kgEtiquetado > 0 ? (kgEtiquetado / kgEntrada) * 100 : null,
        };
      }),
    };
  }

  /** Informe de producción de una OC: M.P. (postas) que entró por la OT y lo etiquetado por producto. */
  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_ACONDICIONAMIENTO);
    const oc = await this.prisma.conditioningOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, ocNumber: true, registrationDate: true, processDate: true, status: true, proceso: true,
        cliente: { select: { concepto: true, nit: true } },
        transferOrder: { select: { id: true, otNumber: true, processDate: true } },
      },
    });
    if (!oc) throw new NotFoundException('La orden de acondicionamiento no existe.');
    const otId = oc.transferOrder.id;
    const [entrada, salida, fechas, canastillas] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) nombre, coalesce(sum(i.unds), 0)::int piezas, coalesce(sum(i.neto_kg), 0)::float kg
        from transfer_order_item i
        join transfer_order ot on ot.id = i.transfer_order_id
        join product p on p.id = i.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = ot.cliente_id
        where i.transfer_order_id = ${otId}::uuid group by 1, 2 order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) nombre, p.categoria, e.empaque,
               count(*)::int unds,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas,
               coalesce(sum(e.neto_kg), 0)::float kg
        from acondicionamiento_etiqueta e
        join conditioning_order oc on oc.id = e.conditioning_order_id
        join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = oc.cliente_id
        left join acondicionamiento_canastilla c on c.id = e.canastilla_id
        where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is null
        group by 1, 2, 3, 4 order by 1`,
      // Fecha de sacrificio de la M.P.: la de las etiquetas de desposte que entraron por la OT;
      // si no hay, la que se imprimió en las etiquetas de acondicionamiento.
      this.prisma.$queryRaw<{ fecha: Date }[]>`
        select distinct re.fecha_sacrificio fecha
        from transfer_order_item i
        left join rotulado_etiqueta re on re.id = i.etiqueta_id
        where i.transfer_order_id = ${otId}::uuid and re.fecha_sacrificio is not null
        union select distinct re.fecha_sacrificio
        from transfer_order_item i
        join rotulado_etiqueta re on re.canastilla_id = i.canastilla_id
        where i.transfer_order_id = ${otId}::uuid and i.canastilla_id is not null
        union select distinct e.fecha_sacrificio from acondicionamiento_etiqueta e where e.conditioning_order_id = ${oc.id}::uuid and e.deleted_at is null
        order by 1`,
      this.prisma.acondicionamientoCanastilla.count({ where: { conditioningOrderId: oc.id, cerradaAt: { not: null } } }),
    ]);
    const traslado = entrada.map((e) => ({ codigo: String(e.codigo), producto: String(e.nombre), piezas: num(e.piezas), kg: num(e.kg) }));
    const kgEntrada = traslado.reduce((s, t) => s + t.kg, 0);
    const produccion = salida.map((s) => {
      const kg = num(s.kg);
      return { codigo: String(s.codigo), producto: String(s.nombre), categoria: s.categoria ? String(s.categoria) : null, empaque: String(s.empaque), canastillas: num(s.canastillas), unds: num(s.unds), kg, rnd: kgEntrada > 0 ? (kg / kgEntrada) * 100 : null };
    });
    const kgSalida = produccion.reduce((s, p) => s + p.kg, 0);
    return {
      tipo: 'acondicionamiento' as const,
      id: oc.id,
      op: oc.ocNumber,
      od: oc.transferOrder.otNumber,
      /** Id de la OT, para abrir su detalle (empaque por empaque) desde el informe. */
      odId: otId,
      cliente: oc.cliente.concepto,
      clienteNit: oc.cliente.nit,
      productoTerminado: oc.proceso === 'inyectado' ? 'POSTAS DE RES INYECTADAS' : 'POSTAS DE RES PORCIONADAS',
      proceso: oc.proceso,
      fechasSacrificio: fechas.map((f) => d(f.fecha)),
      fechaIngreso: d(oc.processDate),
      fechaRegistro: d(oc.registrationDate),
      cerrada: oc.status !== 'activo',
      cerradaAt: null,
      traslado,
      totalesTraslado: { piezas: traslado.reduce((s, t) => s + t.piezas, 0), kg: kgEntrada },
      produccion,
      totales: {
        canastillas,
        unds: produccion.reduce((s, p) => s + p.unds, 0),
        kg: kgSalida,
        mermaKg: kgSalida - kgEntrada,
        mermaPct: kgEntrada > 0 ? ((kgSalida - kgEntrada) / kgEntrada) * 100 : null,
      },
    };
  }

  /** Detalle de embalaje de una OC: una fila por etiqueta de acondicionamiento (sin preparación de tiendas). */
  async embalaje(ctx: AuthContext, id: string) {
    const detalle = await this.detalle(ctx, id);
    const filas = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      select e.id, e.codigo, e.pieza,
             coalesce(nullif(cp.plu, ''), p.codigo) producto_codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) producto, e.empaque,
             e.neto_kg::float neto_kg, e.bruto_kg::float bruto_kg, e.tara_kg::float tara_kg,
             e.created_at, e.estacion,
             u.document_id operario_documento, u.full_name operario,
             t.codigo tienda_codigo, t.nombre tienda,
             c.numero canastilla, c.codigo canastilla_codigo, c.cerrada_at canastilla_cerrada
      from acondicionamiento_etiqueta e
      join conditioning_order oc on oc.id = e.conditioning_order_id
      join product p on p.id = e.product_id
      left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = oc.cliente_id
      join app_user u on u.id = e.created_by
      join cliente_tienda t on t.id = e.tienda_id
      left join acondicionamiento_canastilla c on c.id = e.canastilla_id
      where e.conditioning_order_id = ${detalle.id}::uuid and e.deleted_at is null
      order by e.created_at, e.codigo`;
    const etiquetas = filas.map((f) => ({
      id: String(f.id),
      codigo: f.codigo ? String(f.codigo) : null,
      pieza: num(f.pieza),
      productoCodigo: String(f.producto_codigo),
      producto: String(f.producto),
      empaque: String(f.empaque),
      unds: 1,
      kg: num(f.neto_kg),
      brutoKg: num(f.bruto_kg),
      taraKg: num(f.tara_kg),
      fecha: (f.created_at as Date).toISOString(),
      estacion: f.estacion ? String(f.estacion) : null,
      sobrante: false,
      operarioDocumento: f.operario_documento ? String(f.operario_documento) : null,
      operario: String(f.operario),
      tiendaCodigo: String(f.tienda_codigo),
      tienda: String(f.tienda),
      canastilla: f.canastilla == null ? null : num(f.canastilla),
      canastillaCodigo: f.canastilla_codigo ? String(f.canastilla_codigo) : null,
      canastillaCerrada: !!f.canastilla_cerrada,
    }));
    const porProducto = new Map<string, { codigo: string; producto: string; unds: number; kg: number }>();
    for (const e of etiquetas) {
      const p = porProducto.get(e.productoCodigo) ?? { codigo: e.productoCodigo, producto: e.producto, unds: 0, kg: 0 };
      p.unds += e.unds;
      p.kg += e.kg;
      porProducto.set(e.productoCodigo, p);
    }
    const unds = etiquetas.reduce((s, e) => s + e.unds, 0);
    const kg = etiquetas.reduce((s, e) => s + e.kg, 0);
    const kgEntrada = detalle.totalesTraslado.kg;
    return {
      ...detalle,
      etiquetas,
      porProducto: [...porProducto.values()].sort((a, b) => a.codigo.localeCompare(b.codigo)),
      // En acondicionamiento la tienda se escoge etiqueta por etiqueta: no hay reparto previo de canales.
      tiendas: [] as { codigo: string; nombre: string; ciudad: string | null; canales: number }[],
      totalesEtiquetas: { etiquetas: etiquetas.length, unds, kg, mermaKg: kg - kgEntrada, mermaPct: kgEntrada > 0 ? ((kg - kgEntrada) / kgEntrada) * 100 : null },
    };
  }
}
