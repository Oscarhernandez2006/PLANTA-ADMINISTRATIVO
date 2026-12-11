import { Link, useParams } from 'react-router-dom';
import { CircleX, FileText, LoaderCircle, Lock, LockOpen, Star } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useFichaOrdenProduccion } from './api';
import { SERVICIOS, nombreOrden } from './ListarOrdenesPage';

/* Ficha de una orden de producción (al entrar desde Listar): la "ORDEN DE PRODUCCIÓN" de FrigoAPP
 * en solo lectura — número, servicio, fechas de registro y proceso, cliente, referencia y estado —
 * más la orden de traslado de M.P., quién la creó/cerró y el acceso directo a su informe. */

const fmtHora = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

function Fila({ celdas }: { celdas: { etiqueta: string; valor: React.ReactNode; destacado?: boolean }[] }) {
  return (
    <dl className={cn('grid divide-y divide-border sm:divide-x sm:divide-y-0', celdas.length === 1 ? 'sm:grid-cols-1' : 'sm:grid-cols-2')}>
      {celdas.map((c) => (
        <div key={c.etiqueta} className="flex flex-col gap-0.5 px-4 py-3">
          <dt className="text-xs font-semibold text-muted-foreground">{c.etiqueta}</dt>
          <dd className={cn('text-sm', c.destacado && 'font-semibold text-primary')}>{c.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

export function FichaOrdenProduccionPage() {
  const { servicio, id } = useParams();
  const { data: f, isLoading, isError } = useFichaOrdenProduccion(servicio, id);
  const s = f ? SERVICIOS[f.servicio] : null;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Star className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to="/orden-produccion/listar" className="hover:underline">
                Listar
              </Link>
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Orden de producción {f ? nombreOrden(f.servicio, f.numero) : ''}</h1>
          </div>
        </div>
        {f && s && (
          <Link to={`${s.informe}/${f.id}`} className="-mb-1.5 inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:-mb-1">
            <FileText className="size-4" />
            Informe de producción
          </Link>
        )}
        <Link to="/orden-produccion/listar" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonIcono, '-mb-1.5 ml-auto sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}
      {f && s && (
        <Card className="divide-y divide-border overflow-hidden">
          <Fila
            celdas={[
              { etiqueta: 'Orden No.', valor: nombreOrden(f.servicio, f.numero), destacado: true },
              { etiqueta: 'Servicio', valor: `${s.label}${f.proceso ? ` · ${f.proceso}` : ''}` },
            ]}
          />
          <Fila
            celdas={[
              { etiqueta: 'Fec. de registro', valor: fmtFecha(f.fechaRegistro) },
              { etiqueta: 'Fec. de proceso', valor: fmtFecha(f.fecha) },
            ]}
          />
          <Fila celdas={[{ etiqueta: 'Cliente', valor: f.clienteNit ? `${f.clienteNit} - ${f.cliente}` : f.cliente }]} />
          <Fila
            celdas={[
              { etiqueta: `Orden de traslado de M.P. (${s.mp}) a sala`, valor: `${s.traslado}${f.traslado} · ${fmtFecha(f.fechaTraslado)}${f.trasladoAbierto ? ' · abierta (la OC sale en Operativo cuando se cierre)' : f.servicio === 'acondicionamiento' && f.trasladoEstado === 'inactivo' ? ' · inactiva (no sale en la estación)' : ''}${f.servicio === 'acondicionamiento' ? ` · ${f.proceso === 'inyectado' ? 'Traslado Inyectado' : 'Traslado Porcionado'}` : ''}` },
              { etiqueta: 'Referencia', valor: `${nombreOrden(f.servicio, f.numero)}-${s.traslado}${f.traslado}` },
            ]}
          />
          <Fila
            celdas={[
              {
                etiqueta: 'Estado',
                valor: (
                  <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', f.cerrada ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
                    {f.cerrada ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                    {f.cerrada ? 'Cerrada' : 'Activa'}
                    {f.cerradaAt && <span className="font-normal">· {fmtHora.format(new Date(f.cerradaAt))}{f.cerradaPor ? ` por ${f.cerradaPor}` : ''}</span>}
                  </span>
                ),
              },
              { etiqueta: 'Etiquetas impresas', valor: `${fmtEntero(f.etiquetas)}${f.servicio === 'desposte' && f.tiendas ? ` · ${fmtEntero(f.tiendas)} ${f.tiendas === 1 ? 'tienda preparada' : 'tiendas preparadas'}` : ''}` },
            ]}
          />
          <Fila celdas={[{ etiqueta: 'Registrada por', valor: `${f.creadoPor} · ${fmtHora.format(new Date(f.creadoAt))}` }]} />
        </Card>
      )}
      {f && <p className="text-xs text-muted-foreground">Las órdenes de producción se abren y se cierran desde la estación (Canal Fría / Rotulado) en SIGPRO Operativo.</p>}
    </div>
  );
}
