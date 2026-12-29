import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarDays, FileSpreadsheet, FileText, Filter, Flame, LoaderCircle, MessageCircle, RefreshCw, Search, Snowflake, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { plantToday } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { AvisosChip, hora } from '@/features/informes/InformeDespostePage';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { obtenerConsolidadoCanales, TIPOS_DC, useConsolidadoCanales, useListaDC, type EstadoRealDC, type FiltroDC, type ListaDC, type TipoCanalDC } from './api';
import { BarraConsolidado } from './BarraConsolidado';
import { generarConsolidadoCanalesExcel } from './consolidado-export';
import { difMerma, duracionMin, ESTADO_REAL_DC, generarListadoCanalesExcel, generarListadoCanalesPdf, textoWhatsAppCanales } from './informe-canal-fria-export';

/* 08A Despacho → 01.7 Informes → Canal caliente / Canal fría 2.0: la "Lista de órdenes de despacho"
 * de FrigoAPP con estado real (abierta sin piezas, en pistoleo, cerrada sin guía…), avisos, días en
 * frío, merma real frente a la esperada (curva histórica de la planta por días en cava), tiempos de
 * pistoleo, resumen del rango, lo que sigue en cava, consolidado (por cliente, por día, merma vs
 * días) y exportes (PDF, Excel, WhatsApp). En canal fría también salen las OD de canales a proceso. */

const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number | null | undefined) => (n == null ? '—' : `${n2.format(n)} %`);
const inicioMes = () => `${plantToday().slice(0, 7)}-01`;
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

type Pestana = 'ordenes' | 'cava' | 'consolidado';
type FiltroEstado = 'todas' | 'abiertas' | 'avisos' | 'sin_guia' | 'dc' | 'od';
const FILTROS_ESTADO: { id: FiltroEstado; texto: string; soloFrio?: boolean }[] = [
  { id: 'todas', texto: 'Todas' },
  { id: 'abiertas', texto: 'Abiertas' },
  { id: 'avisos', texto: 'Con aviso' },
  { id: 'sin_guia', texto: 'Sin guía' },
  { id: 'dc', texto: 'Solo DC', soloFrio: true },
  { id: 'od', texto: 'Solo a proceso', soloFrio: true },
];

/** Informe canales: canal caliente y canal fría en un solo módulo (`/despacho/informe-canales/:tipo`). */
export const InformeCanalesPage = () => {
  const { tipo } = useParams();
  if (tipo !== 'caliente' && tipo !== 'frio') return <Navigate to={TIPOS_DC.caliente.ruta} replace />;
  return <InformeCanalesBase key={tipo} tipo={tipo} />;
};

/** Las rutas anteriores (informe-canal-caliente / informe-canal-fria) siguen abriendo, ya dentro de Informe canales. */
export function RedirigirInformeCanal({ tipo }: { tipo: TipoCanalDC }) {
  const { id } = useParams();
  const { search } = useLocation();
  return <Navigate to={`${TIPOS_DC[tipo].ruta}${id ? `/${id}` : ''}${search}`} replace />;
}

const TIPOS_SELECTOR: { tipo: TipoCanalDC; texto: string; icono: typeof Flame }[] = [
  { tipo: 'caliente', texto: 'Caliente', icono: Flame },
  { tipo: 'frio', texto: 'Frío', icono: Snowflake },
];

export function EstadoRealChip({ estado, cerradaAt }: { estado: EstadoRealDC; cerradaAt?: string | null }) {
  const e = ESTADO_REAL_DC[estado];
  return (
    <span title={cerradaAt ? `Cerrada ${hora(cerradaAt)}` : undefined} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>
      <span className={cn('size-1.5 rounded-full', e.punto)} /> {e.texto}
    </span>
  );
}

/** Merma real con color según la diferencia frente a la esperada (verde dentro de tolerancia, ámbar/rojo fuera). */
export function MermaChip({ real, esperada, tolerancia, dias }: { real: number | null; esperada: number | null; tolerancia: number; dias?: number | null }) {
  if (real == null) return <span className="text-muted-foreground">—</span>;
  const dif = difMerma(real, esperada);
  const clase = dif == null ? 'text-foreground' : Math.abs(dif) > tolerancia * 2 ? 'text-red-700 font-semibold' : Math.abs(dif) > tolerancia ? 'text-amber-700 font-semibold' : 'text-emerald-700';
  return (
    <span title={esperada == null ? 'Sin merma esperada' : `Esperada ${pct(esperada)}${dias != null ? ` para ${n1.format(dias)} días en frío` : ''} · diferencia ${dif! > 0 ? '+' : ''}${n2.format(dif!)} pt`} className={cn('tabular-nums', clase)}>
      {pct(real)}
      {esperada != null && <span className="ml-1 text-[11px] font-normal text-muted-foreground">/ {n2.format(esperada)}</span>}
    </span>
  );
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

function InformeCanalesBase({ tipo }: { tipo: TipoCanalDC }) {
  const c = TIPOS_DC[tipo];
  const frio = tipo === 'frio';
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [borrador, setBorrador] = useState<FiltroDC>({ desde: params.get('desde') ?? inicioMes(), hasta: params.get('hasta') ?? plantToday(), cliente: params.get('cliente') ?? '' });
  const [filtro, setFiltro] = useState(borrador);
  const [pestana, setPestana] = useState<Pestana>((params.get('ver') as Pestana) || 'ordenes');
  const [estado, setEstado] = useState<FiltroEstado>((params.get('estado') as FiltroEstado) || 'todas');
  const [buscar, setBuscar] = useState('');
  const { data, isLoading, isFetching, isError, refetch } = useListaDC(tipo, filtro);
  const consolidado = useConsolidadoCanales(tipo, filtro, frio && pestana === 'consolidado');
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
      if (estado === 'sin_guia' && (f.clase !== 'dc' || f.guia || f.estadoReal === 'inactiva')) return false;
      if (estado === 'dc' && f.clase !== 'dc') return false;
      if (estado === 'od' && f.clase !== 'od') return false;
      if (q && !`${f.orden} ${f.cliente} ${f.destino ?? ''} ${f.guia ?? ''} ${f.ops.map((o) => `op${o.op}`).join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [todas, estado, buscar]);
  const rangoInvalido = borrador.desde > borrador.hasta;
  const puedeFiltrar = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta) && !rangoInvalido;
  const totalPiezas = filas.reduce((s, f) => s + f.piezas, 0);
  const totalKg = filas.reduce((s, f) => s + f.calienteKg, 0);
  const totalFrio = filas.reduce((s, f) => s + (f.frioKg ?? 0), 0);
  const calienteConFrio = filas.reduce((s, f) => s + (f.frioKg != null ? f.calienteKg : 0), 0);
  const mermaFiltro = calienteConFrio ? ((calienteConFrio - totalFrio) / calienteConFrio) * 100 : null;
  const r = data?.resumen;
  const tolerancia = data?.tolerancia ?? 1.5;
  const enCavaViejas = (data?.enCava ?? []).reduce((s, x) => s + x.mas4Dias, 0);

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
      const { doc, nombre } = await generarListadoCanalesPdf(data, filas, tipo, filtro, operario);
      setDocumento({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: `${c.titulo} · PDF` });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await generarListadoCanalesExcel(data, filas, tipo, filtro, operario);
      setDocumento({ url, nombre, hoja, titulo: `${c.titulo} · Excel` });
    } finally {
      setGenerando(false);
    }
  };
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoWhatsAppCanales(data, filas, tipo, filtro);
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
            <FileText className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">Despacho · Informes</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Informe canales · {c.nombre}</h1>
          </div>
        </div>
        <div role="tablist" aria-label="Tipo de canal" className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
          {TIPOS_SELECTOR.map(({ tipo: t, texto, icono: Icono }) => {
            const q = new URLSearchParams({ desde: filtro.desde, hasta: filtro.hasta, ...(filtro.cliente ? { cliente: filtro.cliente } : {}) });
            return (
              <Link key={t} to={`${TIPOS_DC[t].ruta}?${q}`} role="tab" aria-selected={tipo === t} className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium', tipo === t ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                <Icono className={cn('size-4', tipo === t && (t === 'caliente' ? 'text-orange-600' : 'text-sky-600'))} />
                {texto}
              </Link>
            );
          })}
        </div>
        <div className="-mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <BarraConsolidado
            titulo={frio ? 'Control mermas y frío' : 'Despacho de canal caliente'}
            filtro={filtro}
            habilitado={totalPiezas > 0}
            generar={async (f, op, modo) => generarConsolidadoCanalesExcel(await obtenerConsolidadoCanales(tipo, f), op, modo)}
          />
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" />
          <button type="button" onClick={() => void verExcel()} disabled={!data || generando || !filas.length} title="Listado de órdenes en Excel (lo que se ve en la tabla, con estado, días en frío, merma y tiempos)" className={botonIcono}>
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
            <label htmlFor={`filtro-cliente-dc-${tipo}`} className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id={`filtro-cliente-dc-${tipo}`} value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((x) => ({ value: x, label: x }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80" />
          </div>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          <label className="relative flex min-w-0 flex-1 basis-48 flex-col gap-1 text-xs font-medium text-muted-foreground sm:ml-auto sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Search className="size-3.5" /> Buscar
            </span>
            <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Orden, cliente, destino, guía, OP" className="w-full sm:w-64" />
          </label>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
        </form>
      </Card>

      {r && (
        <div className={cn('grid grid-cols-2 gap-3 sm:grid-cols-3', frio ? 'lg:grid-cols-6' : 'lg:grid-cols-4')}>
          <Tarjeta titulo="Órdenes" valor={fmtEntero(r.ordenes)} detalle={frio ? `${r.dc} DC · ${r.od} a proceso` : `${fmtEntero(r.piezas)} piezas`} onClick={() => setEstado('todas')} activo={estado === 'todas'} />
          <Tarjeta titulo={frio ? 'Piezas · frío' : 'Caliente'} valor={frio ? fmtEntero(r.piezas) : `${kg1.format(r.calienteKg)} kg`} detalle={frio ? `${kg1.format(r.calienteKg)} kg caliente · ${kg1.format(r.frioKg)} kg frío` : undefined} />
          {frio && <Tarjeta titulo="Merma del rango" valor={pct(r.mermaPct)} detalle={r.diasFrioProm != null ? `${n1.format(r.diasFrioProm)} días en frío promedio` : undefined} />}
          <Tarjeta titulo="Abiertas" valor={fmtEntero(r.abiertas)} detalle="En pistoleo o sin piezas" tono={r.abiertas ? 'alerta' : undefined} onClick={() => setEstado('abiertas')} activo={estado === 'abiertas'} />
          <Tarjeta titulo="Con aviso" valor={fmtEntero(r.avisos)} detalle={r.graves ? `${r.graves} graves` : 'Merma, pesos, cierre, guía'} tono={r.graves ? 'grave' : r.avisos ? 'alerta' : undefined} onClick={() => setEstado('avisos')} activo={estado === 'avisos'} />
          {frio && <Tarjeta titulo="En cava hoy" valor={fmtEntero((data?.enCava ?? []).reduce((s, x) => s + x.piezas, 0))} detalle={enCavaViejas ? `${enCavaViejas} con más de 4 días` : 'Canales sin despachar'} tono={enCavaViejas ? 'alerta' : undefined} onClick={() => setPestana('cava')} activo={pestana === 'cava'} />}
        </div>
      )}

      {frio && (
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
          {(
            [
              { id: 'ordenes', texto: 'Órdenes', n: filas.length },
              { id: 'cava', texto: 'En cava', n: (data?.enCava ?? []).reduce((s, x) => s + x.piezas, 0) },
              { id: 'consolidado', texto: 'Consolidado', n: null },
            ] as { id: Pestana; texto: string; n: number | null }[]
          ).map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={pestana === p.id} onClick={() => setPestana(p.id)} className={cn('-mb-px rounded-t-md border-b-2 px-3 py-2 text-sm font-medium', pestana === p.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {p.texto}
              {p.n != null && <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums">{fmtEntero(p.n)}</span>}
            </button>
          ))}
        </div>
      )}

      {pestana === 'ordenes' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-1 border-b border-border px-3 py-2">
            {FILTROS_ESTADO.filter((f) => frio || !f.soloFrio).map((f) => (
              <button key={f.id} type="button" onClick={() => setEstado(f.id)} className={cn('rounded-full px-2.5 py-1 text-xs font-medium', estado === f.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')}>
                {f.texto}
              </button>
            ))}
            {frio && data?.curva.length ? (
              <span className="ml-auto hidden text-[11px] text-muted-foreground lg:inline" title="Curva de merma esperada: promedio histórico de la planta por días en frío. La columna Merma muestra real / esperada.">
                Esperada: {data.curva.map((t) => `${t.etiqueta} ${n2.format(t.esperada)} %`).join(' · ')}
              </span>
            ) : null}
          </div>
          {isLoading ? (
            <div className="flex h-40 items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-6 animate-spin" />
            </div>
          ) : isError ? (
            <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las órdenes. Revisa la conexión con el servidor y vuelve a intentar.</p>
          ) : filas.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              {todas.length ? 'Ninguna orden coincide con el filtro de estado o la búsqueda.' : <>Sin órdenes de {frio ? 'canal fría ni traslados a proceso' : `despacho de ${c.nombre.toLowerCase()}`} entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}{filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas.</>}
            </p>
          ) : (
            <div className="scrollbar-app overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                    <th>Orden</th>
                    <th>Cliente</th>
                    <th>Destino</th>
                    <th>Fec. de proceso</th>
                    <th className="text-right">Piezas</th>
                    <th className="text-right">Caliente (kg)</th>
                    {frio && <th className="text-right">Frío (kg)</th>}
                    {frio && <th className="text-right" title="Merma real / esperada según días en frío">Merma</th>}
                    {frio && <th className="text-right" title="Días en frío promedio (máximo)">Días frío</th>}
                    <th title="Tiempo entre la primera y la última pieza pistoleada">Pistoleo</th>
                    <th>Guía</th>
                    <th>Estado</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filas.map((f) => (
                    <tr key={f.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                      <td className="font-semibold">
                        <Link to={`${c.ruta}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {f.orden}
                        </Link>
                        {f.clase === 'od' && <span className="ml-1.5 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">A proceso</span>}
                      </td>
                      <td className="max-w-64 truncate" title={f.cliente}>
                        {f.clienteNit ? `${f.clienteNit} - ` : ''}
                        {f.cliente}
                      </td>
                      <td className="max-w-64 truncate" title={f.destino ?? undefined}>
                        {f.clase === 'od' && f.ops.length ? (
                          <>
                            Sala de desposte ·{' '}
                            {f.ops.map((o, i) => (
                              <Link key={o.id} to={`/orden-produccion/informe-desposte/${o.id}`} className="text-primary underline-offset-2 hover:underline" title="Informe de desposte">
                                {i ? ', ' : ''}OP{o.op}
                              </Link>
                            ))}
                          </>
                        ) : (
                          (f.destino ?? <span className="text-muted-foreground">Al cliente</span>)
                        )}
                      </td>
                      <td>{fmtFecha(f.fecha)}</td>
                      <td className="text-right">
                        {fmtEntero(f.piezas)}
                        {f.recibidas > 0 && <span className="ml-1 text-[11px] text-muted-foreground" title="Canales recibidas de terceros">({f.recibidas} rec.)</span>}
                      </td>
                      <td className="text-right">{kg1.format(f.calienteKg)}</td>
                      {frio && <td className="text-right">{f.frioKg ? kg1.format(f.frioKg) : '—'}</td>}
                      {frio && (
                        <td className="text-right">
                          <MermaChip real={f.mermaPct} esperada={f.mermaEsperada} tolerancia={tolerancia} dias={f.diasFrioProm} />
                        </td>
                      )}
                      {frio && (
                        <td className="text-right">
                          {f.diasFrioProm == null ? '—' : (
                            <>
                              {n1.format(f.diasFrioProm)}
                              {f.diasFrioMax > f.diasFrioProm && <span className="ml-1 text-[11px] text-muted-foreground">({f.diasFrioMax})</span>}
                            </>
                          )}
                        </td>
                      )}
                      <td title={f.tiempos.primera ? `${hora(f.tiempos.primera)} – ${hora(f.tiempos.ultima)}${f.tiempos.piezasHora ? ` · ${n1.format(f.tiempos.piezasHora)} pz/h` : ''} · ${f.operarios} ${f.operarios === 1 ? 'operario' : 'operarios'}` : undefined}>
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
                    <td colSpan={4}>
                      {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                      {filas.length !== todas.length && <span className="font-normal text-muted-foreground"> de {fmtEntero(todas.length)}</span>}
                    </td>
                    <td className="text-right tabular-nums">{fmtEntero(totalPiezas)}</td>
                    <td className="text-right tabular-nums">{kg1.format(totalKg)}</td>
                    {frio && <td className="text-right tabular-nums">{totalFrio ? kg1.format(totalFrio) : '—'}</td>}
                    {frio && <td className="text-right tabular-nums">{pct(mermaFiltro)}</td>}
                    {frio && <td />}
                    <td colSpan={4} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>
      )}

      {pestana === 'cava' && data && <EnCava data={data} />}
      {pestana === 'consolidado' && <Consolidado tipo={tipo} filtro={filtro} data={consolidado.data} cargando={consolidado.isLoading} error={consolidado.isError} tolerancia={tolerancia} />}
    </div>
  );
}

/** Lo que sigue en cava hoy (sin despachar), por cliente y cava, con antigüedad. */
function EnCava({ data }: { data: ListaDC }) {
  const filas = data.enCava;
  const total = filas.reduce((s, x) => s + x.piezas, 0);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm">
        <Snowflake className="size-4 text-sky-600" />
        <span className="font-semibold">Canales en cava hoy</span>
        <span className="text-muted-foreground">· {fmtEntero(total)} piezas sin despachar · {kg1.format(filas.reduce((s, x) => s + x.kg, 0))} kg</span>
      </div>
      {filas.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">No hay canales en cava sin despachar.</p>
      ) : (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                <th>Cliente</th>
                <th>Cava</th>
                <th className="text-right">Piezas</th>
                <th className="text-right" title="Canales completas (las demás son medias o cuartos)">Completas</th>
                <th className="text-right">Kg</th>
                <th>Sacrificio</th>
                <th className="text-right" title="Días en frío de la canal más antigua">Días máx.</th>
                <th className="text-right">&gt; 4 días</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filas.map((x) => (
                <tr key={`${x.cliente}-${x.cava}`} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2', x.mas4Dias > 0 && 'bg-amber-50/60')}>
                  <td className="max-w-72 truncate" title={x.cliente}>{x.cliente}</td>
                  <td>{x.cava}</td>
                  <td className="text-right">{fmtEntero(x.piezas)}</td>
                  <td className="text-right">{fmtEntero(x.completas)}</td>
                  <td className="text-right">{kg1.format(x.kg)}</td>
                  <td>{x.sacrificioMin ? (x.sacrificioMin === x.sacrificioMax ? fmtFecha(x.sacrificioMin) : `${fmtFecha(x.sacrificioMin)} – ${fmtFecha(x.sacrificioMax!)}`) : '—'}</td>
                  <td className={cn('text-right', x.diasMax > 7 ? 'font-semibold text-red-700' : x.diasMax > 4 ? 'font-semibold text-amber-700' : '')}>{x.diasMax}</td>
                  <td className="text-right">{x.mas4Dias ? <span className="inline-flex items-center gap-1 font-semibold text-amber-800"><AlertTriangle className="size-3" /> {fmtEntero(x.mas4Dias)}</span> : '—'}</td>
                  <td>
                    <Link to={`/inventario/general-canales/cliente`} className="text-xs text-primary underline-offset-2 hover:underline">Inventario</Link>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-muted/30 text-xs font-semibold">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td colSpan={2}>{filas.length} {filas.length === 1 ? 'cava' : 'grupos cliente · cava'}</td>
                <td className="text-right tabular-nums">{fmtEntero(total)}</td>
                <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, x) => s + x.completas, 0))}</td>
                <td className="text-right tabular-nums">{kg1.format(filas.reduce((s, x) => s + x.kg, 0))}</td>
                <td colSpan={2} />
                <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, x) => s + x.mas4Dias, 0))}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">Días en frío como en FrigoAPP: días entre el sacrificio y hoy menos uno. Más de 4 días genera alerta en el inicio; más de 7 se considera crítico.</p>
    </Card>
  );
}

/** Consolidado del rango: por cliente, por día y merma real vs esperada según días en frío. */
function Consolidado({ tipo, filtro, data, cargando, error, tolerancia }: { tipo: TipoCanalDC; filtro: FiltroDC; data: Awaited<ReturnType<typeof obtenerConsolidadoCanales>> | undefined; cargando: boolean; error: boolean; tolerancia: number }) {
  if (cargando) {
    return (
      <Card className="flex h-40 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-6 animate-spin" />
      </Card>
    );
  }
  if (error || !data) return <Card className="px-5 py-6 text-sm text-destructive">No se pudo cargar el consolidado.</Card>;
  const maxPiezas = Math.max(1, ...data.mermaVsDias.map((x) => x.piezas));
  const maxMerma = Math.max(1, ...data.mermaVsDias.flatMap((x) => [x.mermaPct ?? 0, x.esperada ?? 0]));
  const grupo = (titulo: string, filas: typeof data.porCliente, etiqueta: (k: string) => string) => (
    <Card className="overflow-hidden">
      <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">{titulo}</div>
      <div className="scrollbar-app overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
              <th>{titulo.includes('cliente') ? 'Cliente' : 'Fecha de proceso'}</th>
              <th className="text-right">Órdenes</th>
              <th className="text-right">Piezas</th>
              <th className="text-right">Caliente (kg)</th>
              <th className="text-right">Frío (kg)</th>
              <th className="text-right">Merma (kg)</th>
              <th className="text-right">Merma</th>
              <th className="text-right">Días frío</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filas.map((x) => (
              <tr key={x.clave} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                <td className="max-w-72 truncate">{etiqueta(x.clave)}</td>
                <td className="text-right">{fmtEntero(x.ordenes)}</td>
                <td className="text-right">{fmtEntero(x.piezas)}</td>
                <td className="text-right">{kg1.format(x.calienteKg)}</td>
                <td className="text-right">{x.frioKg == null ? '—' : kg1.format(x.frioKg)}</td>
                <td className="text-right">{x.mermaKg == null ? '—' : kg1.format(x.mermaKg)}</td>
                <td className="text-right">{pct(x.mermaPct)}</td>
                <td className="text-right">{x.diasFrioProm == null ? '—' : n1.format(x.diasFrioProm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
  return (
    <div className="flex flex-col gap-4">
      {tipo === 'frio' && data.mermaVsDias.length > 0 && (
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-2.5 text-sm">
            <span className="font-semibold">Merma según días en frío</span>
            <span className="text-muted-foreground"> · {fmtFecha(filtro.desde)} a {fmtFecha(filtro.hasta)} · barra oscura = real, clara = esperada (histórico); tolerancia ±{n1.format(tolerancia)} pt</span>
          </div>
          <div className="grid gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-2">
            {data.mermaVsDias.map((x) => {
              const dif = difMerma(x.mermaPct, x.esperada);
              const fuera = dif != null && Math.abs(dif) > tolerancia;
              return (
                <div key={x.dias} className="grid grid-cols-[4.5rem_1fr_7rem_5rem] items-center gap-2 text-xs tabular-nums">
                  <span className="font-semibold">{x.dias} {x.dias === 1 ? 'día' : 'días'}</span>
                  <span className="flex flex-col gap-0.5">
                    <span className="h-2 rounded bg-sky-600" style={{ width: `${((x.mermaPct ?? 0) / maxMerma) * 100}%` }} title={`Real ${pct(x.mermaPct)}`} />
                    <span className="h-2 rounded bg-sky-200" style={{ width: `${((x.esperada ?? 0) / maxMerma) * 100}%` }} title={`Esperada ${pct(x.esperada)}`} />
                  </span>
                  <span className={cn(fuera && (Math.abs(dif!) > tolerancia * 2 ? 'font-semibold text-red-700' : 'font-semibold text-amber-700'))}>
                    {pct(x.mermaPct)} <span className="font-normal text-muted-foreground">/ {n2.format(x.esperada ?? 0)}</span>
                  </span>
                  <span className="text-muted-foreground" title={`${x.piezas} piezas`}>
                    <span className="inline-block h-1.5 rounded bg-muted-foreground/40 align-middle" style={{ width: `${Math.max(4, (x.piezas / maxPiezas) * 40)}px` }} /> {fmtEntero(x.piezas)} pz
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      )}
      {grupo('Por cliente', data.porCliente, (k) => k)}
      {grupo('Por día de proceso', data.porDia, fmtFecha)}
    </div>
  );
}
