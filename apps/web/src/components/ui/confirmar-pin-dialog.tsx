import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * Confirmación modal de una acción que requiere el PIN de un supervisor o autorizador (p. ej.
 * eliminar una etiqueta del inventario). `onConfirmar` recibe el PIN y devuelve el mensaje de
 * error a mostrar, o null si todo salió bien (entonces el diálogo se cierra).
 */
export function ConfirmarPinDialog({
  abierto,
  titulo,
  descripcion,
  accion = 'Confirmar',
  destructiva = false,
  motivo: conMotivo,
  onCerrar,
  onConfirmar,
}: {
  abierto: boolean;
  titulo: string;
  descripcion: ReactNode;
  accion?: string;
  destructiva?: boolean;
  /** Pide además un motivo obligatorio (mínimo 5 letras) que se entrega con el PIN. */
  motivo?: { etiqueta?: string; placeholder?: string } | boolean;
  onCerrar: () => void;
  onConfirmar: (pin: string, motivo: string) => Promise<string | null>;
}) {
  const [pin, setPin] = useState('');
  const [motivo, setMotivo] = useState('');
  const pideMotivo = !!conMotivo;
  const opcionesMotivo = typeof conMotivo === 'object' ? conMotivo : {};
  const motivoOk = !pideMotivo || motivo.trim().length >= 5;
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCerrarRef = useRef(onCerrar);
  onCerrarRef.current = onCerrar;

  // Solo al abrir: si dependiera de `onCerrar` (que suele ser una función nueva en cada render del
  // padre) el efecto se repetiría y borraría el PIN y el mensaje de error mientras el diálogo está abierto.
  useEffect(() => {
    if (!abierto) return;
    setPin('');
    setMotivo('');
    setError(null);
    setEnviando(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrarRef.current();
    document.addEventListener('keydown', onKey);
    const previo = document.activeElement as HTMLElement | null;
    setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      document.removeEventListener('keydown', onKey);
      previo?.focus();
    };
  }, [abierto]);

  if (!abierto) return null;

  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length < 4 || !motivoOk || enviando) return;
    setEnviando(true);
    setError(null);
    const msg = await onConfirmar(pin, motivo.trim());
    setEnviando(false);
    if (msg) {
      setError(msg);
      setPin('');
      inputRef.current?.focus();
    } else onCerrar();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !enviando && onCerrar()}>
      <form onSubmit={confirmar} role="dialog" aria-modal aria-labelledby="pin-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-md overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className={cn('hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex', destructiva ? 'bg-red-100 text-red-700' : 'bg-primary/10 text-primary')}>
            <ShieldCheck className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="pin-dialog-titulo" className="text-base font-semibold">
              {titulo}
            </h2>
            <div className="mt-1 text-sm text-muted-foreground">{descripcion}</div>
          </div>
        </div>
        {pideMotivo && (
          <label className="mt-4 flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            {opcionesMotivo.etiqueta ?? 'Motivo (obligatorio)'}
            <Input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder={opcionesMotivo.placeholder ?? 'Ej.: empaque roto, producto en mal estado'} autoComplete="off" />
          </label>
        )}
        <label className="mt-4 flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          PIN del supervisor o autorizador
          <Input ref={inputRef} type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))} className="h-11 font-mono text-lg tracking-[0.4em]" aria-invalid={!!error} />
        </label>
        {error && (
          <p role="alert" className="mt-2 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pin.length < 4 || !motivoOk || enviando} className={cn(destructiva && 'bg-red-600 text-white hover:bg-red-700')}>
            {enviando && <LoaderCircle className="animate-spin" />}
            {accion}
          </Button>
        </div>
      </form>
    </div>
  );
}
