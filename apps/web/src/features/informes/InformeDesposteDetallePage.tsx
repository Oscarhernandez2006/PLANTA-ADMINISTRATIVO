import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, FileText, LoaderCircle, Lock, LockOpen, Paperclip, RefreshCw, Truck } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { useInformeProduccion, type InformeProduccion } from './api';
import { TIPOS, cfg, consecutivo, lote, trasladoNo, type TipoInforme } from './tipo-informe';
import { generarInformeProduccionExcel, generarInformeProduccionPdf } from './informe-produccion-export';
import type { HojaSacrificio } from './sacrificio-excel';
import { VistaHoja } from './VistaHoja';
import { PreparacionTiendas } from './PreparacionTiendas';
import { ModalTrasladoOT } from '@/features/despacho/ModalTrasladoOT';

/* Informe de producción de una OP (icono de la hoja en Informe desposte): lo que entró por la
 * orden de traslado de M.P. a sala y el consolidado de lo que salió del desposte por producto,
 * con canastillas cerradas, unidades, kg, % sobre la entrada, totales y merma. */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtKg = (n: number | null | undefined) => (n == null ? '—' : kg2.format(n));
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const pad2 = (n: number) => String(n).padStart(2, '0');
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export const InformeDesposteDetallePage = () => <DetalleInforme tipo="desposte" />;
export const InformeAcondicionamientoDetallePage = () => <DetalleInforme tipo="acondicionamiento" />;

const capitalizar = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

function DetalleInforme({ tipo }: { tipo: TipoInforme }) {
  const c = TIPOS[tipo];
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useInformeProduccion(tipo, id);
  const { user } = useAuth();
  const [preparacion, setPreparacion] = useState(false);
  // OT abierta en el modal (Informe de acondicionamiento → título de la orden de traslado).
  const [otModal, setOtModal] = useState<string | null>(null);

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
  const verPdf = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await generarInformeProduccionPdf(data, user?.fullName ?? '');
      setPdf({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: `${capitalizar(c.reporte)} · ${consecutivo(data)}` });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await generarInformeProduccionExcel(data, user?.fullName ?? '');
      setPdf({ url, nombre, hoja, titulo: `${capitalizar(c.reporte)} · Excel · ${consecutivo(data)}` });
    } finally {
      setGenerando(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <FileText className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to={c.ruta} className="hover:underline">
                {c.titulo}
              </Link>
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Informe de producción {data ? consecutivo(data) : ''}</h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Archivos del informe" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonBarra(true)}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          {c.preparacion && (
            <button type="button" title="Preparación: canales por tienda" aria-label="Preparación: canales por tienda" aria-pressed={preparacion} onClick={() => setPreparacion((v) => !v)} disabled={!data} className={cn(botonBarra(!!data), preparacion && 'bg-accent text-foreground')}>
              <Paperclip className="size-6" />
            </button>
          )}
          <button type="button" title={`${c.reporte} en PDF`} aria-label={`${c.reporte} en PDF`} onClick={() => void verPdf()} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title={`${c.reporte} en Excel`} aria-label={`${c.reporte} en Excel`} onClick={() => void verExcel()} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="X" />
          </button>
        </div>
        <Link to={c.ruta} title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de producción o no se pudo cargar.</Card>}
      {data && id && c.preparacion && <PreparacionTiendas opId={id} abierto={preparacion} onCerrar={() => setPreparacion(false)} />}
      {data && <Cuerpo r={data} tipo={tipo} onVerOT={setOtModal} />}
      <ModalTrasladoOT otId={otModal} onCerrar={() => setOtModal(null)} />
    </div>
  );
}

function Cuerpo({ r, tipo, onVerOT }: { r: InformeProduccion; tipo: TipoInforme; onVerOT?: (otId: string) => void }) {
  const t = r.totales;
  return (
    <>
      <Card className="overflow-hidden">
        <dl className="grid divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Cliente" valor={r.clienteNit ? `${r.clienteNit} - ${r.cliente}` : r.cliente} />
          <Dato etiqueta="Producto terminado" valor={r.productoTerminado} destacado />
        </dl>
      </Card>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Consecutivo" valor={consecutivo(r)} destacado />
          <Dato etiqueta="Fecha de sacrificio" valor={r.fechasSacrificio.map(fmtFecha).join(', ') || '—'} />
          <Dato etiqueta="Fecha de ingreso" valor={fmtFecha(r.fechaIngreso)} />
          <Dato etiqueta="Lote" valor={lote(r)} />
          <Dato
            etiqueta="Estado"
            valor={
              <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', r.cerrada ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
                {r.cerrada ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                {r.cerrada ? 'Finalizada' : 'Activa'}
              </span>
            }
          />
        </dl>
      </Card>

      <Card className="overflow-hidden">
        {tipo === 'desposte' ? (
          <Link to={`${TIPOS.desposte.ruta}/${r.id}/traslado`} title="Ver la orden de traslado canal por canal (como en Canal Fría)" className="flex w-full items-center justify-center gap-2 border-b border-border bg-muted/50 px-4 py-2.5 text-center text-sm font-semibold text-primary underline-offset-4 hover:bg-muted hover:underline">
            <Truck className="size-4" /> Orden de traslado de M.P. ({cfg(r).materiaPrima}) a sala No. {trasladoNo(r)}
          </Link>
        ) : r.odId ? (
          <button type="button" onClick={() => onVerOT?.(r.odId!)} title="Ver el traslado empaque por empaque y descargarlo en Excel" className="flex w-full items-center justify-center gap-2 border-b border-border bg-muted/50 px-4 py-2.5 text-center text-sm font-semibold text-primary underline-offset-4 hover:bg-muted hover:underline">
            <Truck className="size-4" /> Orden de traslado de M.P. ({cfg(r).materiaPrima}) a sala No. {trasladoNo(r)}
          </button>
        ) : (
          <h2 className="border-b border-border bg-muted/50 px-4 py-2.5 text-center text-sm font-semibold">Orden de traslado de M.P. ({cfg(r).materiaPrima}) a sala No. {trasladoNo(r)}</h2>
        )}
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th className="w-14">No.</th>
                <th className="w-24">Código</th>
                <th>Producto</th>
                <th className="w-28">Piezas</th>
                <th className="w-32">Cant. (kg)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-center tabular-nums">
              {r.traslado.map((x, i) => (
                <tr key={`${x.codigo}-${x.producto}`} className="[&>td]:px-3 [&>td]:py-2">
                  <td>{pad2(i + 1)}</td>
                  <td>{x.codigo}</td>
                  <td>{x.producto}</td>
                  <td>{fmtEntero(x.piezas)}</td>
                  <td>{fmtKg(x.kg)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-border bg-muted/30 text-center text-sm font-semibold tabular-nums">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td colSpan={3} className="text-right">
                  Totales
                </td>
                <td>{fmtEntero(r.totalesTraslado.piezas)}</td>
                <td>{fmtKg(r.totalesTraslado.kg)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <h2 className="border-b border-border bg-muted/50 px-4 py-2.5 text-center text-sm font-semibold">Orden de producción (pesaje y etiquetado) No. {lote(r)}</h2>
        {r.produccion.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Esta orden aún no tiene producto etiquetado.</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-center text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th className="w-14">No.</th>
                  <th className="w-24">Código</th>
                  <th>Producto</th>
                  <th className="w-28">Canastillas</th>
                  <th className="w-24">Unds</th>
                  <th className="w-32">Cant. (kg)</th>
                  <th className="w-24">Rnd (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-center tabular-nums">
                {r.produccion.map((p, i) => (
                  <tr key={p.codigo} className="hover:bg-accent/60 [&>td]:px-3 [&>td]:py-1.5">
                    <td>{pad2(i + 1)}</td>
                    <td>{p.codigo}</td>
                    <td>{p.producto}</td>
                    <td>{fmtEntero(p.canastillas)}</td>
                    <td>{fmtEntero(p.unds)}</td>
                    <td>{fmtKg(p.kg)}</td>
                    <td>{fmtKg(p.rnd)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-border bg-muted/30 text-center text-sm font-semibold tabular-nums">
                <tr className="[&>td]:px-3 [&>td]:py-2.5">
                  <td colSpan={3} className="text-right">
                    Totales
                  </td>
                  <td>{fmtEntero(t.canastillas)}</td>
                  <td>{fmtEntero(t.unds)}</td>
                  <td>{fmtKg(t.kg)}</td>
                  <td>
                    <span className="block text-xs text-muted-foreground">Merma</span>
                    <span className={cn(t.mermaKg < 0 ? 'text-[oklch(0.5_0.16_30)]' : 'text-primary')}>
                      {t.mermaKg >= 0 ? '+' : ''}
                      {fmtKg(t.mermaKg)} kg | {t.mermaPct == null ? '—' : `${t.mermaPct >= 0 ? '+' : ''}${fmtKg(t.mermaPct)} %`}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Canastillas = canastillas cerradas · Unds = unidades etiquetadas (empaques al vacío o canastillas a granel) · Rnd = kg del producto sobre los kg que entraron a sala · Merma = kg etiquetados − kg de entrada.
        </p>
      </Card>
    </>
  );
}
