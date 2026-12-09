import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Boxes, ChevronRight, CircleX, Filter, LoaderCircle, RefreshCw } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { estadoVencimiento, RUTA_GENERAL_BODEGAS, RUTA_GENERAL_PRODUCTOS, TIPO_EXISTENCIA, useInvClientes, useInvEmpaques, useInvOrdenes, useInvProductos, type NivelOrdenes } from './api';
import { generarInventarioProductoExcel, generarInventarioProductoPdf } from './inventario-producto-export';

/* 08B Inventario → 01.8.1 General productos: "Existencias (productos) x cliente" de FrigoAPP en
 * cuatro niveles, cada uno se abre con el filtro de la fila: clientes (kg) → productos del cliente
 * (piezas, kg) → órdenes del producto (piezas, kg, fechas, días para vencer, estado) → empaques
 * (código de barras, canastilla, bodega, kg). En el nivel de órdenes están los informes PDF y
 * Excel "Reporte de inventario por producto". Se refresca solo: es la existencia de este momento. */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const pad = (k: number, n: number) => String(k).padStart(Math.max(2, String(n).length), '0');
const th = 'bg-muted/50 text-left text-xs text-muted-foreground [&>tr>th]:whitespace-nowrap [&>tr>th]:px-3 [&>tr>th]:py-2.5 [&>tr>th]:font-semibold';
const tr = 'tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2';
const tfoot = 'bg-muted/30 text-xs font-semibold [&>tr>td]:px-3 [&>tr>td]:py-2';
const filtro = 'inline-flex size-7 items-center justify-center rounded text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function Cargando() {
  return (
    <div className="flex h-40 items-center justify-center text-muted-foreground">
      <LoaderCircle className="size-6 animate-spin" />
    </div>
  );
}
const Error_ = () => <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la existencia. Revisa la conexión con el servidor y vuelve a intentar.</p>;

export function GeneralProductosPage() {
  const { clienteId, codigo, orden } = useParams();
  const nivel = orden ? 4 : codigo ? 3 : clienteId ? 2 : 1;
  const clientes = useInvClientes(nivel === 1);
  const productos = useInvProductos(clienteId, nivel === 2);
  const ordenes = useInvOrdenes(clienteId, codigo, nivel === 3);
  const empaques = useInvEmpaques(clienteId, codigo, orden, nivel === 4);
  const q = nivel === 1 ? clientes : nivel === 2 ? productos : nivel === 3 ? ordenes : empaques;
  const generadoAt = q.data?.generadoAt;
  const { user } = useAuth();

  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  const generar = async (fn: (r: NivelOrdenes, op: string) => Promise<{ doc?: { output: (t: 'blob') => Blob }; url?: string; nombre: string; hoja?: HojaSacrificio }>, titulo: string) => {
    if (!ordenes.data) return;
    setGenerando(true);
    try {
      const r = await fn(ordenes.data, user?.fullName ?? '');
      setPdf({ url: r.url ?? URL.createObjectURL(r.doc!.output('blob')), nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${ordenes.data.producto.codigo}` });
    } finally {
      setGenerando(false);
    }
  };

  const cliente = (productos.data ?? ordenes.data ?? empaques.data)?.cliente;
  const producto = (ordenes.data ?? empaques.data)?.producto;
  const migas: { label: string; to?: string }[] = [
    { label: 'General productos', to: nivel > 1 ? RUTA_GENERAL_PRODUCTOS : undefined },
    ...(clienteId ? [{ label: cliente ? cliente.concepto : '…', to: nivel > 2 ? `${RUTA_GENERAL_PRODUCTOS}/${clienteId}` : undefined }] : []),
    ...(codigo ? [{ label: producto ? `${producto.codigo} - ${producto.nombre}` : codigo, to: nivel > 3 ? `${RUTA_GENERAL_PRODUCTOS}/${clienteId}/${codigo}` : undefined }] : []),
    ...(orden ? [{ label: orden }] : []),
  ];
  const volver = nivel === 1 ? null : nivel === 2 ? RUTA_GENERAL_PRODUCTOS : nivel === 3 ? `${RUTA_GENERAL_PRODUCTOS}/${clienteId}` : `${RUTA_GENERAL_PRODUCTOS}/${clienteId}/${codigo}`;

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Boxes className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">Inventario · General productos</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Existencias de productos{generadoAt ? <span className="ml-2 text-base font-normal text-muted-foreground">al {fmtHora(generadoAt)}</span> : null}
            </h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Acciones" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void q.refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-6', q.isFetching && 'animate-spin')} />
          </button>
          <Link to={RUTA_GENERAL_BODEGAS} title="Ver existencias por bodega" aria-label="Ver existencias por bodega" className={cn(botonIcono, 'font-serif text-2xl font-bold leading-none')}>
            B
          </Link>
          {nivel === 3 && (
            <>
              <button type="button" title="Reporte de inventario por producto (PDF)" aria-label="Reporte de inventario por producto en PDF" onClick={() => void generar(generarInventarioProductoPdf, 'Reporte de inventario por producto')} disabled={!ordenes.data || generando} className={cn(botonIcono, !ordenes.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="PDF" />
              </button>
              <button type="button" title="Reporte de inventario por producto (Excel)" aria-label="Reporte de inventario por producto en Excel" onClick={() => void generar(async (r, op) => generarInventarioProductoExcel(r, op), 'Reporte de inventario por producto · Excel')} disabled={!ordenes.data || generando} className={cn(botonIcono, !ordenes.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="X" />
              </button>
            </>
          )}
        </div>
        {volver && (
          <Link to={volver} title="Cerrar y volver al nivel anterior" aria-label="Cerrar y volver al nivel anterior" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
            <CircleX className="size-6" />
          </Link>
        )}
      </header>

      <nav aria-label="Nivel de la existencia" className="flex flex-wrap items-center gap-1 text-sm">
        {migas.map((m, k) => (
          <span key={k} className="inline-flex items-center gap-1">
            {k > 0 && <ChevronRight className="size-4 text-muted-foreground" />}
            {m.to ? (
              <Link to={m.to} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {m.label}
              </Link>
            ) : (
              <span className="font-semibold">{m.label}</span>
            )}
          </span>
        ))}
      </nav>

      <Card className="overflow-hidden">
        {q.isLoading ? <Cargando /> : q.isError ? <Error_ /> : nivel === 1 ? <Clientes d={clientes.data!} /> : nivel === 2 ? <Productos d={productos.data!} /> : nivel === 3 ? <Ordenes d={ordenes.data!} /> : <Empaques d={empaques.data!} />}
      </Card>
    </div>
  );
}

function Clientes({ d }: { d: NonNullable<ReturnType<typeof useInvClientes>['data']> }) {
  if (!d.clientes.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">No hay productos en existencia en ninguna bodega.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Cliente</th>
            <th className="text-right">Productos</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.clientes.map((c, k) => (
            <tr key={c.clienteId} className={tr}>
              <td className="text-muted-foreground">{pad(k + 1, d.clientes.length)}</td>
              <td>
                <Link to={`${RUTA_GENERAL_PRODUCTOS}/${c.clienteId}`} className={cn(filtro, 'mr-2')} title={`Productos de ${c.cliente}`} aria-label={`Ver productos de ${c.cliente}`}>
                  <Filter className="size-4" />
                </Link>
                {c.nit ? `${c.nit} - ` : ''}
                {c.cliente}
              </td>
              <td className="text-right">{fmtEntero(c.productos)}</td>
              <td className="text-right">{fmtEntero(c.unidades)}</td>
              <td className="text-right font-semibold">{kg2.format(c.kg)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={2} className="text-right">
              Totales · {fmtEntero(d.totales.clientes)} clientes
            </td>
            <td />
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(d.totales.kg)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Productos({ d }: { d: NonNullable<ReturnType<typeof useInvProductos>['data']> }) {
  if (!d.productos.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">{d.cliente.concepto} no tiene productos en existencia.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Producto</th>
            <th>Bodegas</th>
            <th className="text-right">Órdenes</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th>Próximo vencimiento</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.productos.map((p, k) => (
            <tr key={p.codigo} className={tr}>
              <td className="text-muted-foreground">{pad(k + 1, d.productos.length)}</td>
              <td>
                <Link to={`${RUTA_GENERAL_PRODUCTOS}/${d.cliente.id}/${encodeURIComponent(p.codigo)}`} className={cn(filtro, 'mr-2')} title={`Órdenes de ${p.producto}`} aria-label={`Ver órdenes de ${p.producto}`}>
                  <Filter className="size-4" />
                </Link>
                {p.codigo} - {p.producto}
              </td>
              <td className="max-w-56 truncate text-muted-foreground" title={p.bodegas.join(', ')}>
                {p.bodegas.join(', ')}
              </td>
              <td className="text-right">{fmtEntero(p.ordenes)}</td>
              <td className="text-right">{fmtEntero(p.unidades)}</td>
              <td className="text-right font-semibold">{kg2.format(p.kg)}</td>
              <td>
                {p.proximoVencimiento ? fmtFecha(p.proximoVencimiento) : '—'}
                {p.vencidasKg > 0 && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">{kg2.format(p.vencidasKg)} kg vencidos</span>}
                {p.porVencerKg > 0 && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{kg2.format(p.porVencerKg)} kg por vencer</span>}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={3} className="text-right">
              Totales · {fmtEntero(d.totales.productos)} productos
            </td>
            <td />
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(d.totales.kg)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Ordenes({ d }: { d: NivelOrdenes }) {
  if (!d.ordenes.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">{d.cliente.concepto} ya no tiene existencia de {d.producto.nombre}.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Orden No.</th>
            <th>Origen</th>
            <th>Bodegas</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th>Fec. sacrificio</th>
            <th>Fec. producción</th>
            <th>Fec. vencimiento</th>
            <th className="text-right">Días</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.ordenes.map((o, k) => {
            const e = estadoVencimiento(o.dias);
            return (
              <tr key={o.orden} className={cn(tr, o.dias != null && o.dias < 0 && 'bg-red-50/70', o.dias != null && o.dias >= 0 && o.dias <= 3 && 'bg-amber-50/70')}>
                <td className="text-muted-foreground">{pad(k + 1, d.ordenes.length)}</td>
                <td className="font-semibold">
                  <Link to={`${RUTA_GENERAL_PRODUCTOS}/${d.cliente.id}/${encodeURIComponent(d.producto.codigo)}/${o.orden}`} className={cn(filtro, 'mr-2')} title={`Canastillas de la ${o.orden}`} aria-label={`Ver canastillas de la ${o.orden}`}>
                    <Filter className="size-4" />
                  </Link>
                  {o.orden}
                </td>
                <td className="text-muted-foreground">{TIPO_EXISTENCIA[o.tipo]}</td>
                <td className="max-w-48 truncate text-muted-foreground" title={o.bodegas.join(', ')}>
                  {o.bodegas.join(', ')}
                </td>
                <td className="text-right">{fmtEntero(o.unidades)}</td>
                <td className="text-right font-semibold">{kg2.format(o.kg)}</td>
                <td>{o.fechaSacrificio ? fmtFecha(o.fechaSacrificio) : '—'}</td>
                <td>{o.fechaProduccion ? fmtFecha(o.fechaProduccion) : '—'}</td>
                <td>{o.fechaVencimiento ? fmtFecha(o.fechaVencimiento) : '—'}</td>
                <td className={cn('text-right', o.dias != null && o.dias < 0 && 'font-semibold text-red-700')}>{o.dias ?? '—'}</td>
                <td>
                  <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>{e.label}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={4} className="text-right">
              Totales · {fmtEntero(d.totales.ordenes)} órdenes
            </td>
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(d.totales.kg)}</td>
            <td colSpan={5} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Empaques({ d }: { d: NonNullable<ReturnType<typeof useInvEmpaques>['data']> }) {
  if (!d.empaques.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">La {d.orden} ya no tiene canastillas de {d.producto.nombre} en existencia.</p>;
  // Inventario = canastillas cerradas: el barcode de la fila es el de la canastilla (en posta, el del ítem del recibo).
  const conCanastilla = false;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Orden No.</th>
            <th>Barcode canastilla</th>
            {conCanastilla && <th>Canastilla</th>}
            <th>Bodega</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th>Fec. vencimiento</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.empaques.map((e, k) => {
            const est = estadoVencimiento(e.dias);
            return (
              <tr key={e.id} className={tr}>
                <td className="text-muted-foreground">{pad(k + 1, d.empaques.length)}</td>
                <td>{d.orden}</td>
                <td className="font-mono font-semibold">
                  {e.codigo && e.tipo !== 'posta' ? (
                    <Link to={`/embalaje/consultar-etiqueta?codigo=${encodeURIComponent(e.codigo)}`} className="text-primary underline-offset-2 hover:underline" title="Ver la canastilla en Consultar etiqueta">
                      {e.codigo}
                    </Link>
                  ) : (
                    (e.codigo ?? '—')
                  )}
                </td>
                {conCanastilla && <td className="font-mono">{e.canastilla ?? '—'}</td>}
                <td className="text-muted-foreground">{e.bodega}</td>
                <td className="text-right">{fmtEntero(e.unidades)}</td>
                <td className="text-right font-semibold">{kg2.format(e.kg)}</td>
                <td>{e.fechaVencimiento ? fmtFecha(e.fechaVencimiento) : '—'}</td>
                <td>
                  <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', est.clase)}>{est.label}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={conCanastilla ? 5 : 4} className="text-right">
              Totales · {fmtEntero(d.totales.empaques)} {d.totales.empaques === 1 ? 'canastilla' : 'canastillas'}
            </td>
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(d.totales.kg)}</td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
