import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, FileSpreadsheet, FileText, Filter, LoaderCircle, MessageCircle, Package, RefreshCw, Scale, Search, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn, plantToday } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { AvisosChip, hora } from '@/features/informes/InformeDespostePage';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { obtenerConsolidadoProductos, useConsolidadoProductos, useListaDCPosta, type ConsolidadoProductos, type FiltroDC, type VencimientoPosta } from './api';
import { BarraConsolidado } from './BarraConsolidado';
import { generarConsolidadoProductosExcel } from './consolidado-export';
import { duracionMin } from './informe-canal-fria-export';
import { generarListadoProductosExcel, generarListadoProductosPdf, textoWhatsAppProductos } from './informe-productos-export';
import { EstadoRealChip } from './InformeCanalesPage';

/* 08A Despacho → 01.7 Informes → Productos 2.0: las órdenes de despacho de posta (productos
 * empacados: canastillas, etiquetas de desposte y acondicionamiento, posta recibida) y las OT de
 * materia prima a proceso, con estado real, avisos (vacía, sin guía, vencidos o justos al despachar,
 * producto de una OP de otro cliente, arrumes descuadrados), vencimiento, arrumes, tiempos de
 * pistoleo, resumen del rango, consolidado (cliente / producto / tienda / día / saldo por OP) y
 * exportes (PDF, Excel, WhatsApp). Cada orden abre su detalle con los reportes de despacho de posta. */

export const RUTA_INFORME_PRODUCTOS = '/despacho/informe-productos';
const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const inicioMes = () => `${plantToday().slice(0, 7)}-01`;
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

type Pestana = 'ordenes' | 'consolidado';
type FiltroEstado = 'todas' | 'abiertas' | 'avisos' | 'sin_guia' | 'vencimiento' | 'arrumes' | 'dc' | 'ot';
const FILTROS_ESTADO: { id: FiltroEstado; texto: string }[] = [
  { id: 'todas', texto: 'Todas' },
  { id: 'abiertas', texto: 'Abiertas' },
  { id: 'avisos', texto: 'Con aviso' },
  { id: 'sin_guia', texto: 'Sin guía' },
  { id: 'vencimiento', texto: 'Vencidos / justos' },
  { id: 'arrumes', texto: 'Arrumes descuadrados' },
  { id: 'dc', texto: 'Solo DC' },
  { id: 'ot', texto: 'Solo a proceso' },
];

/** Vencimiento al despachar de una orden: vencidos (rojo), justos (ámbar) o vida mínima. */
export function VencimientoChip({ v, diasJustos }: { v: VencimientoPosta; diasJustos: number }) {
  if (v.vencidos) return <span title={`${v.vencidos} empaques vencidos al despachar${v.justos ? ` · ${v.justos} con ${diasJustos} días o menos` : ''}`} className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">{v.vencidos} vencidos</span>;
  if (v.justos) return <span title={`${v.justos} empaques con ${diasJustos} días o menos de vida al despachar`} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{v.justos} justos</span>;
  if (v.vidaMin == null) return <span className="text-muted-foreground">—</span>;
  return <span className="text-xs text-muted-foreground" title="Días de vida del empaque más justo al despachar">mín. {v.vidaMin} d</span>;
}

/** Diferencia de arrumes (báscula − etiquetas) con color según tolerancia. */
export function DifChip({ difKg, fuera, grave }: { difKg: number | null; fuera: boolean; grave?: boolean }) {
  if (difKg == null) return <span className="text-muted-foreground">—</span>;
  return <span className={cn('tabular-nums', grave ? 'font-semibold text-red-700' : fuera ? 'font-semibold text-amber-700' : 'text-emerald-700')}>{difKg > 0 ? '+' : ''}{kg2.format(difKg)}</span>;
}

function Tarjeta({ titulo, valor, detalle, tono, onClick, activo }: { titulo: string; valor: React.ReactNode; detalle?: string; tono?: 'alerta' | 'grave'; onClick?: () => void; activo?: boolean }) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp type={onClick ? 'button' : undefined} onClick={onClick} className={cn('flex flex-col gap-0.5 rounded-xl border bg-card px-4 py-3 text-left', onClick && 'hover:bg-accent/60', activo && 'ring-2 ring-primary', tono === 'alerta' && 'border-amber-300 bg-amber-50', tono === 'grave' && 'border-red-300 bg-red-50')}>
      <span className="text-xs font-semibold text-muted-foreground">{titulo}</span>
      <span className={cn('text-xl font-semibold tabular-nums', tono === 'grave' && 'text-red-700', tono === 'alerta' && 'text-amber-800')}>{valor}</span>
      {detalle && <span className="text-[11px] text-muted-foreground">{detalle}</span>}
    </Comp>
  );
}

export function InformeProductosPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [borrador, setBorrador] = useState<FiltroDC>({ desde: params.get('desde') ?? inicioMes(), hasta: params.get('hasta') ?? plantToday(), cliente: params.get('cliente') ?? '' });
  const [filtro, setFiltro] = useState(borrador);
  const [pestana, setPestana] = useState<Pestana>((params.get('ver') as Pestana) || 'ordenes');
  const [estado, setEstado] = useState<FiltroEstado>((params.get('estado') as FiltroEstado) || 'todas');
  const [buscar, setBuscar] = useState('');
  const { data, isLoading, isFetching, isError, refetch } = useListaDCPosta(filtro);
  const consolidado = useConsolidadoProductos(filtro, pestana === 'consolidado');
  useEffect(() => {
    const p = new URLSearchParams();
    p.set('desde', filtro.desde);
    p.set('hasta', filtro.hasta);
    if (filtro.cliente) p.set('cliente', filtro.cliente);
    if (pestana !== 'ordenes') p.set('ver', pestana);
    if (estado !== 'todas') p.set('estado', estado);
    setParams(p, { replace: true });
  }, [filtro, pestana, estado, setParams]);

  const todas = useMemo(() => data?.filas ?? [], [data]);
  const filas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return todas.filter((f) => {
      if (estado === 'abiertas' && f.estadoReal !== 'en_pistoleo' && f.estadoReal !== 'abierta_vacia') return false;
      if (estado === 'avisos' && !f.avisos.length) return false;
      if (estado === 'sin_guia' && f.estadoReal !== 'cerrada_sin_guia') return false;
      if (estado === 'vencimiento' && !f.vencimiento.vencidos && !f.vencimiento.justos) return false;
      if (estado === 'arrumes' && !f.arrumesFuera) return false;
      if (estado === 'dc' && f.tipo !== 'DC') return false;
      if (estado === 'ot' && f.tipo !== 'OT') return false;
      if (q && !`${f.orden} ${f.cliente} ${f.destino ?? ''} ${f.tiendas.join(' ')} ${f.guia ?? ''} ${f.origenes.join(' ')} ${f.referencias.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [todas, estado, buscar]);
  const rangoInvalido = borrador.desde > borrador.hasta;
  const puedeFiltrar = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta) && !rangoInvalido;
  const tot = filas.reduce((s, f) => ({ empaques: s.empaques + f.empaques, unds: s.unds + f.unds, kg: s.kg + f.kg }), { empaques: 0, unds: 0, kg: 0 });
  const r = data?.resumen;
  const diasJustos = data?.diasJustos ?? 3;

  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const cerrarDocumento = useCallback(() => {
    setDocumento((d) => {
      if (d) URL.revokeObjectURL(d.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarDocumento(), [cerrarDocumento]);
  const operario = user?.fullName ?? '';
  const verPdf = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await generarListadoProductosPdf(filas, filtro, operario);
      setDocumento({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: 'Órdenes de despacho · Productos · PDF' });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await generarListadoProductosExcel(filas, filtro, operario);
      setDocumento({ url, nombre, hoja, titulo: 'Órdenes de despacho · Productos · Excel' });
    } finally {
      setGenerando(false);
    }
  };
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoWhatsAppProductos(filas, filtro);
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
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando…'} contenido={documento?.hoja ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Package className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">Despacho · Informes</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Órdenes de despacho · Productos</h1>
          </div>
        </div>
        <div className="-mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <BarraConsolidado titulo="Despacho de productos" filtro={filtro} habilitado={tot.empaques > 0} generar={async (f, op, modo) => generarConsolidadoProductosExcel(await obtenerConsolidadoProductos(f), op, modo)} />
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" />
          <button type="button" onClick={() => void verExcel()} disabled={!data || generando || !filas.length} title="Listado de órdenes en Excel (lo que se ve en la tabla, con estado, vencimiento, arrumes y tiempos)" className={botonIcono}>
            <FileSpreadsheet className="size-5 text-emerald-700" />
          </button>
          <button type="button" onClick={() => void verPdf()} disabled={!data || generando || !filas.length} title="Listado de órdenes en PDF" className={botonIcono}>
            <FileText className="size-5 text-red-700" />
          </button>
          <button type="button" onClick={() => void copiarWhatsApp()} disabled={!data || !filas.length} title="Copiar resumen para WhatsApp" className={botonIcono}>
            <MessageCircle className={cn('size-5', copiado ? 'text-emerald-600' : 'text-emerald-700')} />
          </button>
          <button type="button" title="Actualizar (se refresca solo cada minuto)" onClick={() => void refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-5', isFetching && 'animate-spin')} />
          </button>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (puedeFiltrar) setFiltro({ ...borrador });
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3.5" /> Desde
            </span>
            <Input type="date" value={borrador.desde} onChange={(e) => setBorrador({ ...borrador, desde: e.target.value })} className="w-full sm:w-40" />
          </label>
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span>Hasta</span>
            <Input type="date" value={borrador.hasta} onChange={(e) => setBorrador({ ...borrador, hasta: e.target.value })} className="w-full sm:w-40" />
          </label>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor="filtro-cliente-posta" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente-posta" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((x) => ({ value: x, label: x }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80" />
          </div>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          <label className="relative flex min-w-0 flex-1 basis-48 flex-col gap-1 text-xs font-medium text-muted-foreground sm:ml-auto sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Search className="size-3.5" /> Buscar
            </span>
            <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Orden, cliente, tienda, guía, OP/OC" className="w-full sm:w-64" />
          </label>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
        </form>
      </Card>

      {r && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Tarjeta titulo="Órdenes" valor={fmtEntero(r.ordenes)} detalle={`${r.dc} DC · ${r.ot} a proceso`} onClick={() => setEstado('todas')} activo={estado === 'todas'} />
          <Tarjeta titulo="Empaques · kg" valor={fmtEntero(r.empaques)} detalle={`${fmtEntero(r.unds)} unds · ${kg1.format(r.kg)} kg`} />
          <Tarjeta titulo="Abiertas" valor={fmtEntero(r.abiertas)} detalle="En pistoleo o sin empaques" tono={r.abiertas ? 'alerta' : undefined} onClick={() => setEstado('abiertas')} activo={estado === 'abiertas'} />
          <Tarjeta titulo="Sin guía" valor={fmtEntero(r.sinGuia)} detalle="DC cerradas sin guía" tono={r.sinGuia ? 'alerta' : undefined} onClick={() => setEstado('sin_guia')} activo={estado === 'sin_guia'} />
          <Tarjeta titulo="Vencimiento" valor={`${fmtEntero(r.vencidos)} · ${fmtEntero(r.justos)}`} detalle={`Vencidos · con ≤ ${diasJustos} días al despachar`} tono={r.vencidos ? 'grave' : r.justos ? 'alerta' : undefined} onClick={() => setEstado('vencimiento')} activo={estado === 'vencimiento'} />
          <Tarjeta titulo="Arrumes" valor={`${fmtEntero(r.arrumesFuera)} / ${fmtEntero(r.arrumes)}`} detalle="Descuadrados (báscula vs etiquetas)" tono={r.arrumesFuera ? 'alerta' : undefined} onClick={() => setEstado('arrumes')} activo={estado === 'arrumes'} />
        </div>
      )}

      <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
        {(
          [
            { id: 'ordenes', texto: 'Órdenes', n: filas.length },
            { id: 'consolidado', texto: 'Consolidado', n: null },
          ] as { id: Pestana; texto: string; n: number | null }[]
        ).map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={pestana === p.id} onClick={() => setPestana(p.id)} className={cn('-mb-px rounded-t-md border-b-2 px-3 py-2 text-sm font-medium', pestana === p.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {p.texto}
            {p.n != null && <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums">{fmtEntero(p.n)}</span>}
          </button>
        ))}
      </div>

      {pestana === 'ordenes' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-1 border-b border-border px-3 py-2">
            {FILTROS_ESTADO.map((f) => (
              <button key={f.id} type="button" onClick={() => setEstado(f.id)} className={cn('rounded-full px-2.5 py-1 text-xs font-medium', estado === f.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')}>
                {f.texto}
              </button>
            ))}
          </div>
          {isLoading ? (
            <div className="flex h-40 items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-6 animate-spin" />
            </div>
          ) : isError ? (
            <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las órdenes. Revisa la conexión con el servidor y vuelve a intentar.</p>
          ) : filas.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              {todas.length ? 'Ninguna orden coincide con el filtro de estado o la búsqueda.' : <>Sin órdenes de despacho de productos ni traslados a proceso entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}{filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas.</>}
            </p>
          ) : (
            <div className="scrollbar-app overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                    <th>Orden</th>
                    <th>Cliente</th>
                    <th>Destino</th>
                    <th title="OP / OC / RC de donde salieron los empaques">Origen</th>
                    <th>Fec. de proceso</th>
                    <th className="text-right">Empaques</th>
                    <th className="text-right">Unds.</th>
                    <th className="text-right">Cant. (kg)</th>
                    <th title="Empaques vencidos o con pocos días de vida al despachar">Vencimiento</th>
                    <th className="text-right" title="Arrumes pesados: diferencia báscula − etiquetas">Arrumes</th>
                    <th title="Tiempo entre el primer y el último empaque leído">Pistoleo</th>
                    <th>Guía</th>
                    <th>Estado</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filas.map((f) => (
                    <tr key={f.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                      <td className="font-semibold">
                        <Link to={`${RUTA_INFORME_PRODUCTOS}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {f.orden}
                        </Link>
                        {f.tipo === 'OT' && <span className="ml-1.5 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">A proceso</span>}
                      </td>
                      <td className="max-w-64 truncate" title={f.cliente}>
                        {f.clienteNit ? `${f.clienteNit} - ` : ''}
                        {f.cliente}
                      </td>
                      <td className="max-w-64 truncate" title={f.destino ?? undefined}>
                        {f.tipo === 'OT' && f.ocs.length ? (
                          <>
                            Acondicionamiento ·{' '}
                            {f.ocs.map((oc, i) => (
                              <Link key={oc.id} to={`/orden-produccion/informe-acondicionamiento/${oc.id}`} className="text-primary underline-offset-2 hover:underline" title="Informe de acondicionamiento">
                                {i ? ', ' : ''}OC{oc.numero}
                              </Link>
                            ))}
                          </>
                        ) : (
                          (f.destino ?? <span className="text-muted-foreground">Al cliente</span>)
                        )}
                      </td>
                      <td className="max-w-40 truncate text-xs" title={f.origenes.join(', ')}>{f.origenes.join(', ') || '—'}</td>
                      <td>{fmtFecha(f.fecha)}</td>
                      <td className="text-right">{fmtEntero(f.empaques)}</td>
                      <td className="text-right">{fmtEntero(f.unds)}</td>
                      <td className="text-right">{kg1.format(f.kg)}</td>
                      <td>
                        <VencimientoChip v={f.vencimiento} diasJustos={diasJustos} />
                      </td>
                      <td className="text-right">
                        {f.arrumes ? (
                          <span title={f.arrumesFuera ? `${f.arrumesFuera} de ${f.arrumes} arrumes fuera de tolerancia` : `${f.arrumes} arrumes`}>
                            {fmtEntero(f.arrumes)} <DifChip difKg={f.arrumesDifKg} fuera={f.arrumesFuera > 0} grave={f.avisos.some((a) => a.grave && a.texto.includes('arrume'))} />
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td title={f.tiempos.primera ? `${hora(f.tiempos.primera)} – ${hora(f.tiempos.ultima)}${f.tiempos.empaquesHora ? ` · ${n1.format(f.tiempos.empaquesHora)} emp/h` : ''} · ${f.operarios} ${f.operarios === 1 ? 'operario' : 'operarios'}${f.tiempos.esperaMin ? ` · espera ${duracionMin(f.tiempos.esperaMin)}` : ''}` : undefined}>
                        {f.tiempos.minutos == null ? '—' : `${hora(f.tiempos.primera)} · ${duracionMin(f.tiempos.minutos)}`}
                      </td>
                      <td>
                        {f.guia ? (
                          <Link to={`/despacho/guias-transporte?buscar=${encodeURIComponent(f.guia)}`} className="text-primary underline-offset-2 hover:underline" title="Ver la guía de transporte">
                            {f.guia}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <EstadoRealChip estado={f.estadoReal} cerradaAt={f.cerradaAt} />
                      </td>
                      <td>
                        <AvisosChip avisos={f.avisos} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-muted/30 text-xs font-semibold">
                  <tr className="[&>td]:px-3 [&>td]:py-2">
                    <td colSpan={5}>
                      {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                      {filas.length !== todas.length && <span className="font-normal text-muted-foreground"> de {fmtEntero(todas.length)}</span>}
                    </td>
                    <td className="text-right tabular-nums">{fmtEntero(tot.empaques)}</td>
                    <td className="text-right tabular-nums">{fmtEntero(tot.unds)}</td>
                    <td className="text-right tabular-nums">{kg1.format(tot.kg)}</td>
                    <td colSpan={6} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>
      )}

      {pestana === 'consolidado' && <Consolidado filtro={filtro} data={consolidado.data} cargando={consolidado.isLoading} error={consolidado.isError} diasJustos={diasJustos} />}
    </div>
  );
}

/** Consolidado del rango: por cliente, producto, tienda y día, y saldo por OP/OC. */
function Consolidado({ filtro, data, cargando, error, diasJustos }: { filtro: FiltroDC; data: ConsolidadoProductos | undefined; cargando: boolean; error: boolean; diasJustos: number }) {
  if (cargando) {
    return (
      <Card className="flex h-40 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-6 animate-spin" />
      </Card>
    );
  }
  if (error || !data) return <Card className="px-5 py-6 text-sm text-destructive">No se pudo cargar el consolidado.</Card>;
  const grupo = (titulo: string, cabecera: string, filas: ConsolidadoProductos['porCliente'], etiqueta: (k: string) => string = (k) => k, max = 0) => (
    <Card className="overflow-hidden">
      <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">{titulo}</div>
      <div className="scrollbar-app overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
              <th>{cabecera}</th>
              <th className="text-right">Órdenes</th>
              <th className="text-right">Empaques</th>
              <th className="text-right">Unds.</th>
              <th className="text-right">Kg</th>
              <th className="text-right">Prom. (kg)</th>
              <th className="text-right">Productos</th>
              <th className="text-right" title={`Vencidos · con ≤ ${diasJustos} días al despachar`}>Venc. · justos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(max ? filas.slice(0, max) : filas).map((x) => (
              <tr key={x.clave} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                <td className="max-w-80 truncate" title={x.clave}>{etiqueta(x.clave)}</td>
                <td className="text-right">{fmtEntero(x.ordenes)}</td>
                <td className="text-right">{fmtEntero(x.empaques)}</td>
                <td className="text-right">{fmtEntero(x.unds)}</td>
                <td className="text-right font-semibold">{kg1.format(x.kg)}</td>
                <td className="text-right">{x.promedioKg == null ? '—' : kg2.format(x.promedioKg)}</td>
                <td className="text-right">{fmtEntero(x.productos)}</td>
                <td className={cn('text-right', x.vencidos ? 'font-semibold text-red-700' : x.justos ? 'text-amber-700' : 'text-muted-foreground')}>{x.vencidos || x.justos ? `${x.vencidos} · ${x.justos}` : '—'}</td>
              </tr>
            ))}
          </tbody>
          {max > 0 && filas.length > max && (
            <tfoot className="text-xs text-muted-foreground">
              <tr>
                <td colSpan={8} className="px-3 py-2">… y {filas.length - max} más (todo en el Excel total).</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
  return (
    <div className="flex flex-col gap-4">
      {data.saldoOP.length > 0 && (
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm">
            <Scale className="size-4 text-muted-foreground" />
            <span className="font-semibold">Saldo por orden de origen</span>
            <span className="text-muted-foreground">· producido (canastillas cerradas) frente a lo despachado y trasladado en total; lo que falta sigue en inventario</span>
          </div>
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Orden</th>
                  <th>Cliente</th>
                  <th>Fecha</th>
                  <th className="text-right">Producido</th>
                  <th className="text-right">Despachado</th>
                  <th className="text-right">A proceso</th>
                  <th className="text-right">Saldo</th>
                  <th className="w-40">Despachado %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.saldoOP.map((s) => (
                  <tr key={s.id} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                    <td className="font-semibold">
                      <Link to={s.clase === 'OP' ? `/orden-produccion/informe-desposte/${s.id}` : `/orden-produccion/informe-acondicionamiento/${s.id}`} className="text-primary underline-offset-2 hover:underline">
                        {s.clase}{s.numero}
                      </Link>
                    </td>
                    <td className="max-w-64 truncate">{s.cliente}</td>
                    <td>{fmtFecha(s.fecha)}</td>
                    <td className="text-right">{kg1.format(s.producidoKg)} <span className="text-[11px] text-muted-foreground">({s.producidoEmp})</span></td>
                    <td className="text-right">{kg1.format(s.despachadoKg)} <span className="text-[11px] text-muted-foreground">({s.despachadoEmp})</span></td>
                    <td className="text-right">{s.trasladadoKg ? <>{kg1.format(s.trasladadoKg)} <span className="text-[11px] text-muted-foreground">({s.trasladadoEmp})</span></> : '—'}</td>
                    <td className={cn('text-right font-semibold', s.saldoKg < -0.5 ? 'text-red-700' : s.saldoKg > 0.5 ? 'text-amber-800' : 'text-emerald-700')}>{kg1.format(s.saldoKg)} <span className="text-[11px] font-normal text-muted-foreground">({s.saldoEmp})</span></td>
                    <td>
                      <span className="flex items-center gap-2">
                        <span className="h-2 flex-1 overflow-hidden rounded bg-muted">
                          <span className="block h-full rounded bg-sky-600" style={{ width: `${Math.min(100, s.despachadoPct ?? 0)}%` }} />
                        </span>
                        <span className="w-12 text-right text-xs">{s.despachadoPct == null ? '—' : `${n1.format(s.despachadoPct)} %`}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {grupo('Por cliente', 'Cliente', data.porCliente)}
      <div className="grid gap-4 lg:grid-cols-2">
        {grupo('Por producto (top 25 por kg)', 'Producto', data.porProducto, (k) => k, 25)}
        {grupo('Por tienda', 'Tienda', data.porTienda)}
      </div>
      {grupo(`Por día de proceso · ${fmtFecha(filtro.desde)} a ${fmtFecha(filtro.hasta)}`, 'Fecha', data.porDia, fmtFecha)}
    </div>
  );
}
