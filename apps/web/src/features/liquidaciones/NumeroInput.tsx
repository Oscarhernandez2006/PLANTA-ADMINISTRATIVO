import { forwardRef, useEffect, useState, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/*
 * Campo numérico para digitar rápido: punto de miles mientras se escribe (8.800), coma decimal
 * (7.600,5), selecciona todo al entrar para sobrescribir y Enter salta al siguiente campo marcado
 * con `data-campo` (en el orden de la pantalla).
 */

const formato = (decimales: number) => new Intl.NumberFormat('es-CO', { maximumFractionDigits: decimales });

/** Texto digitado → número: los puntos son miles y la coma es el decimal. */
export function leerNumero(s: string): number | null {
  const limpio = s.replace(/\./g, '').replace(/[^\d,]/g, '').replace(',', '.');
  if (!limpio || limpio === '.') return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** Enfoca el siguiente campo `data-campo` de la pantalla (para Enter). */
export function siguienteCampo(actual: HTMLElement) {
  const campos = [...document.querySelectorAll<HTMLElement>('[data-campo]:not([disabled])')];
  const i = campos.indexOf(actual);
  const sig = campos[i + 1];
  if (sig) {
    sig.focus();
    if (sig instanceof HTMLInputElement) sig.select();
  } else actual.blur();
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'prefix'> & {
  value: number | null;
  onChange: (v: number | null) => void;
  decimales?: number;
  prefijo?: string;
  sufijo?: string;
  grande?: boolean;
};

export const NumeroInput = forwardRef<HTMLInputElement, Props>(function NumeroInput({ value, onChange, decimales = 0, prefijo, sufijo, grande, className, onFocus, onBlur, onKeyDown, ...rest }, ref) {
  const fmt = (v: number | null) => (v == null ? '' : formato(decimales).format(v));
  const [texto, setTexto] = useState(() => fmt(value));
  const [foco, setFoco] = useState(false);

  useEffect(() => {
    if (!foco) setTexto(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, foco, decimales]);

  const cambiar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const crudo = el.value;
    if (decimales > 0) {
      const t = crudo.replace(/[^\d.,]/g, '');
      setTexto(t);
      onChange(leerNumero(t));
      return;
    }
    // Enteros (pesos): se reescribe con puntos de miles conservando la posición del cursor.
    const digitos = crudo.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    const pos = el.selectionStart ?? crudo.length;
    const antes = crudo.slice(0, pos).replace(/\D/g, '').length;
    const nuevo = digitos ? formato(0).format(Number(digitos)) : '';
    setTexto(nuevo);
    onChange(digitos ? Number(digitos) : null);
    let p = 0;
    for (let n = 0; p < nuevo.length && n < antes; p++) if (/\d/.test(nuevo[p])) n++;
    requestAnimationFrame(() => el.setSelectionRange(p, p));
  };

  return (
    <div className={cn('relative flex items-center', className)}>
      {prefijo && <span className={cn('pointer-events-none absolute left-3 text-muted-foreground', grande ? 'text-base' : 'text-sm')}>{prefijo}</span>}
      <input
        ref={ref}
        data-campo
        inputMode="decimal"
        autoComplete="off"
        value={texto}
        onChange={cambiar}
        onFocus={(e) => {
          setFoco(true);
          e.target.select();
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFoco(false);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            siguienteCampo(e.currentTarget);
          }
          onKeyDown?.(e);
        }}
        className={cn(
          'w-full rounded-lg border border-input bg-background text-right font-semibold tabular-nums shadow-sm transition-colors placeholder:font-normal placeholder:text-muted-foreground/60 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
          grande ? 'h-12 text-lg' : 'h-9 text-sm',
          prefijo ? (grande ? 'pl-8' : 'pl-7') : 'pl-3',
          sufijo ? (grande ? 'pr-11' : 'pr-9') : 'pr-3',
        )}
        {...rest}
      />
      {sufijo && <span className={cn('pointer-events-none absolute right-3 text-muted-foreground', grande ? 'text-sm' : 'text-xs')}>{sufijo}</span>}
    </div>
  );
});
