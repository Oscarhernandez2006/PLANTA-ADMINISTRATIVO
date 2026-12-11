import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Truck, X } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/auth-context';
import { useDetalleDCPosta } from './api';
import { generarDespachoPostaDetalladoExcel } from './despacho-posta-export';
import { CuerpoProductos } from './InformeProductosDetallePage';

/**
 * Modal con el detalle de una orden de traslado de M.P. a proceso (OT): la misma vista del
 * Informe productos (empaque por empaque, lote de origen y totales) y la descarga en Excel con el
 * diseño de los reportes de despacho. Lo abre el Informe de acondicionamiento desde el título
 * "Orden de traslado de M.P. (postas) a sala No. OTn".
 */
export function ModalTrasladoOT({ otId, onCerrar }: { otId: string | null; onCerrar: () => void }) {
  const abierto = !!otId;
  const { data, isLoading, isError } = useDetalleDCPosta(otId ?? undefined);
  const { user } = useAuth();
  const [descargando, setDescargando] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    const previo = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      previo?.focus();
    };
  }, [abierto, onCerrar]);

  if (!abierto) return null;

  const titulo = data ? `Despacho de M.P. a proceso ${data.orden}` : 'Orden de traslado';
  const excel = async () => {
    if (!data) return;
    setDescargando(true);
    try {
      const r = await generarDespachoPostaDetalladoExcel(data, user?.fullName ?? '');
      const a = document.createElement('a');
      a.href = r.url;
      a.download = r.nombre;
      a.click();
      setTimeout(() => URL.revokeObjectURL(r.url), 10_000);
    } finally {
      setDescargando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div ref={ref} role="dialog" aria-modal aria-label={titulo} tabIndex={-1} className="flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl focus-visible:outline-none">
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
          <Truck className="size-5 shrink-0 text-muted-foreground" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" title={titulo}>
            {titulo}
          </h2>
          <Button variant="default" size="sm" onClick={() => void excel()} disabled={!data || descargando} title="Descargar el traslado empaque por empaque en Excel">
            {descargando ? <LoaderCircle className="animate-spin" /> : <IconoArchivo letra="X" className="size-4" />} Excel
          </Button>
          <Button variant="outline" size="sm" onClick={onCerrar} aria-label="Cerrar">
            <X /> <span className="hidden sm:inline">Cerrar</span>
          </Button>
        </div>
        <div className="scrollbar-app min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          {isLoading && (
            <div className="flex h-40 items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-6 animate-spin" />
            </div>
          )}
          {isError && <p className="px-5 py-6 text-sm text-destructive">No se encontró la orden de traslado o no se pudo cargar.</p>}
          {data && (
            <div className="flex flex-col gap-4">
              <CuerpoProductos r={data} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
