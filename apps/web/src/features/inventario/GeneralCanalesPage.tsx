import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRightLeft, Beef, CalendarRange, ChevronRight, CircleX, Filter, History, LayoutList, Link2, LoaderCircle, MessageCircle, RefreshCw, Search, Snowflake, Users, X } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useBodegasDestino } from './api';
import {
  NOMBRE_TRAMO,
  RUTA_GENERAL_CANALES,
  useCambiarCava,
  useCanAFecha,
  useCanComparar,
  useCanGrupos,
  useCanKardex,
  useCanOrdenBeneficio,
  useCanOrdenes,
  useCanPiezas,
  useCanProductos,
  useTrasladarCanales,
  type AvisoCanal,
  type CambioCavaHecho,
  type FilaOrdenCanales,
  type GrupoCanales,
  type IncidenciasCanales,
  type KardexCanales,
  type ModoCanales,
  type NivelGruposCanales,
  type NivelOrdenesCanales,
  type NivelPiezasCanales,
  type NivelProductosCanales,
  type PiezaCanal,
  type ProductoCanales,
  type EstadoPiezaOB,
  type ResumenCanales,
  type RotacionCanales,
  type TramoCanal,
  type TrasladoCanalesHecho,
} from './canales-api';
import { CLASE_MOV_CANAL, generarInventarioCanalesExcel, generarInventarioCanalesPdf, tablaAFechaCanales, tablaCompararCanales, tablaGruposCanales, tablaKardexCanales, tablaOrdenesCanales, tablaPiezasCanales, tablaProductosCanales, textoWhatsAppGruposCanales, textoWhatsAppProductosCanales } from './inventario-canales-export';
import { generarTablaExcel, generarTablaPdf, type TablaExport } from './inventario-producto-export';

/* 08B Inventario → 01.8.1 General canales 2.0: la "Existencias (canales)" de FrigoAPP, por cliente
 * o por bodega, en cuatro niveles (grupos → tipos de pieza → órdenes OB/RC → piezas) con resumen
 * que filtra (antigüedad, cava, especie, origen, destino, observaciones), kg frío estimados,
 * rotación y cobertura, orden FIFO, medias huérfanas, incidencias (pesadas sin cava), kardex,
 * existencia a una fecha, traslado TBB por selección, cambio de cava con motivo, y Excel / PDF /
 * WhatsApp en todos los niveles. Se refresca solo: es la existencia de este momento. */

const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const kgT = (n: number) => `${kg1.format(n)} kg`;
/** Piezas de canal: la media canal cuenta 0.5, así que puede llevar un decimal (2.5 pzas). */
const pzas = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const fmtEntero = (n: number) => pzas.format(n);
const sumaPiezas = (xs: PiezaCanal[]) => xs.reduce((s, p) => s + (p.unidad ?? 1), 0);
/** Medias canales físicas bajo el total de piezas (cada par suma 1). */
function Medias({ n }: { n: number | undefined }) {
  if (!n) return null;
  return (
    <span className="block text-[11px] font-normal text-muted-foreground" title={`${n} media(s) canal: cada par cuenta como 1 pieza`}>
      {n} {n === 1 ? 'media' : 'medias'}
    </span>
  );
}
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const soloFecha = (iso: string | null) => (iso ? fmtFecha(iso.slice(0, 10)) : '—');
const pad = (k: number, n: number) => String(k).padStart(Math.max(2, String(n).length), '0');
const th = 'bg-muted/50 text-left text-xs text-muted-foreground [&>tr>th]:whitespace-nowrap [&>tr>th]:px-3 [&>tr>th]:py-2.5 [&>tr>th]:font-semibold';
const tr = 'tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2';
const tfoot = 'bg-muted/30 text-xs font-semibold [&>tr>td]:px-3 [&>tr>td]:py-2';
const filtro = 'inline-flex size-7 items-center justify-center rounded text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const chip = 'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold';
const ORIGEN: Record<'canal' | 'recibida', string> = { canal: 'Beneficio', recibida: 'Recibo de canales' };
const hoyLocal = () => new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - 5 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);
const TRAMO_CLASE: Record<TramoCanal, string> = { fresca: 'bg-emerald-100 text-emerald-800', revisar: 'bg-amber-100 text-amber-900', antigua: 'bg-red-100 text-red-800', sinFecha: 'bg-muted text-muted-foreground' };

type FiltroCanales = 'fresca' | 'revisar' | 'antigua' | 'sinFecha' | 'otroExpendio' | 'obs' | 'huerfanas' | 'sinSalida' | 'fifo' | 'otroCliente' | `origen:${'canal' | 'recibida'}` | `cava:${string}` | `especie:${string}` | `bodega:${string}` | `tipo:${string}`;

export const GeneralCanalesClientePage = () => <Base modo="cliente" />;
export const GeneralCanalesBodegaPage = () => <Base modo="bodega" />;

function Cargando() {
  return (
    <div className="flex h-40 items-center justify-center text-muted-foreground">
      <LoaderCircle className="size-6 animate-spin" />
    </div>
  );
}
const Error_ = () => <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la existencia. Revisa la conexión con el servidor y vuelve a intentar.</p>;
const Vacio = ({ texto }: { texto: string }) => <p className="px-5 py-10 text-center text-sm text-muted-foreground">{texto}</p>;

function Base({ modo }: { modo: ModoCanales }) {
  const { id, codigo, orden } = useParams();
  const [sp, setSp] = useSearchParams();
  const nivel = orden ? 4 : codigo ? 3 : id ? 2 : 1;
  const raiz = `${RUTA_GENERAL_CANALES}/${modo}`;
  const vista = sp.get('vista') ?? 'tabla';
  const f = (sp.get('f') ?? '') as FiltroCanales | '';
  const q = sp.get('q') ?? '';
  const setParam = useCallback(
    (k: string, v: string | null) => {
      setSp(
        (prev) => {
          const n = new URLSearchParams(prev);
          if (v) n.set(k, v);
          else n.delete(k);
          return n;
        },
        { replace: true },
      );
    },
    [setSp],
  );
  const toggleFiltro = (x: FiltroCanales) => setParam('f', f === x ? null : x);

  const grupos = useCanGrupos(modo, nivel === 1);
  const productos = useCanProductos(modo, id, nivel === 2);
  const ordenes = useCanOrdenes(modo, id, codigo, nivel === 3);
  const piezas = useCanPiezas(modo, id, codigo, orden, nivel === 4);
  const qy = nivel === 1 ? grupos : nivel === 2 ? productos : nivel === 3 ? ordenes : piezas;
  const generadoAt = qy.data?.generadoAt;
  const { user } = useAuth();
  const puede = usePuede(RUTA_GENERAL_CANALES);

  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const [copiado, setCopiado] = useState<'wa' | 'link' | null>(null);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  const mostrar = async (fn: () => Promise<{ doc?: { output: (t: 'blob') => Blob }; url?: string; nombre: string; hoja?: HojaSacrificio }>, titulo: string) => {
    setGenerando(true);
    try {
      const r = await fn();
      setPdf({ url: r.url ?? URL.createObjectURL(r.doc!.output('blob')), nombre: r.nombre, hoja: r.hoja, titulo });
    } finally {
      setGenerando(false);
    }
  };

  const filasGrupos = useMemo(() => (grupos.data ? filtrarGrupos(grupos.data, f, q) : []), [grupos.data, f, q]);
  const filasProductos = useMemo(() => (productos.data ? filtrarProductos(productos.data, f, q) : []), [productos.data, f, q]);
  const filasOrdenes = useMemo(() => (ordenes.data ? filtrarOrdenes(ordenes.data.ordenes, f, q) : []), [ordenes.data, f, q]);
  const filasPiezas = useMemo(() => (piezas.data ? filtrarPiezas(piezas.data, f, q) : []), [piezas.data, f, q]);

  const [kardexDias, setKardexDias] = useState(14);
  const [fechaA, setFechaA] = useState(diasAtras(1));
  const [fechaB, setFechaB] = useState('');
  const conVistas = nivel === 2 || nivel === 3;
  const kardex = useCanKardex(modo, id, nivel === 3 ? codigo : undefined, kardexDias, vista === 'kardex' && conVistas);
  const aFecha = useCanAFecha(modo, id, fechaA, vista === 'fecha' && nivel === 2);
  const comparar = useCanComparar(modo, id, fechaA, fechaB, vista === 'fecha' && nivel === 2 && !!fechaB);

  const tablaActual = (): TablaExport | null => {
    if (vista === 'kardex' && kardex.data) return tablaKardexCanales(kardex.data, ordenes.data ? `${ordenes.data.producto.codigo} - ${ordenes.data.producto.nombre}` : undefined);
    if (vista === 'fecha') return comparar.data ? tablaCompararCanales(comparar.data, modo) : aFecha.data ? tablaAFechaCanales(aFecha.data, modo) : null;
    if (nivel === 1 && grupos.data) return tablaGruposCanales(grupos.data, filasGrupos);
    if (nivel === 2 && productos.data) return tablaProductosCanales(productos.data, filasProductos);
    if (nivel === 3 && ordenes.data) return tablaOrdenesCanales(ordenes.data, filasOrdenes, ordenes.data.producto);
    if (nivel === 4 && piezas.data) return tablaPiezasCanales(piezas.data, filasPiezas);
    return null;
  };
  const hayTabla = !!tablaActual();
  const exportar = (tipo: 'pdf' | 'xlsx') => {
    const t = tablaActual();
    if (!t) return;
    const op = user?.fullName ?? '';
    void mostrar(() => (tipo === 'pdf' ? generarTablaPdf(t, op) : Promise.resolve(generarTablaExcel(t, op))), t.titulo);
  };
  const copiar = async (que: 'wa' | 'link') => {
    const texto = que === 'link' ? window.location.href : nivel === 1 && grupos.data ? textoWhatsAppGruposCanales(grupos.data) : productos.data ? textoWhatsAppProductosCanales(productos.data) : null;
    if (!texto) return;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(que);
      setTimeout(() => setCopiado(null), 1800);
    } catch {
      /* portapapeles no disponible */
    }
  };

  const [hecho, setHecho] = useState<string | null>(null);
  const grupo = (productos.data ?? ordenes.data ?? piezas.data)?.grupo;
  const producto = (ordenes.data ?? piezas.data)?.producto;
  const migas: { label: string; to?: string }[] = [
    { label: modo === 'cliente' ? 'Por cliente' : 'Por bodega', to: nivel > 1 ? raiz : undefined },
    ...(id ? [{ label: grupo ? grupo.nombre : '…', to: nivel > 2 ? `${raiz}/${id}` : undefined }] : []),
    ...(codigo ? [{ label: producto ? `${producto.codigo} - ${producto.nombre}` : codigo, to: nivel > 3 ? `${raiz}/${id}/${codigo}` : undefined }] : []),
    ...(orden ? [{ label: orden }] : []),
  ];
  const volver = nivel === 1 ? null : nivel === 2 ? raiz : nivel === 3 ? `${raiz}/${id}` : `${raiz}/${id}/${codigo}`;
  const resumen: ResumenCanales | undefined = qy.data?.resumen;
  const incidencias: IncidenciasCanales | undefined = (grupos.data ?? productos.data)?.incidencias;
  const rotacion: RotacionCanales | undefined = (productos.data ?? ordenes.data)?.rotacion;

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Beef className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">Inventario · General canales · {modo === 'cliente' ? 'por cliente' : 'por bodega'}</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Existencias de canales{generadoAt ? <span className="ml-2 text-base font-normal text-muted-foreground">al {fmtHora(generadoAt)}</span> : null}
            </h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Acciones" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void qy.refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-6', qy.isFetching && 'animate-spin')} />
          </button>
          {modo === 'cliente' ? (
            <Link to={`${RUTA_GENERAL_CANALES}/bodega`} title="Ver existencias por bodega" aria-label="Ver existencias por bodega" className={cn(botonIcono, 'font-serif text-2xl font-bold leading-none')}>
              B
            </Link>
          ) : (
            <Link to={`${RUTA_GENERAL_CANALES}/cliente`} title="Ver existencias por cliente" aria-label="Ver existencias por cliente" className={botonIcono}>
              <Users className="size-6" />
            </Link>
          )}
          <button type="button" title={vista === 'kardex' ? 'Kardex (PDF)' : vista === 'fecha' ? 'Existencia a la fecha (PDF)' : 'Inventario que se ve en pantalla (PDF)'} onClick={() => exportar('pdf')} disabled={!hayTabla || generando} className={cn(botonIcono, !hayTabla && 'text-muted-foreground/60')}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title={vista === 'kardex' ? 'Kardex (Excel)' : vista === 'fecha' ? 'Existencia a la fecha (Excel)' : 'Inventario que se ve en pantalla (Excel)'} onClick={() => exportar('xlsx')} disabled={!hayTabla || generando} className={cn(botonIcono, !hayTabla && 'text-muted-foreground/60')}>
            <IconoArchivo letra="X" />
          </button>
          {nivel === 2 && (
            <>
              <button type="button" title="Reporte de inventario de canales (formato FrigoAPP, PDF)" onClick={() => productos.data && void mostrar(() => generarInventarioCanalesPdf(productos.data!, user?.fullName ?? ''), `Reporte de inventario de canales · ${productos.data!.grupo.nombre}`)} disabled={!productos.data || generando} className={cn(botonIcono, 'text-xs font-bold', !productos.data && 'text-muted-foreground/60')}>
                RIC
              </button>
              <button type="button" title="Reporte de inventario de canales (formato FrigoAPP, Excel)" onClick={() => productos.data && void mostrar(async () => generarInventarioCanalesExcel(productos.data!, user?.fullName ?? ''), 'Reporte de inventario de canales · Excel')} disabled={!productos.data || generando} className={cn(botonIcono, 'text-xs font-bold', !productos.data && 'text-muted-foreground/60')}>
                RIX
              </button>
            </>
          )}
          {nivel <= 2 && (
            <button type="button" title="Copiar resumen para WhatsApp" onClick={() => void copiar('wa')} disabled={!qy.data} className={botonIcono}>
              <MessageCircle className={cn('size-6', copiado === 'wa' ? 'text-emerald-600' : 'text-emerald-700')} />
            </button>
          )}
          <button type="button" title="Copiar enlace con estos filtros" onClick={() => void copiar('link')} className={botonIcono}>
            <Link2 className={cn('size-6', copiado === 'link' && 'text-emerald-600')} />
          </button>
        </div>
        {volver && (
          <Link to={volver} title="Cerrar y volver al nivel anterior" aria-label="Cerrar y volver al nivel anterior" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
            <CircleX className="size-6" />
          </Link>
        )}
      </header>

      <nav aria-label="Nivel de la existencia" className="flex flex-wrap items-center gap-1 text-sm">
        {migas.map((m, k) => (
          <span key={k} className="inline-flex items-center gap-1">
            {k > 0 && <ChevronRight className="size-4 text-muted-foreground" />}
            {m.to ? (
              <Link to={m.to} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {m.label}
              </Link>
            ) : (
              <span className="font-semibold">{m.label}</span>
            )}
          </span>
        ))}
      </nav>

      {hecho && (
        <Card className="flex items-start gap-3 border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <p className="flex-1">{hecho}</p>
          <button type="button" onClick={() => setHecho(null)} aria-label="Cerrar aviso" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </Card>
      )}

      {resumen && vista === 'tabla' && <Resumen r={resumen} f={f} onFiltro={toggleFiltro} nivel={nivel} />}
      {rotacion && vista === 'tabla' && nivel === 3 && <RotacionCard r={rotacion} f={f} onFiltro={toggleFiltro} />}
      {incidencias && vista === 'tabla' && <Incidencias inc={incidencias} f={f} onFiltro={toggleFiltro} />}

      <div className="flex flex-wrap items-center gap-2">
        {conVistas && (
          <div role="tablist" className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-sm">
            {([['tabla', nivel === 2 ? 'Tipos de pieza' : 'Órdenes', LayoutList], ['kardex', 'Kardex', History], ...(nivel === 2 ? [['fecha', 'A una fecha', CalendarRange] as const] : [])] as const).map(([v, label, Icono]) => (
              <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setParam('vista', v === 'tabla' ? null : v)} className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition', vista === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                <Icono className="size-4" />
                {label}
              </button>
            ))}
          </div>
        )}
        {vista === 'tabla' && (
          <label className="relative ml-auto block w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setParam('q', e.target.value || null)} placeholder={nivel === 1 ? 'Buscar cliente, bodega o cava' : nivel === 2 ? 'Buscar pieza, cava o especie' : nivel === 3 ? 'Buscar orden, cava o especie' : 'Buscar precinto, cava, especie u observación'} className="pl-8" aria-label="Buscar" />
          </label>
        )}
        {f && vista === 'tabla' && (
          <button type="button" onClick={() => setParam('f', null)} className={cn(chip, 'gap-1 bg-primary/10 text-primary hover:bg-primary/20')}>
            Filtro: {nombreFiltro(f)} <X className="size-3" />
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        {vista === 'kardex' ? (
          <Kardex k={kardex} dias={kardexDias} setDias={setKardexDias} conProducto={nivel === 2} />
        ) : vista === 'fecha' ? (
          <AFecha aFecha={aFecha} comparar={comparar} fechaA={fechaA} fechaB={fechaB} setFechaA={setFechaA} setFechaB={setFechaB} />
        ) : qy.isLoading ? (
          <Cargando />
        ) : qy.isError ? (
          <Error_ />
        ) : nivel === 1 ? (
          <Grupos modo={modo} d={grupos.data!} filas={filasGrupos} raiz={raiz} />
        ) : nivel === 2 ? (
          <Productos d={productos.data!} filas={filasProductos} raiz={raiz} />
        ) : nivel === 3 ? (
          <Ordenes d={ordenes.data!} filas={filasOrdenes} raiz={raiz} />
        ) : (
          <Piezas d={piezas.data!} filas={filasPiezas} puedeEditar={puede('editar')} onHecho={setHecho} />
        )}
      </Card>
    </div>
  );
}

/* ───────────── filtros ───────────── */

const buscar = (q: string, ...campos: (string | null | undefined)[]) => {
  const t = q.trim().toLowerCase();
  return !t || campos.some((c) => (c ?? '').toLowerCase().includes(t));
};
function filtrarGrupos(d: NivelGruposCanales, f: string, q: string) {
  return d.grupos.filter((g) => {
    if (!buscar(q, g.nombre, g.nit, g.cliente, ...g.cavas.map((c) => c.cava), ...g.porBodega.map((b) => b.bodega))) return false;
    if (!f) return true;
    if (f === 'fresca' || f === 'revisar' || f === 'antigua' || f === 'sinFecha') return g.antiguedad[f].piezas > 0;
    if (f === 'otroExpendio') return g.comprometidas.piezas > 0;
    if (f === 'obs') return g.conObservaciones.piezas > 0;
    if (f === 'huerfanas') return g.huerfanas > 0;
    if (f.startsWith('origen:')) return g.origen[f.slice(7) as 'canal' | 'recibida'].piezas > 0;
    if (f.startsWith('cava:')) return g.cavas.some((c) => c.cava === f.slice(5));
    if (f.startsWith('bodega:')) return g.porBodega.some((b) => b.bodegaId === f.slice(7));
    return true;
  });
}
function filtrarProductos(d: NivelProductosCanales, f: string, q: string) {
  return d.productos.filter((p) => {
    if (!buscar(q, p.codigo, p.producto, ...p.cavas.map((c) => c.cava), ...p.especies.map((e) => e.especie), ...p.bodegas)) return false;
    if (!f) return true;
    if (f === 'fresca' || f === 'revisar' || f === 'antigua' || f === 'sinFecha') return p.antiguedad[f].piezas > 0;
    if (f === 'otroExpendio') return p.comprometidas.piezas > 0;
    if (f === 'obs') return p.conObservaciones.piezas > 0;
    if (f === 'huerfanas') return p.huerfanas > 0;
    if (f === 'sinSalida') return p.rotacion.sinSalida7;
    if (f === 'fifo') return p.rotacion.fifoRoto > 0;
    if (f.startsWith('origen:')) return p.origen[f.slice(7) as 'canal' | 'recibida'].piezas > 0;
    if (f.startsWith('cava:')) return p.cavas.some((c) => c.cava === f.slice(5));
    if (f.startsWith('especie:')) return p.especies.some((e) => e.especie === f.slice(8));
    if (f.startsWith('bodega:')) return p.porBodega.some((b) => b.bodegaId === f.slice(7));
    if (f.startsWith('tipo:')) return p.codigo === f.slice(5);
    return true;
  });
}
function filtrarOrdenes(ordenes: FilaOrdenCanales[], f: string, q: string) {
  return ordenes.filter((o) => {
    if (!buscar(q, o.orden, o.ordenCliente, ...o.cavas, ...o.especies.map((e) => e.especie), ...o.bodegas)) return false;
    if (!f) return true;
    if (f === 'fresca' || f === 'revisar' || f === 'antigua' || f === 'sinFecha') return o.tramo === f;
    if (f === 'otroExpendio') return o.comprometidas.piezas > 0;
    if (f === 'obs') return o.conObservaciones.piezas > 0;
    if (f === 'huerfanas') return o.huerfanas > 0;
    if (f === 'otroCliente') return o.otroCliente;
    if (f.startsWith('origen:')) return o.tipo === f.slice(7);
    if (f.startsWith('cava:')) return o.cavas.includes(f.slice(5));
    if (f.startsWith('especie:')) return o.especies.some((e) => e.especie === f.slice(8));
    if (f.startsWith('bodega:')) return o.porBodega.some((b) => b.bodegaId === f.slice(7));
    return true;
  });
}
function filtrarPiezas(d: NivelPiezasCanales, f: string, q: string) {
  return d.piezas.filter((p) => {
    if (!buscar(q, p.codigo, p.cava, p.especie, p.observaciones, p.destino, p.bodega.nombre)) return false;
    if (!f) return true;
    if (f === 'fresca' || f === 'revisar' || f === 'antigua' || f === 'sinFecha') return p.tramo === f;
    if (f === 'otroExpendio') return p.comprometida;
    if (f === 'obs') return !!p.observaciones;
    if (f === 'huerfanas') return !!p.huerfana;
    if (f.startsWith('origen:')) return p.tipo === f.slice(7);
    if (f.startsWith('cava:')) return p.cava === f.slice(5);
    if (f.startsWith('especie:')) return p.especie === f.slice(8);
    if (f.startsWith('bodega:')) return p.bodega.id === f.slice(7);
    return true;
  });
}
function nombreFiltro(f: string) {
  const fijos: Record<string, string> = { fresca: 'frescas', revisar: 'para revisar', antigua: 'antiguas', sinFecha: 'sin fecha de sacrificio', otroExpendio: 'marcadas para otro expendio', obs: 'con observaciones de calidad', huerfanas: 'medias canal huérfanas', sinSalida: 'sin salida en 7 días', fifo: 'FIFO roto', otroCliente: 'órdenes de otro cliente' };
  if (fijos[f]) return fijos[f];
  if (f.startsWith('origen:')) return ORIGEN[f.slice(7) as 'canal' | 'recibida'];
  if (f.startsWith('cava:')) return f.slice(5);
  if (f.startsWith('especie:')) return f.slice(8);
  if (f.startsWith('tipo:')) return `pieza ${f.slice(5)}`;
  if (f.startsWith('bodega:')) return 'bodega';
  return f;
}

/* ───────────── resumen, rotación e incidencias ───────────── */

function Tarjeta({ label, valor, sub, activo, onClick, tono }: { label: string; valor: string; sub?: string; activo?: boolean; onClick?: () => void; tono?: 'rojo' | 'ambar' | 'gris' | 'azul' | 'verde' }) {
  const colores = tono === 'rojo' ? 'border-red-200 bg-red-50/70 text-red-900' : tono === 'ambar' ? 'border-amber-200 bg-amber-50/70 text-amber-900' : tono === 'azul' ? 'border-sky-200 bg-sky-50/70 text-sky-900' : tono === 'verde' ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900' : 'border-border bg-card';
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp type={onClick ? 'button' : undefined} onClick={onClick} aria-pressed={onClick ? !!activo : undefined} className={cn('flex min-w-0 flex-col rounded-lg border px-3 py-2 text-left', colores, onClick && 'transition hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', activo && 'ring-2 ring-primary')}>
      <span className="truncate text-[11px] font-medium uppercase tracking-wide opacity-70">{label}</span>
      <span className="truncate text-base font-semibold tabular-nums">{valor}</span>
      {sub && <span className="truncate text-[11px] opacity-70">{sub}</span>}
    </Comp>
  );
}

function Resumen({ r, f, onFiltro, nivel }: { r: ResumenCanales; f: string; onFiltro: (f: FiltroCanales) => void; nivel: number }) {
  const a = r.antiguedad;
  return (
    <section aria-label="Resumen de la existencia" className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        <Tarjeta label="Existencia" valor={`${fmtEntero(r.piezas)} pzas`} sub={`${r.canalesEq} canales eq.${nivel <= 2 ? ` · ${r.bodegas} bodega(s)` : ''}`} />
        <Tarjeta label="Kg caliente → frío est." valor={kgT(r.kg)} sub={`≈ ${kgT(r.kgFrio)} en frío (merma esperada)`} />
        <Tarjeta label={`Fresca ≤ ${r.diasFresca} d`} valor={`${fmtEntero(a.fresca.piezas)} pzas`} sub={kgT(a.fresca.kg)} tono={a.fresca.piezas ? 'verde' : 'gris'} activo={f === 'fresca'} onClick={() => onFiltro('fresca')} />
        <Tarjeta label={`Revisar ${r.diasFresca + 1}–${r.diasAntigua} d`} valor={`${fmtEntero(a.revisar.piezas)} pzas`} sub={kgT(a.revisar.kg)} tono={a.revisar.piezas ? 'ambar' : 'gris'} activo={f === 'revisar'} onClick={() => onFiltro('revisar')} />
        <Tarjeta label={`Antigua > ${r.diasAntigua} d`} valor={`${fmtEntero(a.antigua.piezas)} pzas`} sub={`${kgT(a.antigua.kg)}${r.edadMax != null ? ` · máx. ${r.edadMax} d · prom. ${r.edadProm} d` : ''}`} tono={a.antigua.piezas ? 'rojo' : 'gris'} activo={f === 'antigua'} onClick={() => onFiltro('antigua')} />
        <Tarjeta label="Otro expendio" valor={`${fmtEntero(r.comprometidas.piezas)} pzas`} sub={r.comprometidas.piezas ? `${kgT(r.comprometidas.kg)} · destinos: ${r.destinos.map((d) => `${d.destino} ${d.piezas}`).join(' · ')}` : 'destino = dueño'} tono={r.comprometidas.piezas ? 'azul' : 'gris'} activo={f === 'otroExpendio'} onClick={() => onFiltro('otroExpendio')} />
        <Tarjeta label="Con observaciones" valor={`${fmtEntero(r.conObservaciones.piezas)} pzas`} sub={r.conObservaciones.piezas ? kgT(r.conObservaciones.kg) : 'sin marcas de calidad'} tono={r.conObservaciones.piezas ? 'ambar' : 'gris'} activo={f === 'obs'} onClick={() => onFiltro('obs')} />
        {r.origen.recibida.piezas > 0 ? (
          <Tarjeta label="Recibidas" valor={`${fmtEntero(r.origen.recibida.piezas)} pzas`} sub={`${kgT(r.origen.recibida.kg)} · beneficio ${fmtEntero(r.origen.canal.piezas)}`} tono="azul" activo={f === 'origen:recibida'} onClick={() => onFiltro('origen:recibida')} />
        ) : (
          <Tarjeta label="Sacrificio más antiguo" valor={soloFecha(r.sacrificioMasAntiguo)} sub={r.edadProm != null ? `edad prom. ${r.edadProm} d` : undefined} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {r.cavas.map((c) => (
          <button key={c.cava} type="button" onClick={() => onFiltro(`cava:${c.cava}`)} title={kgT(c.kg)} className={cn(chip, 'bg-sky-50 text-sky-900', f === `cava:${c.cava}` && 'ring-2 ring-primary')}>
            <Snowflake className="mr-1 size-3" />
            {c.cava} · {fmtEntero(c.piezas)}
          </button>
        ))}
        {r.especies.length > 0 && <span className="ml-1 text-muted-foreground">Especies:</span>}
        {r.especies.map((e) => (
          <button key={e.especie} type="button" onClick={() => onFiltro(`especie:${e.especie}`)} title={kgT(e.kg)} className={cn(chip, 'bg-muted text-foreground/80', f === `especie:${e.especie}` && 'ring-2 ring-primary')}>
            {fmtEntero(e.piezas)} {e.especie}
          </button>
        ))}
      </div>
    </section>
  );
}

function RotacionCard({ r, f, onFiltro }: { r: RotacionCanales; f: string; onFiltro: (f: FiltroCanales) => void }) {
  return (
    <section aria-label="Rotación" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      <Tarjeta label="Entraron 7 d" valor={`${fmtEntero(r.entrada7.piezas)} pzas`} sub={kgT(r.entrada7.kg)} />
      <Tarjeta label="A proceso 7 d" valor={`${fmtEntero(r.proceso7.piezas)} pzas`} sub={`${kgT(r.proceso7.kg)} · desposte (OD)`} />
      <Tarjeta label="Despacho 7 d" valor={`${fmtEntero(r.despacho7.piezas)} pzas`} sub={`${kgT(r.despacho7.kg)} · canal fría (DC)`} />
      <Tarjeta label="Cobertura" valor={r.cobertura != null ? `${r.cobertura} d` : 'sin salida'} sub={r.cobertura == null ? 'no salió nada en 7 días' : 'al ritmo de los últimos 7 días'} tono={r.cobertura == null ? 'ambar' : undefined} />
      <Tarjeta label="Última entrada / salida" valor={soloFecha(r.ultimaEntrada)} sub={`salida ${soloFecha(r.ultimaSalida)}`} />
      <Tarjeta label="FIFO roto (7 d)" valor={String(r.fifoRoto)} sub={r.fifoRoto ? 'salieron piezas más nuevas dejando más viejas' : 'salidas en orden'} tono={r.fifoRoto ? 'ambar' : undefined} activo={f === 'fifo'} onClick={r.fifoRoto ? () => onFiltro('fifo') : undefined} />
    </section>
  );
}

function Incidencias({ inc, f, onFiltro }: { inc: IncidenciasCanales; f: string; onFiltro: (f: FiltroCanales) => void }) {
  const [abierto, setAbierto] = useState(false);
  const hay = inc.sinCava.length || inc.ambiguas || inc.huerfanas || inc.sinEspecie || inc.sinFecha;
  if (!hay) return null;
  return (
    <Card className="border-amber-300 bg-amber-50/60 px-4 py-2 text-sm text-amber-950">
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle className="size-4 text-amber-700" />
        <span className="font-semibold">Incidencias:</span>
        {inc.sinCava.length > 0 && (
          <button type="button" onClick={() => setAbierto((v) => !v)} className={cn(chip, 'bg-red-100 text-red-800 hover:bg-red-200')}>
            {inc.sinCava.length} pieza(s) pesadas sin cava · {kgT(inc.sinCava.reduce((s, p) => s + p.kg, 0))} {abierto ? '▴' : '▾'}
          </button>
        )}
        {inc.huerfanas > 0 && (
          <button type="button" onClick={() => onFiltro('huerfanas')} className={cn(chip, 'bg-violet-100 text-violet-900 hover:bg-violet-200', f === 'huerfanas' && 'ring-2 ring-primary')}>
            {inc.huerfanas} media(s) canal huérfanas
          </button>
        )}
        {inc.ambiguas > 0 && <span className={cn(chip, 'bg-amber-100 text-amber-900')}>{inc.ambiguas} canal(es) con bodega ambigua (nombre repetido entre clientes)</span>}
        {inc.sinEspecie > 0 && <span className={cn(chip, 'bg-muted text-foreground/80')}>{inc.sinEspecie} sin especie</span>}
        {inc.sinFecha > 0 && (
          <button type="button" onClick={() => onFiltro('sinFecha')} className={cn(chip, 'bg-muted text-foreground/80', f === 'sinFecha' && 'ring-2 ring-primary')}>
            {inc.sinFecha} sin fecha de sacrificio
          </button>
        )}
      </div>
      {abierto && inc.sinCava.length > 0 && (
        <div className="scrollbar-app mt-2 overflow-x-auto rounded-md border border-amber-200 bg-card">
          <table className="w-full text-xs">
            <thead className={th}>
              <tr>
                <th>Precinto</th>
                <th>Orden</th>
                <th>Turno</th>
                <th>Cliente</th>
                <th>Pieza</th>
                <th>Especie</th>
                <th className="text-right">Kg</th>
                <th>Destino</th>
                <th>Sacrificio</th>
                <th className="text-right">Días</th>
                <th>Pesada</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {inc.sinCava.map((p) => (
                <tr key={p.id} className={tr}>
                  <td className="font-mono font-semibold">{p.codigo}</td>
                  <td>{p.orden}</td>
                  <td>{p.turno}</td>
                  <td>{p.cliente}</td>
                  <td>{p.producto.nombre}</td>
                  <td>{p.especie ?? '—'}</td>
                  <td className="text-right">{kg1.format(p.kg)}</td>
                  <td>{p.destino ?? '—'}</td>
                  <td>{p.fechaSacrificio ? fmtFecha(p.fechaSacrificio) : '—'}</td>
                  <td className="text-right font-semibold text-red-700">{p.dias}</td>
                  <td className="text-muted-foreground">{fmtHora(p.pesadaAt)}</td>
                  <td>
                    <Link to={`/recibo-materia-prima/editar-canal-caliente/${p.obId}`} className="text-primary underline-offset-2 hover:underline">
                      Editar canal caliente
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-1.5 text-[11px] text-muted-foreground">Estas piezas se pesaron en Canal caliente pero nunca se ubicaron en cava ni salieron: no cuentan en ningún inventario. Ubicarlas desde la estación (Canal caliente → cava) o corregirlas.</p>
        </div>
      )}
    </Card>
  );
}

const Avisos = ({ avisos }: { avisos: AvisoCanal[] }) => (
  <span className="flex flex-wrap gap-1">
    {avisos.map((a) => (
      <span key={a.texto} className={cn(chip, a.grave ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')}>
        {a.grave && <AlertTriangle className="mr-1 size-3" />}
        {a.texto}
      </span>
    ))}
  </span>
);
const Tramo = ({ tramo, dias }: { tramo: TramoCanal; dias?: number | null }) => <span className={cn(chip, TRAMO_CLASE[tramo])}>{dias != null && tramo === 'antigua' ? `${NOMBRE_TRAMO[tramo]} · ${dias} d` : NOMBRE_TRAMO[tramo]}</span>;
const Fifo = ({ n }: { n: number }) => <span className={cn('inline-flex size-6 items-center justify-center rounded-full text-xs font-bold', n === 1 ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/80')}>{n}</span>;
const CavasChips = ({ cavas }: { cavas: { cava: string; piezas: number }[] }) => (
  <span className="inline-flex gap-1 whitespace-nowrap">
    {cavas.map((c) => (
      <span key={c.cava} className={cn(chip, 'bg-sky-50 text-sky-900')}>
        {c.cava.replace('CAVA ', 'C')} · {c.piezas}
      </span>
    ))}
  </span>
);

/* ───────────── nivel 1: clientes / bodegas ───────────── */

function Grupos({ modo, d, filas, raiz }: { modo: ModoCanales; d: NivelGruposCanales; filas: GrupoCanales[]; raiz: string }) {
  if (!d.grupos.length) return <Vacio texto="No hay canales en existencia en ninguna bodega." />;
  if (!filas.length) return <Vacio texto="Ningún grupo cumple el filtro." />;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>{modo === 'cliente' ? 'Cliente' : 'Bodega'}</th>
            {modo === 'bodega' && <th>Cliente dueño</th>}
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th className="text-right">Frío est. (kg)</th>
            <th className="text-right">Canales eq.</th>
            <th>Antigüedad</th>
            <th>Cavas</th>
            <th>Avisos</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((g, k) => (
            <tr key={g.id} className={cn(tr, g.antiguedad.antigua.piezas > 0 && 'bg-red-50/40')}>
              <td className="text-muted-foreground">{pad(k + 1, filas.length)}</td>
              <td>
                <Link to={`${raiz}/${g.id}`} className={cn(filtro, 'mr-2')} title={`Canales de ${g.nombre}`} aria-label={`Ver canales de ${g.nombre}`}>
                  <Filter className="size-4" />
                </Link>
                {modo === 'cliente' ? `${g.nit ? `${g.nit} - ` : ''}${g.nombre}` : `${g.code} - ${g.nombre}`}
              </td>
              {modo === 'bodega' && <td className="text-muted-foreground">{g.cliente}</td>}
              <td className="text-right font-semibold">{fmtEntero(g.unidades)}</td>
              <td className="text-right font-semibold">{kg1.format(g.kg)}</td>
              <td className="text-right text-muted-foreground">{kg1.format(g.kgFrio)}</td>
              <td className="text-right">{g.canalesEq}</td>
              <td>
                <span className="flex flex-wrap gap-1">
                  {g.antiguedad.fresca.piezas > 0 && <span className={cn(chip, TRAMO_CLASE.fresca)}>{g.antiguedad.fresca.piezas} frescas</span>}
                  {g.antiguedad.revisar.piezas > 0 && <span className={cn(chip, TRAMO_CLASE.revisar)}>{g.antiguedad.revisar.piezas} revisar</span>}
                  {g.antiguedad.antigua.piezas > 0 && <span className={cn(chip, TRAMO_CLASE.antigua)}>{g.antiguedad.antigua.piezas} antiguas · máx. {g.edadMax} d</span>}
                  {g.antiguedad.sinFecha.piezas > 0 && <span className={cn(chip, TRAMO_CLASE.sinFecha)}>{g.antiguedad.sinFecha.piezas} sin fecha</span>}
                </span>
              </td>
              <td>
                <CavasChips cavas={g.cavas} />
              </td>
              <td>
                <Avisos avisos={g.avisos} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={modo === 'bodega' ? 3 : 2} className="text-right">
              Totales · {fmtEntero(filas.length)} {modo === 'cliente' ? 'clientes' : 'bodegas'}
            </td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, g) => s + g.unidades, 0))}</td>
            <td className="text-right tabular-nums text-sm">{kg1.format(filas.reduce((s, g) => s + g.kg, 0))}</td>
            <td className="text-right tabular-nums">{kg1.format(filas.reduce((s, g) => s + g.kgFrio, 0))}</td>
            <td className="text-right tabular-nums">{Math.round(filas.reduce((s, g) => s + g.canalesEq, 0) * 10) / 10}</td>
            <td colSpan={3} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ───────────── nivel 2: tipos de pieza ───────────── */

function Productos({ d, filas, raiz }: { d: NivelProductosCanales; filas: ProductoCanales[]; raiz: string }) {
  if (!d.productos.length) return <Vacio texto={`${d.grupo.nombre} no tiene canales en existencia.`} />;
  if (!filas.length) return <Vacio texto="Ningún tipo de pieza cumple el filtro." />;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Pieza</th>
            {d.modo === 'cliente' && <th>Bodegas</th>}
            <th className="text-right">Órdenes</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th className="text-right">Frío est. (kg)</th>
            <th>Antigüedad</th>
            <th>Cavas</th>
            <th>Especies</th>
            <th>Rotación 7 d</th>
            <th>Avisos</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((p, k) => (
            <tr key={p.codigo} className={cn(tr, p.antiguedad.antigua.piezas > 0 && 'bg-red-50/40')}>
              <td className="text-muted-foreground">{pad(k + 1, filas.length)}</td>
              <td>
                <Link to={`${raiz}/${d.grupo.id}/${encodeURIComponent(p.codigo)}`} className={cn(filtro, 'mr-2')} title={`Órdenes de ${p.producto}`} aria-label={`Ver órdenes de ${p.producto}`}>
                  <Filter className="size-4" />
                </Link>
                <span className="font-semibold">{p.codigo}</span> - {p.producto}
              </td>
              {d.modo === 'cliente' && (
                <td className="max-w-48 truncate text-xs text-muted-foreground" title={p.porBodega.map((b) => `${b.bodega}: ${b.piezas} pzas`).join(' · ')}>
                  {p.bodegas.join(', ')}
                </td>
              )}
              <td className="text-right">{fmtEntero(p.ordenes)}</td>
              <td className="text-right font-semibold">
                {fmtEntero(p.unidades)}
                <Medias n={p.medias} />
              </td>
              <td className="text-right font-semibold">{kg1.format(p.kg)}</td>
              <td className="text-right text-muted-foreground">{kg1.format(p.kgFrio)}</td>
              <td>
                <span className="flex flex-wrap items-center gap-1">
                  {p.antiguedad.fresca.piezas > 0 && <span className={cn(chip, TRAMO_CLASE.fresca)}>{p.antiguedad.fresca.piezas}</span>}
                  {p.antiguedad.revisar.piezas > 0 && <span className={cn(chip, TRAMO_CLASE.revisar)}>{p.antiguedad.revisar.piezas}</span>}
                  {p.antiguedad.antigua.piezas > 0 && <span className={cn(chip, TRAMO_CLASE.antigua)}>{p.antiguedad.antigua.piezas}</span>}
                  <span className="text-xs text-muted-foreground" title="Sacrificio más antiguo">
                    {soloFecha(p.sacrificioMasAntiguo)} · {p.diasMasAntigua ?? '—'} d
                  </span>
                </span>
              </td>
              <td>
                <CavasChips cavas={p.cavas} />
              </td>
              <td className="max-w-56 truncate text-xs" title={p.especies.map((e) => `${e.piezas} ${e.especie}`).join(' · ')}>
                {p.especies.map((e) => `${e.piezas} ${e.especie}`).join(' · ') || '—'}
              </td>
              <td className="text-xs">
                {p.rotacion.proceso7.piezas + p.rotacion.despacho7.piezas > 0 ? (
                  <span title={`Entraron ${p.rotacion.entrada7.piezas} · a proceso ${p.rotacion.proceso7.piezas} · despacho ${p.rotacion.despacho7.piezas} · última salida ${soloFecha(p.rotacion.ultimaSalida)}`}>
                    −{fmtEntero(p.rotacion.proceso7.piezas + p.rotacion.despacho7.piezas)} / +{fmtEntero(p.rotacion.entrada7.piezas)} · cobertura <span className="font-semibold">{p.rotacion.cobertura} d</span>
                  </span>
                ) : (
                  <span className="text-amber-800">sin salida</span>
                )}
              </td>
              <td>
                <Avisos avisos={p.avisos} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={d.modo === 'cliente' ? 3 : 2} className="text-right">
              Totales · {fmtEntero(filas.length)} tipos
            </td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, p) => s + p.ordenes, 0))}</td>
            <td className="text-right tabular-nums">
              {fmtEntero(filas.reduce((s, p) => s + p.unidades, 0))}
              <Medias n={filas.reduce((s, p) => s + (p.medias ?? 0), 0)} />
            </td>
            <td className="text-right tabular-nums text-sm">{kg1.format(filas.reduce((s, p) => s + p.kg, 0))}</td>
            <td className="text-right tabular-nums">{kg1.format(filas.reduce((s, p) => s + p.kgFrio, 0))}</td>
            <td colSpan={5} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ───────────── nivel 3: órdenes ───────────── */

function Ordenes({ d, filas, raiz }: { d: NivelOrdenesCanales; filas: FilaOrdenCanales[]; raiz: string }) {
  const [obAbierta, setObAbierta] = useState<string | null>(null);
  if (!d.ordenes.length) return <Vacio texto={`Ya no hay ${d.producto.nombre.toLowerCase()} en existencia.`} />;
  if (!filas.length) return <Vacio texto="Ninguna orden cumple el filtro." />;
  return (
    <div className="scrollbar-app overflow-x-auto">
      {obAbierta && <OrdenCanalesDialog obId={obAbierta} resaltar={d.producto.codigo} onCerrar={() => setObAbierta(null)} />}
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th title="Orden de salida sugerido: sacrificio más antiguo primero">FIFO</th>
            <th>Orden No.</th>
            <th>Origen</th>
            <th>Sacrificio para</th>
            <th>{d.modo === 'cliente' ? 'Bodegas · cavas' : 'Cavas'}</th>
            <th>Especies</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th className="text-right">Frío est.</th>
            <th>Fec. sacrificio</th>
            <th className="text-right">Días</th>
            <th>Estado</th>
            <th>Marcas</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((o) => (
            <tr key={o.orden} className={cn(tr, o.tramo === 'antigua' && 'bg-red-50/70', o.tramo === 'revisar' && 'bg-amber-50/70')}>
              <td>
                <Fifo n={o.fifo} />
              </td>
              <td className="font-semibold">
                <Link to={`${raiz}/${d.grupo.id}/${encodeURIComponent(d.producto.codigo)}/${o.orden}`} className={cn(filtro, 'mr-2')} title={`Piezas de la ${o.orden}`} aria-label={`Ver piezas de la ${o.orden}`}>
                  <Filter className="size-4" />
                </Link>
                {o.obId ? (
                  <button type="button" onClick={() => setObAbierta(o.obId)} className="font-semibold text-primary underline-offset-2 hover:underline" title={`Ver las canales de la ${o.orden} sin salir del inventario`}>
                    {o.orden}
                  </button>
                ) : (
                  o.orden
                )}
              </td>
              <td className="text-muted-foreground">{ORIGEN[o.tipo]}</td>
              <td className="max-w-56 truncate" title={o.ordenCliente}>
                {o.ordenCliente}
                {o.otroCliente && <span className={cn(chip, 'ml-2 bg-violet-100 text-violet-900')}>otro cliente</span>}
              </td>
              <td className="text-xs">
                <span className="flex flex-wrap items-center gap-1">
                  {d.modo === 'cliente' && <span className="text-muted-foreground">{o.bodegas.join(', ')}</span>}
                  <CavasChips cavas={o.porCava} />
                </span>
              </td>
              <td className="whitespace-nowrap" title={o.especiesTexto || undefined}>
                {o.especies.length ? (
                  <span className="inline-flex flex-wrap gap-1">
                    {o.especies.map((e) => (
                      <span key={e.especie} className={cn(chip, 'bg-muted')}>
                        {fmtEntero(e.unidades)} {e.especie}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
              <td className="text-right font-semibold">
                {fmtEntero(o.unidades)}
                <Medias n={o.medias} />
              </td>
              <td className="text-right font-semibold">{kg1.format(o.kg)}</td>
              <td className="text-right text-muted-foreground">{kg1.format(o.kgFrio)}</td>
              <td>{o.fechaSacrificio ? fmtFecha(o.fechaSacrificio) : '—'}</td>
              <td className={cn('text-right', o.tramo === 'antigua' && 'font-semibold text-red-700')}>{o.dias ?? '—'}</td>
              <td>
                <Tramo tramo={o.tramo} />
              </td>
              <td>
                <span className="flex flex-wrap gap-1">
                  {o.comprometidas.piezas > 0 && <span className={cn(chip, 'bg-sky-100 text-sky-900')}>{o.comprometidas.piezas} otro expendio</span>}
                  {o.conObservaciones.piezas > 0 && <span className={cn(chip, 'bg-amber-100 text-amber-900')}>{o.conObservaciones.piezas} obs.</span>}
                  {o.huerfanas > 0 && <span className={cn(chip, 'bg-violet-100 text-violet-900')}>{o.huerfanas} huérfanas</span>}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={6} className="text-right">
              Totales · {fmtEntero(filas.length)} órdenes
            </td>
            <td className="text-right tabular-nums">
              {fmtEntero(filas.reduce((s, o) => s + o.unidades, 0))}
              <Medias n={filas.reduce((s, o) => s + (o.medias ?? 0), 0)} />
            </td>
            <td className="text-right tabular-nums text-sm">{kg1.format(filas.reduce((s, o) => s + o.kg, 0))}</td>
            <td className="text-right tabular-nums">{kg1.format(filas.reduce((s, o) => s + o.kgFrio, 0))}</td>
            <td colSpan={4} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ───────────── nivel 4: piezas + traslado + cambio de cava ───────────── */

const ESTADO_OB: Record<EstadoPiezaOB, { texto: string; clase: string }> = {
  existencia: { texto: 'En existencia', clase: 'bg-emerald-100 text-emerald-800' },
  sinCava: { texto: 'Pesada sin cava', clase: 'bg-red-100 text-red-800' },
  proceso: { texto: 'A proceso', clase: 'bg-indigo-100 text-indigo-900' },
  despacho: { texto: 'Despachada', clase: 'bg-sky-100 text-sky-900' },
};

/** Las canales de la orden de beneficio, por turno, sin salir del inventario (solo lectura). */
function OrdenCanalesDialog({ obId, resaltar, onCerrar }: { obId: string; resaltar: string; onCerrar: () => void }) {
  const q = useCanOrdenBeneficio(obId);
  const [ver, setVer] = useState<'todas' | 'existencia' | 'salieron'>('todas');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCerrar]);
  const o = q.data;
  const pasa = (estado: EstadoPiezaOB) => ver === 'todas' || (ver === 'existencia' ? estado === 'existencia' : estado === 'proceso' || estado === 'despacho');
  const animales = (o?.animales ?? []).map((a) => ({ ...a, piezas: a.piezas.filter((p) => pasa(p.estado)) })).filter((a) => a.piezas.length);
  const t = o?.totales;
  const Chip = ({ label, c, clase }: { label: string; c: { piezas: number; kg: number }; clase: string }) => (
    <span className={cn(chip, clase)}>
      {label} {fmtEntero(c.piezas)} · {kgT(c.kg)}
    </span>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div role="dialog" aria-modal aria-labelledby="dlg-ob-titulo" className="flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-start gap-3 border-b border-border p-4">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <Beef className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="dlg-ob-titulo" className="text-base font-semibold">
              {o ? `${o.orden} · canales de la orden` : 'Canales de la orden'}
            </h2>
            {o && (
              <p className="mt-0.5 text-sm text-muted-foreground">
                Sacrificio para <b className="text-foreground">{o.cliente}</b> · {o.fechaSacrificio ? fmtFecha(o.fechaSacrificio) : '—'}
                {o.dias != null ? ` · ${o.dias} d` : ''} · <Tramo tramo={o.tramo} dias={o.dias} />
                {!o.cerradaCanal && <span className={cn(chip, 'ml-1 bg-amber-100 text-amber-900')}>canal caliente abierta</span>}
              </p>
            )}
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" title="Cerrar (Esc)" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </div>
        {q.isLoading ? (
          <p className="flex items-center gap-2 px-5 py-10 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> Cargando las canales de la orden…
          </p>
        ) : q.isError || !o || !t ? (
          <p className="px-5 py-6 text-sm text-destructive">{mensajeError(q.error, 'No se pudieron cargar las canales de la orden.')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2.5">
              <span className={cn(chip, 'bg-muted')}>{fmtEntero(t.animales)} animales · {fmtEntero(t.piezas)} pzas · {kgT(t.kg)}</span>
              <Chip label="En existencia" c={t.existencia} clase={ESTADO_OB.existencia.clase} />
              {t.proceso.piezas > 0 && <Chip label="A proceso" c={t.proceso} clase={ESTADO_OB.proceso.clase} />}
              {t.despacho.piezas > 0 && <Chip label="Despachadas" c={t.despacho} clase={ESTADO_OB.despacho.clase} />}
              {t.sinCava.piezas > 0 && <Chip label="Sin cava" c={t.sinCava} clase={ESTADO_OB.sinCava.clase} />}
              <span className="ml-auto inline-flex overflow-hidden rounded-md border border-border text-xs">
                {(['todas', 'existencia', 'salieron'] as const).map((v) => (
                  <button key={v} type="button" onClick={() => setVer(v)} aria-pressed={ver === v} className={cn('px-2.5 py-1 font-medium', ver === v ? 'bg-primary text-primary-foreground' : 'hover:bg-accent')}>
                    {v === 'todas' ? 'Todas' : v === 'existencia' ? 'En existencia' : 'Salieron'}
                  </button>
                ))}
              </span>
            </div>
            <div className="scrollbar-app min-h-0 flex-1 overflow-auto">
              {!animales.length ? (
                <Vacio texto="Ninguna pieza de la orden cumple el filtro." />
              ) : (
                <table className="w-full text-sm">
                  <thead className={cn(th, 'sticky top-0 z-10')}>
                    <tr>
                      <th>Turno</th>
                      <th>Especie</th>
                      <th>Precinto</th>
                      <th>Pieza</th>
                      <th className="text-right">Kg</th>
                      <th>Cava</th>
                      <th>Bodega · dueño</th>
                      <th>Destino</th>
                      <th>Observaciones</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {animales.map((a) =>
                      a.piezas.map((p, k) => (
                        <tr key={p.id} className={cn(tr, k === 0 && 'border-t border-border', p.producto.codigo === resaltar && p.estado === 'existencia' && 'bg-primary/5')}>
                          <td className="font-semibold">{k === 0 ? a.turno : ''}</td>
                          <td>{k === 0 ? (a.especie ?? <span className="text-amber-700">sin especie</span>) : ''}</td>
                          <td className="font-mono">{p.precinto}</td>
                          <td title={`${p.producto.codigo} - ${p.producto.nombre}`}>{p.producto.nombre}</td>
                          <td className="text-right font-semibold">{kg1.format(p.kg)}</td>
                          <td>{p.cava ?? '—'}</td>
                          <td className="max-w-56 truncate" title={`${p.bodega ?? '—'} · ${p.dueno}`}>
                            {p.bodega ?? '—'}
                            {p.bodega !== p.dueno && <span className="text-muted-foreground"> · {p.dueno}</span>}
                          </td>
                          <td>{p.destino ?? '—'}</td>
                          <td className="max-w-48 truncate" title={p.observaciones ?? undefined}>
                            {p.observaciones ?? '—'}
                          </td>
                          <td>
                            <span className={cn(chip, ESTADO_OB[p.estado].clase)} title={p.salida ? `${fmtHora(p.salida.at)}${p.salida.frioKg != null ? ` · frío ${kgT(p.salida.frioKg)}` : ''}` : undefined}>
                              {ESTADO_OB[p.estado].texto}
                              {p.salida ? ` · ${p.salida.orden}` : ''}
                            </span>
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
          <Link to={`/recibo-materia-prima/editar-canal-caliente/${obId}`} className="mr-auto text-xs text-muted-foreground underline-offset-2 hover:text-primary hover:underline">
            Abrir en Editar canal caliente
          </Link>
          <Button type="button" variant="outline" onClick={onCerrar}>
            Cerrar
          </Button>
        </div>
      </div>
    </div>
  );
}

function Piezas({ d, filas, puedeEditar, onHecho }: { d: NivelPiezasCanales; filas: PiezaCanal[]; puedeEditar: boolean; onHecho: (texto: string) => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dialogo, setDialogo] = useState<'traslado' | 'cava' | null>(null);
  const elegidas = filas.filter((p) => sel.has(p.id));
  const todas = filas.length > 0 && elegidas.length === filas.length;
  const algunas = elegidas.length > 0;
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  if (!d.piezas.length) return <Vacio texto={`La ${d.orden} ya no tiene piezas de ${d.producto.nombre.toLowerCase()} aquí.`} />;
  if (!filas.length) return <Vacio texto="Ninguna pieza cumple el filtro." />;
  return (
    <div>
      {puedeEditar && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-3 py-2 text-sm">
          <ArrowRightLeft className="size-4 text-muted-foreground" />
          <span className="text-muted-foreground">Marca piezas para trasladarlas a otra bodega (remisión TBB) o cambiarlas de cava (queda el motivo).</span>
          <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setSel(new Set(filas.map((p) => p.id)))}>
            Todas ({filas.length})
          </button>
          {sel.size > 0 && (
            <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setSel(new Set())}>
              Ninguna
            </button>
          )}
          <span className="ml-auto flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={!elegidas.length} onClick={() => setDialogo('cava')}>
              <Snowflake className="size-4" />
              Cambiar de cava {elegidas.length ? `(${fmtEntero(sumaPiezas(elegidas))})` : ''}
            </Button>
            <Button type="button" size="sm" disabled={!elegidas.length} onClick={() => setDialogo('traslado')}>
              Trasladar {elegidas.length ? `(${fmtEntero(sumaPiezas(elegidas))} · ${kgT(elegidas.reduce((s, p) => s + p.kg, 0))})` : ''}
            </Button>
          </span>
        </div>
      )}
      <TrasladoDialog abierto={dialogo === 'traslado'} d={d} elegidas={elegidas} onCerrar={() => setDialogo(null)} onHecho={(hs) => {
        onHecho(hs.map((h) => `Remisión TBB${h.tbb}: ${fmtEntero(h.piezas)} pieza(s) · ${kgT(h.kg)} de ${h.origen} a ${h.destino}${h.cambiaDueno ? ' (cambian de dueño)' : ''}.`).join(' '));
        setSel(new Set());
      }} />
      <CambioCavaDialog abierto={dialogo === 'cava'} d={d} elegidas={elegidas} onCerrar={() => setDialogo(null)} onHecho={(h) => {
        onHecho(`${fmtEntero(h.piezas)} pieza(s) · ${kgT(h.kg)} pasaron de ${h.desde.join(', ')} a ${h.cava}${h.yaEstaban ? ` (${h.yaEstaban} ya estaban allí)` : ''}.`);
        setSel(new Set());
      }} />
      <div className="scrollbar-app overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={th}>
            <tr>
              {puedeEditar && (
                <th>
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todas las piezas"
                    title={todas ? 'Quitar todas' : `Seleccionar todas (${filas.length})`}
                    checked={todas}
                    ref={(el) => {
                      if (el) el.indeterminate = algunas && !todas;
                    }}
                    onChange={() => setSel(todas ? new Set() : new Set(filas.map((p) => p.id)))}
                    className="size-4 accent-primary"
                  />
                </th>
              )}
              <th title="Orden de salida sugerido">FIFO</th>
              <th>Precinto · barcode</th>
              <th>Turno</th>
              <th>Especie</th>
              <th>Bodega · cava</th>
              <th className="text-right">Cant. (kg)</th>
              <th className="text-right">Frío est.</th>
              <th>Fec. sacrificio</th>
              <th className="text-right">Días</th>
              <th className="text-right">Horas</th>
              <th>Estado</th>
              <th>Destino</th>
              <th>Observaciones</th>
              <th>Huérfana · recorrido</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filas.map((p) => (
              <tr key={p.id} className={cn(tr, sel.has(p.id) && 'bg-primary/5', p.tramo === 'antigua' && 'bg-red-50/50')}>
                {puedeEditar && (
                  <td>
                    <input type="checkbox" aria-label={`Seleccionar pieza ${p.codigo}`} checked={sel.has(p.id)} onChange={() => toggle(p.id)} className="size-4 accent-primary" />
                  </td>
                )}
                <td>
                  <Fifo n={p.fifo} />
                </td>
                <td className="font-mono font-semibold">
                  {p.tipo === 'canal' ? (
                    <Link to={`/recibo-materia-prima/consultar-animal?codigo=${encodeURIComponent(p.codigo)}`} className="text-primary underline-offset-2 hover:underline" title="Ver la trazabilidad del animal">
                      {p.codigo}
                    </Link>
                  ) : (
                    p.codigo
                  )}
                </td>
                <td>{p.turno ?? '—'}</td>
                <td>{p.especie ?? '—'}</td>
                <td className="text-muted-foreground">
                  {p.bodega.code} - {p.bodega.nombre}
                  {p.cava && <span className={cn(chip, 'ml-1 bg-sky-50 text-sky-900')}>{p.cava}</span>}
                </td>
                <td className="text-right font-semibold">{kg1.format(p.kg)}</td>
                <td className="text-right text-muted-foreground">{kg1.format(p.kgFrio)}</td>
                <td>{p.fechaSacrificio ? fmtFecha(p.fechaSacrificio) : '—'}</td>
                <td className={cn('text-right', p.tramo === 'antigua' && 'font-semibold text-red-700')}>{p.dias ?? '—'}</td>
                <td className="text-right text-muted-foreground" title={p.entradaAt ? `Entró ${fmtHora(p.entradaAt)}` : undefined}>
                  {p.horas ?? '—'}
                </td>
                <td>
                  <Tramo tramo={p.tramo} />
                </td>
                <td>
                  {p.destino ? <span className={cn(chip, p.comprometida ? 'bg-sky-100 text-sky-900' : 'bg-muted text-foreground/80')} title={p.comprometida ? 'Marcada para un expendio distinto del dueño actual' : undefined}>{p.destino}</span> : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="max-w-48 truncate text-xs" title={p.observaciones ?? undefined}>
                  {p.observaciones ? <span className={cn(chip, 'bg-amber-100 text-amber-900')}>{p.observaciones}</span> : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="max-w-80 text-xs">
                  <span className="flex flex-wrap gap-1">
                    {p.huerfana && (
                      <span className={cn(chip, 'bg-violet-100 text-violet-900')} title={p.huerfana}>
                        Huérfana · {p.huerfana}
                      </span>
                    )}
                    {p.recorrido.map((r) => (
                      <span key={r.tbb} className={cn(chip, 'bg-violet-50 text-violet-900')} title={fmtHora(r.fecha)}>
                        TBB{r.tbb} · {r.origen} → {r.destino}
                      </span>
                    ))}
                    {!p.huerfana && !p.recorrido.length && <span className="text-muted-foreground">—</span>}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className={tfoot}>
            <tr>
              <td colSpan={puedeEditar ? 6 : 5} className="text-right">
                Totales · {fmtEntero(sumaPiezas(filas))} piezas
                <Medias n={filas.filter((p) => p.unidad === 0.5).length} />
              </td>
              <td className="text-right tabular-nums text-sm">{kg1.format(filas.reduce((s, p) => s + p.kg, 0))}</td>
              <td className="text-right tabular-nums">{kg1.format(filas.reduce((s, p) => s + p.kgFrio, 0))}</td>
              <td colSpan={7} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function Dialogo({ titulo, descripcion, icono, onCerrar, ocupado, children, onSubmit, accion, puede }: { titulo: string; descripcion: string; icono: React.ReactNode; onCerrar: () => void; ocupado: boolean; children: React.ReactNode; onSubmit: (e: React.FormEvent) => void; accion: string; puede: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !ocupado && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ocupado, onCerrar]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !ocupado && onCerrar()}>
      <form onSubmit={onSubmit} role="dialog" aria-modal aria-labelledby="dlg-canales-titulo" className="scrollbar-app max-h-full w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">{icono}</span>
          <div className="min-w-0 flex-1">
            <h2 id="dlg-canales-titulo" className="text-base font-semibold">
              {titulo}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{descripcion}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={ocupado}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={ocupado}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puede || ocupado}>
            {ocupado && <LoaderCircle className="animate-spin" />}
            {accion}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Traslado de las piezas marcadas a otra bodega: una remisión TBB por bodega de origen. */
function TrasladoDialog({ abierto, d, elegidas, onCerrar, onHecho }: { abierto: boolean; d: NivelPiezasCanales; elegidas: PiezaCanal[]; onCerrar: () => void; onHecho: (h: TrasladoCanalesHecho[]) => void }) {
  const destinos = useBodegasDestino(abierto);
  const trasladar = useTrasladarCanales();
  const [destinoId, setDestinoId] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (abierto) {
      setDestinoId('');
      setObservaciones('');
      setError(null);
    }
  }, [abierto]);
  if (!abierto) return null;
  const origenes = new Map<string, { bodega: string; piezas: PiezaCanal[] }>();
  for (const p of elegidas) (origenes.get(p.bodega.id) ?? origenes.set(p.bodega.id, { bodega: `${p.bodega.code} - ${p.bodega.nombre}`, piezas: [] }).get(p.bodega.id)!).piezas.push(p);
  const destino = destinos.data?.find((b) => b.id === destinoId) ?? null;
  const puedeGuardar = elegidas.length > 0 && !!destino && !origenes.has(destino.id) && !enviando;
  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!puedeGuardar || !destino) return;
    setError(null);
    setEnviando(true);
    const hechos: TrasladoCanalesHecho[] = [];
    try {
      for (const [origenBodegaId, o] of origenes) hechos.push(await trasladar.mutateAsync({ origenBodegaId, destinoBodegaId: destino.id, piezas: o.piezas.map((p) => ({ id: p.id, tipo: p.tipo })), observaciones: observaciones.trim() || undefined }));
      onHecho(hechos);
      onCerrar();
    } catch (err) {
      if (hechos.length) onHecho(hechos);
      setError(mensajeError(err, 'No se pudo hacer el traslado.') + (hechos.length ? ` Ya quedaron hechas: ${hechos.map((h) => `TBB${h.tbb}`).join(', ')}.` : ''));
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Dialogo titulo="Traslado de canales entre bodegas" descripcion="Las piezas pasan a la bodega destino y queda una remisión TBB por bodega de origen. Si la bodega es de otro cliente, las canales pasan a ser de ese cliente." icono={<ArrowRightLeft className="size-5" />} onCerrar={onCerrar} ocupado={enviando} onSubmit={guardar} accion="Trasladar" puede={puedeGuardar}>
      <Campo etiqueta="Orden No." htmlFor="tc-orden">
        <Input id="tc-orden" readOnly tabIndex={-1} value={d.orden} className={cn(bloqueado, 'font-semibold text-primary')} />
      </Campo>
      <Campo etiqueta="Sacrificio para" htmlFor="tc-cliente">
        <Input id="tc-cliente" readOnly tabIndex={-1} value={d.ordenCliente ?? '—'} className={bloqueado} />
      </Campo>
      <Campo etiqueta="Pieza" htmlFor="tc-producto" className="sm:col-span-2">
        <Input id="tc-producto" readOnly tabIndex={-1} value={`${d.producto.codigo} - ${d.producto.nombre}`} className={cn(bloqueado, 'text-primary')} />
      </Campo>
      <Campo etiqueta="Origen" htmlFor="tc-origen">
        <Input id="tc-origen" readOnly tabIndex={-1} value={[...origenes.values()].map((o) => `${o.bodega} (${o.piezas.length})`).join(' · ')} className={bloqueado} />
      </Campo>
      <Campo etiqueta="Destino (cliente - bodega)" htmlFor="tc-destino">
        <Combobox id="tc-destino" value={destinoId} onChange={setDestinoId} options={(destinos.data ?? []).filter((b) => !origenes.has(b.id)).map((b) => ({ value: b.id, label: `${b.cliente} - ${b.code} ${b.nombre}` }))} placeholder={destinos.isLoading ? 'Cargando bodegas…' : 'Escribe el cliente o la bodega'} emptyText="Ninguna bodega coincide" />
      </Campo>
      <Campo etiqueta="Observaciones (opcional)" htmlFor="tc-obs" className="sm:col-span-2">
        <Input id="tc-obs" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} autoComplete="off" />
      </Campo>
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Se trasladan {fmtEntero(sumaPiezas(elegidas))} pieza(s) · {kgT(elegidas.reduce((s, p) => s + p.kg, 0))}
        {origenes.size > 1 ? ` en ${origenes.size} remisiones` : ''}
        {destino ? ` a ${destino.cliente} - ${destino.code} ${destino.nombre}${destino.clienteId !== d.grupo.cliente.id ? ' · cambian de dueño' : ''}.` : '.'}
      </p>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
          {error}
        </p>
      )}
    </Dialogo>
  );
}

/** Cambio de cava de las piezas marcadas, con motivo (queda en el historial de traslados de cava). */
function CambioCavaDialog({ abierto, d, elegidas, onCerrar, onHecho }: { abierto: boolean; d: NivelPiezasCanales; elegidas: PiezaCanal[]; onCerrar: () => void; onHecho: (h: CambioCavaHecho) => void }) {
  const cambiar = useCambiarCava();
  const [cava, setCava] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (abierto) {
      setCava('');
      setMotivo('');
      setError(null);
    }
  }, [abierto]);
  if (!abierto) return null;
  const desde = [...new Set(elegidas.map((p) => p.cava ?? '—'))];
  const recibidas = elegidas.filter((p) => p.tipo === 'recibida').length;
  const numerada = /^CAVA \d+$/.test(cava);
  const puedeGuardar = elegidas.length > 0 && !!cava && motivo.trim().length >= 3 && !(recibidas && !numerada) && !cambiar.isPending;
  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      onHecho(await cambiar.mutateAsync({ piezas: elegidas.map((p) => ({ id: p.id, tipo: p.tipo })), cava, motivo: motivo.trim() }));
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo cambiar la cava.'));
    }
  };
  return (
    <Dialogo titulo="Cambio de cava" descripcion="Las piezas quedan en la cava elegida (misma bodega y dueño) y el cambio queda registrado con el motivo, quién y cuándo." icono={<Snowflake className="size-5" />} onCerrar={onCerrar} ocupado={cambiar.isPending} onSubmit={guardar} accion="Cambiar de cava" puede={puedeGuardar}>
      <Campo etiqueta="Orden No." htmlFor="cc-orden">
        <Input id="cc-orden" readOnly tabIndex={-1} value={d.orden} className={cn(bloqueado, 'font-semibold text-primary')} />
      </Campo>
      <Campo etiqueta="Piezas" htmlFor="cc-piezas">
        <Input id="cc-piezas" readOnly tabIndex={-1} value={`${fmtEntero(sumaPiezas(elegidas))} · ${kgT(elegidas.reduce((s, p) => s + p.kg, 0))} · desde ${desde.join(', ')}`} className={bloqueado} />
      </Campo>
      <Campo etiqueta="Cava destino" htmlFor="cc-cava">
        <Select id="cc-cava" value={cava} onChange={(e) => setCava(e.target.value)}>
          <option value="">Selecciona la cava</option>
          {d.cavas.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </Campo>
      <Campo etiqueta="Motivo" htmlFor="cc-motivo">
        <Input id="cc-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: reacomodo por despacho de mañana" autoComplete="off" maxLength={300} />
      </Campo>
      {recibidas > 0 && !numerada && cava && (
        <p className="text-xs text-amber-800 sm:col-span-2">
          Hay {recibidas} canal(es) recibidas marcadas: solo pueden ir a una cava numerada.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
          {error}
        </p>
      )}
    </Dialogo>
  );
}

/* ───────────── kardex ───────────── */

const enlaceRef = (m: KardexCanales['movimientos'][number]) => {
  if (!m.referencia || !m.refId) return null;
  if (m.referencia.startsWith('OB')) return `/recibo-materia-prima/editar-canal-caliente/${m.refId}`;
  if (m.referencia.startsWith('OD')) return `/despacho/informe-canales/frio/${m.refId}`;
  if (m.referencia.startsWith('DC')) return `/despacho/listar/${m.refId}`;
  return null;
};
const COLOR_MOV: Record<KardexCanales['movimientos'][number]['clase'], string> = { entrada: 'bg-emerald-100 text-emerald-900', recibo: 'bg-emerald-50 text-emerald-900', proceso: 'bg-indigo-100 text-indigo-900', despacho: 'bg-sky-100 text-sky-900', tbb: 'bg-violet-100 text-violet-900', cava: 'bg-muted text-foreground/80' };

function Kardex({ k, dias, setDias, conProducto }: { k: ReturnType<typeof useCanKardex>; dias: number; setDias: (n: number) => void; conProducto: boolean }) {
  const d = k.data;
  const maxDia = d ? Math.max(1, ...d.porDia.map((x) => Math.max(x.entradas, x.proceso + x.despacho))) : 1;
  const maxSaldo = d ? Math.max(1, ...d.porDia.map((x) => x.saldoPiezas)) : 1;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">Últimos</span>
          <Select value={String(dias)} onChange={(e) => setDias(Number(e.target.value))} className="h-8 w-28">
            {[7, 14, 30, 60, 90].map((n) => (
              <option key={n} value={n}>
                {n} días
              </option>
            ))}
          </Select>
        </label>
        {d && (
          <span className="flex flex-wrap gap-1.5 text-xs">
            <span className={cn(chip, COLOR_MOV.entrada)}>Entradas {fmtEntero(d.totales.entradas)} · {kgT(d.totales.entradasKg)}</span>
            <span className={cn(chip, COLOR_MOV.proceso)}>A proceso {fmtEntero(d.totales.proceso)} · {kgT(d.totales.procesoKg)}</span>
            <span className={cn(chip, COLOR_MOV.despacho)}>Despacho {fmtEntero(d.totales.despacho)} · {kgT(d.totales.despachoKg)}</span>
            <span className={cn(chip, COLOR_MOV.tbb)}>Traslados {kgT(d.totales.tbbKg)}</span>
            {d.totales.cava > 0 && <span className={cn(chip, COLOR_MOV.cava)}>Cambios de cava {fmtEntero(d.totales.cava)}</span>}
            <span className={cn(chip, 'bg-muted text-muted-foreground')}>{fmtEntero(d.totales.movimientos)} movimientos</span>
          </span>
        )}
        <span className="ml-auto text-xs text-muted-foreground">El saldo diario se reconstruye hacia atrás desde la existencia actual (estimado).</span>
      </div>
      {k.isLoading ? (
        <Cargando />
      ) : k.isError || !d ? (
        <Error_ />
      ) : (
        <>
          <div className="scrollbar-app overflow-x-auto px-4 py-3">
            <div className="flex h-36 items-end gap-1" role="img" aria-label="Entradas, salidas y saldo por día">
              {d.porDia.map((x) => {
                const salidas = x.proceso + x.despacho;
                return (
                  <div key={x.fecha} className="flex min-w-6 flex-1 flex-col items-center gap-0.5" title={`${fmtFecha(x.fecha)}: entraron ${x.entradas} (${kgT(x.entradasKg)}) · a proceso ${x.proceso} · despacho ${x.despacho} · saldo ${x.saldoPiezas} pzas (${kgT(x.saldoKg)})`}>
                    <div className="flex h-28 w-full items-end justify-center gap-px">
                      <span className="w-1/3 rounded-t bg-emerald-400" style={{ height: `${(x.entradas / maxDia) * 100}%` }} />
                      <span className="w-1/3 rounded-t bg-sky-400" style={{ height: `${(salidas / maxDia) * 100}%` }} />
                      <span className="w-1/3 rounded-t bg-slate-300" style={{ height: `${(x.saldoPiezas / maxSaldo) * 100}%` }} />
                    </div>
                    <span className="text-[9px] text-muted-foreground">{x.fecha.slice(8)}</span>
                  </div>
                );
              })}
            </div>
            <p className="mt-1 flex gap-3 text-[11px] text-muted-foreground">
              <span>
                <span className="mr-1 inline-block size-2 rounded-sm bg-emerald-400" />
                Entradas (piezas)
              </span>
              <span>
                <span className="mr-1 inline-block size-2 rounded-sm bg-sky-400" />
                Salidas
              </span>
              <span>
                <span className="mr-1 inline-block size-2 rounded-sm bg-slate-300" />
                Saldo (piezas)
              </span>
            </p>
          </div>
          {d.movimientos.length === 0 ? (
            <Vacio texto="Sin movimientos en el período." />
          ) : (
            <div className="scrollbar-app overflow-x-auto border-t border-border">
              <table className="w-full text-sm">
                <thead className={th}>
                  <tr>
                    <th>Fecha</th>
                    <th>Clase</th>
                    {conProducto && <th>Pieza</th>}
                    <th className="text-right">Piezas</th>
                    <th className="text-right">Kg</th>
                    <th>Referencia</th>
                    <th>Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {d.movimientos.map((m, i) => {
                    const to = enlaceRef(m);
                    const entra = m.clase === 'entrada' || m.clase === 'recibo';
                    const sale = m.clase === 'proceso' || m.clase === 'despacho';
                    return (
                      <tr key={i} className={tr}>
                        <td className="text-xs text-muted-foreground">{fmtHora(m.fecha)}</td>
                        <td>
                          <span className={cn(chip, COLOR_MOV[m.clase])}>{CLASE_MOV_CANAL[m.clase]}</span>
                        </td>
                        {conProducto && (
                          <td className="max-w-64 truncate" title={m.producto}>
                            <span className="font-semibold">{m.codigo}</span> - {m.producto}
                          </td>
                        )}
                        <td className="text-right">{fmtEntero(m.unidades)}</td>
                        <td className={cn('text-right font-semibold', entra ? 'text-emerald-800' : sale ? 'text-sky-900' : 'text-muted-foreground')}>
                          {entra ? '+' : sale ? '−' : ''}
                          {kg1.format(m.kg)}
                        </td>
                        <td className="font-semibold">
                          {to ? (
                            <Link to={to} className="text-primary underline-offset-2 hover:underline">
                              {m.referencia}
                            </Link>
                          ) : (
                            (m.referencia ?? '—')
                          )}
                        </td>
                        <td className="max-w-96 truncate text-xs text-muted-foreground" title={m.detalle ?? undefined}>
                          {m.detalle ?? '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {d.totales.movimientos > d.movimientos.length && <p className="px-4 py-2 text-xs text-muted-foreground">Se muestran los últimos {d.movimientos.length} de {fmtEntero(d.totales.movimientos)} movimientos; el gráfico y los totales sí los suman todos.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ───────────── a una fecha / comparar ───────────── */

function AFecha({ aFecha, comparar, fechaA, fechaB, setFechaA, setFechaB }: { aFecha: ReturnType<typeof useCanAFecha>; comparar: ReturnType<typeof useCanComparar>; fechaA: string; fechaB: string; setFechaA: (f: string) => void; setFechaB: (f: string) => void }) {
  const hoy = hoyLocal();
  const a = aFecha.data;
  const c = comparar.data;
  return (
    <div>
      <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3 text-sm">
        <Campo etiqueta="Existencia al cierre del" htmlFor="af-a">
          <Input id="af-a" type="date" max={hoy} value={fechaA} onChange={(e) => setFechaA(e.target.value)} className="h-9 w-44" />
        </Campo>
        <Campo etiqueta="Comparar con el (opcional)" htmlFor="af-b">
          <Input id="af-b" type="date" max={hoy} value={fechaB} onChange={(e) => setFechaB(e.target.value)} className="h-9 w-44" />
        </Campo>
        {fechaB && (
          <Button type="button" variant="outline" size="sm" onClick={() => setFechaB('')}>
            Quitar comparación
          </Button>
        )}
        <span className="ml-auto max-w-md text-xs text-muted-foreground">Se reconstruye con los pesajes / recibos y las salidas (a proceso, despacho) registradas hasta las 23:59 de ese día; el dueño y la bodega son los actuales.</span>
      </div>
      {fechaB ? (
        comparar.isLoading ? (
          <Cargando />
        ) : comparar.isError || !c ? (
          <Error_ />
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
              <Tarjeta label={`Al ${fmtFecha(c.fechaA)}`} valor={`${fmtEntero(c.totales.a.piezas)} pzas`} sub={kgT(c.totales.a.kg)} />
              <Tarjeta label={`Al ${fmtFecha(c.fechaB)}`} valor={`${fmtEntero(c.totales.b.piezas)} pzas`} sub={kgT(c.totales.b.kg)} />
              <Tarjeta label="Diferencia" valor={`${c.totales.difPiezas > 0 ? '+' : ''}${fmtEntero(c.totales.difPiezas)} pzas`} sub={`${c.totales.difKg > 0 ? '+' : ''}${kgT(c.totales.difKg)}`} tono={c.totales.difPiezas < 0 ? 'ambar' : 'azul'} />
              <Tarjeta label="Tipos" valor={String(c.filas.length)} sub={`${c.filas.filter((f) => f.difPiezas !== 0).length} con cambio`} />
            </div>
            <table className="w-full text-sm">
              <thead className={th}>
                <tr>
                  <th>Pieza</th>
                  <th className="text-right">Pzas {fmtFecha(c.fechaA)}</th>
                  <th className="text-right">Kg {fmtFecha(c.fechaA)}</th>
                  <th className="text-right">Pzas {fmtFecha(c.fechaB)}</th>
                  <th className="text-right">Kg {fmtFecha(c.fechaB)}</th>
                  <th className="text-right">Dif. pzas</th>
                  <th className="text-right">Dif. kg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {c.filas.map((f) => (
                  <tr key={f.codigo + f.producto} className={tr}>
                    <td>
                      <span className="font-semibold">{f.codigo}</span> - {f.producto}
                    </td>
                    <td className="text-right">{fmtEntero(f.a.piezas)}</td>
                    <td className="text-right">{kg1.format(f.a.kg)}</td>
                    <td className="text-right">{fmtEntero(f.b.piezas)}</td>
                    <td className="text-right">{kg1.format(f.b.kg)}</td>
                    <td className={cn('text-right font-semibold', f.difPiezas < 0 && 'text-amber-800', f.difPiezas > 0 && 'text-emerald-800')}>
                      {f.difPiezas > 0 ? '+' : ''}
                      {fmtEntero(f.difPiezas)}
                    </td>
                    <td className={cn('text-right', f.difKg < 0 && 'text-amber-800', f.difKg > 0 && 'text-emerald-800')}>
                      {f.difKg > 0 ? '+' : ''}
                      {kg1.format(f.difKg)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className={tfoot}>
                <tr>
                  <td className="text-right">Totales</td>
                  <td className="text-right tabular-nums">{fmtEntero(c.totales.a.piezas)}</td>
                  <td className="text-right tabular-nums">{kg1.format(c.totales.a.kg)}</td>
                  <td className="text-right tabular-nums">{fmtEntero(c.totales.b.piezas)}</td>
                  <td className="text-right tabular-nums">{kg1.format(c.totales.b.kg)}</td>
                  <td className="text-right tabular-nums">{fmtEntero(c.totales.difPiezas)}</td>
                  <td className="text-right tabular-nums">{kg1.format(c.totales.difKg)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )
      ) : aFecha.isLoading ? (
        <Cargando />
      ) : aFecha.isError || !a ? (
        <Error_ />
      ) : a.productos.length === 0 ? (
        <Vacio texto={`Sin canales en existencia al cierre del ${fmtFecha(a.fecha)}.`} />
      ) : (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={th}>
              <tr>
                <th>Pieza</th>
                <th className="text-right">Piezas</th>
                <th className="text-right">Cant. (kg)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {a.productos.map((p) => (
                <tr key={p.codigo + p.producto} className={tr}>
                  <td>
                    <span className="font-semibold">{p.codigo}</span> - {p.producto}
                  </td>
                  <td className="text-right font-semibold">{fmtEntero(p.piezas)}</td>
                  <td className="text-right font-semibold">{kg1.format(p.kg)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className={tfoot}>
              <tr>
                <td className="text-right">Totales al cierre del {fmtFecha(a.fecha)}</td>
                <td className="text-right tabular-nums">{fmtEntero(a.totales.piezas)}</td>
                <td className="text-right tabular-nums text-sm">{kg1.format(a.totales.kg)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
