import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { CircleX, History, LoaderCircle, MessageCircle, RefreshCw, Truck } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { AvisosChip } from '@/features/informes/InformeDespostePage';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { TIPOS_DC, useDetalleDC, type BitacoraDC, type DetalleDC, type GrupoDC, type TipoCanalDC } from './api';
import { duracionMin, textoWhatsAppDetalleDC } from './informe-canal-fria-export';
import { generarDespachoCanalesPdf, generarTrasladoCanalesExcel, generarTrasladoCanalesPdf } from './informe-canales-export';
import { EstadoRealChip, MermaChip } from './InformeCanalesPage';

/* Detalle de una orden de despacho de canales (DC) 2.0: la vista de FrigoAPP (No., barcode, código,
 * producto, unds, kg) ampliada con lote, fecha de sacrificio, código del animal, turno, género, peso
 * en frío, merma real frente a la esperada por días en frío, avisos por pieza, resúmenes por lote /
 * cava / tipo de pieza, personal y tiempos de pistoleo, bitácora (creación, pistoleo, correcciones,
 * cierre, guía) y enlaces a la OB, la OP, la guía y la trazabilidad del animal; y los informes:
 * Reporte de traslado de canales (PDF y Excel) y Reporte de despacho de canales a cliente (PDF). */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fk = (n: number | null | undefined, f = kg2) => (n == null ? '—' : f.format(n));
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const soloHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');
const ACCION: Record<string, { texto: string; clase: string }> = {
  creada: { texto: 'Creada', clase: 'bg-muted text-muted-foreground' },
  pistoleo: { texto: 'Pistoleo', clase: 'bg-sky-100 text-sky-800' },
  correccion: { texto: 'Corrección', clase: 'bg-amber-100 text-amber-900' },
  cerrada: { texto: 'Cierre', clase: 'bg-emerald-100 text-emerald-800' },
  guia: { texto: 'Guía', clase: 'bg-violet-100 text-violet-800' },
};

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export const InformeCanalesDetallePage = () => {
  const { tipo } = useParams();
  if (tipo !== 'caliente' && tipo !== 'frio') return <Navigate to={TIPOS_DC.caliente.ruta} replace />;
  return <DetalleBase key={tipo} tipo={tipo} />;
};

function DetalleBase({ tipo }: { tipo: TipoCanalDC }) {
  const c = TIPOS_DC[tipo];
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useDetalleDC(id);
  const { user } = useAuth();

  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const [copiado, setCopiado] = useState(false);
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
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoWhatsAppDetalleDC(data, window.location.href);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };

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
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
              {data?.orden ? `Traslado de canales a proceso ${data.orden}` : `Orden de despacho ${data ? `DC${data.dc}` : ''}`}
              {data && <EstadoRealChip estado={data.estadoReal} cerradaAt={data.cerradaAt} />}
              {data && <AvisosChip avisos={data.avisos} />}
            </h1>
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
          <button type="button" title="Copiar resumen para WhatsApp" aria-label="Copiar resumen para WhatsApp" onClick={() => void copiarWhatsApp()} disabled={!data} className={botonBarra(!!data)}>
            <MessageCircle className={cn('size-6', copiado ? 'text-emerald-600' : 'text-emerald-700')} />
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

/** Cuerpo del detalle (cabecera, avisos, tabla pieza por pieza, resúmenes, personal y bitácora); también lo usa la OD del Informe desposte. */
export function CuerpoCanales({ r }: { r: DetalleDC }) {
  const t = r.totales;
  const n = r.piezas.length;
  const frio = r.tipo === 'frio';
  const pad = (k: number) => String(k).padStart(Math.max(2, String(n).length), '0');
  const tolerancia = r.tolerancia ?? 1.5;
  const avisos = r.avisos ?? [];
  const bitacora = r.bitacora ?? [];
  const personal = r.personal ?? [];
  return (
    <>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Cliente" valor={r.cliente.nit ? `${r.cliente.nit} - ${r.cliente.nombre}` : r.cliente.nombre} className="col-span-2" />
          <Dato
            etiqueta={r.orden ? 'Destino · órdenes de producción' : 'Destino'}
            valor={
              r.orden ? (
                <>
                  {r.destino.nombre} ·{' '}
                  {(r.ordenes ?? []).map((o, i) => (
                    <Link key={o.id} to={`/orden-produccion/informe-desposte/${o.id}`} className="text-primary underline-offset-2 hover:underline" title="Informe de desposte">
                      {i ? ', ' : ''}OP{o.op}
                    </Link>
                  ))}
                </>
              ) : (
                `${r.destino.nombre}${r.destino.ciudad ? ` · ${r.destino.ciudad}` : ''}`
              )
            }
            className="col-span-2"
          />
          <Dato etiqueta="Fecha de proceso" valor={fmtFecha(r.fecha)} destacado />
          <Dato etiqueta="Estado" valor={<EstadoRealChip estado={r.estadoReal} cerradaAt={r.cerradaAt} />} />
        </dl>
        <dl className="grid grid-cols-2 divide-y divide-border border-t border-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato
            etiqueta="Lotes de sacrificio"
            valor={
              r.lotes.length || r.lotesExternos?.length ? (
                <>
                  {r.lotes.map((l, i) => (
                    <Link key={l} to={`/recibo-materia-prima/informe-sacrificio/${l}`} className="text-primary underline-offset-2 hover:underline" title="Informe de sacrificio">
                      {i ? ', ' : ''}OB{l}
                    </Link>
                  ))}
                  {r.lotesExternos?.length ? <span title="Canales recibidas de otra planta">{r.lotes.length ? ', ' : ''}{r.lotesExternos.map((l) => `Lote ${l}`).join(', ')} (recibidas)</span> : null}
                </>
              ) : (
                '—'
              )
            }
          />
          <Dato etiqueta="Fecha de sacrificio" valor={r.fechasSacrificio.map(fmtFecha).join(', ') || '—'} />
          <Dato etiqueta="Piezas · animales" valor={`${fmtEntero(t.piezas)} · ${fmtEntero(t.animales)}`} />
          <Dato etiqueta="Caliente (kg)" valor={fk(t.calienteKg, kg1)} destacado />
          <Dato etiqueta="Frío (kg)" valor={t.frioKg == null ? 'Sin pesar' : fk(t.frioKg, kg1)} />
          <Dato etiqueta={frio ? 'Merma · esperada' : 'Merma'} valor={t.mermaKg == null ? '—' : <>{fk(t.mermaKg)} kg · <MermaChip real={t.mermaPct} esperada={frio ? t.mermaEsperada : null} tolerancia={tolerancia} dias={t.diasFrioProm} /></>} />
        </dl>
        {frio && (
          <dl className="grid grid-cols-2 divide-y divide-border border-t border-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
            <Dato etiqueta="Días en frío (prom.)" valor={t.diasFrioProm == null ? '—' : `${n1.format(t.diasFrioProm)} días`} />
            <Dato etiqueta="Pistoleo" valor={r.tiempos?.minutos == null ? '—' : `${soloHora(r.tiempos.primera!)} – ${soloHora(r.tiempos.ultima!)} · ${duracionMin(r.tiempos.minutos)}`} />
            <Dato etiqueta="Ritmo" valor={r.tiempos?.piezasHora ? `${n1.format(r.tiempos.piezasHora)} piezas/h` : '—'} />
            <Dato etiqueta="Personal" valor={personal.length ? personal.map((p) => `${p.nombre} (${p.piezas})`).join(', ') : '—'} className="col-span-2" />
            <Dato etiqueta="Guía" valor={r.guia ? <Link to={`/despacho/guias-transporte?buscar=${encodeURIComponent(r.guia.codigo)}`} className="text-primary underline-offset-2 hover:underline">{r.guia.codigo}</Link> : r.cerrada && !r.orden ? <span className="text-amber-700">Sin guía</span> : '—'} />
          </dl>
        )}
        {!!(r.guia || r.destino.direccion || r.remisiones?.length) && (
          <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
            {r.destino.direccion && <>Dirección: {r.destino.direccion}{r.destino.telefono ? ` · Tel. ${r.destino.telefono}` : ''}. </>}
            {r.guia && <>Guía {r.guia.codigo}{r.guia.placa ? ` · ${r.guia.tipoVehiculo ?? ''} ${r.guia.placa}`.trimEnd() : ''}{r.guia.conductor ? ` · ${r.guia.conductor}${r.guia.cedula ? ` C.C. ${r.guia.cedula}` : ''}` : ''}. </>}
            {r.remisiones?.length ? <>Remisiones: {r.remisiones.map((m) => `${m.numero != null ? `N.º ${m.numero}` : 'sin número'}${m.tienda ? ` (${m.tienda})` : ''}`).join(', ')}. </> : null}
            Creada por {r.creadaPor} el {fmtHora(r.creadaAt)}.
          </p>
        )}
        {avisos.length > 0 && (
          <ul className="flex flex-col gap-1 border-t border-border bg-amber-50/60 px-4 py-2 text-xs">
            {avisos.map((a, i) => (
              <li key={i} className={cn('flex items-start gap-1.5', a.grave ? 'text-red-800' : 'text-amber-900')}>
                <span className={cn('mt-1 size-1.5 shrink-0 rounded-full', a.grave ? 'bg-red-500' : 'bg-amber-500')} />
                {a.texto}
              </li>
            ))}
          </ul>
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
                {frio && <th className="text-right" title="Días en frío (sacrificio → despacho menos uno)">Días</th>}
                <th className="text-right">Caliente (kg)</th>
                <th className="text-right">Frío (kg)</th>
                <th className="text-right" title={frio ? 'Merma real / esperada según días en frío' : 'Merma'}>Merma</th>
                <th>Operario</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {r.piezas.map((p) => (
                <tr key={p.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', p.avisos?.some((a) => a.grave) && 'bg-red-50/60')}>
                  <td className="text-muted-foreground">{pad(p.no)}</td>
                  <td className="font-mono font-semibold">
                    {p.precinto && !p.recibida ? (
                      <Link to={`/recibo-materia-prima/consultar-animal?codigo=${encodeURIComponent(p.precinto)}`} className="text-primary underline-offset-2 hover:underline" title="Ver la trazabilidad del animal">
                        {p.precinto}
                      </Link>
                    ) : (
                      (p.precinto ?? '—')
                    )}
                  </td>
                  <td>{p.productoCodigo}</td>
                  <td>{p.producto}</td>
                  <td>
                    {p.recibida ? (
                      <span title="Canal recibida de otra planta">{p.lote}</span>
                    ) : (
                      <Link to={`/recibo-materia-prima/informe-sacrificio/${p.lote}`} className="text-primary underline-offset-2 hover:underline" title="Informe de sacrificio">
                        OB{p.lote}
                      </Link>
                    )}
                  </td>
                  <td>{fmtFecha(p.fechaSacrificio)}</td>
                  <td className="font-mono">{p.codigoAnimal ?? '—'}</td>
                  <td>{p.turno ?? '—'}</td>
                  <td>{p.genero ?? '—'}</td>
                  <td>{p.cava}</td>
                  {frio && <td className={cn('text-right', p.diasFrio > 7 ? 'font-semibold text-red-700' : p.diasFrio > 4 ? 'text-amber-700' : '')}>{p.diasFrio}</td>}
                  <td className="text-right">{fk(p.calienteKg)}</td>
                  <td className="text-right">{fk(p.frioKg)}</td>
                  <td className="text-right">
                    {p.mermaKg == null ? '—' : (
                      <>
                        {fk(p.mermaKg)} · <MermaChip real={p.mermaPct} esperada={frio ? p.mermaEsperada : null} tolerancia={tolerancia} dias={p.diasFrio} />
                      </>
                    )}
                  </td>
                  <td className="max-w-48 truncate" title={p.operario}>
                    {p.operario} <span className="text-xs text-muted-foreground">{fmtHora(p.at)}</span>
                  </td>
                  <td>
                    <AvisosChip avisos={p.avisos ?? []} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-muted/30 text-xs font-semibold">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td colSpan={frio ? 11 : 10}>
                  Totales · {fmtEntero(t.piezas)} piezas · {fmtEntero(t.animales)} animales · promedio {fk(t.promedioKg, kg1)} kg
                  {t.sinPesoFrio > 0 && ` · ${t.sinPesoFrio} sin peso en frío`}
                </td>
                <td className="text-right tabular-nums">{fk(t.calienteKg)}</td>
                <td className="text-right tabular-nums">{fk(t.frioKg)}</td>
                <td className="text-right tabular-nums">{t.mermaKg == null ? '—' : `${fk(t.mermaKg)} · ${fk(t.mermaPct)} %`}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
        <dl className="grid grid-cols-3 divide-x divide-border border-t border-border">
          <Dato etiqueta="Empaques" valor={fmtEntero(t.piezas)} />
          <Dato etiqueta="Unds." valor={fmtEntero(t.piezas)} />
          <Dato etiqueta={frio && t.frioKg != null ? 'Total frío (kg)' : 'Total caliente (kg)'} valor={fk(frio && t.frioKg != null ? t.frioKg : t.calienteKg)} destacado />
        </dl>
      </Card>

      {(r.porLote?.length > 1 || r.porCava?.length > 1 || r.porPieza?.length > 1) && (
        <div className={cn('grid gap-4', [r.porLote?.length > 1, r.porCava?.length > 1, r.porPieza?.length > 1].filter(Boolean).length === 3 ? 'lg:grid-cols-3' : [r.porLote?.length > 1, r.porCava?.length > 1, r.porPieza?.length > 1].filter(Boolean).length === 2 ? 'lg:grid-cols-2' : '')}>
          {r.porLote?.length > 1 && <Resumen titulo="Por lote de sacrificio" filas={r.porLote} frio={frio} tolerancia={tolerancia} enlace={(g) => (/^\d+$/.test(g.clave) ? `/recibo-materia-prima/informe-sacrificio/${g.clave}` : '')} sub={(g) => [g.fecha ? fmtFecha(g.fecha) : null, g.proveedorCliente].filter(Boolean).join(' · ')} />}
          {r.porCava?.length > 1 && <Resumen titulo="Por cava" filas={r.porCava} frio={frio} tolerancia={tolerancia} />}
          {r.porPieza?.length > 1 && <Resumen titulo="Por tipo de pieza" filas={r.porPieza} frio={frio} tolerancia={tolerancia} />}
        </div>
      )}

      {(personal.length > 0 || bitacora.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
          {personal.length > 0 && (
            <Card className="overflow-hidden">
              <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">Personal y tiempos</div>
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                    <th>Operario</th>
                    <th className="text-right">Piezas</th>
                    <th className="text-right">Kg</th>
                    <th>Primera – última</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {personal.map((p) => (
                    <tr key={p.id} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                      <td className="max-w-48 truncate">{p.nombre}</td>
                      <td className="text-right">{fmtEntero(p.piezas)}</td>
                      <td className="text-right">{kg1.format(p.kg)}</td>
                      <td>{soloHora(p.primera)} – {soloHora(p.ultima)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          {bitacora.length > 0 && (
            <Card className="overflow-hidden">
              <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm font-semibold">
                <History className="size-4 text-muted-foreground" /> Bitácora
              </div>
              <ul className="divide-y divide-border">
                {bitacora.map((b, i) => (
                  <Evento key={i} b={b} />
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}

function Resumen({ titulo, filas, frio, tolerancia, enlace, sub }: { titulo: string; filas: GrupoDC[]; frio: boolean; tolerancia: number; enlace?: (g: GrupoDC) => string; sub?: (g: GrupoDC) => string }) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">{titulo}</div>
      <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
            <th />
            <th className="text-right">Piezas</th>
            <th className="text-right">Caliente</th>
            <th className="text-right">Frío</th>
            <th className="text-right">Merma</th>
            {frio && <th className="text-right">Días</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((g) => {
            const s = sub?.(g);
            return (
              <tr key={g.clave} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                <td>
                  {enlace && enlace(g) ? (
                    <Link to={enlace(g)} className="font-semibold text-primary underline-offset-2 hover:underline">
                      {g.etiqueta}
                    </Link>
                  ) : (
                    <span className="font-semibold">{g.etiqueta}</span>
                  )}
                  {s && <span className="ml-1 text-[11px] text-muted-foreground">{s}</span>}
                </td>
                <td className="text-right">{fmtEntero(g.piezas)}</td>
                <td className="text-right">{kg1.format(g.calienteKg)}</td>
                <td className="text-right">{g.frioKg == null ? '—' : kg1.format(g.frioKg)}</td>
                <td className="text-right">
                  <MermaChip real={g.mermaPct} esperada={null} tolerancia={tolerancia} />
                </td>
                {frio && <td className="text-right">{n1.format(g.diasFrio)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </Card>
  );
}

function Evento({ b }: { b: BitacoraDC }) {
  const a = ACCION[b.accion] ?? { texto: b.accion, clase: 'bg-muted text-muted-foreground' };
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 py-2 text-sm">
      <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">{fmtHora(b.fecha)}</span>
      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', a.clase)}>{a.texto}</span>
      <span className="min-w-0 flex-1">{b.detalle}</span>
      <span className="text-xs text-muted-foreground">{b.usuario}</span>
    </li>
  );
}
