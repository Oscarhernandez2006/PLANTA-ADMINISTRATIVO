import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { precintoDe } from '../../common/precinto';
import { codigoAnimal, consecutivoBasesDia, consecutivoBasesSemana } from '../../common/turno-semanal';

export const MODULO_INFORME_SACRIFICIO = '/recibo-materia-prima/informe-sacrificio';
export const MODULO_CONSULTAR_ANIMAL = '/recibo-materia-prima/consultar-animal';
export const MODULO_INFORME_DESPOSTE = '/orden-produccion/informe-desposte';

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
/** Sebo por res para el reporte de beneficio (no se pesa en planta). */
const SEBO_KG_POR_RES = 7;

@Injectable()
export class InformesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 02.0 Informe sacrificio: lista de órdenes de beneficio (OB) por rango de fecha de proceso y
   * cliente, con lo recibido (guías, proveedor, procedencia, animales) y lo producido
   * (sacrificados, canales pesadas, kg canal caliente).
   */
  async sacrificio(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_SACRIFICIO);
    // Sin parámetros se consulta hoy; con parámetros, deben ser fechas completas
    // (una fecha a medio escribir no debe convertirse en "hoy" silenciosamente).
    const hoy = plantToday();
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? hoy;
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const plantId = ctx.plantId;
    const filtroCliente = cliente?.trim() ? cliente.trim() : null;

    const [filas, clientes] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select ob.reference, ob.date, ob.cliente, ob.guias, ob.animal_count, ob.status::text status, ob.observaciones,
               ob.pieles_cerrada_at, ob.canal_caliente_cerrada_at,
               (select string_agg(distinct pe.proveedor, ', ') from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null) proveedor,
               (select string_agg(distinct pe.procedencia, ', ') from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null) procedencia,
               (select coalesce(sum(pe.peso_total_kg), 0) from peso_en_pie pe where pe.orden_beneficio_id = ob.id and pe.deleted_at is null)::float kg_pie,
               (select count(*) from orden_beneficio_evento e where e.orden_beneficio_id = ob.id)::int sacrificados,
               (select count(*) from orden_beneficio_evento e where e.orden_beneficio_id = ob.id and e.pielado_at is not null)::int pieles,
               (select count(*) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id = ob.id)::int piezas,
               (select coalesce(sum(cp.peso_kg), 0) from canal_pieza cp join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id where e.orden_beneficio_id = ob.id)::float kg_canal
        from orden_beneficio ob
        where ob.plant_id = ${plantId}::uuid and ob.deleted_at is null
          and ob.date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or ob.cliente = ${filtroCliente})
        order by ob.date desc, ob.reference desc`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct cliente from orden_beneficio where plant_id = ${plantId}::uuid and deleted_at is null order by 1`,
    ]);

    return {
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: clientes.map((c) => c.cliente),
      filas: filas.map((f) => {
        const kgPie = num(f.kg_pie);
        const kgCanal = num(f.kg_canal);
        return {
          ob: num(f.reference),
          fecha: (f.date as Date).toISOString().slice(0, 10),
          cliente: String(f.cliente),
          proveedor: f.proveedor ? String(f.proveedor) : null,
          procedencia: f.procedencia ? String(f.procedencia) : null,
          guias: (f.guias as string[]) ?? [],
          animales: num(f.animal_count),
          sacrificados: num(f.sacrificados),
          pieles: num(f.pieles),
          piezas: num(f.piezas),
          kgPie,
          kgCanal,
          rendimiento: kgPie > 0 && kgCanal > 0 ? (kgCanal / kgPie) * 100 : null,
          estado: String(f.status),
          cerrada: !!f.canal_caliente_cerrada_at,
          observaciones: f.observaciones ? String(f.observaciones) : null,
        };
      }),
    };
  }

  /**
   * REPORTE BENEFICIO DE ANIMALES de una orden (mismo contenido que el informe de PLANTA): guías
   * con su proveedor y procedencia codificados, y por animal la guía, referencia, tipo, código de
   * báscula en pie (AASSTTTT), turno, gancho, PEP, PEC, PECF, piel, rendimiento y la logística de
   * Canal Caliente (observación, cava y destino). El PEP es el peso individual de Peso en Pie: el
   * animal N de la orden es el N de su guía (desplazado si la guía se repartió en varias órdenes).
   */
  async sacrificioDetalle(ctx: AuthContext, obParam: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_SACRIFICIO);
    return this.detalleOrden(ctx, obParam);
  }

  /**
   * 01.6 Informe desposte: órdenes de producción (OP) con su orden de traslado de M.P. a sala
   * (la OD a proceso que se pistolea en Canal Fría), cliente, fecha de proceso y estado, más lo
   * que entró (canales y kg) y lo que salió etiquetado, por rango de fecha de proceso.
   */
  async desposte(ctx: AuthContext, desdeParam?: string, hastaParam?: string, cliente?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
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
        select op.id, op.op_number, op.process_date, op.status::text status, op.cerrada_at, od.od_number, c.concepto cliente,
               ((select count(*) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select count(*) from canal_receipt_item r where r.dispatch_order_id = od.id))::int canales,
               ((select coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0) from dispatch_order_item i where i.dispatch_order_id = od.id) + (select coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0) from canal_receipt_item r where r.dispatch_order_id = od.id))::float kg_entrada,
               (select count(*) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int etiquetas,
               (select coalesce(sum(e.neto_kg), 0) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::float kg_etiquetado,
               (select count(distinct e.product_id) from rotulado_etiqueta e where e.production_order_id = op.id and e.deleted_at is null)::int productos
        from production_order op
        join dispatch_order od on od.id = op.dispatch_order_id
        join cliente c on c.id = op.cliente_id
        where op.plant_id = ${plantId}::uuid and op.deleted_at is null
          and op.process_date between ${plantDateOnly(desde)} and ${plantDateOnly(hasta)}
          and (${filtroCliente}::text is null or c.concepto = ${filtroCliente})
        order by op.process_date desc, op.op_number desc`,
      this.prisma.$queryRaw<{ cliente: string }[]>`
        select distinct c.concepto cliente from production_order op join cliente c on c.id = op.cliente_id where op.plant_id = ${plantId}::uuid and op.deleted_at is null order by 1`,
    ]);
    return {
      tipo: 'desposte' as const,
      desde,
      hasta,
      cliente: filtroCliente,
      clientes: clientes.map((c) => c.cliente),
      filas: filas.map((f) => {
        const kgEntrada = num(f.kg_entrada);
        const kgEtiquetado = num(f.kg_etiquetado);
        return {
          id: String(f.id),
          op: num(f.op_number),
          od: num(f.od_number),
          cliente: String(f.cliente),
          fecha: (f.process_date as Date).toISOString().slice(0, 10),
          // Cerrada si el supervisor la cerró o ya no está activa.
          cerrada: !!f.cerrada_at || String(f.status) !== 'activo',
          estado: String(f.status),
          canales: num(f.canales),
          kgEntrada,
          etiquetas: num(f.etiquetas),
          productos: num(f.productos),
          kgEtiquetado,
          rendimiento: kgEntrada > 0 && kgEtiquetado > 0 ? (kgEtiquetado / kgEntrada) * 100 : null,
        };
      }),
    };
  }

  /**
   * Informe de producción de una OP (icono de la hoja en Informe desposte): cliente y producto
   * terminado, consecutivo OP-OD, fechas, lote y estado; lo que entró por la orden de traslado de
   * M.P. a sala (canales por tipo, piezas y kg) y lo que salió del desposte por producto
   * (canastillas cerradas, unidades = etiquetas, kg y % sobre la entrada), con totales y merma.
   */
  async desposteDetalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    const op = await this.prisma.productionOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        id: true, opNumber: true, registrationDate: true, processDate: true, status: true, cerradaAt: true, createdAt: true,
        cliente: { select: { concepto: true, nit: true } },
        dispatchOrder: { select: { id: true, odNumber: true, processDate: true } },
      },
    });
    if (!op) throw new NotFoundException('La orden de producción no existe.');
    const odId = op.dispatchOrder.id;
    const [entrada, externas, salida, fechas, canastillas] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select e.canal_tipo::text canal_tipo, cp.pieza::text pieza, count(*)::int piezas, coalesce(sum(coalesce(i.despacho_kg, i.peso_caliente_kg)), 0)::float kg
        from dispatch_order_item i
        join canal_pieza cp on cp.id = i.canal_pieza_id
        join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id
        where i.dispatch_order_id = ${odId}::uuid
        group by 1, 2 order by 2`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(r.producto_externo, 'CANAL RECIBIDA') producto, count(*)::int piezas, coalesce(sum(coalesce(r.despacho_kg, r.peso_kg)), 0)::float kg
        from canal_receipt_item r where r.dispatch_order_id = ${odId}::uuid group by 1 order by 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select coalesce(nullif(cp.plu, ''), p.codigo) codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) nombre, p.categoria, e.empaque,
               count(*)::int unds,
               count(distinct case when c.cerrada_at is not null then e.canastilla_id end)::int canastillas,
               coalesce(sum(e.neto_kg), 0)::float kg
        from rotulado_etiqueta e
        join production_order op on op.id = e.production_order_id
        join product p on p.id = e.product_id
        left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = op.cliente_id
        left join rotulado_canastilla c on c.id = e.canastilla_id
        where e.production_order_id = ${op.id}::uuid and e.deleted_at is null
        group by 1, 2, 3, 4 order by 1`,
      this.prisma.$queryRaw<{ fecha: Date }[]>`
        select distinct ob.date fecha
        from dispatch_order_item i
        join canal_pieza cp on cp.id = i.canal_pieza_id
        join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id
        join orden_beneficio ob on ob.id = e.orden_beneficio_id
        where i.dispatch_order_id = ${odId}::uuid
        union select distinct r.fecha_beneficio from canal_receipt_item r where r.dispatch_order_id = ${odId}::uuid and r.fecha_beneficio is not null
        order by 1`,
      this.prisma.rotuladoCanastilla.count({ where: { productionOrderId: op.id, cerradaAt: { not: null } } }),
    ]);

    const NOMBRE: Record<string, { codigo: string; nombre: string }> = {
      canal: { codigo: '10001', nombre: 'CANAL COMPLETA DE RES' },
      cizq: { codigo: '10002', nombre: 'MEDIA CANAL CON COLA DE RES' },
      cder: { codigo: '10003', nombre: 'MEDIA CANAL SR DE RES' },
    };
    const traslado = [
      ...entrada.map((e) => ({ codigo: NOMBRE[String(e.pieza)]?.codigo ?? '—', producto: NOMBRE[String(e.pieza)]?.nombre ?? String(e.pieza), piezas: num(e.piezas), kg: num(e.kg) })),
      ...externas.map((e) => ({ codigo: '—', producto: String(e.producto), piezas: num(e.piezas), kg: num(e.kg) })),
    ];
    const kgEntrada = traslado.reduce((s, t) => s + t.kg, 0);
    const piezasEntrada = traslado.reduce((s, t) => s + t.piezas, 0);
    const produccion = salida.map((s) => {
      const kg = num(s.kg);
      return { codigo: String(s.codigo), producto: String(s.nombre), categoria: s.categoria ? String(s.categoria) : null, empaque: String(s.empaque), canastillas: num(s.canastillas), unds: num(s.unds), kg, rnd: kgEntrada > 0 ? (kg / kgEntrada) * 100 : null };
    });
    const kgSalida = produccion.reduce((s, p) => s + p.kg, 0);
    const d = (x: Date) => x.toISOString().slice(0, 10);
    return {
      tipo: 'desposte' as const,
      id: op.id,
      op: op.opNumber,
      od: op.dispatchOrder.odNumber,
      cliente: op.cliente.concepto,
      clienteNit: op.cliente.nit,
      productoTerminado: 'POSTAS DE RES',
      fechasSacrificio: fechas.map((f) => d(f.fecha)),
      fechaIngreso: d(op.processDate),
      fechaRegistro: d(op.registrationDate),
      cerrada: !!op.cerradaAt || op.status !== 'activo',
      cerradaAt: op.cerradaAt?.toISOString() ?? null,
      traslado,
      totalesTraslado: { piezas: piezasEntrada, kg: kgEntrada },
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

  /**
   * La orden de traslado de canales a sala (OD) de la OP tal como la ve la estación en Canal
   * Fría: cabecera y una fila por canal pistoleada (lote, fecha de sacrificio, turno, precinto,
   * tipo de pieza, peso caliente y de despacho, cava, operario y hora), más las canales recibidas
   * de otras plantas que entraron por la misma OD.
   */
  async desposteTraslado(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_INFORME_DESPOSTE);
    const op = await this.prisma.productionOrder.findFirst({
      where: { id, plantId: ctx.plantId, deletedAt: null },
      select: {
        opNumber: true,
        dispatchOrder: {
          select: {
            id: true, odNumber: true, registrationDate: true, processDate: true, status: true, createdAt: true,
            cliente: { select: { concepto: true, nit: true } },
            createdBy: { select: { fullName: true } },
            productionOrders: { where: { deletedAt: null }, select: { id: true, opNumber: true }, orderBy: { opNumber: 'asc' } },
            items: {
              orderBy: { createdAt: 'asc' },
              select: {
                id: true, cavaOrigen: true, pesoCalienteKg: true, despachoKg: true, createdAt: true,
                createdBy: { select: { fullName: true } },
                canalPieza: { select: { pieza: true, turno: true, evento: { select: { sequence: true, canalTipo: true, ordenBeneficio: { select: { reference: true, date: true } } } } } },
              },
            },
            canalesRecibidas: {
              orderBy: { codigo: 'asc' },
              select: { id: true, codigo: true, barcodeExterno: true, productoExterno: true, pesoKg: true, despachoKg: true, fechaBeneficio: true, cava: true, receiptOrder: { select: { receiptNumber: true, cliente: { select: { concepto: true } } } } },
            },
          },
        },
      },
    });
    if (!op) throw new NotFoundException('La orden de producción no existe.');
    const od = op.dispatchOrder;
    const NOMBRE: Record<string, { codigo: string; nombre: string }> = {
      canal: { codigo: '10001', nombre: 'CANAL COMPLETA DE RES' },
      cizq: { codigo: '10002', nombre: 'MEDIA CANAL CON COLA DE RES' },
      cder: { codigo: '10003', nombre: 'MEDIA CANAL SR DE RES' },
    };
    const d = (x: Date) => x.toISOString().slice(0, 10);
    const canales = od.items.map((i, k) => {
      const ev = i.canalPieza.evento;
      const turno = i.canalPieza.turno ?? ev.sequence;
      const caliente = Number(i.pesoCalienteKg);
      const despacho = i.despachoKg == null ? null : Number(i.despachoKg);
      return {
        no: k + 1,
        id: i.id,
        lote: ev.ordenBeneficio.reference,
        fechaSacrificio: d(ev.ordenBeneficio.date),
        turno,
        precinto: ev.canalTipo ? precintoDe(ev.ordenBeneficio.reference, turno, ev.canalTipo, i.canalPieza.pieza) : null,
        pieza: i.canalPieza.pieza,
        productoCodigo: NOMBRE[i.canalPieza.pieza]?.codigo ?? '—',
        producto: NOMBRE[i.canalPieza.pieza]?.nombre ?? i.canalPieza.pieza,
        calienteKg: caliente,
        kg: despacho ?? caliente,
        cava: i.cavaOrigen,
        operario: i.createdBy.fullName,
        at: i.createdAt.toISOString(),
      };
    });
    const recibidas = od.canalesRecibidas.map((r, k) => ({
      no: canales.length + k + 1,
      id: r.id,
      codigo: r.barcodeExterno ?? `RC${r.receiptOrder.receiptNumber}-${String(r.codigo).padStart(2, '0')}`,
      recibo: `RC${r.receiptOrder.receiptNumber}`,
      origen: r.receiptOrder.cliente.concepto,
      producto: r.productoExterno?.toUpperCase() ?? 'CANAL RECIBIDA',
      fechaSacrificio: r.fechaBeneficio ? d(r.fechaBeneficio) : null,
      kg: Number(r.despachoKg ?? r.pesoKg),
      cava: r.cava == null ? null : `CAVA ${r.cava}`,
    }));
    const kgCanales = canales.reduce((s, c) => s + c.kg, 0);
    const kgRecibidas = recibidas.reduce((s, c) => s + c.kg, 0);
    return {
      id: od.id,
      od: od.odNumber,
      op: op.opNumber,
      ordenes: od.productionOrders.map((o) => ({ id: o.id, op: o.opNumber })),
      cliente: od.cliente.concepto,
      clienteNit: od.cliente.nit,
      fechaRegistro: d(od.registrationDate),
      fecha: d(od.processDate),
      estado: od.status,
      abierta: od.status === 'activo',
      creadaPor: od.createdBy.fullName,
      creadaAt: od.createdAt.toISOString(),
      canales,
      recibidas,
      totales: { canales: canales.length + recibidas.length, kg: Math.round((kgCanales + kgRecibidas) * 100) / 100, calienteKg: Math.round(canales.reduce((s, c) => s + c.calienteKg, 0) * 100) / 100 },
    };
  }

  /**
   * Informe detallado de embalaje: una fila por etiqueta impresa de la OP, en el orden en que se
   * imprimieron (código de barras, producto, unidades, peso neto, operario, tienda y canastilla),
   * con totales generales y por producto.
   */
  async desposteEmbalaje(ctx: AuthContext, id: string) {
    const detalle = await this.desposteDetalle(ctx, id);
    const [filas, asignacion] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
      select e.id, e.codigo, e.pieza,
             coalesce(nullif(cp.plu, ''), p.codigo) producto_codigo, coalesce(nullif(cp.ref_plu_sku, ''), p.nombre) producto, e.empaque,
             e.neto_kg::float neto_kg, e.bruto_kg::float bruto_kg, e.tara_kg::float tara_kg,
             e.created_at, e.estacion, e.sobrante,
             u.document_id operario_documento, u.full_name operario,
             t.codigo tienda_codigo, t.nombre tienda,
             c.numero canastilla, c.codigo canastilla_codigo, c.cerrada_at canastilla_cerrada
      from rotulado_etiqueta e
      join production_order op on op.id = e.production_order_id
      join product p on p.id = e.product_id
      left join cliente_producto cp on cp.product_id = p.id and cp.cliente_id = op.cliente_id
      join app_user u on u.id = e.created_by
      join cliente_tienda t on t.id = e.tienda_id
      left join rotulado_canastilla c on c.id = e.canastilla_id
      where e.production_order_id = ${detalle.id}::uuid and e.deleted_at is null
      order by e.created_at, e.codigo`,
      this.prisma.productionOrderTienda.findMany({
        where: { productionOrderId: detalle.id },
        select: { cantidad: true, tienda: { select: { codigo: true, nombre: true, ciudad: true } } },
        orderBy: { tienda: { codigo: 'asc' } },
      }),
    ]);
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
      sobrante: !!f.sobrante,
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
      // Canales repartidas a cada tienda en la preparación (el clip), para el informe x tiendas.
      tiendas: asignacion.map((a) => ({ codigo: a.tienda.codigo, nombre: a.tienda.nombre, ciudad: a.tienda.ciudad, canales: a.cantidad })),
      // UNIDADES = etiquetas impresas; EMPAQUES = suma de unidades; merma sobre los kg que entraron a sala.
      totalesEtiquetas: { etiquetas: etiquetas.length, unds, kg, mermaKg: kg - kgEntrada, mermaPct: kgEntrada > 0 ? ((kg - kgEntrada) / kgEntrada) * 100 : null },
    };
  }

  /** Invierte el código AASSTTTT: orden de beneficio (referencia) y secuencia del animal en ella. */
  async ubicarAnimal(ctx: AuthContext, codigoParam: string) {
    const codigo = codigoParam.trim();
    if (!/^\d{8}$/.test(codigo)) throw new BadRequestException('El código del animal tiene 8 dígitos: año, semana y número semanal (ej. 26500029).');
    const anio = 2000 + Number(codigo.slice(0, 2));
    const semana = Number(codigo.slice(2, 4));
    const numero = Number(codigo.slice(4));
    if (semana < 1 || semana > 53 || numero < 1) throw new BadRequestException('Código de animal inválido.');

    // Lunes de la semana ISO: el 4 de enero siempre cae en la semana 1.
    const enero4 = new Date(Date.UTC(anio, 0, 4));
    const lunes1 = new Date(enero4.getTime() - ((enero4.getUTCDay() + 6) % 7) * 86_400_000);
    const lunes = new Date(lunes1.getTime() + (semana - 1) * 7 * 86_400_000);
    const domingo = new Date(lunes.getTime() + 6 * 86_400_000);

    const ordenes = await this.prisma.ordenBeneficio.findMany({
      where: { plantId: ctx.plantId, deletedAt: null, date: { gte: lunes, lte: domingo } },
      orderBy: [{ date: 'asc' }, { reference: 'asc' }],
      select: { reference: true, animalCount: true },
    });
    let base = 0;
    for (const o of ordenes) {
      if (numero > base && numero <= base + o.animalCount) return { codigo, reference: o.reference, sequence: numero - base };
      base += o.animalCount;
    }
    throw new NotFoundException(`No hay ningún animal con el código ${codigo} (semana ${semana} de ${anio}).`);
  }

  async detalleOrden(ctx: AuthContext, obParam: string) {
    const ob = Number(obParam);
    if (!Number.isInteger(ob) || ob <= 0) throw new BadRequestException('Número de orden inválido.');
    const plantId = ctx.plantId;

    const orden = await this.prisma.ordenBeneficio.findFirst({
      where: { plantId, reference: ob, deletedAt: null },
      select: {
        id: true,
        reference: true,
        cliente: true,
        date: true,
        status: true,
        guias: true,
        animalCount: true,
        observaciones: true,
        pielesCerradaAt: true,
        canalCalienteCerradaAt: true,
        eventos: {
          orderBy: { sequence: 'asc' },
          select: {
            id: true,
            sequence: true,
            stunnedAt: true,
            pesoPielKg: true,
            canalAnimalTipo: true,
            canalTipo: true,
            conCola: true,
            canalPiezas: {
              select: {
                pieza: true,
                pesoKg: true,
                turno: true,
                cava: true,
                destino: true,
                observaciones: true,
                // Peso en frío = peso de despacho (OD a proceso o DC frío/caliente), si ya se pesó.
                despacho: { select: { despachoKg: true, dispatchOrder: { select: { odNumber: true, cliente: { select: { concepto: true } } } } } },
                despachoCanal: { select: { despachoKg: true, canalDispatchOrder: { select: { dcNumber: true, cliente: { select: { concepto: true } } } } } },
              },
            },
          },
        },
      },
    });
    if (!orden) throw new NotFoundException(`No existe la orden de beneficio OB${ob}.`);

    const guias = orden.guias.map((g) => g.trim()).filter(Boolean);
    // Solo se cruza animal por animal con Peso en Pie si la orden tiene una única guía.
    const guia = guias.length === 1 ? guias[0] : null;
    const seleccionPie = { id: true, reference: true, guia: true, pesoTotalKg: true, tipoAnimal: true, procedencia: true, proveedor: true, lote: true, ordenBeneficioId: true, ordenSequence: true } as const;
    const [previas, animalesPie, camiones, baseDia, baseSemana, cliente] = await Promise.all([
      guia
        ? this.prisma.ordenBeneficio.aggregate({
            _sum: { animalCount: true },
            where: { plantId, deletedAt: null, date: orden.date, guias: { has: guia }, reference: { lt: orden.reference } },
          })
        : null,
      guia
        ? this.prisma.pesoEnPie.findMany({
            // Pesados el día de la orden o asignados a ella (pudieron pesarse días antes y repesarse).
            where: { plantId, deletedAt: null, guia, OR: [{ date: orden.date }, { ordenBeneficioId: orden.id }] },
            select: seleccionPie,
          })
        : this.prisma.pesoEnPie.findMany({ where: { plantId, deletedAt: null, ordenBeneficioId: orden.id }, select: seleccionPie }),
      guias.length
        ? this.prisma.pesoCamion.findMany({
            where: { plantId, deletedAt: null, guia: { in: guias } },
            orderBy: { reference: 'asc' },
            select: { guia: true, proveedor: true, procedencia: true, referenciaLote: true },
          })
        : [],
      consecutivoBasesDia(this.prisma, plantId, [orden.date]),
      consecutivoBasesSemana(this.prisma, plantId, [orden.date]),
      this.prisma.cliente.findUnique({ where: { concepto: orden.cliente }, select: { nit: true } }),
    ]);

    // Código de proveedor (NIT) y de procedencia (RSPP) para el bloque de guías.
    const nombresProveedor = [...new Set([...camiones.map((c) => c.proveedor), ...animalesPie.map((a) => a.proveedor)].filter((x): x is string => !!x))];
    const nombresProcedencia = [...new Set([...camiones.map((c) => c.procedencia), ...animalesPie.map((a) => a.procedencia)].filter((x): x is string => !!x))];
    const [proveedores, procedencias] = await Promise.all([
      nombresProveedor.length ? this.prisma.proveedor.findMany({ where: { concepto: { in: nombresProveedor } }, select: { concepto: true, nit: true, code: true } }) : [],
      nombresProcedencia.length ? this.prisma.procedencia.findMany({ where: { concepto: { in: nombresProcedencia } }, select: { concepto: true, rspp: true, nit: true, code: true } }) : [],
    ]);
    const codProveedor = new Map(proveedores.map((p) => [p.concepto, p.nit || String(p.code)]));
    const codProcedencia = new Map(procedencias.map((p) => [p.concepto, p.rspp || p.nit || String(p.code)]));
    const conCodigo = (nombre: string | null | undefined, codigo?: string) => (nombre ? (codigo ? `${codigo} - ${nombre}` : nombre) : null);
    const camionPorGuia = new Map(camiones.map((c) => [c.guia?.trim() ?? '', c]));
    const pieDeGuia = new Map<string, (typeof animalesPie)[number]>();
    for (const a of animalesPie) if (a.guia && !pieDeGuia.has(a.guia)) pieDeGuia.set(a.guia, a);
    const guiasDetalle = guias.map((g) => {
      const c = camionPorGuia.get(g);
      const pie = pieDeGuia.get(g);
      const proveedor = c?.proveedor ?? pie?.proveedor ?? null;
      const procedencia = c?.procedencia ?? pie?.procedencia ?? null;
      return {
        guia: g,
        referencia: c?.referenciaLote ?? null,
        proveedor: conCodigo(proveedor, proveedor ? codProveedor.get(proveedor) : undefined),
        procedencia: conCodigo(procedencia, procedencia ? codProcedencia.get(procedencia) : undefined),
      };
    });

    const desfase = previas?._sum.animalCount ?? 0;
    const piePorReferencia = new Map(animalesPie.map((a) => [a.reference, a]));
    // Animales asignados explícitamente a la orden; si no hay (órdenes antiguas), por posición dentro de la guía.
    const piePorSecuencia = new Map(animalesPie.filter((a) => a.ordenBeneficioId === orden.id && a.ordenSequence != null).map((a) => [a.ordenSequence as number, a]));
    const pieDeSecuencia = (seq: number) => (piePorSecuencia.size ? piePorSecuencia.get(seq) : piePorReferencia.get(desfase + seq));
    const turnoBase = baseDia.get(orden.id) ?? 0;
    const semanaBase = baseSemana.get(orden.id) ?? 0;
    const finca = camiones[0]?.procedencia ?? animalesPie[0]?.procedencia ?? null;
    const r1 = (n: number) => Math.round(n * 100) / 100;
    const unicos = (vals: (string | null)[]) => [...new Set(vals.map((v) => v?.trim()).filter(Boolean))].join(' / ') || null;
    const ordenPieza: Record<string, number> = { canal: 0, cizq: 1, cder: 2 };

    const animales = orden.eventos.map((e) => {
      const pie = pieDeSecuencia(e.sequence);
      const pepKg = pie?.pesoTotalKg == null ? null : Number(pie.pesoTotalKg);
      const piezas = [...e.canalPiezas].sort((a, b) => ordenPieza[a.pieza] - ordenPieza[b.pieza]);
      const pecKg = piezas.length ? r1(piezas.reduce((s, p) => s + Number(p.pesoKg), 0)) : null;
      const piezasFrio = piezas.filter((p) => p.despacho?.despachoKg != null || p.despachoCanal?.despachoKg != null);
      const pecfKg = piezasFrio.length ? r1(piezasFrio.reduce((s, p) => s + Number(p.despacho?.despachoKg ?? p.despachoCanal?.despachoKg ?? 0), 0)) : null;
      const turno = piezas.find((p) => p.turno != null)?.turno ?? turnoBase + e.sequence;
      return {
        sequence: e.sequence,
        eventoId: e.id,
        pieId: pie?.id ?? null,
        turno,
        // Gancho = lote de la orden + turno diario (p. ej. 3-29).
        gancho: `${orden.reference}-${turno}`,
        // Código del animal tomado en báscula en pie: año + semana ISO + consecutivo semanal.
        codigo: codigoAnimal(orden.date, semanaBase + e.sequence),
        guia: guia ?? pie?.guia ?? (guias.join(', ') || null),
        referencia: camionPorGuia.get(guia ?? pie?.guia ?? '')?.referenciaLote ?? null,
        proveedor: pie?.proveedor ?? camionPorGuia.get(guia ?? pie?.guia ?? '')?.proveedor ?? null,
        procedencia: pie?.procedencia ?? camionPorGuia.get(guia ?? pie?.guia ?? '')?.procedencia ?? null,
        lote: pie?.lote ?? null,
        tipo: e.canalAnimalTipo?.toUpperCase() ?? pie?.tipoAnimal ?? null,
        // Sexo de báscula en pie (MACHO/HEMBRA), aparte de la clasificación de la canal.
        sexo: pie?.tipoAnimal ?? null,
        canalAnimalTipo: e.canalAnimalTipo,
        canalTipo: e.canalTipo,
        conCola: e.conCola,
        piezas: piezas.map((p) => ({ pieza: p.pieza, turno: p.turno, pesoKg: Number(p.pesoKg), destino: p.destino, cava: p.cava, observacion: p.observaciones })),
        stunnedAt: e.stunnedAt.toISOString(),
        pepKg,
        pecKg,
        pecfKg,
        pielKg: e.pesoPielKg == null ? null : Number(e.pesoPielKg),
        rendimiento: pepKg && pecKg != null ? r1((pecKg / pepKg) * 100) : null,
        mermaFrioKg: pecKg != null && pecfKg != null ? r1(pecKg - pecfKg) : null,
        // Orden en la que salió la canal (OD a proceso o DC de despacho de canales), si ya se despachó.
        ordenDespacho: unicos(piezas.map((p) => (p.despacho ? `OD${p.despacho.dispatchOrder.odNumber}` : p.despachoCanal ? `DC${p.despachoCanal.canalDispatchOrder.dcNumber}` : null))),
        clienteDespacho: unicos(piezas.map((p) => p.despacho?.dispatchOrder.cliente.concepto ?? p.despachoCanal?.canalDispatchOrder.cliente.concepto ?? null)),
        observacion: unicos(piezas.map((p) => p.observaciones)),
        ubicacion: unicos(piezas.map((p) => p.cava)),
        destino: unicos(piezas.map((p) => p.destino)),
      };
    });

    const suma = (k: 'pepKg' | 'pecKg' | 'pecfKg' | 'pielKg') => r1(animales.reduce((s, a) => s + (a[k] ?? 0), 0));
    // El rendimiento total solo cuenta animales con PEP y PEC.
    const conAmbos = animales.filter((a) => a.pepKg && a.pecKg != null);
    const pepAmbos = conAmbos.reduce((s, a) => s + a.pepKg!, 0);
    const pecAmbos = conAmbos.reduce((s, a) => s + a.pecKg!, 0);
    const pecKg = suma('pecKg');

    return {
      id: orden.id,
      reference: orden.reference,
      date: orden.date.toISOString().slice(0, 10),
      status: orden.status,
      cliente: orden.cliente,
      clienteNit: cliente?.nit ?? null,
      guias: orden.guias,
      guiasDetalle,
      finca,
      animalCount: orden.animalCount,
      observaciones: orden.observaciones,
      pielesCerrada: !!orden.pielesCerradaAt,
      canalCalienteCerrada: !!orden.canalCalienteCerradaAt,
      animales,
      totales: {
        animales: animales.length,
        pepKg: suma('pepKg'),
        pecKg,
        pecfKg: suma('pecfKg'),
        pielKg: suma('pielKg'),
        // No se pesa en planta: 7 kg por res, como en la hoja de retomas.
        seboKg: animales.length * SEBO_KG_POR_RES,
        promedioKg: animales.length ? r1(pecKg / animales.length) : null,
        rendimiento: pepAmbos > 0 ? r1((pecAmbos / pepAmbos) * 100) : null,
      },
    };
  }
}
