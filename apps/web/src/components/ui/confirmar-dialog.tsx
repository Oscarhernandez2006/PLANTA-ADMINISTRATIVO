import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoaderCircle, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Confirmación modal sin PIN (Cancelar / acción). `onConfirmar` devuelve el mensaje de error a
 * mostrar, o null si todo salió bien (entonces el diálogo se cierra).
 */
export function ConfirmarDialog({
  abierto,
  titulo,
  descripcion,
  accion = 'Confirmar',
  destructiva = false,
  onCerrar,
  onConfirmar,
}: {
  abierto: boolean;
  titulo: string;
  descripcion: ReactNode;
  accion?: string;
  destructiva?: boolean;
  onCerrar: () => void;
  onConfirmar: () => Promise<string | null>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const botonRef = useRef<HTMLButtonElement>(null);
  const onCerrarRef = useRef(onCerrar);
  onCerrarRef.current = onCerrar;

  useEffect(() => {
    if (!abierto) return;
    setError(null);
    setEnviando(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrarRef.current();
    document.addEventListener('keydown', onKey);
    const previo = document.activeElement as HTMLElement | null;
    setTimeout(() => botonRef.current?.focus(), 0);
    return () => {
      document.removeEventListener('keydown', onKey);
      previo?.focus();
    };
  }, [abierto]);

  if (!abierto) return null;

  const confirmar = async () => {
    if (enviando) return;
    setEnviando(true);
    setError(null);
    const msg = await onConfirmar();
    setEnviando(false);
    if (msg) setError(msg);
    else onCerrar();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !enviando && onCerrar()}>
      <div role="dialog" aria-modal aria-labelledby="confirmar-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-md overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className={cn('hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex', destructiva ? 'bg-red-100 text-red-700' : 'bg-primary/10 text-primary')}>
            <TriangleAlert className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="confirmar-dialog-titulo" className="text-base font-semibold">
              {titulo}
            </h2>
            <div className="mt-1 text-sm text-muted-foreground">{descripcion}</div>
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Button>
          <Button ref={botonRef} type="button" onClick={() => void confirmar()} disabled={enviando} className={cn(destructiva && 'bg-red-600 text-white hover:bg-red-700')}>
            {enviando && <LoaderCircle className="animate-spin" />}
            {accion}
          </Button>
        </div>
      </div>
    </div>
  );
}
