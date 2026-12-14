import type { PrismaService } from '../../prisma/prisma.service';

/* Curva de merma esperada por días en frío (compartida por Informe canal fría e Inventario
 * general canales): se calcula con toda la historia de la planta (DC frías, OD a proceso y canales
 * recibidas con peso en frío). Un tramo con menos de 10 piezas usa el valor por defecto. */

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Días en frío: del sacrificio a la fecha de proceso del despacho, menos el día del sacrificio. */
export const diasFrioDe = (sacrificio: string, despacho: string) => Math.max(0, Math.round((Date.parse(despacho) - Date.parse(sacrificio)) / 86_400_000) - 1);

/** Tramos de la curva de merma por días en frío. */
export const TRAMOS_FRIO: { clave: string; etiqueta: string; min: number; max: number; porDefecto: number }[] = [
  { clave: 'd0_1', etiqueta: '0–1 día', min: 0, max: 1, porDefecto: 1.0 },
  { clave: 'd2', etiqueta: '2 días', min: 2, max: 2, porDefecto: 1.8 },
  { clave: 'd3_4', etiqueta: '3–4 días', min: 3, max: 4, porDefecto: 2.3 },
  { clave: 'd5_7', etiqueta: '5–7 días', min: 5, max: 7, porDefecto: 2.3 },
  { clave: 'd8', etiqueta: '> 7 días', min: 8, max: 999, porDefecto: 2.6 },
];

export type Curva = { clave: string; etiqueta: string; min: number; max: number; esperada: number; piezas: number }[];

export const esperadaDe = (curva: Curva, dias: number) => curva.find((t) => dias >= t.min && dias <= t.max)?.esperada ?? curva[curva.length - 1].esperada;

export async function curvaMerma(prisma: PrismaService, plantId: string): Promise<Curva> {
  const filas = await prisma.$queryRaw<{ dias: number; piezas: number; merma: number }[]>`
    with x as (
      select greatest(0, (dc.process_date - ob.date) - 1)::int dias, (i.peso_caliente_kg - i.despacho_kg) / nullif(i.peso_caliente_kg, 0) * 100 merma
      from canal_dispatch_order_item i join canal_dispatch_order dc on dc.id = i.canal_dispatch_order_id join canal_pieza cp on cp.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
      where dc.plant_id = ${plantId}::uuid and dc.tipo = 'frio' and dc.deleted_at is null and i.despacho_kg is not null and i.despacho_kg > 0
      union all
      select greatest(0, (od.process_date - ob.date) - 1)::int, (i.peso_caliente_kg - i.despacho_kg) / nullif(i.peso_caliente_kg, 0) * 100
      from dispatch_order_item i join dispatch_order od on od.id = i.dispatch_order_id join canal_pieza cp on cp.id = i.canal_pieza_id join orden_beneficio_evento e on e.id = cp.orden_beneficio_evento_id join orden_beneficio ob on ob.id = e.orden_beneficio_id
      where od.plant_id = ${plantId}::uuid and od.deleted_at is null and i.despacho_kg is not null and i.despacho_kg > 0
      union all
      select greatest(0, (coalesce(dc.process_date, od.process_date) - coalesce(r.fecha_beneficio, ro.process_date)) - 1)::int, (r.peso_kg - r.despacho_kg) / nullif(r.peso_kg, 0) * 100
      from canal_receipt_item r join canal_receipt_order ro on ro.id = r.receipt_order_id
        left join canal_dispatch_order dc on dc.id = r.canal_dispatch_order_id and dc.deleted_at is null and dc.tipo = 'frio'
        left join dispatch_order od on od.id = r.dispatch_order_id and od.deleted_at is null
      where r.plant_id = ${plantId}::uuid and coalesce(dc.id, od.id) is not null and r.despacho_kg is not null and r.despacho_kg > 0)
    select dias, count(*)::int piezas, avg(merma)::float merma from x where merma between -5 and 15 group by dias`;
  return TRAMOS_FRIO.map((t) => {
    const del = filas.filter((f) => f.dias >= t.min && f.dias <= t.max);
    const piezas = del.reduce((s, f) => s + f.piezas, 0);
    const esperada = piezas >= 10 ? del.reduce((s, f) => s + f.merma * f.piezas, 0) / piezas : t.porDefecto;
    return { clave: t.clave, etiqueta: t.etiqueta, min: t.min, max: t.max, esperada: r2(esperada), piezas };
  });
}
