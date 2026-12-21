import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRightLeft, ChevronRight, CircleX, Filter, LoaderCircle, RefreshCw, Users, Warehouse, X } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { estadoVencimiento, RUTA_GENERAL_BODEGAS, RUTA_GENERAL_PRODUCTOS, TIPO_EXISTENCIA, useBodegasDestino, useInvBodegas, useInvCanastillasBodega, useInvOrdenesBodega, useInvProductosBodega, useTrasladarCanastillas, type NivelCanastillasBodega, type NivelOrdenesBodega, type NivelProductosBodega, type TrasladoHecho } from './api';
import { generarInventarioBodegaCanastillasExcel, generarInventarioBodegaExcel, generarInventarioBodegaPdf, generarInventarioLoteBodegaExcel, generarInventarioLoteBodegaPdf, generarInventarioProductoBodegaExcel, generarInventarioProductoBodegaPdf } from './inventario-bodega-export';

/* 08B Inventario → General productos → "B": "Existencias (productos) x bodega" de FrigoAPP en
 * cuatro niveles: bodegas (kg) → productos de la bodega (piezas, kg; aquí los informes PDF/Excel
 * "Reporte de inventario por bodega") → órdenes/lotes del producto (desposte = cliente de la orden,
 * fechas, días, estado; informes PDF/Excel por producto) → canastillas (código QR, piezas, kg;
 * informes PDF/Excel por lote). En el nivel de canastillas, el
 * ícono ⇄ abre el traslado de canastillas a otra bodega (de cualquier cliente): canastilla
 * completa, remisión TBB, misma regla que la estación. */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const pad = (k: number, n: number) => String(k).padStart(Math.max(2, String(n).length), '0');
const th = 'bg-muted/50 text-left text-xs text-muted-foreground [&>tr>th]:whitespace-nowrap [&>tr>th]:px-3 [&>tr>th]:py-2.5 [&>tr>th]:font-semibold';
const tr = 'tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2';
const tfoot = 'bg-muted/30 text-xs font-semibold [&>tr>td]:px-3 [&>tr>td]:py-2';
const filtro = 'inline-flex size-7 items-center justify-center rounded text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const nombreBodega = (b: { code: number; nombre: string }) => `${b.code} - ${b.nombre}`;

export function GeneralBodegasPage() {
  const { bodegaId, codigo, orden } = useParams();
  const nivel = orden ? 4 : codigo ? 3 : bodegaId ? 2 : 1;
  const bodegas = useInvBodegas(nivel === 1);
  const productos = useInvProductosBodega(bodegaId, nivel === 2);
  const ordenes = useInvOrdenesBodega(bodegaId, codigo, nivel === 3);
  const canastillas = useInvCanastillasBodega(bodegaId, codigo, orden, nivel === 4);
  const q = nivel === 1 ? bodegas : nivel === 2 ? productos : nivel === 3 ? ordenes : canastillas;
  const generadoAt = q.data?.generadoAt;
  const { user } = useAuth();
  const puede = usePuede(RUTA_GENERAL_PRODUCTOS);

  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const [errorReporte, setErrorReporte] = useState<string | null>(null);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  type DatosReporte = NivelProductosBodega | NivelOrdenesBodega | NivelCanastillasBodega;
  type ResultadoReporte = { doc?: { output: (t: 'blob') => Blob }; url?: string; nombre: string; hoja?: HojaSacrificio };
  const generar = async <T extends DatosReporte>(dato: T | undefined, fn: (r: T, op: string) => Promise<ResultadoReporte>, titulo: string) => {
    if (!dato) return;
    setErrorReporte(null);
    setGenerando(true);
    try {
      const r = await fn(dato, user?.fullName ?? '');
      const url = r.url ?? (r.doc ? URL.createObjectURL(r.doc.output('blob')) : null);
      if (!url) throw new Error('El reporte no generó un archivo descargable.');
      const contexto = 'orden' in dato
        ? `${dato.producto.codigo} - ${dato.producto.nombre} · Lote ${dato.orden}`
        : 'producto' in dato
          ? `${dato.producto.codigo} - ${dato.producto.nombre} · ${nombreBodega(dato.bodega)}`
          : nombreBodega(dato.bodega);
      setPdf({ url, nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${contexto}` });
    } catch (error) {
      setErrorReporte(mensajeError(error, 'No se pudo generar el reporte.'));
    } finally {
      setGenerando(false);
    }
  };

  const [trasladando, setTrasladando] = useState(false);
  const cerrarTraslado = useCallback(() => setTrasladando(false), []);
  const [hecho, setHecho] = useState<TrasladoHecho | null>(null);

  const bodega = (productos.data ?? ordenes.data ?? canastillas.data)?.bodega;
  const producto = (ordenes.data ?? canastillas.data)?.producto;
  const migas: { label: string; to?: string }[] = [
    { label: 'Por bodega', to: nivel > 1 ? RUTA_GENERAL_BODEGAS : undefined },
    ...(bodegaId ? [{ label: bodega ? nombreBodega(bodega) : '…', to: nivel > 2 ? `${RUTA_GENERAL_BODEGAS}/${bodegaId}` : undefined }] : []),
    ...(codigo ? [{ label: producto ? `${producto.codigo} - ${producto.nombre}` : codigo, to: nivel > 3 ? `${RUTA_GENERAL_BODEGAS}/${bodegaId}/${codigo}` : undefined }] : []),
    ...(orden ? [{ label: orden }] : []),
  ];
  const volver = nivel === 1 ? RUTA_GENERAL_PRODUCTOS : nivel === 2 ? RUTA_GENERAL_BODEGAS : nivel === 3 ? `${RUTA_GENERAL_BODEGAS}/${bodegaId}` : `${RUTA_GENERAL_BODEGAS}/${bodegaId}/${codigo}`;
  const trasladables = canastillas.data?.canastillas.filter((c) => c.trasladable) ?? [];

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      {canastillas.data && <TrasladoDialog abierto={trasladando} d={canastillas.data} onCerrar={cerrarTraslado} onHecho={setHecho} />}
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Warehouse className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">Inventario · General productos · por bodega</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Existencias por bodega{generadoAt ? <span className="ml-2 text-base font-normal text-muted-foreground">al {fmtHora(generadoAt)}</span> : null}
            </h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Acciones" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void q.refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-6', q.isFetching && 'animate-spin')} />
          </button>
          <Link to={RUTA_GENERAL_PRODUCTOS} title="Ver existencias por cliente" aria-label="Ver existencias por cliente" className={botonIcono}>
            <Users className="size-6" />
          </Link>
          {nivel === 2 && (
            <>
              <button type="button" title="Reporte de inventario por bodega (PDF)" aria-label="Reporte de inventario por bodega en PDF" onClick={() => void generar(productos.data, generarInventarioBodegaPdf, 'Reporte de inventario por bodega')} disabled={!productos.data || generando} className={cn(botonIcono, !productos.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="PDF" />
              </button>
              <button type="button" title="Reporte de inventario por bodega, por orden (Excel)" aria-label="Reporte de inventario por bodega por orden en Excel" onClick={() => void generar(productos.data, async (r, op) => generarInventarioBodegaExcel(r, op), 'Reporte de inventario por bodega · Excel')} disabled={!productos.data || generando} className={cn(botonIcono, !productos.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="X" />
              </button>
              <button type="button" title="Reporte de inventario por bodega, por canastilla (Excel)" aria-label="Reporte de inventario por bodega por canastilla en Excel" onClick={() => void generar(productos.data, async (r, op) => generarInventarioBodegaCanastillasExcel(r, op), 'Reporte de inventario por bodega por canastilla · Excel')} disabled={!productos.data || generando} className={cn(botonIcono, !productos.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="XC" />
              </button>
            </>
          )}
          {nivel === 3 && (
            <>
              <button type="button" title="Reporte de inventario del producto en esta bodega (PDF)" aria-label="Reporte del producto en la bodega en PDF" onClick={() => void generar(ordenes.data, generarInventarioProductoBodegaPdf, 'Inventario por producto en bodega')} disabled={!ordenes.data || generando} className={cn(botonIcono, !ordenes.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="PDF" />
              </button>
              <button type="button" title="Reporte de inventario del producto en esta bodega (Excel)" aria-label="Reporte del producto en la bodega en Excel" onClick={() => void generar(ordenes.data, generarInventarioProductoBodegaExcel, 'Inventario por producto en bodega · Excel')} disabled={!ordenes.data || generando} className={cn(botonIcono, !ordenes.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="X" />
              </button>
            </>
          )}
          {nivel === 4 && (
            <>
              <button type="button" title="Reporte del lote en esta bodega (PDF)" aria-label="Reporte del lote en PDF" onClick={() => void generar(canastillas.data, generarInventarioLoteBodegaPdf, 'Inventario por lote')} disabled={!canastillas.data || generando} className={cn(botonIcono, !canastillas.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="PDF" />
              </button>
              <button type="button" title="Reporte del lote en esta bodega (Excel)" aria-label="Reporte del lote en Excel" onClick={() => void generar(canastillas.data, generarInventarioLoteBodegaExcel, 'Inventario por lote · Excel')} disabled={!canastillas.data || generando} className={cn(botonIcono, !canastillas.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="X" />
              </button>
            </>
          )}
          {nivel === 4 && puede('editar') && (
            <button type="button" title="Trasladar canastillas a otra bodega" aria-label="Trasladar canastillas a otra bodega" onClick={() => setTrasladando(true)} disabled={!trasladables.length} className={cn(botonIcono, !trasladables.length && 'cursor-default text-muted-foreground/60 hover:bg-transparent')}>
              <ArrowRightLeft className="size-6" />
            </button>
          )}
        </div>
        <Link to={volver} title={nivel === 1 ? 'Cerrar y volver a existencias por cliente' : 'Cerrar y volver al nivel anterior'} aria-label="Cerrar y volver" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {errorReporte && (
        <Card role="alert" className="flex items-center gap-3 border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">
          <p className="flex-1">{errorReporte}</p>
          <button type="button" onClick={() => setErrorReporte(null)} aria-label="Cerrar error del reporte" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </Card>
      )}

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

      {hecho && (
        <Card className="flex items-start gap-3 border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <p className="flex-1">
            Remisión <strong>TBB{hecho.tbb}</strong>: {fmtEntero(hecho.canastillas)} canastilla(s) · {fmtEntero(hecho.etiquetas)} etiquetas · {kg2.format(hecho.kg)} kg trasladadas de {hecho.origen} a <strong>{hecho.destino}</strong>.
            {hecho.cambiaDueno && ' La existencia ahora es del cliente de la bodega destino.'}
          </p>
          <button type="button" onClick={() => setHecho(null)} aria-label="Cerrar aviso" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </Card>
      )}

      <Card className="overflow-hidden">
        {q.isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : q.isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la existencia. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : nivel === 1 ? (
          <Bodegas d={bodegas.data!} />
        ) : nivel === 2 ? (
          <Productos d={productos.data!} />
        ) : nivel === 3 ? (
          <Ordenes d={ordenes.data!} />
        ) : (
          <Canastillas d={canastillas.data!} />
        )}
      </Card>
    </div>
  );
}

function Bodegas({ d }: { d: NonNullable<ReturnType<typeof useInvBodegas>['data']> }) {
  if (!d.bodegas.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">No hay productos en existencia en ninguna bodega.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Bodega</th>
            <th>Cliente dueño</th>
            <th className="text-right">Productos</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.bodegas.map((b, k) => (
            <tr key={b.bodegaId} className={tr}>
              <td className="text-muted-foreground">{pad(k + 1, d.bodegas.length)}</td>
              <td>
                <Link to={`${RUTA_GENERAL_BODEGAS}/${b.bodegaId}`} className={cn(filtro, 'mr-2')} title={`Productos en ${b.bodega}`} aria-label={`Ver productos en ${b.bodega}`}>
                  <Filter className="size-4" />
                </Link>
                {b.code} - {b.bodega}
              </td>
              <td className="text-muted-foreground">{b.cliente}</td>
              <td className="text-right">{fmtEntero(b.productos)}</td>
              <td className="text-right">{fmtEntero(b.unidades)}</td>
              <td className="text-right font-semibold">{kg2.format(b.kg)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={3} className="text-right">
              Totales · {fmtEntero(d.totales.bodegas)} bodegas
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

function Productos({ d }: { d: NivelProductosBodega }) {
  if (!d.productos.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">La bodega {nombreBodega(d.bodega)} no tiene productos en existencia.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Producto</th>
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
                <Link to={`${RUTA_GENERAL_BODEGAS}/${d.bodega.id}/${encodeURIComponent(p.codigo)}`} className={cn(filtro, 'mr-2')} title={`Órdenes de ${p.producto}`} aria-label={`Ver órdenes de ${p.producto}`}>
                  <Filter className="size-4" />
                </Link>
                {p.codigo} - {p.producto}
              </td>
              <td className="text-right">{fmtEntero(p.ordenes)}</td>
              <td className="text-right">{fmtEntero(p.unidades)}</td>
              <td className="text-right font-semibold">{kg2.format(p.kg)}</td>
              <td>{p.proximoVencimiento ? fmtFecha(p.proximoVencimiento) : '—'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={2} className="text-right">
              Totales · {fmtEntero(d.totales.productos)} productos · {fmtEntero(d.totales.canastillas)} canastillas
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

function Ordenes({ d }: { d: NonNullable<ReturnType<typeof useInvOrdenesBodega>['data']> }) {
  if (!d.ordenes.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">La bodega ya no tiene existencia de {d.producto.nombre}.</p>;
  const conRef = d.ordenes.some((o) => o.ref);
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Orden No.</th>
            {conRef && <th>Ref.</th>}
            <th>Desposte</th>
            <th>Origen</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th>Fec. sacrificio</th>
            <th>Fec. proceso</th>
            <th>Fec. empaque / recibo</th>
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
                  <Link to={`${RUTA_GENERAL_BODEGAS}/${d.bodega.id}/${encodeURIComponent(d.producto.codigo)}/${o.orden}`} className={cn(filtro, 'mr-2')} title={`Canastillas de la ${o.orden}`} aria-label={`Ver canastillas de la ${o.orden}`}>
                    <Filter className="size-4" />
                  </Link>
                  {o.orden}
                </td>
                {conRef && <td>{o.ref ?? '—'}</td>}
                <td className="max-w-56 truncate" title={o.ordenCliente}>
                  {o.ordenCliente}
                </td>
                <td className="text-muted-foreground">{TIPO_EXISTENCIA[o.tipo]}</td>
                <td className="text-right">{fmtEntero(o.unidades)}</td>
                <td className="text-right font-semibold">{kg2.format(o.kg)}</td>
                <td>{o.fechaSacrificio ? fmtFecha(o.fechaSacrificio) : '—'}</td>
                <td>{o.fechaProceso ? fmtFecha(o.fechaProceso) : '—'}</td>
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
            <td colSpan={conRef ? 5 : 4} className="text-right">
              Totales · {fmtEntero(d.totales.ordenes)} órdenes
            </td>
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(d.totales.kg)}</td>
            <td colSpan={6} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Canastillas({ d }: { d: NivelCanastillasBodega }) {
  if (!d.canastillas.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">La {d.orden} ya no tiene {d.producto.nombre} en esta bodega.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Orden No.</th>
            <th>QR · barcode</th>
            <th>Origen</th>
            <th className="text-right">Etiquetas</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th>Fec. vencimiento</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.canastillas.map((c, k) => {
            const e = estadoVencimiento(c.dias);
            return (
              <tr key={c.canastillaId ?? `suelta-${k}`} className={tr}>
                <td className="text-muted-foreground">{pad(k + 1, d.canastillas.length)}</td>
                <td>{d.orden}</td>
                <td className="font-mono font-semibold">
                  {c.canastilla ?? <span className="font-sans font-normal text-muted-foreground">{c.tipo === 'posta' ? 'Recibo en posta (sin canastilla)' : 'Etiquetas sueltas (a granel)'}</span>}
                  {c.otrosProductos && (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 font-sans text-[11px] font-semibold text-amber-900" title="La canastilla lleva otros productos; si se traslada van con ella">
                      +{c.otrosProductos.etiquetas} de otro producto · {kg2.format(c.otrosProductos.kg)} kg
                    </span>
                  )}
                </td>
                <td className="text-muted-foreground">{TIPO_EXISTENCIA[c.tipo]}</td>
                <td className="text-right">{fmtEntero(c.etiquetas)}</td>
                <td className="text-right">{fmtEntero(c.unidades)}</td>
                <td className="text-right font-semibold">{kg2.format(c.kg)}</td>
                <td>{c.fechaVencimiento ? fmtFecha(c.fechaVencimiento) : '—'}</td>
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
              Totales · {fmtEntero(d.totales.canastillas)} canastillas
            </td>
            <td />
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(d.totales.kg)}</td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Traslado de canastillas entre bodegas: una canastilla o todas, a una bodega de cualquier cliente. */
function TrasladoDialog({ abierto, d, onCerrar, onHecho }: { abierto: boolean; d: NivelCanastillasBodega; onCerrar: () => void; onHecho: (h: TrasladoHecho) => void }) {
  const destinos = useBodegasDestino(abierto);
  const trasladar = useTrasladarCanastillas();
  const [seleccion, setSeleccion] = useState<'todas' | string>('todas');
  const [destinoId, setDestinoId] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setSeleccion('todas');
    setDestinoId('');
    setObservaciones('');
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !trasladar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto) return null;
  const trasladables = d.canastillas.filter((c) => c.trasladable && c.canastillaId);
  const elegidas = seleccion === 'todas' ? trasladables : trasladables.filter((c) => c.canastillaId === seleccion);
  const destino = destinos.data?.find((b) => b.id === destinoId) ?? null;
  const kgElegidos = elegidas.reduce((s, c) => s + c.kg + (c.otrosProductos?.kg ?? 0), 0);
  const otros = elegidas.reduce((s, c) => s + (c.otrosProductos?.etiquetas ?? 0), 0);
  const puedeGuardar = elegidas.length > 0 && !!destino && destino.id !== d.bodega.id && !trasladar.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar || !destino) return;
    setError(null);
    try {
      const h = await trasladar.mutateAsync({ origenBodegaId: d.bodega.id, destinoBodegaId: destino.id, canastillas: elegidas.map((c) => ({ id: c.canastillaId!, tipo: c.tipo })), observaciones: observaciones.trim() || undefined });
      onHecho(h);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo hacer el traslado.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !trasladar.isPending && onCerrar()}>
      <form onSubmit={guardar} role="dialog" aria-modal aria-labelledby="traslado-titulo" className="scrollbar-app max-h-full w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <ArrowRightLeft className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="traslado-titulo" className="text-base font-semibold">
              Traslado de canastillas entre bodegas
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Las canastillas se mueven completas (con todo lo que llevan) y queda la remisión TBB. Si la bodega destino es de otro cliente, la existencia pasa a ser de ese cliente.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={trasladar.isPending}>
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Orden No." htmlFor="tr-orden">
            <Input id="tr-orden" readOnly tabIndex={-1} value={d.orden} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Proveedor (desposte)" htmlFor="tr-proveedor">
            <Input id="tr-proveedor" readOnly tabIndex={-1} value={d.ordenCliente ?? '—'} className={bloqueado} />
          </Campo>
          <Campo etiqueta="Producto" htmlFor="tr-producto" className="sm:col-span-2">
            <Input id="tr-producto" readOnly tabIndex={-1} value={`${d.producto.codigo} - ${d.producto.nombre}`} className={cn(bloqueado, 'text-primary')} />
          </Campo>
          <Campo etiqueta={`Origen · ${nombreBodega(d.bodega)} (${d.bodega.cliente.concepto})`} htmlFor="tr-canastilla">
            <Select id="tr-canastilla" value={seleccion} onChange={(e) => setSeleccion(e.target.value)}>
              <option value="todas">Todas las canastillas ({trasladables.length})</option>
              {trasladables.map((c) => (
                <option key={c.canastillaId!} value={c.canastillaId!}>
                  {c.canastilla} ({kg2.format(c.kg)} kg{c.otrosProductos ? ` + ${kg2.format(c.otrosProductos.kg)} kg de otros` : ''})
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="Destino (cliente - bodega)" htmlFor="tr-destino">
            <Combobox
              id="tr-destino"
              value={destinoId}
              onChange={setDestinoId}
              options={(destinos.data ?? []).filter((b) => b.id !== d.bodega.id).map((b) => ({ value: b.id, label: `${b.cliente} - ${b.code} ${b.nombre}` }))}
              placeholder={destinos.isLoading ? 'Cargando bodegas…' : 'Escribe el cliente o la bodega'}
              emptyText="Ninguna bodega coincide"
            />
          </Campo>
          <Campo etiqueta="Observaciones (opcional)" htmlFor="tr-obs" className="sm:col-span-2">
            <Input id="tr-obs" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} autoComplete="off" />
          </Campo>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Se trasladan {fmtEntero(elegidas.length)} canastilla(s) · {kg2.format(kgElegidos)} kg{otros ? ` (incluye ${otros} etiqueta(s) de otros productos que van en las mismas canastillas)` : ''}
            {destino ? ` a ${destino.cliente} - ${destino.code} ${destino.nombre}${destino.clienteId !== d.bodega.cliente.id ? ' · cambia de dueño' : ''}.` : '.'}
          </p>
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
              {error}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={trasladar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {trasladar.isPending && <LoaderCircle className="animate-spin" />}
            Trasladar
          </Button>
        </div>
      </form>
    </div>
  );
}
