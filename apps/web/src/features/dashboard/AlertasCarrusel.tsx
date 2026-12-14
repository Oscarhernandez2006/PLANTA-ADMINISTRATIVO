import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Factory, Truck } from 'lucide-react';
import { RotuladoDesposteIcon } from '@/components/icons/RotuladoDesposteIcon';
import { SacrificioIcon } from '@/components/icons/SacrificioIcon';
import { cn } from '@/lib/utils';
import type { ResumenJornada } from './api';

type Alerta = ResumenJornada['alertas'][number];
/** Historia de la alerta (Dashboard 2.0): desde cuándo está y cuántas veces volvió en 30 días. */
export type HistoriaAlerta = { diasSeguidos: number; desde: string; recurrencia30: number; nueva: boolean };

const INTERVALO_MS = 5_000;

const ICONO_PROCESO: Record<Alerta['proceso'], React.ComponentType<{ className?: string }>> = {
  planta: Factory,
  beneficio: SacrificioIcon,
  desposte: RotuladoDesposteIcon,
  despacho: Truck,
};

const NOMBRE_PROCESO: Record<Alerta['proceso'], string> = { planta: 'Planta', beneficio: 'Beneficio', desposte: 'Desposte', despacho: 'Despacho' };

const NOMBRE_NIVEL: Record<Alerta['nivel'], string> = { critica: 'Crítica', atencion: 'Atención', info: 'Para saber', bien: 'Va bien' };

/** Tres grupos: críticas, de atención, y las demás (lo que va bien y lo que conviene saber). */
const GRUPOS: { id: string; titulo: string; vacio: string; niveles: Alerta['nivel'][]; tarjeta: string; marca: string; etiqueta: string; punto: string }[] = [
  { id: 'criticas', titulo: 'Críticas', vacio: 'Ninguna alerta crítica', niveles: ['critica'], tarjeta: 'border-destructive/30 bg-destructive/5', marca: 'bg-destructive', etiqueta: 'text-destructive', punto: 'bg-destructive' },
  { id: 'atencion', titulo: 'Atención', vacio: 'Nada que requiera atención', niveles: ['atencion'], tarjeta: 'border-amber-200 bg-amber-50', marca: 'bg-amber-500', etiqueta: 'text-amber-800', punto: 'bg-amber-600' },
  { id: 'resto', titulo: 'Para saber y va bien', vacio: 'Sin novedades', niveles: ['bien', 'info'], tarjeta: 'border-border bg-card', marca: 'bg-primary', etiqueta: 'text-primary', punto: 'bg-primary' },
];

export function CarruselesAlertas({ alertas, historia }: { alertas: Alerta[]; historia?: Record<string, HistoriaAlerta> }) {
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      {GRUPOS.map((g) => (
        <Carrusel key={g.id} grupo={g} alertas={alertas.filter((a) => g.niveles.includes(a.nivel))} historia={historia} />
      ))}
    </div>
  );
}

/**
 * Un grupo de alertas, una a la vez. Pasa sola cada 5 segundos y se detiene mientras el mouse o
 * el foco están encima; flechas, puntos y teclado permiten recorrerlas. Si el sistema pide menos
 * movimiento, no avanza sola.
 */
function Carrusel({ grupo, alertas, historia }: { grupo: (typeof GRUPOS)[number]; alertas: Alerta[]; historia?: Record<string, HistoriaAlerta> }) {
  const [indice, setIndice] = useState(0);
  const [pausado, setPausado] = useState(false);
  const reducirMovimiento = useRef(typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const total = alertas.length;

  const ir = useCallback((paso: number) => setIndice((i) => (total ? (i + paso + total) % total : 0)), [total]);

  // Si cambia la lista (otra jornada, refresco), no salirse del rango.
  useEffect(() => setIndice((i) => (i >= total ? 0 : i)), [total]);

  useEffect(() => {
    if (pausado || total < 2 || reducirMovimiento.current) return;
    const t = window.setInterval(() => ir(1), INTERVALO_MS);
    return () => window.clearInterval(t);
  }, [pausado, total, ir, indice]);

  const a = alertas[indice];
  const Icono = a ? ICONO_PROCESO[a.proceso] : null;
  // El tercer grupo mezcla niveles: la marca de color sigue al nivel de la alerta visible.
  const esInfo = a?.nivel === 'info';

  return (
    <section
      aria-label={`Alertas: ${grupo.titulo}`}
      aria-roledescription="carrusel"
      className={cn('relative flex min-h-40 min-w-0 flex-col overflow-hidden rounded-xl border transition-colors', a ? grupo.tarjeta : 'border-dashed border-border bg-card')}
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPausado(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') ir(-1);
        if (e.key === 'ArrowRight') ir(1);
      }}
    >
      {a && <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1', esInfo ? 'bg-[oklch(0.7_0.01_260)]' : grupo.marca)} />}

      <div className="flex items-center justify-between gap-2 px-5 pt-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <span className={cn('size-2 rounded-full', a ? grupo.punto : 'bg-muted-foreground/40')} />
          {grupo.titulo}
          <span className="font-normal tabular-nums text-muted-foreground">{total || ''}</span>
        </h2>
        {total > 1 && (
          <div className="flex items-center gap-1">
            <span className="mr-1 text-xs tabular-nums text-muted-foreground">
              {indice + 1} de {total}
            </span>
            <BotonFlecha direccion="anterior" onClick={() => ir(-1)} />
            <BotonFlecha direccion="siguiente" onClick={() => ir(1)} />
          </div>
        )}
      </div>

      {a ? (
        <div aria-live="polite" aria-atomic className="flex flex-1 gap-3 px-5 pb-4 pt-2">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-card text-foreground/80 ring-1 ring-border">{Icono && <Icono className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <p className={cn('text-xs font-semibold', esInfo ? 'text-muted-foreground' : grupo.etiqueta)}>
              {NOMBRE_NIVEL[a.nivel]} · {NOMBRE_PROCESO[a.proceso]}
            </p>
            <h3 className="mt-0.5 text-base font-semibold leading-snug text-foreground">
                    {a.titulo}
                    {historia?.[a.id] && a.nivel !== 'bien' && (
                      <span className={`ml-2 inline-flex rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold ${historia[a.id].diasSeguidos >= 3 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`} title={`Desde ${historia[a.id].desde} · volvió ${historia[a.id].recurrencia30} vez(es) en 30 días`}>
                        {historia[a.id].nueva ? 'nueva hoy' : `${historia[a.id].diasSeguidos}.º día seguido`}
                        {historia[a.id].recurrencia30 >= 5 ? ' · recurrente' : ''}
                      </span>
                    )}
                  </h3>
            <p className="mt-1 text-sm leading-relaxed text-foreground/80">{a.detalle}</p>
            {a.ruta && (
              <Link to={a.ruta} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary underline-offset-2 hover:underline">
                Abrir <ArrowRight className="size-3.5" />
              </Link>
            )}
            {total > 1 && (
              <ol className="mt-3 flex gap-1.5" aria-label="Posición">
                {alertas.map((al, i) => (
                  <li key={al.id}>
                    <button
                      type="button"
                      aria-label={`Alerta ${i + 1}: ${al.titulo}`}
                      aria-current={i === indice ? 'true' : undefined}
                      onClick={() => setIndice(i)}
                      className={cn('block h-1.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', i === indice ? 'w-5 bg-foreground' : 'w-1.5 bg-foreground/25 hover:bg-foreground/50')}
                    />
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      ) : (
        <p className="flex flex-1 items-center justify-center px-5 pb-4 text-sm text-muted-foreground">{grupo.vacio}</p>
      )}
    </section>
  );
}

function BotonFlecha({ direccion, onClick }: { direccion: 'anterior' | 'siguiente'; onClick: () => void }) {
  const Icono = direccion === 'anterior' ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={direccion === 'anterior' ? 'Alerta anterior' : 'Alerta siguiente'}
      className="flex items-center justify-center rounded-md border border-border bg-card p-1 text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icono className="size-4" />
    </button>
  );
}
