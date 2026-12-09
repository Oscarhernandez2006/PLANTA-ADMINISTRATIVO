import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { LoaderCircle, Lock, LockOpen, Truck, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';

/* Detalle de la orden de traslado de canales a sala (OD) de una OP, como lo muestra la estación en
 * Canal Fría: una fila por canal pistoleada (lote, sacrificio, turno, precinto, pieza, pesos, cava,
 * operario y hora) más las canales recibidas de otras plantas. Se abre al tocar el título de la
 * orden de traslado en el Informe de producción. */

export interface TrasladoCanales {
  id: string;
  od: number;
  op: number;
  ordenes: { id: string; op: number }[];
  cliente: string;
  clienteNit: string | null;
  fechaRegistro: string;
  fecha: string;
  estado: string;
  abierta: boolean;
  creadaPor: string;
  creadaAt: string;
  canales: { no: number; id: string; lote: number; fechaSacrificio: string; turno: number; precinto: string | null; pieza: 'canal' | 'cizq' | 'cder'; productoCodigo: string; producto: string; calienteKg: number; kg: number; cava: string; operario: string; at: string }[];
  recibidas: { no: number; id: string; codigo: string; recibo: string; origen: string; producto: string; fechaSacrificio: string | null; kg: number; cava: string | null }[];
  totales: { canales: number; kg: number; calienteKg: number };
}

const kg2 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
const PIEZA: Record<TrasladoCanales['canales'][number]['pieza'], string> = { canal: 'Completa', cizq: 'Izq. (con cola)', cder: 'Der. (sin cola)' };

export function useTrasladoCanales(opId: string | undefined, activo: boolean) {
  return useQuery({ queryKey: ['informes', 'desposte', opId, 'traslado'], queryFn: async () => (await api.get<TrasladoCanales>(`/informes/desposte/${opId}/traslado`)).data, enabled: activo && !!opId, staleTime: 30_000 });
}

export function TrasladoCanalesDialog({ opId, abierto, onCerrar }: { opId: string | undefined; abierto: boolean; onCerrar: () => void }) {
  const q = useTrasladoCanales(opId, abierto);
  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [abierto, onCerrar]);
  if (!abierto) return null;
  const d = q.data;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <Card role="dialog" aria-modal aria-labelledby="od-dialog-titulo" className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden shadow-xl">
        <div className="flex items-start gap-3 border-b border-border p-4 sm:p-5">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <Truck className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="od-dialog-titulo" className="text-base font-semibold">
              {d ? `Orden de traslado de canales a sala OD${d.od}` : 'Orden de traslado de canales a sala'}
            </h2>
            {d && (
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span>
                  {d.clienteNit ? `${d.clienteNit} - ` : ''}
                  {d.cliente}
                </span>
                <span>Fecha {fmtFecha(d.fecha)}</span>
                <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold', d.abierta ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                  {d.abierta ? <LockOpen className="size-3" /> : <Lock className="size-3" />}
                  {d.abierta ? 'Abierta en Canal Fría' : 'Cerrada'}
                </span>
                <span>Creada por {d.creadaPor}</span>
                {d.ordenes.length > 1 && (
                  <span>
                    Órdenes ligadas:{' '}
                    {d.ordenes.map((o, i) => (
                      <span key={o.id}>
                        {i > 0 && ', '}
                        {o.id === opId ? <b>OP{o.op}</b> : <Link to={`/orden-produccion/informe-desposte/${o.id}`} onClick={onCerrar} className="text-primary underline-offset-2 hover:underline">OP{o.op}</Link>}
                      </span>
                    ))}
                  </span>
                )}
              </p>
            )}
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </div>
        <div className="scrollbar-app min-h-0 flex-1 overflow-auto">
          {q.isLoading ? (
            <div className="flex h-40 items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-6 animate-spin" />
            </div>
          ) : q.isError ? (
            <p className="px-5 py-6 text-sm text-destructive">{mensajeError(q.error, 'No se pudo cargar la orden de traslado.')}</p>
          ) : d && d.canales.length === 0 && d.recibidas.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">Todavía no se ha pistoleado ninguna canal a esta orden en Canal Fría.</p>
          ) : d ? (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted/80 text-left text-xs text-muted-foreground backdrop-blur">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th className="w-12">No.</th>
                  <th>Lote</th>
                  <th>Fec. sacrificio</th>
                  <th>Turno</th>
                  <th>Precinto</th>
                  <th>Pieza</th>
                  <th>Producto</th>
                  <th className="text-right">Caliente (kg)</th>
                  <th className="text-right">Traslado (kg)</th>
                  <th>Cava</th>
                  <th>Operario</th>
                  <th>Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {d.canales.map((c) => (
                  <tr key={c.id} className="hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                    <td className="text-muted-foreground">{String(c.no).padStart(2, '0')}</td>
                    <td className="font-semibold">{c.lote}</td>
                    <td>{fmtFecha(c.fechaSacrificio)}</td>
                    <td>{c.turno}</td>
                    <td className="font-mono">{c.precinto ?? '—'}</td>
                    <td>{PIEZA[c.pieza]}</td>
                    <td>
                      <span className="font-semibold">{c.productoCodigo}</span> <span className="text-muted-foreground">{c.producto}</span>
                    </td>
                    <td className="text-right">{kg2.format(c.calienteKg)}</td>
                    <td className="text-right font-semibold">{kg2.format(c.kg)}</td>
                    <td>{c.cava}</td>
                    <td className="max-w-40 truncate text-muted-foreground" title={c.operario}>
                      {c.operario}
                    </td>
                    <td className="text-muted-foreground">{hora(c.at)}</td>
                  </tr>
                ))}
                {d.recibidas.map((c) => (
                  <tr key={c.id} className="bg-amber-50/40 hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                    <td className="text-muted-foreground">{String(c.no).padStart(2, '0')}</td>
                    <td className="font-semibold">{c.recibo}</td>
                    <td>{c.fechaSacrificio ? fmtFecha(c.fechaSacrificio) : '—'}</td>
                    <td>—</td>
                    <td className="font-mono">{c.codigo}</td>
                    <td>Recibida</td>
                    <td>
                      <span className="text-muted-foreground">{c.producto}</span> <span className="text-xs text-muted-foreground">· {c.origen}</span>
                    </td>
                    <td className="text-right">—</td>
                    <td className="text-right font-semibold">{kg2.format(c.kg)}</td>
                    <td>{c.cava ?? '—'}</td>
                    <td colSpan={2} />
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-muted/80 text-xs font-semibold backdrop-blur">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={7}>
                    {fmtEntero(d.totales.canales)} {d.totales.canales === 1 ? 'canal' : 'canales'}
                    {d.recibidas.length ? ` · ${fmtEntero(d.recibidas.length)} recibidas` : ''}
                  </td>
                  <td className="text-right tabular-nums">{kg2.format(d.totales.calienteKg)}</td>
                  <td className="text-right tabular-nums">{kg2.format(d.totales.kg)}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            </table>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
