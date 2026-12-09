import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Building2, MapPinned, Store, Users, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { RUTA_CLIENTES, RUTA_PUNTOS_ENVIO, RUTA_TIENDAS } from './api';

/* Piezas comunes del módulo 10. Proveedores / Clientes: cabecera con las tres vistas (clientes,
 * tiendas, puntos de envío), aviso de resultado y celdas de datos de la ficha. */

const VISTAS = [
  { to: RUTA_CLIENTES, label: 'Clientes', icon: Users, fin: true },
  { to: RUTA_TIENDAS, label: 'Tiendas', icon: Store, fin: false },
  { to: RUTA_PUNTOS_ENVIO, label: 'Puntos de envío', icon: MapPinned, fin: false },
] as const;

export function CabeceraClientes({ titulo, icono: Icono = Building2, acciones, sinVistas }: { titulo: string; icono?: typeof Building2; acciones?: ReactNode; sinVistas?: boolean }) {
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Icono className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Configuración · 10</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{titulo}</h1>
        </div>
        {acciones}
      </div>
      {!sinVistas && (
        <nav aria-label="Vistas del módulo" className="flex flex-wrap gap-1 border-b border-border">
          {VISTAS.map((v) => (
            <NavLink key={v.to} to={v.to} end={v.fin} className={({ isActive }) => cn('-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors', isActive ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              <v.icon className="size-4" /> {v.label}
            </NavLink>
          ))}
        </nav>
      )}
    </header>
  );
}

export function Aviso({ texto, onCerrar }: { texto: string | null; onCerrar: () => void }) {
  if (!texto) return null;
  return (
    <Card className="flex items-center gap-3 border-primary/30 bg-primary/5 px-4 py-2 text-sm">
      <p className="flex-1">{texto}</p>
      <button type="button" onClick={onCerrar} aria-label="Cerrar aviso" className={cn(botonIcono, 'size-8')}>
        <X className="size-4" />
      </button>
    </Card>
  );
}

export function Estado({ activo, f }: { activo: boolean; f?: boolean }) {
  return <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', activo ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')}>{activo ? (f ? 'Activa' : 'Activo') : f ? 'Inactiva' : 'Inactivo'}</span>;
}

export function Dato({ etiqueta, children, className }: { etiqueta: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-xs text-muted-foreground">{etiqueta}</p>
      <p className="truncate text-sm font-medium">{children || <span className="text-muted-foreground">—</span>}</p>
    </div>
  );
}

export const CELDA_VACIA = <span className="text-muted-foreground">—</span>;
