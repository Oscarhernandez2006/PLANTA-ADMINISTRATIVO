import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarRange, FileSpreadsheet, FileText, Filter, LayoutList, Link2, ListTree, LoaderCircle, MessageCircle, Recycle, Search, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarPinDialog } from '@/components/ui/confirmar-pin-dialog';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { formatPieza } from '@/components/etiqueta-desposte-geometria';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { VistaHoja } from '@/features/informes/VistaHoja';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { useEliminarPiezas, useEtiquetasPorVencer, type EtiquetasPorVencer, type FilaPorVencer, type TramoVencimiento } from './api';
import { agrupar, generarPorVencerExcel, generarPorVencerPdf, NOMBRE_TRAMO, textoWhatsAppPorVencer } from './etiquetas-por-vencer-export';

/* 07 Embalaje → 07.4 Etiquetas por vencer · 2.0
 * Inventario (sin despachar ni en OT) vencido o que vence dentro de N días, por tramos (vencidas ·
 * hoy · 1–3 · 4–7 · 8–15), agrupado producto → canastilla o pieza por pieza, con filtros por
 * cliente / bodega / conservación / tipo / texto; pestañas con lo que no se veía (sin fecha, fecha
 * ≠ regla del cliente), control FEFO (salieron justas, FEFO roto), proyección por día y resumen por
 * cliente; selección y eliminación con PIN + motivo; Excel, PDF, WhatsApp y enlace con filtros. */

const kg = (n: number, dec = 2) => `${n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`;
const textoDias = (d: number | null) => (d == null ? 'Sin fecha' : d < 0 ? `Vencida hace ${-d} día${-d === 1 ? '' : 's'}` : d === 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : `Faltan ${d} días`);
const fmtFechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });

type TramoClave = Exclude<TramoVencimiento, 'sin_fecha'>;
const TRAMOS: { clave: TramoClave; titulo: string; clase: string; activa: string }[] = [
  { clave: 'vencida', titulo: 'Vencidas', clase: 'border-red-200 bg-red-50 text-red-900', activa: 'ring-2 ring-red-400' },
  { clave: 'hoy', titulo: 'Vencen hoy', clase: 'border-orange-200 bg-orange-50 text-orange-900', activa: 'ring-2 ring-orange-400' },
  { clave: 'd1_3', titulo: '1–3 días', clase: 'border-amber-200 bg-amber-50 text-amber-900', activa: 'ring-2 ring-amber-400' },
  { clave: 'd4_7', titulo: '4–7 días', clase: 'border-yellow-200 bg-yellow-50 text-yellow-900', activa: 'ring-2 ring-yellow-400' },
  { clave: 'd8_15', titulo: '8–15 días', clase: 'border-border bg-card', activa: 'ring-2 ring-ring' },
  { clave: 'mas', titulo: '> 15 días', clase: 'border-border bg-card', activa: 'ring-2 ring-ring' },
];
const CLASE_TRAMO: Record<TramoVencimiento, string> = { sin_fecha: 'bg-muted text-muted-foreground', vencida: 'bg-red-100 text-red-900', hoy: 'bg-orange-100 text-orange-900', d1_3: 'bg-amber-100 text-amber-900', d4_7: 'bg-yellow-100 text-yellow-900', d8_15: 'bg-muted text-foreground/80', mas: 'bg-muted text-muted-foreground' };
type Pestana = 'lista' | 'sin_fecha' | 'regla' | 'fefo' | 'proyeccion' | 'clientes';

export function EtiquetasPorVencerPage() {
  const [params, setParams] = useSearchParams();
  const [borrador, setBorrador] = useState({ dias: params.get('dias') ?? '15', cliente: params.get('cliente') ?? '' });
  const [filtro, setFiltro] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useEtiquetasPorVencer(filtro.dias, filtro.cliente);
  const diasValidos = /^\d{1,3}$/.test(borrador.dias);
  const { user } = useAuth();
  const puede = usePuede('/embalaje/consultar-etiqueta');

  // Filtros en pantalla (sobre el resultado) y vista.
  const [tramo, setTramo] = useState<TramoClave | null>((params.get('tramo') as TramoClave | null) ?? null);
  const [bodega, setBodega] = useState(params.get('bodega') ?? '');
  const [conservacion, setConservacion] = useState(params.get('conservacion') ?? '');
  const [tipo, setTipo] = useState(params.get('tipo') ?? '');
  const [soloRetoma, setSoloRetoma] = useState(false);
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [vista, setVista] = useState<'agrupada' | 'piezas'>((params.get('vista') as 'agrupada' | 'piezas' | null) ?? 'agrupada');
  const [pestana, setPestana] = useState<Pestana>((params.get('pestana') as Pestana | null) ?? 'lista');
  useEffect(() => {
    const p: Record<string, string> = {};
    if (filtro.dias !== '15') p.dias = filtro.dias;
    if (filtro.cliente) p.cliente = filtro.cliente;
    if (tramo) p.tramo = tramo;
    if (bodega) p.bodega = bodega;
    if (conservacion) p.conservacion = conservacion;
    if (tipo) p.tipo = tipo;
    if (vista !== 'agrupada') p.vista = vista;
    if (pestana !== 'lista') p.pestana = pestana;
    setParams(p, { replace: true });
  }, [filtro, tramo, bodega, conservacion, tipo, vista, pestana, setParams]);

  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (data?.filas ?? []).filter((f) => (!tramo || f.tramo === tramo) && (!bodega || (f.bodega ?? 'SIN BODEGA') === bodega) && (!conservacion || f.conservacion === conservacion) && (!tipo || f.tipo === tipo) && (!soloRetoma || f.retoma) && (!soloPendientes || f.pendiente) && (!q || [f.codigo ?? '', f.productoCodigo, f.productoNombre, f.lote, f.tienda, f.bodega ?? '', String(f.canastilla ?? '')].some((v) => v.toLowerCase().includes(q))));
  }, [data, tramo, bodega, conservacion, tipo, soloRetoma, soloPendientes, busqueda]);
  const grupos = useMemo(() => agrupar(filas), [filas]);
  const totalKg = filas.reduce((s, f) => s + f.netoKg, 0);

  // Selección para eliminar del inventario (eliminación 2.0: PIN + motivo, queda quién/por qué).
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [eliminando, setEliminando] = useState(false);
  const eliminar = useEliminarPiezas();
  useEffect(() => setMarcadas(new Set()), [data]);
  const marcar = (ids: string[], v: boolean) => setMarcadas((s) => { const n = new Set(s); ids.forEach((id) => (v ? n.add(id) : n.delete(id))); return n; });
  const marcadasFilas = filas.filter((f) => marcadas.has(f.id));

  // Exportes.
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const [copiado, setCopiado] = useState<'wa' | 'link' | null>(null);
  const cerrarDocumento = useCallback(() => {
    setDocumento((d) => {
      if (d) URL.revokeObjectURL(d.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarDocumento(), [cerrarDocumento]);
  const verPdf = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await generarPorVencerPdf(data, filas, user?.fullName ?? '');
      setDocumento({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: 'Etiquetas por vencer · PDF' });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await generarPorVencerExcel(data, filas, user?.fullName ?? '');
      setDocumento({ url, nombre, hoja, titulo: 'Etiquetas por vencer · Excel' });
    } finally {
      setGenerando(false);
    }
  };
  const copiar = async (que: 'wa' | 'link') => {
    if (!data) return;
    const texto = que === 'wa' ? textoWhatsAppPorVencer(data, filas) : window.location.href;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(que);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };

  const t = data?.totales;
  const iconoBoton = 'flex size-9 items-center justify-center rounded-md text-foreground/70 hover:bg-accent hover:text-foreground disabled:opacity-40';
  const PESTANAS: { clave: Pestana; titulo: string; n?: number; alerta?: boolean }[] = [
    { clave: 'lista', titulo: 'Por vencer', n: data?.filas.length },
    { clave: 'sin_fecha', titulo: 'Sin fecha', n: t?.sinFecha, alerta: !!t?.sinFecha },
    { clave: 'regla', titulo: 'Fecha ≠ regla', n: t?.reglaDistinta, alerta: !!t?.reglaDistinta },
    { clave: 'fefo', titulo: 'FEFO', n: (data?.fefo.salieronJustas.length ?? 0) + (data?.fefo.roto.length ?? 0), alerta: !!data?.fefo.roto.length },
    { clave: 'proyeccion', titulo: 'Proyección', n: data?.proyeccion.length },
    { clave: 'clientes', titulo: 'Por cliente', n: data?.porCliente.length },
  ];

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando…'} contenido={documento?.hoja ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <ConfirmarPinDialog
        abierto={eliminando}
        destructiva
        motivo={{ etiqueta: 'Motivo (obligatorio)', placeholder: 'Vencida / producto en mal estado' }}
        titulo={`Eliminar ${marcadas.size} ${marcadas.size === 1 ? 'pieza' : 'piezas'} del inventario`}
        accion={`Eliminar ${marcadas.size}`}
        descripcion={
          <>
            <p>
              {marcadasFilas.length} piezas · {kg(marcadasFilas.reduce((s, f) => s + f.netoKg, 0))} · {new Set(marcadasFilas.map((f) => f.canastillaId).filter(Boolean)).size} canastillas · {marcadasFilas.filter((f) => f.estado === 'vencida').length} vencidas.
            </p>
            <p className="mt-1">No se borran: cada pieza queda marcada con quién la pidió, qué supervisor autorizó y el motivo; las canastillas cerradas recalculan unds, neto y bruto. Si una pieza no se puede eliminar (en despacho, en OT o en pre-orden), el servidor la rechaza y no se elimina ninguna.</p>
          </>
        }
        onCerrar={() => setEliminando(false)}
        onConfirmar={async (pin, motivo) => {
          try {
            await eliminar.mutateAsync({ ids: [...marcadas], pin, motivo });
            setMarcadas(new Set());
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudieron eliminar las piezas.');
          }
        }}
      />

      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Recycle className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Embalaje</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Etiquetas por vencer</h1>
        </div>
        <button type="button" onClick={() => void verExcel()} disabled={!data || generando} title="Excel" className={iconoBoton}>
          <FileSpreadsheet className="size-5 text-emerald-700" />
        </button>
        <button type="button" onClick={() => void verPdf()} disabled={!data || generando} title="PDF (por producto y canastilla)" className={iconoBoton}>
          <FileText className="size-5 text-red-700" />
        </button>
        <button type="button" onClick={() => void copiar('wa')} disabled={!data} title="Copiar resumen para WhatsApp" className={iconoBoton}>
          <MessageCircle className={cn('size-5', copiado === 'wa' ? 'text-emerald-600' : 'text-emerald-700')} />
        </button>
        <button type="button" onClick={() => void copiar('link')} disabled={!data} title="Copiar enlace con estos filtros" className={iconoBoton}>
          <Link2 className={cn('size-5', copiado === 'link' && 'text-emerald-600')} />
        </button>
      </header>

      <Card className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (diasValidos) setFiltro({ ...borrador });
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="flex min-w-0 flex-1 basis-32 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span>Vencen dentro de (días)</span>
            <Input inputMode="numeric" value={borrador.dias} onChange={(e) => setBorrador({ ...borrador, dias: e.target.value.replace(/\D/g, '').slice(0, 3) })} className="w-full sm:w-28" />
          </label>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor="filtro-cliente-vencer" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente-vencer" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((c) => ({ value: c, label: c }))} placeholder="Todos los clientes" emptyText="Ningún cliente coincide" className="w-full sm:w-72" />
          </div>
          <Button type="submit" disabled={!diasValidos || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          <span className="hidden h-8 w-px bg-border sm:block" />
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Bodega
            <Select value={bodega} onChange={(e) => setBodega(e.target.value)} className="h-9 w-44">
              <option value="">Todas</option>
              {(data?.bodegas ?? []).map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Conservación
            <Select value={conservacion} onChange={(e) => setConservacion(e.target.value)} className="h-9 w-36">
              <option value="">Todas</option>
              <option value="refrigerado">Refrigerado</option>
              <option value="congelado">Congelado</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Tipo
            <Select value={tipo} onChange={(e) => setTipo(e.target.value)} className="h-9 w-40">
              <option value="">OP y OC</option>
              <option value="desposte">Desposte (OP)</option>
              <option value="acondicionamiento">Acondicionamiento (OC)</option>
            </Select>
          </label>
          <label className="flex items-center gap-1.5 self-end pb-2 text-xs">
            <input type="checkbox" checked={soloRetoma} onChange={(e) => setSoloRetoma(e.target.checked)} /> Solo retoma {t?.retoma ? <span className="text-muted-foreground">({t.retoma})</span> : null}
          </label>
          <label className="flex items-center gap-1.5 self-end pb-2 text-xs" title="Sin canastilla o en canastilla abierta: no cuentan en inventario">
            <input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} /> Solo pendientes {t?.pendientes ? <span className="text-muted-foreground">({t.pendientes})</span> : null}
          </label>
          <p className="basis-full text-xs text-muted-foreground">Solo inventario en planta (sin despachar ni en OT). Toca un tramo para filtrarlo; la lista va en orden FEFO (lo que vence primero, arriba).</p>
        </form>
      </Card>

      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {TRAMOS.map((tr) => {
            const r = data.tramos[tr.clave];
            return (
              <button key={tr.clave} type="button" onClick={() => setTramo(tramo === tr.clave ? null : tr.clave)} aria-pressed={tramo === tr.clave} className={cn('rounded-xl border px-4 py-3 text-left transition', tr.clase, tramo === tr.clave && tr.activa, !r.etiquetas && 'opacity-60')}>
                <p className="text-xs font-medium opacity-80">{tr.titulo}</p>
                <p className="text-xl font-semibold tabular-nums">{fmtEntero(r.etiquetas)}</p>
                <p className="text-xs opacity-80">
                  {kg(r.kg, 1)} · {r.canastillas} canast.
                </p>
              </button>
            );
          })}
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-1 border-b px-3 py-2">
          {PESTANAS.map((p) => (
            <button key={p.clave} type="button" onClick={() => setPestana(p.clave)} className={cn('rounded-full px-3 py-1 text-xs font-semibold', pestana === p.clave ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/80 hover:bg-accent', p.alerta && pestana !== p.clave && 'ring-1 ring-red-300')}>
              {p.titulo}
              {p.n != null && <span className="ml-1 tabular-nums opacity-80">{p.n}</span>}
            </button>
          ))}
          {pestana === 'lista' && (
            <>
              <span className="ml-auto" />
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Código, producto, bodega, canastilla…" className="h-8 w-56 rounded-md border border-input bg-card pl-7 pr-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Buscar en el resultado" />
              </div>
              <button type="button" onClick={() => setVista(vista === 'agrupada' ? 'piezas' : 'agrupada')} title={vista === 'agrupada' ? 'Ver pieza por pieza' : 'Agrupar por producto y canastilla'} className={cn(iconoBoton, 'size-8')}>
                {vista === 'agrupada' ? <LayoutList className="size-4" /> : <ListTree className="size-4" />}
              </button>
              {puede('eliminar') && marcadas.size > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={() => setEliminando(true)} className="h-8 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800">
                  <Trash2 className="size-4" /> Eliminar {marcadas.size}
                </Button>
              )}
            </>
          )}
        </div>

        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError || !data ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las etiquetas. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : pestana === 'lista' ? (
          filas.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">Ninguna pieza en inventario coincide{tramo ? ` en el tramo "${TRAMOS.find((x) => x.clave === tramo)?.titulo}"` : ''}{filtro.cliente ? ` para ${filtro.cliente}` : ''}.</p>
          ) : vista === 'agrupada' ? (
            <Agrupada grupos={grupos} marcadas={marcadas} onMarcar={marcar} puedeEliminar={puede('eliminar')} totalKg={totalKg} />
          ) : (
            <Piezas filas={filas} marcadas={marcadas} onMarcar={marcar} puedeEliminar={puede('eliminar')} totalKg={totalKg} />
          )
        ) : pestana === 'sin_fecha' ? (
          <Especial titulo="Piezas en inventario sin fecha de vencimiento" texto="Las etiquetas salieron sin fecha de vencimiento: no se controlan en esta pantalla ni en la estación. Revisar el producto del cliente (días de conservación) y corregir las que haga falta." filas={data.sinFecha} />
        ) : pestana === 'regla' ? (
          <Especial titulo="Fecha de vencimiento distinta a la regla del cliente" texto="La regla es empaque + días de conservación del producto para ese cliente (refrigerado o congelado). Si la etiqueta trae otra fecha, o la regla cambió o la etiqueta salió mal." filas={data.reglaDistinta} conEsperado />
        ) : pestana === 'fefo' ? (
          <Fefo data={data} />
        ) : pestana === 'proyeccion' ? (
          <Proyeccion data={data} />
        ) : (
          <PorCliente data={data} onElegir={(c) => { setBorrador((b) => ({ ...b, cliente: c })); setFiltro((f) => ({ ...f, cliente: c })); setPestana('lista'); }} />
        )}
      </Card>
    </div>
  );
}

function Estado({ f }: { f: FilaPorVencer }) {
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', CLASE_TRAMO[f.tramo])} title={textoDias(f.dias)}>
      {NOMBRE_TRAMO[f.tramo]}
      {f.dias != null && f.dias >= 0 ? ` · ${f.dias} d` : ''}
    </span>
  );
}

function Vida({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="mx-auto w-16" title={`${pct} % de la vida útil consumida`}>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-red-600' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <div className="mt-0.5 text-[10px] text-muted-foreground">{pct} %</div>
    </div>
  );
}

function Marcas({ f }: { f: FilaPorVencer }) {
  return (
    <>
      {f.retoma && <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800">retoma</span>}
      {f.pendiente && <span className="ml-1 rounded-full bg-orange-100 px-1.5 py-px text-[10px] font-semibold text-orange-800" title="Sin canastilla cerrada: no cuenta en inventario">pendiente</span>}
      {f.reglaDistinta && <span className="ml-1 rounded-full bg-red-100 px-1.5 py-px text-[10px] font-semibold text-red-800" title={`La regla del cliente daría ${f.vencimientoEsperado ? fmtFecha(f.vencimientoEsperado) : '—'}`}>≠ regla</span>}
    </>
  );
}

const enlaceEtiqueta = (f: { codigo: string | null; id: string }) => `/embalaje/consultar-etiqueta?${f.codigo ? `codigo=${encodeURIComponent(f.codigo)}&` : ''}id=${f.id}`;

function Piezas({ filas, marcadas, onMarcar, puedeEliminar, totalKg }: { filas: FilaPorVencer[]; marcadas: Set<string>; onMarcar: (ids: string[], v: boolean) => void; puedeEliminar: boolean; totalKg: number }) {
  const todas = filas.every((f) => marcadas.has(f.id));
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
            {puedeEliminar && (
              <th className="w-8">
                <input type="checkbox" aria-label="Marcar todas" checked={filas.length > 0 && todas} onChange={(e) => onMarcar(filas.map((f) => f.id), e.target.checked)} />
              </th>
            )}
            <th>Código</th>
            <th>Producto</th>
            <th>Lote</th>
            <th>Cliente</th>
            <th>Bodega</th>
            <th>Canast.</th>
            <th>Pieza</th>
            <th className="text-right">Neto</th>
            <th>Conserv.</th>
            <th>F. empaque</th>
            <th>F. vencimiento</th>
            <th className="text-center">Vida útil</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((f) => (
            <tr key={f.id} className={cn('tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', f.estado === 'vencida' ? 'bg-red-50/70' : f.dias != null && f.dias <= 3 ? 'bg-amber-50/70' : '', marcadas.has(f.id) && 'bg-red-100/60')}>
              {puedeEliminar && (
                <td>
                  <input type="checkbox" aria-label={`Marcar ${f.codigo ?? ''}`} checked={marcadas.has(f.id)} onChange={(e) => onMarcar([f.id], e.target.checked)} />
                </td>
              )}
              <td className="font-mono">
                <Link to={enlaceEtiqueta(f)} className="text-primary underline-offset-2 hover:underline">
                  {f.codigo ?? '—'}
                </Link>
              </td>
              <td className="max-w-56 truncate" title={`${f.productoCodigo} - ${f.productoNombre}`}>
                {f.productoCodigo} - {f.productoNombre}
                <Marcas f={f} />
              </td>
              <td>{f.lote}</td>
              <td className="max-w-40 truncate" title={f.cliente}>
                {f.cliente}
              </td>
              <td className="max-w-40 truncate" title={f.bodega ?? ''}>
                {f.bodega ?? '—'}
              </td>
              <td>{f.canastilla ?? '—'}</td>
              <td>{formatPieza(f.pieza)}</td>
              <td className="text-right">{kg(f.netoKg)}</td>
              <td className="text-xs">{f.conservacion}</td>
              <td>{fmtFecha(f.fechaEmpaque)}</td>
              <td className="font-medium">{f.fechaVencimiento ? fmtFecha(f.fechaVencimiento) : '—'}</td>
              <td>
                <Vida pct={f.vidaPct} />
              </td>
              <td>
                <Estado f={f} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-muted/30 text-xs font-semibold">
          <tr className="[&>td]:px-3 [&>td]:py-2">
            <td colSpan={puedeEliminar ? 8 : 7}>
              {fmtEntero(filas.length)} piezas · {new Set(filas.map((f) => f.canastillaId).filter(Boolean)).size} canastillas · {fmtEntero(filas.filter((f) => f.estado === 'vencida').length)} vencidas
            </td>
            <td className="text-right tabular-nums">{kg(totalKg)}</td>
            <td colSpan={5} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Agrupada({ grupos, marcadas, onMarcar, puedeEliminar, totalKg }: { grupos: ReturnType<typeof agrupar>; marcadas: Set<string>; onMarcar: (ids: string[], v: boolean) => void; puedeEliminar: boolean; totalKg: number }) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const alternar = (k: string) => setAbiertos((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <div className="divide-y">
      {grupos.map((g) => {
        const ids = g.canastillas.flatMap((c) => c.piezas.map((p) => p.id));
        const todas = ids.every((id) => marcadas.has(id));
        const primera = g.canastillas[0]?.piezas[0];
        return (
          <div key={g.codigo}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-muted/30">
              {puedeEliminar && <input type="checkbox" aria-label={`Marcar todo ${g.nombre}`} checked={ids.length > 0 && todas} onChange={(e) => onMarcar(ids, e.target.checked)} />}
              <button type="button" onClick={() => alternar(g.codigo)} className="min-w-0 flex-1 text-left">
                <span className="font-semibold">
                  {g.codigo} - {g.nombre}
                </span>
                <span className="ml-2 text-xs text-muted-foreground">
                  {g.etiquetas} piezas · {kg(g.kg)} · {g.canastillas.length} canast. · vence desde {g.venceMin ? fmtFecha(g.venceMin) : '—'}
                </span>
              </button>
              {primera && <Estado f={primera} />}
              <span className="text-xs text-primary">{abiertos.has(g.codigo) ? 'Ocultar' : 'Ver canastillas'}</span>
            </div>
            {abiertos.has(g.codigo) && (
              <table className="w-full bg-muted/20 text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="[&>th]:px-3 [&>th]:py-1.5 [&>th]:font-medium">
                    {puedeEliminar && <th className="w-8" />}
                    <th className="pl-10">Canastilla</th>
                    <th>Bodega</th>
                    <th>Lote · cliente</th>
                    <th className="text-right">Piezas</th>
                    <th className="text-right">Kg</th>
                    <th>Vence</th>
                    <th>Piezas (código · kg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {g.canastillas.map((c, i) => {
                    const cids = c.piezas.map((p) => p.id);
                    const f0 = c.piezas[0];
                    return (
                      <tr key={i} className={cn('tabular-nums [&>td]:px-3 [&>td]:py-1.5', f0.estado === 'vencida' && 'bg-red-50/70')}>
                        {puedeEliminar && (
                          <td>
                            <input type="checkbox" aria-label={`Marcar canastilla ${c.numero ?? ''}`} checked={cids.every((id) => marcadas.has(id))} onChange={(e) => onMarcar(cids, e.target.checked)} />
                          </td>
                        )}
                        <td className="pl-10 font-medium">
                          {c.numero != null ? `N.º ${c.numero}` : 'Suelta'}
                          {c.pendiente && <span className="ml-1 rounded-full bg-orange-100 px-1.5 py-px text-[10px] font-semibold text-orange-800">abierta</span>}
                          {f0.retoma && <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800">retoma</span>}
                        </td>
                        <td className="max-w-40 truncate" title={c.bodega ?? ''}>
                          {c.bodega ?? '—'}
                        </td>
                        <td className="max-w-48 truncate" title={f0.cliente}>
                          {f0.lote} · {f0.cliente}
                        </td>
                        <td className="text-right">{c.etiquetas}</td>
                        <td className="text-right">{kg(c.kg)}</td>
                        <td>
                          {c.venceMin ? fmtFecha(c.venceMin) : '—'} <span className="text-xs text-muted-foreground">({textoDias(f0.dias).toLowerCase()})</span>
                        </td>
                        <td className="max-w-md truncate text-xs">
                          {c.piezas.map((p) => (
                            <Link key={p.id} to={enlaceEtiqueta(p)} className="mr-2 font-mono text-primary underline-offset-2 hover:underline" title={`${formatPieza(p.pieza)} · ${kg(p.netoKg)}`}>
                              {p.codigo ?? '—'}
                            </Link>
                          ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
      <div className="bg-muted/30 px-4 py-2 text-xs font-semibold">
        {grupos.length} productos · {fmtEntero(grupos.reduce((s, g) => s + g.etiquetas, 0))} piezas · {kg(totalKg)}
      </div>
    </div>
  );
}

function Especial({ titulo, texto, filas, conEsperado }: { titulo: string; texto: string; filas: FilaPorVencer[]; conEsperado?: boolean }) {
  return (
    <div>
      <div className="flex items-start gap-2 px-4 py-3 text-sm">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" />
        <div>
          <p className="font-semibold">
            {titulo} · {filas.length}
          </p>
          <p className="text-xs text-muted-foreground">{texto}</p>
        </div>
      </div>
      {filas.length === 0 ? (
        <p className="px-5 pb-8 text-center text-sm text-muted-foreground">Ninguna.</p>
      ) : (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th>Código</th>
                <th>Producto</th>
                <th>Lote</th>
                <th>Cliente</th>
                <th>Bodega</th>
                <th>Canast.</th>
                <th className="text-right">Neto</th>
                <th>Conserv.</th>
                <th>F. empaque</th>
                <th>F. vencimiento</th>
                {conEsperado && <th>Según la regla</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filas.map((f) => (
                <tr key={f.id} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                  <td className="font-mono">
                    <Link to={enlaceEtiqueta(f)} className="text-primary underline-offset-2 hover:underline">
                      {f.codigo ?? '—'}
                    </Link>
                  </td>
                  <td className="max-w-56 truncate">
                    {f.productoCodigo} - {f.productoNombre}
                  </td>
                  <td>{f.lote}</td>
                  <td className="max-w-40 truncate">{f.cliente}</td>
                  <td className="max-w-40 truncate">{f.bodega ?? '—'}</td>
                  <td>{f.canastilla ?? '—'}</td>
                  <td className="text-right">{kg(f.netoKg)}</td>
                  <td className="text-xs">{f.conservacion}</td>
                  <td>{fmtFecha(f.fechaEmpaque)}</td>
                  <td className="font-medium">{f.fechaVencimiento ? fmtFecha(f.fechaVencimiento) : <span className="text-red-700">sin fecha</span>}</td>
                  {conEsperado && <td className="text-amber-800">{f.vencimientoEsperado ? fmtFecha(f.vencimientoEsperado) : f.sinRegla ? 'sin regla' : '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Fefo({ data }: { data: EtiquetasPorVencer }) {
  const { salieronJustas, roto } = data.fefo;
  return (
    <div className="flex flex-col divide-y">
      <div>
        <div className="flex items-start gap-2 px-4 py-3 text-sm">
          <AlertTriangle className={cn('mt-0.5 size-4 shrink-0', roto.length ? 'text-red-700' : 'text-emerald-700')} />
          <div>
            <p className="font-semibold">FEFO roto · {roto.length} productos</p>
            <p className="text-xs text-muted-foreground">En los últimos 15 días se despachó producto con fecha de vencimiento posterior a la de piezas del mismo producto que siguen en inventario: lo nuevo salió antes que lo viejo.</p>
          </div>
        </div>
        {roto.length > 0 && (
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th>Producto</th>
                <th>En inventario vence desde</th>
                <th className="text-right">Piezas en inventario</th>
                <th className="text-right">Despachadas (15 d)</th>
                <th>Lo despachado vencía desde</th>
                <th>Última salida</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {roto.map((r) => (
                <tr key={r.productoCodigo} className="tabular-nums [&>td]:px-3 [&>td]:py-1.5">
                  <td>
                    {r.productoCodigo} - {r.productoNombre}
                  </td>
                  <td className="font-medium text-red-800">{fmtFecha(r.vencMinInventario)}</td>
                  <td className="text-right">{r.piezasInventario}</td>
                  <td className="text-right">{r.piezasDespachadas}</td>
                  <td>{fmtFecha(r.vencMinDespachado)}</td>
                  <td>{fmtFechaHora(r.ultimaSalida)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div>
        <div className="flex items-start gap-2 px-4 py-3 text-sm">
          <CalendarRange className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">Salieron justas · {salieronJustas.length}</p>
            <p className="text-xs text-muted-foreground">Despachadas en los últimos 30 días ya vencidas o con 2 días o menos de vida al salir.</p>
          </div>
        </div>
        {salieronJustas.length > 0 && (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Código</th>
                  <th>Producto</th>
                  <th className="text-right">Neto</th>
                  <th>Despacho</th>
                  <th>Cliente</th>
                  <th>Salió</th>
                  <th>Vencía</th>
                  <th>Vida al salir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {salieronJustas.map((s) => (
                  <tr key={s.id} className={cn('tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', s.diasAlSalir < 0 && 'bg-red-50/70')}>
                    <td className="font-mono">
                      <Link to={enlaceEtiqueta(s)} className="text-primary underline-offset-2 hover:underline">
                        {s.codigo ?? '—'}
                      </Link>
                    </td>
                    <td className="max-w-56 truncate">
                      {s.productoCodigo} - {s.productoNombre}
                    </td>
                    <td className="text-right">{kg(s.netoKg)}</td>
                    <td>DC{s.dc}</td>
                    <td className="max-w-40 truncate">{s.cliente}</td>
                    <td>{fmtFechaHora(s.despachadaAt)}</td>
                    <td>{fmtFecha(s.fechaVencimiento)}</td>
                    <td className={cn('font-medium', s.diasAlSalir < 0 ? 'text-red-800' : 'text-amber-800')}>{s.diasAlSalir < 0 ? `vencida hace ${-s.diasAlSalir} d` : `${s.diasAlSalir} d`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Proyeccion({ data }: { data: EtiquetasPorVencer }) {
  const max = Math.max(1, ...data.proyeccion.map((d) => d.kg));
  return (
    <div className="p-4">
      <p className="mb-3 text-xs text-muted-foreground">Kg que vencen cada día dentro del rango{data.cliente ? ` para ${data.cliente}` : ''}: para planear despachos, promociones y retoma.</p>
      {data.proyeccion.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nada vence en el rango.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.proyeccion.map((d) => (
            <li key={d.fecha} className="grid items-center gap-2 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,2fr)]">
              <div className="text-sm">
                <span className={cn('font-semibold', d.dias < 0 ? 'text-red-800' : d.dias <= 3 ? 'text-amber-800' : '')}>{fmtFecha(d.fecha)}</span>
                <span className="block text-xs text-muted-foreground">{textoDias(d.dias)}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-muted">
                  <div className={cn('h-full rounded-full', d.dias < 0 ? 'bg-red-600' : d.dias <= 3 ? 'bg-amber-500' : 'bg-primary/70')} style={{ width: `${Math.max(2, (d.kg / max) * 100)}%` }} />
                </div>
                <span className="w-24 text-right text-sm tabular-nums">{kg(d.kg, 1)}</span>
                <span className="w-16 text-right text-xs tabular-nums text-muted-foreground">{d.etiquetas} pz</span>
              </div>
              <p className="truncate text-xs text-muted-foreground" title={d.productos.map((p) => `${p.producto}: ${kg(p.kg, 1)}`).join(' · ')}>
                {d.productos.map((p) => `${p.producto.split(' - ')[1] ?? p.producto} ${kg(p.kg, 0)}`).join(' · ')}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PorCliente({ data, onElegir }: { data: EtiquetasPorVencer; onElegir: (cliente: string) => void }) {
  return (
    <div>
      <p className="px-4 py-3 text-xs text-muted-foreground">Qué le está por vencer a cada cliente en sus bodegas (dentro del rango), para avisarle o programar el despacho. Toca el cliente para filtrar la lista.</p>
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
            <th>Cliente</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Kg</th>
            <th className="text-right">Vencidas</th>
            <th className="text-right">≤ 3 días</th>
            <th>Bodegas</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {data.porCliente.map((c) => (
            <tr key={c.cliente} className="tabular-nums [&>td]:px-3 [&>td]:py-1.5">
              <td>
                <button type="button" onClick={() => onElegir(c.cliente)} className="font-medium text-primary underline-offset-2 hover:underline">
                  {c.cliente}
                </button>
              </td>
              <td className="text-right">{c.etiquetas}</td>
              <td className="text-right">{kg(c.kg, 1)}</td>
              <td className={cn('text-right', c.vencidas && 'font-semibold text-red-800')}>{c.vencidas ? `${c.vencidas} · ${kg(c.kgVencidos, 1)}` : '—'}</td>
              <td className={cn('text-right', c.tresDias && 'font-semibold text-amber-800')}>{c.tresDias ? `${c.tresDias} · ${kg(c.kgTresDias, 1)}` : '—'}</td>
              <td className="max-w-md truncate text-xs text-muted-foreground" title={c.bodegas.join(', ')}>
                {c.bodegas.join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
