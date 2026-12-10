import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, LoaderCircle, RefreshCw, Truck } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { TIPOS_DC, useDetalleDC, type DetalleDC, type TipoCanalDC } from './api';
import { generarDespachoCanalesPdf, generarTrasladoCanalesExcel, generarTrasladoCanalesPdf } from './informe-canales-export';

/* Detalle de una orden de despacho de canales (DC): la vista de FrigoAPP (No., barcode, código,
 * producto, unds, kg) ampliada con lote, fecha de sacrificio, código del animal, turno, género,
 * peso en frío y merma; y los informes: Reporte de traslado de canales (PDF y Excel) y Reporte de
 * despacho de canales a cliente (PDF). */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fk = (n: number | null | undefined, f = kg2) => (n == null ? '—' : f.format(n));
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export const InformeCanalCalienteDetallePage = () => <DetalleBase tipo="caliente" />;
export const InformeCanalFriaDetallePage = () => <DetalleBase tipo="frio" />;

function DetalleBase({ tipo }: { tipo: TipoCanalDC }) {
  const c = TIPOS_DC[tipo];
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useDetalleDC(id);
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
      setPdf({ url: r.url ?? URL.createObjectURL(r.doc!.output('blob')), nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${data.orden ?? `DC${data.dc}`}` });
    } finally {
      setGenerando(false);
    }
  };
  const operario = user?.fullName ?? '';

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Truck className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to={c.ruta} className="hover:underline">
                Despacho · {c.nombre}
              </Link>
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{data?.orden ? `Traslado de canales a proceso ${data.orden}` : `Orden de despacho ${data ? `DC${data.dc}` : ''}`}</h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Informes de la orden" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonBarra(true)}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          <button type="button" title="Reporte de traslado de canales (PDF)" aria-label="Reporte de traslado de canales en PDF" onClick={() => void generar(() => generarTrasladoCanalesPdf(data!, operario), 'Reporte de traslado de canales')} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title="Reporte de traslado de canales (Excel)" aria-label="Reporte de traslado de canales en Excel" onClick={() => void generar(() => generarTrasladoCanalesExcel(data!, operario), 'Reporte de traslado de canales · Excel')} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="X" />
          </button>
          <button type="button" title="Reporte de despacho de canales a cliente (PDF)" aria-label="Reporte de despacho de canales a cliente en PDF" onClick={() => void generar(() => generarDespachoCanalesPdf(data!, operario), 'Reporte de despacho de canales a cliente')} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="DC" />
          </button>
        </div>
        <Link to={c.ruta} title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de despacho o no se pudo cargar.</Card>}
      {data && <CuerpoCanales r={data} />}
    </div>
  );
}

/** Cuerpo del detalle (cabecera, tabla pieza por pieza y totales); también lo usa la OD del Informe desposte. */
export function CuerpoCanales({ r }: { r: DetalleDC }) {
  const t = r.totales;
  const n = r.piezas.length;
  const pad = (k: number) => String(k).padStart(Math.max(2, String(n).length), '0');
  return (
    <>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Cliente" valor={r.cliente.nit ? `${r.cliente.nit} - ${r.cliente.nombre}` : r.cliente.nombre} className="col-span-2" />
          <Dato etiqueta={r.orden ? 'Destino · órdenes de producción' : 'Destino'} valor={r.orden ? `${r.destino.nombre} · ${(r.ordenes ?? []).map((o) => `OP${o.op}`).join(', ')}` : `${r.destino.nombre}${r.destino.ciudad ? ` · ${r.destino.ciudad}` : ''}`} className="col-span-2" />
          <Dato etiqueta="Fecha de proceso" valor={fmtFecha(r.fecha)} destacado />
          <Dato etiqueta="Estado" valor={r.cerrada ? `Cerrada${r.cerradaAt ? ` · ${fmtHora(r.cerradaAt)}` : ''}` : r.estado === 'activo' ? (r.orden ? 'Abierta en Canal Fría' : 'Abierta') : 'Inactiva'} />
        </dl>
        <dl className="grid grid-cols-2 divide-y divide-border border-t border-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Lotes de sacrificio" valor={r.lotes.map((l) => `OB${l}`).join(', ') || '—'} />
          <Dato etiqueta="Fecha de sacrificio" valor={r.fechasSacrificio.map(fmtFecha).join(', ') || '—'} />
          <Dato etiqueta="Piezas · animales" valor={`${fmtEntero(t.piezas)} · ${fmtEntero(t.animales)}`} />
          <Dato etiqueta="Caliente (kg)" valor={fk(t.calienteKg, kg1)} destacado />
          <Dato etiqueta="Frío (kg)" valor={t.frioKg == null ? 'Sin pesar' : fk(t.frioKg, kg1)} />
          <Dato etiqueta="Merma" valor={t.mermaKg == null ? '—' : `${fk(t.mermaKg)} kg · ${fk(t.mermaPct)} %`} />
        </dl>
        {(r.guia || r.destino.direccion) && (
          <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
            {r.destino.direccion && <>Dirección: {r.destino.direccion}{r.destino.telefono ? ` · Tel. ${r.destino.telefono}` : ''}. </>}
            {r.guia && <>Guía {r.guia.codigo}{r.guia.placa ? ` · ${r.guia.tipoVehiculo ?? ''} ${r.guia.placa}`.trimEnd() : ''}{r.guia.conductor ? ` · ${r.guia.conductor}${r.guia.cedula ? ` C.C. ${r.guia.cedula}` : ''}` : ''}. </>}
            Creada por {r.creadaPor} el {fmtHora(r.creadaAt)}.
          </p>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                <th>No.</th>
                <th>Barcode</th>
                <th>Código</th>
                <th>Producto</th>
                <th>Lote</th>
                <th>F. sacrificio</th>
                <th>Animal</th>
                <th>Turno</th>
                <th>Género</th>
                <th>Cava</th>
                <th className="text-right">Caliente (kg)</th>
                <th className="text-right">Frío (kg)</th>
                <th className="text-right">Merma</th>
                <th>Operario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {r.piezas.map((p) => (
                <tr key={p.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                  <td className="text-muted-foreground">{pad(p.no)}</td>
                  <td className="font-mono font-semibold">
                    {p.precinto ? (
                      <Link to={`/recibo-materia-prima/consultar-animal?codigo=${encodeURIComponent(p.precinto)}`} className="text-primary underline-offset-2 hover:underline" title="Ver la trazabilidad del animal">
                        {p.precinto}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{p.productoCodigo}</td>
                  <td>{p.producto}</td>
                  <td>OB{p.lote}</td>
                  <td>{fmtFecha(p.fechaSacrificio)}</td>
                  <td className="font-mono">{p.codigoAnimal ?? '—'}</td>
                  <td>{p.turno}</td>
                  <td>{p.genero ?? '—'}</td>
                  <td>{p.cava}</td>
                  <td className="text-right">{fk(p.calienteKg)}</td>
                  <td className="text-right">{fk(p.frioKg)}</td>
                  <td className={cn('text-right', p.mermaKg != null && p.mermaKg > 0 && 'text-destructive')}>{p.mermaKg == null ? '—' : `${fk(p.mermaKg)} · ${fk(p.mermaPct)} %`}</td>
                  <td className="max-w-48 truncate" title={p.operario}>
                    {p.operario} <span className="text-xs text-muted-foreground">{fmtHora(p.at)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-muted/30 text-xs font-semibold">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td colSpan={10}>
                  Totales · {fmtEntero(t.piezas)} piezas · {fmtEntero(t.animales)} animales · promedio {fk(t.promedioKg, kg1)} kg
                  {t.sinPesoFrio > 0 && ` · ${t.sinPesoFrio} sin peso en frío`}
                </td>
                <td className="text-right tabular-nums">{fk(t.calienteKg)}</td>
                <td className="text-right tabular-nums">{fk(t.frioKg)}</td>
                <td className="text-right tabular-nums">{t.mermaKg == null ? '—' : `${fk(t.mermaKg)} · ${fk(t.mermaPct)} %`}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <dl className="grid grid-cols-3 divide-x divide-border border-t border-border">
          <Dato etiqueta="Empaques" valor={fmtEntero(t.piezas)} />
          <Dato etiqueta="Unds." valor={fmtEntero(t.piezas)} />
          <Dato etiqueta={r.tipo === 'frio' && t.frioKg != null ? 'Total frío (kg)' : 'Total caliente (kg)'} valor={fk(r.tipo === 'frio' && t.frioKg != null ? t.frioKg : t.calienteKg)} destacado />
        </dl>
      </Card>
    </>
  );
}
