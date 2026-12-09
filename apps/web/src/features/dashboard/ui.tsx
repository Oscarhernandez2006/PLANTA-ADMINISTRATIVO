import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { fmtEntero } from './formato';

/* Piezas de UI del tablero, con la paleta del sistema (verde = marca/bien, ámbar = atención,
 * rojo = problema). Los colores de las gráficas se toman de las variables CSS del tema. */

export const COLOR = {
  primario: 'var(--primary)',
  primarioSuave: 'oklch(0.47 0.09 178 / 0.25)',
  texto: 'var(--foreground)',
  textoSuave: 'var(--muted-foreground)',
  borde: 'var(--border)',
  ambar: 'var(--warning)',
  rojo: 'var(--destructive)',
  grisBarra: 'oklch(0.85 0.006 260)',
};

/** Tarjeta de sección con título y nota opcional a la derecha. */
export function Seccion({ titulo, nota, children, className }: { titulo: string; nota?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('flex min-w-0 flex-col', className)}>
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-3">
        <h2 className="text-base font-semibold">{titulo}</h2>
        {nota && <div className="text-xs text-muted-foreground">{nota}</div>}
      </div>
      <div className="min-h-0 flex-1 p-5">{children}</div>
    </Card>
  );
}

/** Variación contra una referencia: flecha y porcentaje; `bueno` invierte el color cuando subir es malo. */
export function Variacion({ pct, subirEsBueno = true, etiqueta = 'vs. promedio 30 días' }: { pct: number | null; subirEsBueno?: boolean; etiqueta?: string }) {
  if (pct == null) return <span className="text-xs text-muted-foreground">Sin referencia</span>;
  const neutro = Math.abs(pct) < 2;
  const positivo = pct > 0 === subirEsBueno;
  const Icono = neutro ? Minus : pct > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-1 text-xs font-semibold', neutro ? 'text-muted-foreground' : positivo ? 'text-primary' : 'text-destructive')}>
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        <Icono className="size-3.5" />
        {pct > 0 ? '+' : ''}
        {pct.toFixed(0)} %
      </span>
      <span className="font-normal text-muted-foreground">{etiqueta}</span>
    </span>
  );
}

/** Cifra grande con unidad y pie (variación u observación). */
export function Cifra({ valor, unidad, pie, tono }: { valor: string; unidad?: string; pie?: ReactNode; tono?: 'ok' | 'aviso' | 'error' }) {
  return (
    <div>
      <p className={cn('text-3xl font-semibold leading-none tabular-nums tracking-tight', tono === 'aviso' && 'text-[oklch(0.45_0.12_70)]', tono === 'error' && 'text-destructive', tono === 'ok' && 'text-primary')}>
        {valor}
        {unidad && <span className="ml-1 text-base font-medium text-muted-foreground">{unidad}</span>}
      </p>
      {pie && <div className="mt-1.5">{pie}</div>}
    </div>
  );
}

/** Barra horizontal proporcional con etiqueta y valor (para rankings). */
export function BarraRanking({ label, valor, max, texto, sub, tono = 'primario' }: { label: string; valor: number; max: number; texto: string; sub?: string; tono?: 'primario' | 'gris' | 'ambar' }) {
  const pct = max > 0 ? Math.max(2, (valor / max) * 100) : 0;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{label}</p>
        {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
      <p className="text-sm font-semibold tabular-nums">{texto}</p>
      <div className="col-span-2 h-2 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', tono === 'primario' ? 'bg-primary' : tono === 'ambar' ? 'bg-warning' : 'bg-[oklch(0.7_0.01_260)]')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Tooltip de Recharts con el estilo de las tarjetas. */
export function TooltipCaja({ active, label, payload, formato }: { active?: boolean; label?: string | number; payload?: { name?: string; value?: number | string; color?: string }[]; formato?: (nombre: string, valor: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-md">
      {label !== undefined && <p className="mb-1 font-semibold">{label}</p>}
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 tabular-nums">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto font-semibold">{formato ? formato(String(p.name), Number(p.value)) : fmtEntero(Number(p.value))}</span>
        </p>
      ))}
    </div>
  );
}

export function SinDatos({ texto }: { texto: string }) {
  return <p className="flex h-full min-h-24 items-center justify-center text-center text-sm text-muted-foreground">{texto}</p>;
}

/** Encabezado de un proceso (Beneficio, Desposte, Despacho) que agrupa sus tarjetas; `id` sirve de ancla. */
export function Proceso({ id, icono: Icono, titulo, resumen, children }: { id: string; icono: React.ComponentType<{ className?: string }>; titulo: string; resumen: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="flex scroll-mt-20 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border pb-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Icono className="size-6" />
        </span>
        <h2 id={`${id}-titulo`} className="text-lg font-semibold tracking-tight">
          {titulo}
        </h2>
        <p className="basis-full text-sm text-muted-foreground sm:basis-auto sm:border-l sm:border-border sm:pl-3">{resumen}</p>
      </div>
      {children}
    </section>
  );
}

/** Minuto del día de un bloque "HH:MM" (la jornada es el día de calendario, 00:00–24:00). */
export const minutoPlanta = (bloque: string) => Number(bloque.slice(0, 2)) * 60 + Number(bloque.slice(3, 5));

/** Rellena los bloques de 15 minutos sin actividad entre el primero y el último, para que las pausas se vean como huecos. */
export function rellenarBloques<T extends { bloque: string }>(bloques: T[], vacio: (bloque: string) => T): T[] {
  if (!bloques.length) return [];
  const mapa = new Map(bloques.map((b) => [b.bloque, b]));
  const salida: T[] = [];
  for (let m = minutoPlanta(bloques[0].bloque); m <= minutoPlanta(bloques[bloques.length - 1].bloque); m += 15) {
    const real = m % (24 * 60);
    const clave = `${String(Math.floor(real / 60)).padStart(2, '0')}:${String(real % 60).padStart(2, '0')}`;
    salida.push(mapa.get(clave) ?? vacio(clave));
  }
  return salida;
}

/** Pausas detectadas (más de 20 min sin actividad) con el texto propio de cada proceso. */
export function Pausas({ pausas, sujeto }: { pausas: { desde: string; hasta: string; minutos: number }[]; sujeto: string }) {
  if (!pausas.length) return null;
  return (
    <ul className="space-y-1 text-xs text-muted-foreground">
      {pausas.map((pz) => (
        <li key={pz.desde} className="flex justify-between gap-3">
          <span>
            {sujeto} de {pz.desde} a {pz.hasta}
          </span>
          <span className="font-semibold tabular-nums text-foreground">{pz.minutos >= 90 ? `${(pz.minutos / 60).toFixed(1).replace('.', ',')} h` : `${Math.round(pz.minutos)} min`}</span>
        </li>
      ))}
    </ul>
  );
}

/** Dato pequeño (etiqueta arriba, valor abajo) para filas de indicadores secundarios. */
export function Dato({ etiqueta, valor, tono }: { etiqueta: string; valor: ReactNode; tono?: 'aviso' }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('font-semibold tabular-nums', tono === 'aviso' && 'text-[oklch(0.45_0.12_70)]')}>{valor}</dd>
    </div>
  );
}
