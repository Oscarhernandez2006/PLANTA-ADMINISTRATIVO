import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, History, LoaderCircle, MessageCircle, Package, RefreshCw, Scale } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { useDetalleDCPosta, type BitacoraDC, type DetalleDCPosta, type GrupoPosta } from './api';
import { generarDespachoPostaDetalladoExcel, generarDespachoPostaExcel, generarDespachoPostaPdf, generarDespachoPostaPorRefPdf } from './despacho-posta-export';
import { AvisosChip } from '@/features/informes/InformeDespostePage';
import { duracionMin } from './informe-canal-fria-export';
import { textoWhatsAppDetallePosta } from './informe-productos-export';
import { EstadoRealChip } from './InformeCanalesPage';
import { DifChip, RUTA_INFORME_PRODUCTOS, VencimientoChip } from './InformeProductosPage';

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
const soloHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ACCION: Record<string, { texto: string; clase: string }> = {
  creada: { texto: 'Creada', clase: 'bg-muted text-muted-foreground' },
  pistoleo: { texto: 'Pistoleo', clase: 'bg-sky-100 text-sky-800' },
  arrume: { texto: 'Arrume', clase: 'bg-violet-100 text-violet-800' },
  cerrada: { texto: 'Cierre', clase: 'bg-emerald-100 text-emerald-800' },
  guia: { texto: 'Guía', clase: 'bg-amber-100 text-amber-900' },
};
const rutaOrigen = (o: { clase: 'OP' | 'OC' | 'RC'; id: string }) => (o.clase === 'OP' ? `/orden-produccion/informe-desposte/${o.id}` : o.clase === 'OC' ? `/orden-produccion/informe-acondicionamiento/${o.id}` : null);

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
      setPdf({ url: r.url ?? URL.createObjectURL(r.doc!.output('blob')), nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${data.orden}` });
    } finally {
      setGenerando(false);
    }
  };
  const operario = user?.fullName ?? '';
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoWhatsAppDetallePosta(data, window.location.href);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };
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
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
              {data?.tipo === 'OT' ? `Despacho de M.P. a proceso ${data.orden}` : `Orden de despacho ${data?.orden ?? ''}`}
              {data && <EstadoRealChip estado={data.estadoReal} cerradaAt={data.cerradaAt} />}
              {data && <AvisosChip avisos={data.avisos} />}
            </h1>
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
          <button type="button" title="Copiar resumen para WhatsApp" aria-label="Copiar resumen para WhatsApp" onClick={() => void copiarWhatsApp()} disabled={!data} className={botonBarra(!!data)}>
            <MessageCircle className={cn('size-6', copiado ? 'text-emerald-600' : 'text-emerald-700')} />
          </button>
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

/** Cuerpo del detalle (cabecera, avisos, arrumes, empaques, consolidado, resúmenes, personal y bitácora); también lo usa el modal de la OT en el Informe de acondicionamiento. */
export function CuerpoProductos({ r }: { r: DetalleDCPosta }) {
  const t = r.totales;
  const n = r.items.length;
  const pad = (k: number) => String(k).padStart(Math.max(2, String(n).length), '0');
  const conRef = r.referencias.length > 0;
  const conTienda = r.tiendas.length > 0;
  // En una OT no interesa el tipo de empaque; lo que importa es el origen (OP/OC).
  const conEmpaque = r.tipo !== 'OT';
  const conArrume = r.items.some((i) => i.arrume != null);
  const avisos = r.avisos ?? [];
  const arrumes = r.arrumes ?? [];
  const personal = r.personal ?? [];
  const bitacora = r.bitacora ?? [];
  const diasJustos = r.diasJustos ?? 3;
  const v = r.vencimiento;
  const difTotal = arrumes.reduce((s, a) => s + (a.difKg ?? 0), 0);
  const columnasAntes = 4 + (conEmpaque ? 1 : 0) + (conRef ? 1 : 0) + (conTienda ? 1 : 0) + 3 + (conArrume ? 1 : 0);
  return (
    <>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Cliente" valor={r.cliente.nit ? `${r.cliente.nit} - ${r.cliente.nombre}` : r.cliente.nombre} className="col-span-2" />
          <Dato etiqueta="Destino" valor={`${r.destino.nombre}${r.destino.ciudad ? ` · ${r.destino.ciudad}` : ''}`} className="col-span-2" />
          <Dato etiqueta="Fecha de proceso" valor={fmtFecha(r.fecha)} destacado />
          <Dato etiqueta="Estado" valor={<EstadoRealChip estado={r.estadoReal} cerradaAt={r.cerradaAt} />} />
        </dl>
        <dl className="grid grid-cols-2 divide-y divide-border border-t border-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato
            etiqueta={r.tipo === 'OT' ? 'Orden de acondicionamiento' : 'Origen'}
            valor={
              r.tipo === 'OT' && r.ocs.length ? (
                <span className="inline-flex flex-wrap justify-center gap-x-2">
                  {r.ocs.map((oc) => (
                    <Link key={oc.id} to={`/orden-produccion/informe-acondicionamiento/${oc.id}`} className="font-semibold text-primary underline-offset-2 hover:underline" title="Ver el informe de acondicionamiento">
                      OC{oc.numero}
                    </Link>
                  ))}
                </span>
              ) : (r.porOrigen ?? []).length ? (
                <span className="inline-flex flex-wrap justify-center gap-x-2">
                  {r.porOrigen.map((o) => {
                    const ruta = o.clase && o.origenId ? rutaOrigen({ clase: o.clase, id: o.origenId }) : null;
                    return ruta ? (
                      <Link key={o.clave} to={ruta} className="font-semibold text-primary underline-offset-2 hover:underline" title={`${o.empaques} empaques · ${kg1.format(o.kg)} kg`}>
                        {o.etiqueta}
                      </Link>
                    ) : (
                      <span key={o.clave}>{o.etiqueta}</span>
                    );
                  })}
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
        <dl className="grid grid-cols-2 divide-y divide-border border-t border-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Vencimiento al despachar" valor={v ? <VencimientoChip v={v} diasJustos={diasJustos} /> : '—'} />
          <Dato etiqueta="Días desde empaque" valor={v?.diasDesdeEmpaqueProm == null ? '—' : `${v.diasDesdeEmpaqueProm} prom.`} />
          <Dato etiqueta="Arrumes" valor={arrumes.length ? <>{arrumes.length} · <DifChip difKg={arrumes.some((a) => a.brutoKg != null) ? Math.round(difTotal * 100) / 100 : null} fuera={arrumes.some((a) => a.fuera)} grave={arrumes.some((a) => a.grave)} /></> : '—'} />
          <Dato etiqueta="Pistoleo" valor={r.tiempos?.minutos == null ? '—' : `${soloHora(r.tiempos.primera!)} – ${soloHora(r.tiempos.ultima!)} · ${duracionMin(r.tiempos.minutos)}${r.tiempos.empaquesHora ? ` · ${r.tiempos.empaquesHora} emp/h` : ''}`} />
          <Dato etiqueta="Personal" valor={personal.length ? personal.map((p) => `${p.nombre} (${p.empaques})`).join(', ') : '—'} />
          <Dato etiqueta="Guía" valor={r.guia ? <Link to={`/despacho/guias-transporte?buscar=${encodeURIComponent(r.guia.codigo)}`} className="text-primary underline-offset-2 hover:underline">{r.guia.codigo}</Link> : r.tipo === 'DC' && r.cerrada ? <span className="text-amber-700">Sin guía</span> : '—'} />
        </dl>
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {r.destino.direccion && <>Dirección: {r.destino.direccion}{r.destino.telefono ? ` · Tel. ${r.destino.telefono}` : ''}. </>}
          {r.guia && <>Guía {r.guia.codigo}{r.guia.placa ? ` · ${r.guia.tipoVehiculo ?? ''} ${r.guia.placa}`.trimEnd() : ''}{r.guia.conductor ? ` · ${r.guia.conductor}${r.guia.cedula ? ` C.C. ${r.guia.cedula}` : ''}` : ''}. </>}
          {r.remisiones?.length ? <>Remisiones: {r.remisiones.map((m) => `${m.numero != null ? `N.º ${m.numero}` : 'sin número'}${m.tienda ? ` (${m.tienda})` : ''}`).join(', ')}. </> : null}
          Creada por {r.creadaPor} el {fmtHora(r.creadaAt)}.
          {r.tiempos?.esperaMin ? ` Primer empaque ${duracionMin(r.tiempos.esperaMin)} después.` : ''}
        </p>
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

      {arrumes.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm">
            <Scale className="size-4 text-muted-foreground" />
            <span className="font-semibold">Control de arrumes</span>
            <span className="text-muted-foreground">· báscula frente a netos + taras + estiba · tolerancia 1 kg o 1 %</span>
          </div>
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Arrume</th>
                  <th className="text-right">Empaques</th>
                  <th className="text-right">Unds.</th>
                  <th className="text-right">Neto (kg)</th>
                  <th className="text-right">Taras (kg)</th>
                  <th className="text-right">Estiba (kg)</th>
                  <th className="text-right">Esperado (kg)</th>
                  <th className="text-right">Báscula (kg)</th>
                  <th className="text-right">Diferencia</th>
                  <th>Terminado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {arrumes.map((a) => (
                  <tr key={a.id} className={cn('tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', a.grave ? 'bg-red-50/60' : a.fuera ? 'bg-amber-50/60' : '')}>
                    <td className="font-semibold">N.º {a.numero ?? '?'}</td>
                    <td className="text-right">{fmtEntero(a.empaques)}</td>
                    <td className="text-right">{fmtEntero(a.unds)}</td>
                    <td className="text-right">{fk(a.netoKg)}</td>
                    <td className="text-right">{fk(a.tarasKg)}</td>
                    <td className="text-right">{a.taraEstibaKg ? fk(a.taraEstibaKg) : '—'}</td>
                    <td className="text-right">{fk(a.esperadoKg)}</td>
                    <td className="text-right">{a.brutoKg == null ? <span className="text-muted-foreground">sin pesar</span> : fk(a.brutoKg)}</td>
                    <td className="text-right">
                      <DifChip difKg={a.difKg} fuera={a.fuera} grave={a.grave} />
                      {a.difPct != null && <span className="ml-1 text-[11px] text-muted-foreground">({a.difPct > 0 ? '+' : ''}{a.difPct} %)</span>}
                    </td>
                    <td className="text-xs text-muted-foreground">{a.terminadoAt ? fmtHora(a.terminadoAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td>{arrumes.length} arrumes</td>
                  <td className="text-right tabular-nums">{fmtEntero(arrumes.reduce((s, a) => s + a.empaques, 0))}</td>
                  <td className="text-right tabular-nums">{fmtEntero(arrumes.reduce((s, a) => s + a.unds, 0))}</td>
                  <td className="text-right tabular-nums">{fk(arrumes.reduce((s, a) => s + a.netoKg, 0))}</td>
                  <td className="text-right tabular-nums">{fk(arrumes.reduce((s, a) => s + a.tarasKg, 0))}</td>
                  <td className="text-right tabular-nums">{fk(arrumes.reduce((s, a) => s + a.taraEstibaKg, 0))}</td>
                  <td className="text-right tabular-nums">{fk(arrumes.reduce((s, a) => s + a.esperadoKg, 0))}</td>
                  <td className="text-right tabular-nums">{fk(arrumes.reduce((s, a) => s + (a.brutoKg ?? 0), 0))}</td>
                  <td className="text-right tabular-nums">
                    <DifChip difKg={arrumes.some((a) => a.brutoKg != null) ? Math.round(difTotal * 100) / 100 : null} fuera={arrumes.some((a) => a.fuera)} grave={arrumes.some((a) => a.grave)} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}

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
                <th title="OP / OC / RC de donde salió el empaque">Origen</th>
                <th>Empacado</th>
                <th title="Fecha de vencimiento y días de vida al despachar">Vence</th>
                {conArrume && <th className="text-right">Arrume</th>}
                <th className="text-right">Unds.</th>
                <th className="text-right">Cant. (kg)</th>
                <th className="text-right">Etiqueta (kg)</th>
                <th>Operario</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {r.items.map((i) => {
                const ruta = i.origen ? rutaOrigen(i.origen) : null;
                return (
                  <tr key={i.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', i.avisos?.some((a) => a.grave) && 'bg-red-50/60')}>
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
                    <td>
                      {i.origen ? (
                        ruta ? (
                          <Link to={ruta} className="text-primary underline-offset-2 hover:underline" title={i.origen.clase === 'OP' ? 'Informe de desposte' : 'Informe de acondicionamiento'}>
                            {i.origen.clase}{i.origen.numero}
                          </Link>
                        ) : (
                          `${i.origen.clase}${i.origen.numero}`
                        )
                      ) : (
                        (i.lote ?? '—')
                      )}
                      {i.estacion && <span className="ml-1 text-[11px] text-muted-foreground" title="Estación que lo empacó">{i.estacion}</span>}
                    </td>
                    <td>{i.fechaEmpaque ? fmtFecha(i.fechaEmpaque) : '—'}{i.diasDesdeEmpaque != null && i.diasDesdeEmpaque > 0 && <span className="ml-1 text-[11px] text-muted-foreground">({i.diasDesdeEmpaque} d)</span>}</td>
                    <td className={cn(i.diasVida != null && i.diasVida < 0 ? 'font-semibold text-red-700' : i.diasVida != null && i.diasVida <= diasJustos ? 'font-semibold text-amber-700' : '')}>
                      {i.fechaVencimiento ? fmtFecha(i.fechaVencimiento) : '—'}
                      {i.diasVida != null && <span className="ml-1 text-[11px] font-normal text-muted-foreground">({i.diasVida} d)</span>}
                    </td>
                    {conArrume && <td className="text-right">{i.arrume ?? '—'}</td>}
                    <td className="text-right">{fmtEntero(i.unds)}</td>
                    <td className="text-right">{fk(i.kg)}</td>
                    <td className={cn('text-right', Math.abs(i.etiquetaKg - i.kg) > 0.05 && 'text-amber-700')}>{fk(i.etiquetaKg)}</td>
                    <td className="max-w-48 truncate" title={i.operario}>
                      {i.operario} <span className="text-xs text-muted-foreground">{fmtHora(i.at)}</span>
                    </td>
                    <td>
                      <AvisosChip avisos={i.avisos ?? []} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-muted/30 text-xs font-semibold">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td colSpan={columnasAntes}>Totales · {fmtEntero(t.empaques)} empaques{v?.sinFecha ? ` · ${v.sinFecha} sin fecha de vencimiento` : ''}</td>
                <td className="text-right tabular-nums">{fmtEntero(t.unds)}</td>
                <td className="text-right tabular-nums">{fk(t.kg)}</td>
                <td className="text-right tabular-nums">{fk(t.etiquetaKg)}</td>
                <td colSpan={2} />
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

      {((r.porOrigen?.length ?? 0) > 1 || (r.porTienda?.length ?? 0) > 1 || (r.porEstacion?.length ?? 0) > 1) && (
        <div className={cn('grid gap-4', [(r.porOrigen?.length ?? 0) > 1, (r.porTienda?.length ?? 0) > 1, (r.porEstacion?.length ?? 0) > 1].filter(Boolean).length === 3 ? 'lg:grid-cols-3' : [(r.porOrigen?.length ?? 0) > 1, (r.porTienda?.length ?? 0) > 1, (r.porEstacion?.length ?? 0) > 1].filter(Boolean).length === 2 ? 'lg:grid-cols-2' : '')}>
          {(r.porOrigen?.length ?? 0) > 1 && <Resumen titulo="Por orden de origen" filas={r.porOrigen} diasJustos={diasJustos} enlace={(g) => (g.clase && g.origenId ? rutaOrigen({ clase: g.clase, id: g.origenId }) : null)} />}
          {(r.porTienda?.length ?? 0) > 1 && <Resumen titulo="Por tienda" filas={r.porTienda} diasJustos={diasJustos} />}
          {(r.porEstacion?.length ?? 0) > 1 && <Resumen titulo="Por estación de empaque" filas={r.porEstacion} diasJustos={diasJustos} />}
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
                    <th className="text-right">Empaques</th>
                    <th className="text-right">Kg</th>
                    <th>Primera – última</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {personal.map((p) => (
                    <tr key={p.id} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                      <td className="max-w-48 truncate">{p.nombre}</td>
                      <td className="text-right">{fmtEntero(p.empaques)}</td>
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

function Resumen({ titulo, filas, diasJustos, enlace }: { titulo: string; filas: GrupoPosta[]; diasJustos: number; enlace?: (g: GrupoPosta) => string | null }) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">{titulo}</div>
      <div className="scrollbar-app overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
              <th />
              <th className="text-right">Empaques</th>
              <th className="text-right">Unds.</th>
              <th className="text-right">Kg</th>
              <th className="text-right">Productos</th>
              <th className="text-right" title={`Vencidos · con ≤ ${diasJustos} días`}>Venc.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filas.map((g) => {
              const ruta = enlace?.(g) ?? null;
              return (
                <tr key={g.clave} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                  <td className="max-w-56 truncate" title={g.etiqueta}>
                    {ruta ? (
                      <Link to={ruta} className="font-semibold text-primary underline-offset-2 hover:underline">
                        {g.etiqueta}
                      </Link>
                    ) : (
                      <span className="font-semibold">{g.etiqueta}</span>
                    )}
                  </td>
                  <td className="text-right">{fmtEntero(g.empaques)}</td>
                  <td className="text-right">{fmtEntero(g.unds)}</td>
                  <td className="text-right">{kg1.format(g.kg)}</td>
                  <td className="text-right">{fmtEntero(g.productos)}</td>
                  <td className={cn('text-right', g.vencidos ? 'font-semibold text-red-700' : g.justos ? 'text-amber-700' : 'text-muted-foreground')}>{g.vencidos || g.justos ? `${g.vencidos} · ${g.justos}` : g.vidaMin == null ? '—' : `mín. ${g.vidaMin} d`}</td>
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