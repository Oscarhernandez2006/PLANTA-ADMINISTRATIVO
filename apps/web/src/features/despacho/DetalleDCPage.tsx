import { Link, useParams } from 'react-router-dom';
import { CircleX, FileText, LoaderCircle, RefreshCw, SquarePen, Truck } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADOS_DC, TIPO_DESPACHO, useDetalleOrdenDC, type DetalleOrdenDC } from './ordenes-api';

/* 08A Despacho → 08.1 Listar → ficha de la orden de despacho: la vista de FrigoAPP (OS No.,
 * fechas, cliente, estado) con el tipo de despacho, el destino, lo que la estación lleva
 * registrado, las remisiones con su guía y el acceso al informe del tipo. */

const kg2 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export function DetalleDCPage() {
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useDetalleOrdenDC(id);
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Truck className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to="/despacho/listar" className="hover:underline">
                Despacho · Listar
              </Link>
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Orden de despacho {data ? `DC${data.dc}` : ''}</h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Acciones de la orden" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          {data && (
            <>
              <Link to={`${TIPO_DESPACHO[data.tipo].informe}/${data.id}`} title={`Informe de ${TIPO_DESPACHO[data.tipo].label.toLowerCase()} de esta orden`} className={botonIcono}>
                <FileText className="size-6" />
              </Link>
              {!data.alistada && (
                <Link to={`/despacho/editar/${data.id}`} title="Editar información" className={botonIcono}>
                  <SquarePen className="size-6" />
                </Link>
              )}
            </>
          )}
        </div>
        <Link to="/despacho/listar" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>
      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de despacho o no se pudo cargar.</Card>}
      {data && <Ficha o={data} />}
    </div>
  );
}

function Ficha({ o }: { o: DetalleOrdenDC }) {
  const e = ESTADOS_DC[o.estado];
  const t = TIPO_DESPACHO[o.tipo];
  const r = o.registrado;
  const registrado = o.tipo === 'posta' ? `${fmtEntero(r.productos)} empaques` : `${fmtEntero(r.canales + r.recibidas)} canales${r.recibidas ? ` (${fmtEntero(r.recibidas)} recibidas)` : ''}`;
  return (
    <>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="DC No." valor={`DC${o.dc}`} destacado />
          <Dato etiqueta="Tipo de despacho" valor={t.label} className="col-span-1" />
          <Dato etiqueta="Fec. de registro" valor={fmtFecha(o.fechaRegistro)} />
          <Dato etiqueta="Fec. de proceso" valor={fmtFecha(o.fecha)} />
          <Dato
            etiqueta="Estado"
            valor={
              <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)} title={e.descripcion}>
                {e.label}
                {o.cerradaAt ? ` · ${fmtHora(o.cerradaAt)}` : ''}
              </span>
            }
          />
          <Dato etiqueta="Registrado" valor={r.empaques ? `${registrado} · ${kg2.format(r.kg)} kg` : 'Nada todavía'} />
        </dl>
        <dl className="grid grid-cols-2 divide-y divide-border border-t border-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Cliente" valor={o.cliente.nit ? `${o.cliente.nit} - ${o.cliente.concepto}` : o.cliente.concepto} className="col-span-2 sm:col-span-3" />
          <Dato etiqueta={o.tienda ? 'Tienda' : 'Destino'} valor={o.destino ?? 'Al cliente'} className="col-span-2 sm:col-span-3" />
        </dl>
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {t.label}: {t.descripcion}. Creada por {o.creadaPor} el {fmtHora(o.creadaAt)}.
          {!o.alistada && o.estado === 'activo' && ' Está abierta en la estación; cuando la cierren quedará alistada con su remisión.'}
          {!o.alistada && o.estado === 'inactivo' && ' No se muestra en la estación; actívala en Editar información para que la vean.'}
        </p>
      </Card>

      {o.alistada && (
        <Card className="overflow-hidden">
          <h2 className="px-4 pt-3 text-sm font-semibold">Remisiones y guía de transporte</h2>
          <div className="scrollbar-app mt-2 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th>Remisión</th>
                <th>Tienda · OC</th>
                <th className="text-right">Empaques</th>
                <th>Guía de transporte</th>
                <th>Vehículo · conductor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {o.remisiones.map((m) => (
                <tr key={m.codigo} className="[&>td]:px-3 [&>td]:py-2">
                  <td className="font-mono font-semibold">{m.codigo}</td>
                  <td>{m.tienda ? `${m.tienda}${m.ocNumero ? ` · OC ${m.ocNumero}` : ''}` : o.destino ?? 'Al cliente'}</td>
                  <td className="text-right tabular-nums">{fmtEntero(m.empaques)}</td>
                  <td>
                    {m.guia ? (
                      <Link to={`/despacho/guias-transporte?buscar=${encodeURIComponent(m.guia.codigo)}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                        {m.guia.codigo}
                      </Link>
                    ) : (
                      <Link to="/despacho/guias-transporte" className="text-xs font-medium text-amber-800 underline-offset-2 hover:underline">
                        Sin guía · agrégala
                      </Link>
                    )}
                  </td>
                  <td className="text-muted-foreground">{m.guia ? `${m.guia.placa} · ${m.guia.conductor}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
      )}

      {!o.alistada && o.preordenes.length > 0 && (
        <Card className="overflow-hidden">
          <h2 className="px-4 pt-3 text-sm font-semibold">Pre-órdenes (tiendas) en alistamiento</h2>
          <div className="scrollbar-app mt-2 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th>Tienda</th>
                <th>OC</th>
                <th>Estado</th>
                <th className="text-right">Empaques despachados</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {o.preordenes.map((p) => (
                <tr key={p.id} className="[&>td]:px-3 [&>td]:py-2">
                  <td>{p.tienda ?? 'Pre-orden sin tienda'}</td>
                  <td>{p.ocNumero ?? '—'}</td>
                  <td>{p.estado === 'terminado' ? 'Alistamiento terminado' : 'En alistamiento'}</td>
                  <td className="text-right tabular-nums">{fmtEntero(p.empaques)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
      )}
    </>
  );
}
