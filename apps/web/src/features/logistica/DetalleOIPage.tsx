import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Calculator, CircleX, Filter, LoaderCircle, RefreshCw, Undo2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADOS_OI, nombreBodega, RUTA_OI, useDetalleOI, type DetalleOI, type VarianteOI } from './api';

/* "Inventario logística (OI | fecha)" de FrigoAPP: por producto la existencia de la bodega al
 * abrir la OI, lo verificado (punteado) en la terminal y la diferencia; el embudo de cada
 * producto baja a sus canastillas (orden OP/OC, código, unds, kg y si ya se punteó). Lo que
 * salió de la bodega después de abrir la OI (despacho o traslado) se muestra aparte y no cuenta. */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtKg = (n: number) => kg2.format(n);
const pad2 = (n: number) => String(n).padStart(2, '0');
const hora = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export const DetalleOIPage = () => <DetalleOI variante="bodega" />;
export const DetallePunteoLotePage = () => <DetalleOI variante="op" />;

function DetalleOI({ variante }: { variante: VarianteOI }) {
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useDetalleOI(id, variante);
  const [producto, setProducto] = useState<string | null>(null);
  const lista = `${RUTA_OI[variante].menu}/listar`;
  const titulo = variante === 'op' ? 'Punteo por lote' : 'Inventario logística';

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Calculator className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to={lista} className="hover:underline">
                Listar
              </Link>
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              {titulo} {data ? `OI${data.oi} · ${fmtFecha(data.fecha)}` : ''}
              {producto && data && <span className="text-muted-foreground"> · {data.productos.find((p) => p.codigo === producto)?.producto}</span>}
            </h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Acciones" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonBarra(true)}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          {producto && (
            <button type="button" title="Volver al resumen por producto" onClick={() => setProducto(null)} className={botonBarra(true)}>
              <Undo2 className="size-6" />
            </button>
          )}
        </div>
        <Link to={lista} title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de inventario o no se pudo cargar.</Card>}
      {data && (producto ? <Canastillas d={data} producto={producto} onVolver={() => setProducto(null)} /> : <Resumen d={data} onProducto={setProducto} />)}
    </div>
  );
}

function Cabecera({ d }: { d: DetalleOI }) {
  const avance = d.totales.canastillas ? Math.round((d.totales.punteadas / d.totales.canastillas) * 100) : 0;
  return (
    <Card className="overflow-hidden">
      <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
        <Dato etiqueta="OI No." valor={`OI${d.oi}`} destacado />
        <Dato etiqueta={d.bodega ? 'Bodega' : 'Lote (orden de producción)'} valor={d.bodega ? nombreBodega(d.bodega) : d.op ? `OP${d.op.numero} · ${fmtFecha(d.op.fecha)}` : '—'} className="col-span-2" />
        <Dato etiqueta="Cliente" valor={d.cliente ? `${d.cliente.nit ? `${d.cliente.nit} - ` : ''}${d.cliente.concepto}` : '—'} className="col-span-2" />
        <Dato
          etiqueta="Estado"
          valor={
            <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', d.estado === 'activo' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')} title={ESTADOS_OI[d.estado].descripcion}>
              {ESTADOS_OI[d.estado].label} · {avance}%
            </span>
          }
        />
      </dl>
    </Card>
  );
}

function Resumen({ d, onProducto }: { d: DetalleOI; onProducto: (codigo: string) => void }) {
  const t = d.totales;
  return (
    <>
      <Cabecera d={d} />
      <Card className="overflow-hidden">
        {d.productos.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">La orden no tiene canastillas en inventario.</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th className="w-12">No.</th>
                  <th className="text-left">Producto</th>
                  <th className="w-28">Canastillas</th>
                  <th className="w-32">Existencia (kg)</th>
                  <th className="w-32">Verificado (kg)</th>
                  <th className="w-32">Diferencia (kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-center tabular-nums">
                {d.productos.map((p, i) => (
                  <tr key={p.codigo} className="[&>td]:px-3 [&>td]:py-2">
                    <td>{pad2(i + 1)}</td>
                    <td className="text-left">
                      <button type="button" onClick={() => onProducto(p.codigo)} title="Ver las canastillas de este producto" className="inline-flex items-center gap-2 rounded text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <Filter className="size-3.5 shrink-0 text-muted-foreground" />
                        <span>
                          {p.codigo} - {p.producto}
                        </span>
                      </button>
                    </td>
                    <td>
                      {fmtEntero(p.punteadas)}/{fmtEntero(p.canastillas)}
                      {p.salieron > 0 && <span className="text-xs text-muted-foreground" title="Salieron de la bodega después de abrir la OI"> · {p.salieron} salieron</span>}
                    </td>
                    <td>{fmtKg(p.existenciaKg)}</td>
                    <td>{fmtKg(p.verificadoKg)}</td>
                    <td className={cn(p.diferenciaKg > 0.005 ? 'font-semibold text-[oklch(0.5_0.16_30)]' : 'text-muted-foreground')}>{fmtKg(p.diferenciaKg)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-border bg-muted/30 text-center text-sm font-semibold tabular-nums">
                <tr className="[&>td]:px-3 [&>td]:py-3">
                  <td colSpan={2} className="text-right">
                    Totales
                  </td>
                  <td>
                    {fmtEntero(t.punteadas)}/{fmtEntero(t.canastillas)}
                  </td>
                  <td>{fmtKg(t.existenciaKg)}</td>
                  <td>{fmtKg(t.verificadoKg)}</td>
                  <td className={cn(t.diferenciaKg > 0.005 && 'text-[oklch(0.5_0.16_30)]')}>{fmtKg(t.diferenciaKg)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Existencia = canastillas que estaban en la bodega al abrir la OI · Verificado = canastillas punteadas en la terminal · Diferencia = existencia − verificado. Lo que salió por despacho o traslado después de abrir la OI no cuenta.
        </p>
      </Card>
    </>
  );
}

function Canastillas({ d, producto, onVolver }: { d: DetalleOI; producto: string; onVolver: () => void }) {
  const filas = useMemo(() => d.canastillas.filter((c) => c.productoCodigo === producto).sort((a, b) => a.orden.localeCompare(b.orden, 'es', { numeric: true }) || a.numero - b.numero), [d.canastillas, producto]);
  const p = d.productos.find((x) => x.codigo === producto);
  const enInventario = filas.filter((c) => c.estado !== 'salio');
  return (
    <>
      <Cabecera d={d} />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-muted/50 px-4 py-2.5">
          <h2 className="text-sm font-semibold">
            {p ? `${p.codigo} - ${p.producto}` : producto}
          </h2>
          <button type="button" onClick={onVolver} className="ml-auto text-xs font-medium text-primary underline-offset-2 hover:underline">
            Volver al resumen
          </button>
        </div>
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th className="w-12">No.</th>
                <th className="w-24">Orden</th>
                <th className="w-32">Canastilla</th>
                <th className="w-20">No. canast.</th>
                <th className="text-left">Tienda</th>
                <th className="w-16">Unds</th>
                <th className="w-24">Peso (kg)</th>
                <th className="w-40">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-center tabular-nums">
              {filas.map((c, i) => (
                <tr key={c.id} className={cn('[&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', c.estado === 'salio' && 'text-muted-foreground')}>
                  <td>{pad2(i + 1)}</td>
                  <td>{c.orden}</td>
                  <td>{c.codigo}</td>
                  <td>{c.numero}</td>
                  <td className="max-w-56 truncate text-left" title={c.tienda}>
                    {c.tienda}
                  </td>
                  <td>{fmtEntero(c.unds)}</td>
                  <td>{fmtKg(c.netoKg)}</td>
                  <td>
                    {c.estado === 'punteada' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary" title={c.punteadaPor ? `Punteó ${c.punteadaPor}` : undefined}>
                        Punteada{c.punteadaAt ? ` · ${hora.format(new Date(c.punteadaAt))}` : ''}
                      </span>
                    ) : c.estado === 'salio' ? (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">Salió · {c.salida}</span>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Pendiente</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-border bg-muted/30 text-center text-sm font-semibold tabular-nums">
              <tr className="[&>td]:px-3 [&>td]:py-2.5">
                <td colSpan={5} className="text-right">
                  Totales ({fmtEntero(enInventario.length)} canastillas en inventario)
                </td>
                <td>{fmtEntero(enInventario.reduce((s, c) => s + c.unds, 0))}</td>
                <td>{fmtKg(enInventario.reduce((s, c) => s + c.netoKg, 0))}</td>
                <td>{fmtEntero(enInventario.filter((c) => c.estado === 'punteada').length)} punteadas</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </>
  );
}
