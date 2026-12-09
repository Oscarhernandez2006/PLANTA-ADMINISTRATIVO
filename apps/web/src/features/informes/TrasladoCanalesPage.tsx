import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, LoaderCircle, RefreshCw, Truck } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { useTrasladoOD } from '@/features/despacho/api';
import { CuerpoCanales } from '@/features/despacho/InformeCanalDetallePage';
import { generarTrasladoCanalesExcel, generarTrasladoCanalesPdf } from '@/features/despacho/informe-canales-export';
import type { HojaSacrificio } from './sacrificio-excel';
import { VistaHoja } from './VistaHoja';
import { TIPOS } from './tipo-informe';

/* Informe desposte → Informe de producción → "Orden de traslado de M.P. (canales) a sala No. ODn":
 * la OD canal por canal con el mismo diseño y los mismos reportes (PDF/Excel "Reporte de traslado
 * de canales") del detalle de Canal Fría, como se veía en la app de escritorio. */

const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');

export function TrasladoCanalesPage() {
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useTrasladoOD(id);
  const { user } = useAuth();
  const volver = `${TIPOS.desposte.ruta}/${id}`;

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
  const generar = async (fn: () => Promise<{ doc?: { output: (t: 'blob') => Blob }; url?: string; nombre: string; hoja?: HojaSacrificio }>, titulo: string) => {
    if (!data) return;
    setGenerando(true);
    try {
      const r = await fn();
      setPdf({ url: r.url ?? URL.createObjectURL(r.doc!.output('blob')), nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${data.orden}` });
    } finally {
      setGenerando(false);
    }
  };
  const operario = user?.fullName ?? '';

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Truck className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to={volver} className="hover:underline">
                Informe de producción {data ? `OP${data.op}-${data.orden}` : ''}
              </Link>
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Traslado de canales a sala {data?.orden ?? ''}</h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Reportes de la orden de traslado" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonBarra(true)}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          <button type="button" title="Reporte de traslado de canales (PDF)" aria-label="Reporte de traslado de canales en PDF" onClick={() => void generar(() => generarTrasladoCanalesPdf(data!, operario), 'Reporte de traslado de canales')} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title="Reporte de traslado de canales (Excel)" aria-label="Reporte de traslado de canales en Excel" onClick={() => void generar(() => generarTrasladoCanalesExcel(data!, operario), 'Reporte de traslado de canales · Excel')} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="X" />
          </button>
        </div>
        <Link to={volver} title="Volver al informe de producción" aria-label="Volver al informe de producción" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de traslado o no se pudo cargar.</Card>}
      {data && data.piezas.length === 0 && <Card className="px-5 py-6 text-sm text-muted-foreground">Todavía no se ha pistoleado ninguna canal a la {data.orden} en Canal Fría.</Card>}
      {data && <CuerpoCanales r={data} />}
    </div>
  );
}
