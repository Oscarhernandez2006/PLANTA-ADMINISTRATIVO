import { cn } from '@/lib/utils';
import type { OrdenBeneficioStatus } from './api';

/* Piezas comunes de los formularios de órdenes de beneficio (Registrar y Editar). */

export const ESTADOS_OB: { value: OrdenBeneficioStatus; label: string; descripcion: string }[] = [
  { value: 'activo', label: 'Activo', descripcion: 'guía abierta' },
  { value: 'inactivo', label: 'Inactivo', descripcion: 'guía cerrada' },
];

// Campo que el sistema fija: se ve como los demás (sin gris) pero no se puede editar.
export const bloqueado = 'cursor-default select-text focus-visible:ring-0 [&::-webkit-calendar-picker-indicator]:hidden';

export function Campo({ etiqueta, htmlFor, children, className }: { etiqueta: string; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted-foreground">
        {etiqueta}
      </label>
      {children}
    </div>
  );
}

export const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};

export const botonIcono =
  'flex size-10 items-center justify-center rounded-lg text-foreground/80 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
