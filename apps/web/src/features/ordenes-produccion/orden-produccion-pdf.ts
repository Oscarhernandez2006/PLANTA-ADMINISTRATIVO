import autoTable from 'jspdf-autotable';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { finalY, GRAY, iniciarPdf } from '@/features/informes/sacrificio-export';
import type { ContextoOP, OrdenProduccionCreada } from './api';
import { SERVICIOS, nombreOrden } from './ListarOrdenesPage';

/* Registrar 2.0: la "orden de producción" impresa que se entrega a la sala (A4 vertical), con los datos
 * de la orden recién registrada y, si se tiene, lo que hay en cava para ese cliente. */

const kg = (n: number) => `${n.toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
const PROCESO: Record<string, string> = { porcionado: 'Porcionado', inyectado: 'Inyectado' };

export async function generarOrdenProduccionPdf(o: OrdenProduccionCreada, operario: string, ctx: ContextoOP | null) {
  const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf();
  const s = SERVICIOS[o.servicio];
  const esDesposte = o.servicio === 'desposte';

  autoTable(doc, {
    ...base,
    startY: inicioY,
    styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY },
    body: [[`ORDEN DE PRODUCCIÓN ${nombreOrden(o.servicio, o.numero)} · ${s.label.toUpperCase()}`]],
  });

  autoTable(doc, {
    ...base,
    startY: finalY(doc),
    styles: { ...base.styles, fontSize: 8, halign: 'left' },
    columnStyles: { 0: { cellWidth: 45, ...lbl }, 2: { cellWidth: 45, ...lbl } },
    body: [
      ['Cliente', o.cliente, 'NIT', ctx?.cliente.nit ?? '—'],
      ['Servicio', s.label, 'Tipo', esDesposte ? 'Desposte de canales' : (PROCESO[o.proceso ?? ''] ?? o.proceso ?? '—')],
      ['Fecha de proceso', o.fecha ? fmtFecha(o.fecha) : '—', 'Estado', o.estado === 'activo' ? 'Activa (abierta)' : 'Registrada cerrada'],
      [esDesposte ? 'Orden de despacho (canales a sala)' : 'Orden de traslado (postas a sala)', `${s.traslado}${o.traslado}${o.trasladoNuevo ? ' (nueva)' : ''}`, 'Producto terminado', 'Postas de res'],
      ['Registrada por', operario.toUpperCase() || '—', 'Fecha de registro', new Date().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })],
    ],
  });

  if (ctx) {
    if (esDesposte && ctx.canales.porCava.length) {
      autoTable(doc, {
        ...base,
        startY: finalY(doc) + 3,
        headStyles: cabecera,
        head: [[{ content: `CANALES DEL CLIENTE EN CAVA · ${ctx.canales.total} piezas · ${kg(ctx.canales.kg)}`, colSpan: 4 }], ['Cava', 'Piezas', 'Kg', 'Sacrificio']],
        body: ctx.canales.porCava.map((c) => [c.cava, String(c.piezas), c.kg.toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 }), c.sacrificioMin ? (c.sacrificioMin === c.sacrificioMax ? fmtFecha(c.sacrificioMin) : `${fmtFecha(c.sacrificioMin)} – ${fmtFecha(c.sacrificioMax!)}`) : '—']),
      });
    }
    if (!esDesposte && ctx.postas.canastillas) {
      autoTable(doc, {
        ...base,
        startY: finalY(doc) + 3,
        headStyles: cabecera,
        head: [['POSTAS DEL CLIENTE EN INVENTARIO']],
        body: [[`${ctx.postas.canastillas} canastillas · ${kg(ctx.postas.kg)} · ${ctx.postas.productos} productos`]],
      });
    }
    if (ctx.avisos.length) {
      autoTable(doc, {
        ...base,
        startY: finalY(doc) + 3,
        headStyles: cabecera,
        styles: { ...base.styles, halign: 'left' },
        head: [['AVISOS AL REGISTRAR']],
        body: ctx.avisos.map((a) => [`${a.grave ? '⚠ ' : '• '}${a.texto}`]),
      });
    }
  }

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 3,
    styles: { ...base.styles, fontSize: 8, halign: 'left' },
    body: [
      [
        esDesposte
          ? `En Canal Fría se pistolean las canales a la ${s.traslado}${o.traslado} para trasladarlas a sala. La ${nombreOrden(o.servicio, o.numero)} ${o.estado === 'activo' ? 'ya aparece en Rotulado.' : 'quedó registrada cerrada.'}`
          : `En la estación se trasladan las postas a la OT${o.traslado} (Traslado ${PROCESO[o.proceso ?? ''] ?? ''}). Cuando se cierre la OT, la ${nombreOrden(o.servicio, o.numero)} aparece en Rotulado Acondicionamiento.`,
      ],
    ],
  });

  autoTable(doc, {
    ...base,
    startY: finalY(doc) + 10,
    styles: { ...base.styles, fontSize: 8, minCellHeight: 14, valign: 'bottom' },
    body: [['Supervisor de sala', 'Jefe de producción', 'Recibe cliente']],
  });

  pie(operario);
  return { doc, nombre: `Orden-produccion-${nombreOrden(o.servicio, o.numero)}.pdf` };
}

/** Texto corto para avisar por WhatsApp a sala / al cliente. */
export function textoWhatsAppOrden(o: OrdenProduccionCreada) {
  const s = SERVICIOS[o.servicio];
  const lineas = [
    `*${nombreOrden(o.servicio, o.numero)} · ${s.label}${o.proceso ? ` ${PROCESO[o.proceso] ?? o.proceso}` : ''}*`,
    `Cliente: ${o.cliente}`,
    `Fecha de proceso: ${o.fecha ? fmtFecha(o.fecha) : 'hoy'}`,
    `${s.traslado}${o.traslado}${o.trasladoNuevo ? ' (nueva)' : ''} · ${o.estado === 'activo' ? 'abierta' : 'registrada cerrada'}`,
    o.servicio === 'desposte' ? `Canal Fría: pistolear las canales a la OD${o.traslado}.` : `Estación: trasladar las postas a la OT${o.traslado}.`,
  ];
  return lineas.join('\n');
}
