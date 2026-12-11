import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, LoaderCircle, Package, RefreshCw } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { useDetalleDCPosta, type DetalleDCPosta } from './api';
import { generarDespachoPostaDetalladoExcel, generarDespachoPostaExcel, generarDespachoPostaPdf, generarDespachoPostaPorRefPdf } from './despacho-posta-export';
import { RUTA_INFORME_PRODUCTOS } from './InformeProductosPage';

/* Detalle de una orden de despacho de productos (DC de posta): la vista de FrigoAPP (No.,
 * barcode, código, producto, unds, kg) ampliada con referencia, tienda y operario, el consolidado
 * por producto, y los reportes: despacho de posta a cliente (PDF, PDF por referencia, Excel) y
 * Excel detallado empaque por empaque. */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fk = (n: number | null | undefined) => (n == null ? '—' : kg2.format(n));
// Totales como los muestra FrigoAPP: 039 | 039 | 834.80.
const pad3 = (n: number) => String(n).padStart(3, '0');
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');
const TIPO_EMPAQUE: Record<DetalleDCPosta['items'][number]['tipo'], string> = { canastilla: 'Canastilla', acondicionamiento: 'Acondicionamiento', pieza: 'Etiqueta', posta: 'Posta' };

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export function InformeProductosDetallePage() {
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useDetalleDCPosta(id);
  const { user } = useAuth();

  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  const generar = async (fn: () => Promise<{ doc?: { output: (t: 'blob') => Blob }; url?: string; nombre: string; hoja?: HojaSacrificio }>, titulo: string) => {
    if (!data) return;
    setGenerando(true);
    try {
      const r = await fn();
      setPdf({ url: r.url ?? URL.createObjectURL(r.doc!.output('blob')), nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${data.orden}` });
    } finally {
      setGenerando(false);
    }
  };
  const operario = user?.fullName ?? '';
  const informes = [
    { letra: 'PDF', titulo: 'Reporte de despacho de posta a cliente', fn: generarDespachoPostaPdf },
    { letra: 'REF', titulo: 'Reporte de despacho de posta a cliente por referencia', fn: generarDespachoPostaPorRefPdf },
    { letra: 'X', titulo: 'Reporte de despacho de posta detallado por empaque · Excel', fn: generarDespachoPostaDetalladoExcel },
    { letra: 'X2', titulo: 'Reporte de despacho de posta a cliente · Excel', fn: generarDespachoPostaExcel },
  ] as const;

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Package className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to={RUTA_INFORME_PRODUCTOS} className="hover:underline">
                Despacho · Productos
              </Link>
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{data?.tipo === 'OT' ? `Despacho de M.P. a proceso ${data.orden}` : `Orden de despacho ${data?.orden ?? ''}`}</h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Informes de la orden" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonBarra(true)}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          {informes.map((i) => (
            <button key={i.letra} type="button" title={i.titulo} aria-label={i.titulo} onClick={() => void generar(() => Promise.resolve(i.fn(data!, operario)), i.titulo)} disabled={!data || generando} className={botonBarra(!!data)}>
              <IconoArchivo letra={i.letra} />
            </button>
          ))}
        </div>
        <Link to={RUTA_INFORME_PRODUCTOS} title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de despacho o no se pudo cargar.</Card>}
      {data && <CuerpoProductos r={data} />}
    </div>
  );
}

/** Cuerpo del detalle (cabecera, empaques y totales); también lo usa el modal de la OT en el Informe de acondicionamiento. */
export function CuerpoProductos({ r }: { r: DetalleDCPosta }) {
  const t = r.totales;
  const n = r.items.length;
  const pad = (k: number) => String(k).padStart(Math.max(2, String(n).length), '0');
  const conRef = r.referencias.length > 0;
  const conTienda = r.tiendas.length > 0;
  // En una OT no interesa el tipo de empaque; lo que importa es el lote (OP/OC) de origen.
  const conEmpaque = r.tipo !== 'OT';
  return (
    <>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Cliente" valor={r.cliente.nit ? `${r.cliente.nit} - ${r.cliente.nombre}` : r.cliente.nombre} className="col-span-2" />
          <Dato etiqueta="Destino" valor={`${r.destino.nombre}${r.destino.ciudad ? ` · ${r.destino.ciudad}` : ''}`} className="col-span-2" />
          <Dato etiqueta="Fecha de proceso" valor={fmtFecha(r.fecha)} destacado />
          <Dato etiqueta="Estado" valor={r.cerrada ? `Cerrada${r.cerradaAt ? ` · ${fmtHora(r.cerradaAt)}` : ''}` : r.estado === 'activo' ? 'Abierta' : 'Inactiva'} />
        </dl>
        <dl className="grid grid-cols-2 divide-y divide-border border-t border-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato
            etiqueta={r.tipo === 'OT' ? 'Orden de acondicionamiento' : 'Referencia'}
            valor={
              r.tipo === 'OT' && r.ocs.length ? (
                <span className="inline-flex flex-wrap justify-center gap-x-2">
                  {r.ocs.map((oc) => (
                    <Link key={oc.id} to={`/orden-produccion/informe-acondicionamiento/`} className="font-semibold text-primary underline-offset-2 hover:underline" title="Ver el informe de acondicionamiento">
                      OC{oc.numero}
                    </Link>
                  ))}
                </span>
              ) : (
                r.referencias.join(', ') || '—'
              )
            }
          />
          <Dato etiqueta="Tiendas" valor={r.tiendas.join(', ') || '—'} />
          <Dato etiqueta="Productos" valor={fmtEntero(t.productos)} />
          <Dato etiqueta="Empaques · unds." valor={`${fmtEntero(t.empaques)} · ${fmtEntero(t.unds)}`} />
          <Dato etiqueta="Cant. (kg)" valor={fk(t.kg)} destacado />
          <Dato etiqueta="Peso etiqueta (kg)" valor={fk(t.etiquetaKg)} />
        </dl>
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {r.destino.direccion && <>Dirección: {r.destino.direccion}{r.destino.telefono ? ` · Tel. ${r.destino.telefono}` : ''}. </>}
          {r.guia && <>Guía {r.guia.codigo}{r.guia.placa ? ` · ${r.guia.tipoVehiculo ?? ''} ${r.guia.placa}`.trimEnd() : ''}{r.guia.conductor ? ` · ${r.guia.conductor}${r.guia.cedula ? ` C.C. ${r.guia.cedula}` : ''}` : ''}. </>}
          Creada por {r.creadaPor} el {fmtHora(r.creadaAt)}.
        </p>
      </Card>

      <Card className="overflow-hidden">
        <h2 className="px-4 pt-3 text-sm font-semibold">{r.tipo === 'OT' ? 'Empaques trasladados a proceso' : 'Empaques despachados'}</h2>
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                <th>No.</th>
                <th>Barcode</th>
                <th>Código</th>
                <th>Producto</th>
                {conEmpaque && <th>Empaque</th>}
                {conRef && <th>Ref.</th>}
                {conTienda && <th>Tienda</th>}
                <th>Lote</th>
                <th className="text-right">Unds.</th>
                <th className="text-right">Cant. (kg)</th>
                <th className="text-right">Etiqueta (kg)</th>
                <th>Operario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {r.items.map((i) => (
                <tr key={i.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                  <td className="text-muted-foreground">{pad(i.no)}</td>
                  <td className="font-mono font-semibold">
                    <Link to={`/embalaje/consultar-etiqueta?codigo=${encodeURIComponent(i.codigo)}`} className="text-primary underline-offset-2 hover:underline" title="Ver la hoja de vida del empaque">
                      {i.codigo}
                    </Link>
                  </td>
                  <td>{i.productoCodigo}</td>
                  <td>{i.producto}</td>
                  {conEmpaque && <td className="text-xs text-muted-foreground">{TIPO_EMPAQUE[i.tipo]}</td>}
                  {conRef && <td>{i.ref ?? '—'}</td>}
                  {conTienda && (
                    <td className="max-w-48 truncate" title={i.tienda ?? undefined}>
                      {i.tienda ?? '—'}
                    </td>
                  )}
                  <td>{i.lote ?? '—'}</td>
                  <td className="text-right">{fmtEntero(i.unds)}</td>
                  <td className="text-right">{fk(i.kg)}</td>
                  <td className={cn('text-right', Math.abs(i.etiquetaKg - i.kg) > 0.05 && 'text-amber-700')}>{fk(i.etiquetaKg)}</td>
                  <td className="max-w-48 truncate" title={i.operario}>
                    {i.operario} <span className="text-xs text-muted-foreground">{fmtHora(i.at)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-muted/30 text-xs font-semibold">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td colSpan={5 + (conEmpaque ? 1 : 0) + (conRef ? 1 : 0) + (conTienda ? 1 : 0)}>Totales · {fmtEntero(t.empaques)} empaques</td>
                <td className="text-right tabular-nums">{fmtEntero(t.unds)}</td>
                <td className="text-right tabular-nums">{fk(t.kg)}</td>
                <td className="text-right tabular-nums">{fk(t.etiquetaKg)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <dl className="grid grid-cols-3 divide-x divide-border border-t border-border">
          <Dato etiqueta="Empaques" valor={pad3(t.empaques)} destacado />
          <Dato etiqueta="Unds." valor={pad3(t.unds)} destacado />
          <Dato etiqueta="Total (kg)" valor={fk(t.kg)} destacado />
        </dl>
      </Card>

      {r.tipo !== 'OT' && (
      <Card className="overflow-hidden">
        <h2 className="px-4 pt-3 text-sm font-semibold">Consolidado por producto</h2>
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                <th>No.</th>
                <th>Código</th>
                <th>Producto</th>
                <th className="text-right">Empaques</th>
                <th className="text-right">Unds.</th>
                <th className="text-right">Promedio (kg)</th>
                <th className="text-right">Cant. (kg)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {r.productos.map((p) => (
                <tr key={p.productoCodigo} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5 [&>td]:align-top">
                  <td className="text-muted-foreground">{String(p.no).padStart(2, '0')}</td>
                  <td>{p.productoCodigo}</td>
                  <td>{p.producto}</td>
                  <td className="text-right">{fmtEntero(p.empaques)}</td>
                  <td className="text-right">{fmtEntero(p.unds)}</td>
                  <td className="text-right">{fk(p.promedioKg)}</td>
                  <td className="text-right">
                    <span className="font-semibold">{fk(p.kg)}</span>
                    {conRef && p.porRef.length > 1 && (
                      <ul className="mt-0.5 text-xs text-muted-foreground">
                        {p.porRef.map((x) => (
                          <li key={x.ref}>
                            Ref. {x.ref}: {fk(x.kg)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-muted/30 text-xs font-semibold">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td colSpan={3}>{fmtEntero(t.productos)} productos</td>
                <td className="text-right tabular-nums">{fmtEntero(t.empaques)}</td>
                <td className="text-right tabular-nums">{fmtEntero(t.unds)}</td>
                <td />
                <td className="text-right tabular-nums">{fk(t.kg)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
      )}
    </>
  );
}
