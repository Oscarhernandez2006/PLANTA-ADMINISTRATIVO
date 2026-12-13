import { LoaderCircle, ShieldCheck } from 'lucide-react';
import logoUrl from '@/assets/logo-santacruz.png';
import { cn } from '@/lib/utils';
import { useTrazabilidadPublica } from './api';

/* Trazabilidad pública (/t/<token>): lo que ve el cliente final con el enlace que le comparte la
 * planta, sin usuario. Versión reducida: animal, orden, origen, pesos, precintos y recorrido con
 * fechas (sin operarios, placas ni observaciones internas). El enlace vence a los 30 días. */

const fmtKg = (n: number | null | undefined, dec = 1) => (n == null ? '—' : `${n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`);
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const fmtFechaHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso)).replace('.', '');

export function TrazabilidadPublicaPage({ token }: { token: string }) {
  const { data, isLoading, isError } = useTrazabilidadPublica(token);
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <img src={logoUrl} alt="Agropecuaria Santa Cruz" className="h-10 w-auto" />
          <div>
            <p className="text-sm font-semibold">Agropecuaria Santa Cruz · SIGPRO</p>
            <p className="text-xs text-muted-foreground">Trazabilidad del animal</p>
          </div>
          <ShieldCheck className="ml-auto size-6 text-primary" />
        </div>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5">
        {isLoading && (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        )}
        {isError && <div className="rounded-xl border border-border bg-card p-5 text-sm text-destructive">Este enlace no es válido o ya venció. Pide a la planta uno nuevo.</div>}
        {data && (
          <>
            <section className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-3xl font-semibold tracking-wider">{data.codigo}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Orden de beneficio OB{data.orden.reference} · {fmtFecha(data.orden.date)} · {data.orden.cliente}
              </p>
              <ul className="mt-3 flex flex-wrap gap-1.5 text-xs">
                {[data.identidad.tipo, data.identidad.turno != null ? `Turno ${data.identidad.turno}` : null, data.identidad.guia ? `Guía ${data.identidad.guia}` : null, data.identidad.procedencia, data.identidad.proveedor].filter(Boolean).map((c) => (
                  <li key={c} className="rounded-full bg-muted px-2.5 py-0.5 font-medium">
                    {c}
                  </li>
                ))}
              </ul>
              <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Situación: </span>
                <b>{data.identidad.situacion}</b>
              </p>
            </section>

            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Peso en pie', fmtKg(data.resumen.pepKg, 2)],
                ['Peso en caliente', fmtKg(data.resumen.pecKg)],
                ['Piel', fmtKg(data.resumen.pielKg)],
                ['Rendimiento', data.resumen.rendimiento == null ? '—' : `${data.resumen.rendimiento.toFixed(1)} %`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl border border-border bg-card px-4 py-3">
                  <div className="text-xs text-muted-foreground">{k}</div>
                  <div className="text-lg font-semibold tabular-nums">{v}</div>
                </div>
              ))}
            </section>

            {data.piezas.length > 0 && (
              <section className="rounded-xl border border-border bg-card p-5">
                <h2 className="text-sm font-semibold">{data.piezas.length > 1 ? 'Medias canales y precintos' : 'Canal y precinto'}</h2>
                <ul className="mt-2 divide-y divide-border">
                  {data.piezas.map((p) => (
                    <li key={p.precinto} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                      <span>
                        <span className="font-mono font-semibold">{p.precinto}</span> · {p.nombre}
                      </span>
                      <span className="tabular-nums">{fmtKg(p.pesoKg)}</span>
                      <span className="basis-full text-xs text-muted-foreground">{p.situacion}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="mb-4 text-sm font-semibold">Recorrido en planta</h2>
              <ol className="relative ml-2 border-l border-border">
                {data.pasos.map((p, k) => (
                  <li key={`${p.etapa}-${k}`} className="relative pb-4 pl-6 last:pb-0">
                    <span aria-hidden className={cn('absolute -left-[7px] top-1 size-3.5 rounded-full border-2 bg-card', p.estado === 'hecho' ? 'border-primary bg-primary' : 'border-muted-foreground/50')} />
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <h3 className={cn('text-sm font-semibold', p.estado !== 'hecho' && 'text-muted-foreground')}>{p.etapa}</h3>
                      {p.at ? <span className="text-xs tabular-nums text-muted-foreground">{fmtFechaHora(p.at)}</span> : <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{p.estado === 'pendiente' ? 'Pendiente' : 'Sin registro'}</span>}
                    </div>
                    {p.datos.length > 0 && (
                      <dl className="mt-1 grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-[max-content_1fr]">
                        {p.datos.map((d, j) => (
                          <div key={j} className="contents">
                            <dt className="text-muted-foreground">{d.etiqueta}</dt>
                            <dd className="min-w-0 break-words">{d.valor}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </li>
                ))}
              </ol>
            </section>
            <p className="pb-6 text-center text-xs text-muted-foreground">Información generada por SIGPRO · Agropecuaria Santa Cruz · Malambo, Atlántico. Enlace válido por 30 días.</p>
          </>
        )}
      </main>
    </div>
  );
}
