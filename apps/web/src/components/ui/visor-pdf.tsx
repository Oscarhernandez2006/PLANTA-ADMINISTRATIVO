import { useEffect, useRef, type ReactNode } from 'react';
import { Download, ExternalLink, FileText, LoaderCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface DocumentoPdf {
  /** URL de objeto (blob) del archivo generado. */
  url: string;
  nombre: string;
}

/**
 * Vista previa de un archivo generado en el navegador: lo muestra dentro de un diálogo y deja
 * descargarlo o cerrarlo. Por defecto incrusta el PDF; con `contenido` muestra en su lugar una
 * vista propia (p. ej. la cuadrícula de un Excel). Escape cierra; el foco entra al diálogo al abrir.
 */
export function VisorPdf({
  documento,
  cargando,
  titulo,
  contenido,
  acciones,
  onCerrar,
}: {
  documento: DocumentoPdf | null;
  cargando: boolean;
  titulo: string;
  contenido?: ReactNode;
  /** Botones extra en la barra (p. ej. "Guardar en la guía"). */
  acciones?: ReactNode;
  onCerrar: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const abierto = cargando || !!documento;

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

  const descargar = () => {
    if (!documento) return;
    const a = document.createElement('a');
    a.href = documento.url;
    a.download = documento.nombre;
    a.click();
  };
  const abrir = () => documento && window.open(documento.url, '_blank', 'noopener');
  // Android Chrome y otros móviles no incrustan PDF en un iframe: se ofrece abrirlo en una pestaña.
  const puedeIncrustar = typeof navigator.pdfViewerEnabled === 'boolean' ? navigator.pdfViewerEnabled : true;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div ref={ref} role="dialog" aria-modal aria-label={titulo} tabIndex={-1} className="flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl focus-visible:outline-none">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
          <h2 className="min-w-0 flex-1 basis-full truncate text-sm font-semibold sm:basis-auto" title={titulo}>
            {titulo}
          </h2>
          {!contenido && (
            <Button variant="outline" size="sm" onClick={abrir} disabled={!documento} title="Abrir en una pestaña nueva">
              <ExternalLink /> <span className="hidden sm:inline">Abrir</span>
            </Button>
          )}
          {acciones}
          <Button variant="default" size="sm" onClick={descargar} disabled={!documento}>
            <Download /> Descargar
          </Button>
          <Button variant="outline" size="sm" onClick={onCerrar} aria-label="Cerrar vista previa" className="ml-auto sm:ml-0">
            <X /> <span className="hidden sm:inline">Cerrar</span>
          </Button>
        </div>
        <div className="min-h-0 flex-1 bg-muted">
          {documento ? (
            (contenido ??
            (puedeIncrustar ? (
              <iframe title={titulo} src={`${documento.url}#toolbar=0&navpanes=0`} className="h-full w-full" />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
                <FileText className="size-12 text-muted-foreground" />
                <div>
                  <p className="text-sm font-semibold">{documento.nombre}</p>
                  <p className="mt-1 text-sm text-muted-foreground">Este navegador no muestra el PDF aquí dentro. Ábrelo en una pestaña o descárgalo.</p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={abrir}>
                    <ExternalLink /> Abrir el PDF
                  </Button>
                  <Button variant="outline" onClick={descargar}>
                    <Download /> Descargar
                  </Button>
                </div>
              </div>
            )))
          ) : (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-6 animate-spin" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
