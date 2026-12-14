import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRightLeft, Boxes, CalendarRange, ChevronRight, CircleX, Filter, History, LayoutList, Link2, LoaderCircle, MessageCircle, RefreshCw, Search, X } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import {
  estadoVencimiento,
  RUTA_GENERAL_BODEGAS,
  RUTA_GENERAL_PRODUCTOS,
  TIPO_EXISTENCIA,
  useBodegasDestino,
  useInvAFecha,
  useInvClientes,
  useInvComparar,
  useInvEmpaques,
  useInvKardex,
  useInvOrdenes,
  useInvProductos,
  useTrasladarCanastillas,
  type AvisoInv,
  type BodegaKg,
  type EmpaqueInv,
  type KardexInv,
  type NivelClientes,
  type NivelEmpaques,
  type NivelOrdenes,
  type NivelProductos,
  type ResumenInv,
  type TipoExistencia,
  type TramoEdad,
  type TrasladoHecho,
} from './api';
import { CLASE_MOV, generarInventarioProductoExcel, generarInventarioProductoPdf, generarTablaExcel, generarTablaPdf, tablaAFecha, tablaClientes, tablaComparar, tablaEmpaques, tablaKardex, tablaOrdenes, tablaProductos, textoWhatsAppClientes, textoWhatsAppProductos, type TablaExport } from './inventario-producto-export';

/* 08B Inventario → 01.8.1 General productos 2.0: existencias por cliente → producto → orden →
 * canastillas, con resumen que filtra (vencidas, por vencer, sin fecha, edad, tipo, bodega),
 * rotación y cobertura por producto, orden de salida FEFO, kardex (movimientos y saldo diario),
 * inventario a una fecha y comparación entre fechas, traslado de canastillas desde el nivel 4,
 * y Excel / PDF / WhatsApp en todos los niveles. Se refresca solo: es la existencia de este momento. */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg1 = (n: number) => `${n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const soloFecha = (iso: string | null) => (iso ? fmtFecha(iso.slice(0, 10)) : '—');
const pad = (k: number, n: number) => String(k).padStart(Math.max(2, String(n).length), '0');
const th = 'bg-muted/50 text-left text-xs text-muted-foreground [&>tr>th]:whitespace-nowrap [&>tr>th]:px-3 [&>tr>th]:py-2.5 [&>tr>th]:font-semibold';
const tr = 'tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2';
const tfoot = 'bg-muted/30 text-xs font-semibold [&>tr>td]:px-3 [&>tr>td]:py-2';
const filtro = 'inline-flex size-7 items-center justify-center rounded text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const chip = 'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold';
const hoyLocal = () => new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - 5 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);

type FiltroResumen = 'vencidas' | 'porVencer' | 'sinFecha' | 'viejas' | 'sinSalida' | 'fefo' | 'abiertas' | 'otroCliente' | `tipo:${TipoExistencia}` | `bodega:${string}` | `edad:${string}`;

function Cargando() {
  return (
    <div className="flex h-40 items-center justify-center text-muted-foreground">
      <LoaderCircle className="size-6 animate-spin" />
    </div>
  );
}
const Error_ = () => <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la existencia. Revisa la conexión con el servidor y vuelve a intentar.</p>;
const Vacio = ({ texto }: { texto: string }) => <p className="px-5 py-10 text-center text-sm text-muted-foreground">{texto}</p>;

export function GeneralProductosPage() {
  const { clienteId, codigo, orden } = useParams();
  const [sp, setSp] = useSearchParams();
  const nivel = orden ? 4 : codigo ? 3 : clienteId ? 2 : 1;
  const vista = sp.get('vista') ?? 'tabla';
  const f = (sp.get('f') ?? '') as FiltroResumen | '';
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
  const toggleFiltro = (x: FiltroResumen) => setParam('f', f === x ? null : x);

  const clientes = useInvClientes(nivel === 1);
  const productos = useInvProductos(clienteId, nivel === 2);
  const ordenes = useInvOrdenes(clienteId, codigo, nivel === 3);
  const empaques = useInvEmpaques(clienteId, codigo, orden, nivel === 4);
  const qy = nivel === 1 ? clientes : nivel === 2 ? productos : nivel === 3 ? ordenes : empaques;
  const generadoAt = qy.data?.generadoAt;
  const { user } = useAuth();
  const puede = usePuede(RUTA_GENERAL_PRODUCTOS);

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

  /* Filas visibles según el filtro del resumen y la búsqueda; la tabla exportada es la misma que se ve. */
  const filasClientes = useMemo(() => (clientes.data ? filtrarClientes(clientes.data, f, q) : []), [clientes.data, f, q]);
  const filasProductos = useMemo(() => (productos.data ? filtrarProductos(productos.data, f, q) : []), [productos.data, f, q]);
  const filasOrdenes = useMemo(() => (ordenes.data ? filtrarOrdenes(ordenes.data, f, q) : []), [ordenes.data, f, q]);
  const filasEmpaques = useMemo(() => (empaques.data ? filtrarEmpaques(empaques.data, f, q) : []), [empaques.data, f, q]);

  // Datos de las vistas secundarias (kardex / a una fecha), listos para exportar desde la barra.
  const [kardexDias, setKardexDias] = useState(14);
  const [fechaA, setFechaA] = useState(diasAtras(1));
  const [fechaB, setFechaB] = useState('');
  const kardex = useInvKardex(clienteId, nivel === 3 ? codigo : undefined, kardexDias, vista === 'kardex' && (nivel === 2 || nivel === 3));
  const aFecha = useInvAFecha(clienteId, fechaA, vista === 'fecha' && nivel === 2);
  const comparar = useInvComparar(clienteId, fechaA, fechaB, vista === 'fecha' && nivel === 2 && !!fechaB);

  const tablaActual = (): TablaExport | null => {
    if (vista === 'kardex' && kardex.data) return tablaKardex(kardex.data, ordenes.data ? `${ordenes.data.producto.codigo} - ${ordenes.data.producto.nombre}` : undefined);
    if (vista === 'fecha') return comparar.data ? tablaComparar(comparar.data) : aFecha.data ? tablaAFecha(aFecha.data) : null;
    if (nivel === 1 && clientes.data) return tablaClientes(clientes.data, filasClientes);
    if (nivel === 2 && productos.data) return tablaProductos(productos.data, filasProductos);
    if (nivel === 3 && ordenes.data) return tablaOrdenes(ordenes.data, filasOrdenes);
    if (nivel === 4 && empaques.data) return tablaEmpaques(empaques.data, filasEmpaques);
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
    const texto = que === 'link' ? window.location.href : nivel === 1 && clientes.data ? textoWhatsAppClientes(clientes.data) : productos.data ? textoWhatsAppProductos(productos.data, filasProductos) : null;
    if (!texto) return;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(que);
      setTimeout(() => setCopiado(null), 1800);
    } catch {
      /* portapapeles no disponible */
    }
  };

  const cliente = (productos.data ?? ordenes.data ?? empaques.data)?.cliente;
  const producto = (ordenes.data ?? empaques.data)?.producto;
  const migas: { label: string; to?: string }[] = [
    { label: 'General productos', to: nivel > 1 ? RUTA_GENERAL_PRODUCTOS : undefined },
    ...(clienteId ? [{ label: cliente ? cliente.concepto : '…', to: nivel > 2 ? `${RUTA_GENERAL_PRODUCTOS}/${clienteId}` : undefined }] : []),
    ...(codigo ? [{ label: producto ? `${producto.codigo} - ${producto.nombre}` : codigo, to: nivel > 3 ? `${RUTA_GENERAL_PRODUCTOS}/${clienteId}/${codigo}` : undefined }] : []),
    ...(orden ? [{ label: orden }] : []),
  ];
  const volver = nivel === 1 ? null : nivel === 2 ? RUTA_GENERAL_PRODUCTOS : nivel === 3 ? `${RUTA_GENERAL_PRODUCTOS}/${clienteId}` : `${RUTA_GENERAL_PRODUCTOS}/${clienteId}/${codigo}`;
  const resumen: ResumenInv | undefined = qy.data?.resumen;
  const diasPorVencer = (qy.data as { diasPorVencer?: number } | undefined)?.diasPorVencer ?? 3;
  const diasViejo = (clientes.data ?? productos.data ?? ordenes.data)?.diasViejo ?? 15;
  const conVistas = nivel === 2 || nivel === 3;

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Boxes className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">Inventario · General productos</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Existencias de productos{generadoAt ? <span className="ml-2 text-base font-normal text-muted-foreground">al {fmtHora(generadoAt)}</span> : null}
            </h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Acciones" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void qy.refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-6', qy.isFetching && 'animate-spin')} />
          </button>
          <Link to={RUTA_GENERAL_BODEGAS} title="Ver existencias por bodega" aria-label="Ver existencias por bodega" className={cn(botonIcono, 'font-serif text-2xl font-bold leading-none')}>
            B
          </Link>
          <button type="button" title={vista === 'kardex' ? 'Kardex (PDF)' : vista === 'fecha' ? 'Inventario a la fecha (PDF)' : 'Inventario que se ve en pantalla (PDF)'} onClick={() => exportar('pdf')} disabled={!hayTabla || generando} className={cn(botonIcono, !hayTabla && 'text-muted-foreground/60')}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title={vista === 'kardex' ? 'Kardex (Excel)' : vista === 'fecha' ? 'Inventario a la fecha (Excel)' : 'Inventario que se ve en pantalla (Excel)'} onClick={() => exportar('xlsx')} disabled={!hayTabla || generando} className={cn(botonIcono, !hayTabla && 'text-muted-foreground/60')}>
            <IconoArchivo letra="X" />
          </button>
          {nivel === 3 && (
            <button type="button" title="Reporte de inventario por producto (formato FrigoAPP, PDF)" aria-label="Reporte de inventario por producto en PDF" onClick={() => ordenes.data && void mostrar(() => generarInventarioProductoPdf(ordenes.data!, user?.fullName ?? ''), `Reporte de inventario por producto · ${ordenes.data!.producto.codigo}`)} disabled={!ordenes.data || generando} className={cn(botonIcono, 'text-xs font-bold', !ordenes.data && 'text-muted-foreground/60')}>
              RIP
            </button>
          )}
          {nivel === 3 && (
            <button type="button" title="Reporte de inventario por producto (formato FrigoAPP, Excel)" aria-label="Reporte de inventario por producto en Excel" onClick={() => ordenes.data && void mostrar(async () => generarInventarioProductoExcel(ordenes.data!, user?.fullName ?? ''), `Reporte de inventario por producto · Excel`)} disabled={!ordenes.data || generando} className={cn(botonIcono, 'text-xs font-bold', !ordenes.data && 'text-muted-foreground/60')}>
              RIX
            </button>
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

      {resumen && vista === 'tabla' && <Resumen r={resumen} f={f} onFiltro={toggleFiltro} diasPorVencer={diasPorVencer} diasViejo={diasViejo} nivel={nivel} bodegas={bodegasDe(qy.data)} />}
      {nivel === 3 && ordenes.data && vista === 'tabla' && <RotacionCard d={ordenes.data} f={f} onFiltro={toggleFiltro} />}

      <div className="flex flex-wrap items-center gap-2">
        {conVistas && (
          <div role="tablist" className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-sm">
            {(
              [
                ['tabla', nivel === 2 ? 'Productos' : 'Órdenes', LayoutList],
                ['kardex', 'Kardex', History],
                ...(nivel === 2 ? [['fecha', 'A una fecha', CalendarRange] as const] : []),
              ] as const
            ).map(([v, label, Icono]) => (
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
            <Input value={q} onChange={(e) => setParam('q', e.target.value || null)} placeholder={nivel === 1 ? 'Buscar cliente o bodega' : nivel === 2 ? 'Buscar código, producto o bodega' : nivel === 3 ? 'Buscar orden o bodega' : 'Buscar barcode o bodega'} className="pl-8" aria-label="Buscar" />
          </label>
        )}
        {f && vista === 'tabla' && (
          <button type="button" onClick={() => setParam('f', null)} className={cn(chip, 'gap-1 bg-primary/10 text-primary hover:bg-primary/20')}>
            Filtro: {nombreFiltro(f, qy.data)} <X className="size-3" />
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
          <Clientes d={clientes.data!} filas={filasClientes} />
        ) : nivel === 2 ? (
          <Productos d={productos.data!} filas={filasProductos} diasViejo={diasViejo} />
        ) : nivel === 3 ? (
          <Ordenes d={ordenes.data!} filas={filasOrdenes} />
        ) : (
          <Empaques d={empaques.data!} filas={filasEmpaques} puedeTrasladar={puede('editar')} />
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
function filtrarClientes(d: NivelClientes, f: string, q: string) {
  return d.clientes.filter((c) => {
    if (!buscar(q, c.cliente, c.nit, ...c.bodegas.map((b) => b.bodega))) return false;
    if (!f) return true;
    if (f === 'vencidas') return c.vencidas.kg > 0;
    if (f === 'porVencer') return c.porVencer.kg > 0;
    if (f === 'sinFecha') return c.sinFecha.kg > 0;
    if (f === 'viejas') return c.viejas.kg > 0;
    if (f.startsWith('tipo:')) return c.tipos[f.slice(5) as TipoExistencia].kg > 0;
    if (f.startsWith('bodega:')) return c.bodegas.some((b) => b.bodegaId === f.slice(7));
    return true;
  });
}
function filtrarProductos(d: NivelProductos, f: string, q: string) {
  return d.productos.filter((p) => {
    if (!buscar(q, p.codigo, p.producto, p.categoria, ...p.bodegas)) return false;
    if (!f) return true;
    if (f === 'vencidas') return p.vencidasKg > 0;
    if (f === 'porVencer') return p.porVencerKg > 0;
    if (f === 'sinFecha') return p.sinFechaKg > 0;
    if (f === 'viejas') return p.viejasKg > 0;
    if (f === 'sinSalida') return p.sinSalida7;
    if (f === 'fefo') return p.fefoRoto > 0;
    if (f === 'abiertas') return p.abiertas > 0;
    if (f.startsWith('tipo:')) return p.tipos[f.slice(5) as TipoExistencia].kg > 0;
    if (f.startsWith('bodega:')) return p.porBodega.some((b) => b.bodegaId === f.slice(7));
    if (f.startsWith('edad:')) return (p.tramosEdad.find((t) => t.clave === f.slice(5))?.kg ?? 0) > 0;
    return true;
  });
}
function filtrarOrdenes(d: NivelOrdenes, f: string, q: string) {
  return d.ordenes.filter((o) => {
    if (!buscar(q, o.orden, o.ordenCliente, ...o.bodegas)) return false;
    if (!f) return true;
    if (f === 'vencidas') return o.vencidasKg > 0;
    if (f === 'porVencer') return o.porVencerKg > 0;
    if (f === 'sinFecha') return o.dias == null;
    if (f === 'viejas') return (o.edadMax ?? 0) > d.diasViejo;
    if (f === 'otroCliente') return o.otroCliente;
    if (f.startsWith('tipo:')) return o.tipo === f.slice(5);
    if (f.startsWith('bodega:')) return o.porBodega.some((b) => b.bodegaId === f.slice(7));
    return true;
  });
}
function filtrarEmpaques(d: NivelEmpaques, f: string, q: string) {
  return d.empaques.filter((e) => {
    if (!buscar(q, e.codigo, e.canastilla, e.bodega)) return false;
    if (!f) return true;
    if (f === 'vencidas') return e.dias != null && e.dias < 0;
    if (f === 'porVencer') return e.dias != null && e.dias >= 0 && e.dias <= d.diasPorVencer;
    if (f === 'sinFecha') return e.dias == null;
    if (f === 'viejas') return (e.edad ?? 0) > 15;
    if (f.startsWith('tipo:')) return e.tipo === f.slice(5);
    if (f.startsWith('bodega:')) return e.bodegaId === f.slice(7);
    return true;
  });
}
function bodegasDe(d: NivelClientes | NivelProductos | NivelOrdenes | NivelEmpaques | undefined): BodegaKg[] {
  if (!d) return [];
  const m = new Map<string, BodegaKg>();
  const suma = (b: BodegaKg) => {
    const x = m.get(b.bodegaId) ?? { bodegaId: b.bodegaId, bodega: b.bodega, code: b.code, unidades: 0, kg: 0 };
    x.unidades += b.unidades;
    x.kg += b.kg;
    m.set(b.bodegaId, x);
  };
  if ('clientes' in d) d.clientes.forEach((c) => c.bodegas.forEach(suma));
  else if ('productos' in d) d.productos.forEach((p) => p.porBodega.forEach(suma));
  else if ('ordenes' in d) d.ordenes.forEach((o) => o.porBodega.forEach(suma));
  else d.empaques.forEach((e) => suma({ bodegaId: e.bodegaId, bodega: e.bodega, unidades: e.unidades, kg: e.kg }));
  return [...m.values()].sort((a, b) => b.kg - a.kg);
}
function nombreFiltro(f: string, d: unknown) {
  const fijos: Record<string, string> = { vencidas: 'vencidas', porVencer: 'por vencer', sinFecha: 'sin fecha de vencimiento', viejas: 'más de 15 días en bodega', sinSalida: 'sin salida en 7 días', fefo: 'FEFO roto', abiertas: 'con canastillas abiertas', otroCliente: 'órdenes de otro cliente' };
  if (fijos[f]) return fijos[f];
  if (f.startsWith('tipo:')) return TIPO_EXISTENCIA[f.slice(5) as TipoExistencia];
  if (f.startsWith('bodega:')) return bodegasDe(d as NivelClientes).find((b) => b.bodegaId === f.slice(7))?.bodega ?? 'bodega';
  if (f.startsWith('edad:')) return `edad ${f.slice(5).replace('d', '').replace('_', '–')} días`;
  return f;
}

/* ───────────── resumen ───────────── */

function Tarjeta({ label, valor, sub, activo, onClick, tono }: { label: string; valor: string; sub?: string; activo?: boolean; onClick?: () => void; tono?: 'rojo' | 'ambar' | 'gris' | 'azul' }) {
  const colores = tono === 'rojo' ? 'border-red-200 bg-red-50/70 text-red-900' : tono === 'ambar' ? 'border-amber-200 bg-amber-50/70 text-amber-900' : tono === 'azul' ? 'border-sky-200 bg-sky-50/70 text-sky-900' : 'border-border bg-card';
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp type={onClick ? 'button' : undefined} onClick={onClick} aria-pressed={onClick ? !!activo : undefined} className={cn('flex min-w-0 flex-col rounded-lg border px-3 py-2 text-left', colores, onClick && 'transition hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', activo && 'ring-2 ring-primary')}>
      <span className="truncate text-[11px] font-medium uppercase tracking-wide opacity-70">{label}</span>
      <span className="truncate text-base font-semibold tabular-nums">{valor}</span>
      {sub && <span className="truncate text-[11px] opacity-70">{sub}</span>}
    </Comp>
  );
}

function Resumen({ r, f, onFiltro, diasPorVencer, diasViejo, nivel, bodegas }: { r: ResumenInv; f: string; onFiltro: (f: FiltroResumen) => void; diasPorVencer: number; diasViejo: number; nivel: number; bodegas: BodegaKg[] }) {
  const tipos = (Object.keys(TIPO_EXISTENCIA) as TipoExistencia[]).filter((t) => r.tipos[t].kg > 0);
  return (
    <section aria-label="Resumen de la existencia" className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        <Tarjeta label="Existencia" valor={kg1(r.kg)} sub={`${fmtEntero(r.unidades)} pzas · ${fmtEntero(r.canastillas)} canast.${nivel <= 2 ? ` · ${r.productos} prod.` : ''}`} />
        <Tarjeta label="Vencidas" valor={kg1(r.vencidas.kg)} sub={`${fmtEntero(r.vencidas.unidades)} pzas`} tono={r.vencidas.kg ? 'rojo' : 'gris'} activo={f === 'vencidas'} onClick={() => onFiltro('vencidas')} />
        <Tarjeta label={`Vencen ≤ ${diasPorVencer} d`} valor={kg1(r.porVencer.kg)} sub={`${fmtEntero(r.porVencer.unidades)} pzas · próx. ${soloFecha(r.proximoVencimiento)}`} tono={r.porVencer.kg ? 'ambar' : 'gris'} activo={f === 'porVencer'} onClick={() => onFiltro('porVencer')} />
        <Tarjeta label="Sin fecha venc." valor={kg1(r.sinFecha.kg)} sub={`${fmtEntero(r.sinFecha.unidades)} pzas`} tono={r.sinFecha.kg ? 'ambar' : 'gris'} activo={f === 'sinFecha'} onClick={() => onFiltro('sinFecha')} />
        <Tarjeta label="Edad en bodega" valor={r.edadProm != null ? `${r.edadProm} d prom.` : '—'} sub={r.edadMax != null ? `máx. ${r.edadMax} d` : undefined} />
        <Tarjeta label={`> ${diasViejo} días`} valor={kg1(r.viejas.kg)} sub={`${fmtEntero(r.viejas.unidades)} pzas`} tono={r.viejas.kg ? 'ambar' : 'gris'} activo={f === 'viejas'} onClick={() => onFiltro('viejas')} />
        {tipos.slice(0, 2).map((t) => (
          <Tarjeta key={t} label={TIPO_EXISTENCIA[t]} valor={kg1(r.tipos[t].kg)} sub={`${fmtEntero(r.tipos[t].unidades)} pzas`} tono="azul" activo={f === `tipo:${t}`} onClick={() => onFiltro(`tipo:${t}`)} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {tipos.length > 2 &&
          tipos.slice(2).map((t) => (
            <button key={t} type="button" onClick={() => onFiltro(`tipo:${t}`)} className={cn(chip, 'bg-sky-100 text-sky-900', f === `tipo:${t}` && 'ring-2 ring-primary')}>
              {TIPO_EXISTENCIA[t]} · {kg1(r.tipos[t].kg)}
            </button>
          ))}
        {r.tramosEdad
          .filter((t) => t.kg > 0)
          .map((t) => (
            <button key={t.clave} type="button" onClick={() => onFiltro(`edad:${t.clave}`)} title={`${fmtEntero(t.unidades)} piezas`} className={cn(chip, 'bg-muted text-foreground/80', f === `edad:${t.clave}` && 'ring-2 ring-primary')}>
              {t.etiqueta}: {kg1(t.kg)}
            </button>
          ))}
        {bodegas.length > 1 && <span className="ml-1 text-muted-foreground">Bodegas:</span>}
        {bodegas.length > 1 &&
          bodegas.slice(0, 12).map((b) => (
            <button key={b.bodegaId} type="button" onClick={() => onFiltro(`bodega:${b.bodegaId}`)} className={cn(chip, 'bg-emerald-50 text-emerald-900', f === `bodega:${b.bodegaId}` && 'ring-2 ring-primary')}>
              {b.bodega} · {kg1(b.kg)}
            </button>
          ))}
      </div>
    </section>
  );
}

function RotacionCard({ d, f, onFiltro }: { d: NivelOrdenes; f: string; onFiltro: (f: FiltroResumen) => void }) {
  const r = d.rotacion;
  return (
    <section aria-label="Rotación del producto" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      <Tarjeta label="Salida 7 días" valor={kg1(r.salida7Kg)} sub={`${fmtEntero(r.salida7Unds)} pzas`} />
      <Tarjeta label="Cobertura" valor={r.cobertura != null ? `${r.cobertura} d` : 'sin salida'} sub={r.cobertura == null ? 'no se despachó en 7 días' : 'al ritmo de los últimos 7 días'} tono={r.cobertura == null ? 'ambar' : undefined} />
      <Tarjeta label="Última salida" valor={soloFecha(r.ultimaSalida)} />
      <Tarjeta label="Última entrada" valor={soloFecha(r.ultimaEntrada)} />
      <Tarjeta label="FEFO roto (7 d)" valor={String(r.fefoRoto)} sub={r.fefoRoto ? 'canastillas que salieron antes que otras más próximas a vencer' : 'salidas en orden'} tono={r.fefoRoto ? 'ambar' : undefined} />
      <Link to={`/embalaje/etiquetas-pendientes?codigo=${encodeURIComponent(d.producto.codigo)}`} className={cn('flex min-w-0 flex-col rounded-lg border px-3 py-2 text-left transition hover:shadow-sm', r.abiertas ? 'border-amber-200 bg-amber-50/70 text-amber-900' : 'border-border bg-card')} title="Ver en Etiquetas pendientes">
        <span className="truncate text-[11px] font-medium uppercase tracking-wide opacity-70">Canastillas abiertas</span>
        <span className="truncate text-base font-semibold tabular-nums">{r.abiertas}</span>
        <span className="truncate text-[11px] opacity-70">{r.abiertas ? 'aún no cuentan en existencia' : 'ninguna'}</span>
      </Link>
      {d.ordenes.some((o) => o.otroCliente) && (
        <button type="button" onClick={() => onFiltro('otroCliente')} className={cn(chip, 'col-span-full w-fit bg-violet-100 text-violet-900', f === 'otroCliente' && 'ring-2 ring-primary')}>
          Órdenes de otro cliente en esta existencia (trasladadas por TBB): {d.ordenes.filter((o) => o.otroCliente).length}
        </button>
      )}
    </section>
  );
}

const Avisos = ({ avisos }: { avisos: AvisoInv[] }) => (
  <span className="flex flex-wrap gap-1">
    {avisos.map((a) => (
      <span key={a.texto} className={cn(chip, a.grave ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')}>
        {a.grave && <AlertTriangle className="mr-1 size-3" />}
        {a.texto}
      </span>
    ))}
  </span>
);

function BarraEdad({ tramos, kg }: { tramos: TramoEdad[]; kg: number }) {
  const colores = ['bg-emerald-400', 'bg-sky-400', 'bg-amber-400', 'bg-red-400'];
  return (
    <span className="flex h-2 w-24 overflow-hidden rounded bg-muted" title={tramos.map((t) => `${t.etiqueta}: ${kg1(t.kg)}`).join(' · ')}>
      {tramos.map((t, k) => (
        <span key={t.clave} className={colores[k]} style={{ width: `${kg ? (t.kg / kg) * 100 : 0}%` }} />
      ))}
    </span>
  );
}

const Estado = ({ dias }: { dias: number | null }) => {
  const e = estadoVencimiento(dias);
  return <span className={cn(chip, e.clase)}>{e.label}</span>;
};
// En recibo posta la entrada es la fecha del recibo (sin hora); en canastillas, el cierre.
const entradaTexto = (e: EmpaqueInv) => (!e.entradaAt ? '—' : e.tipo === 'posta' ? soloFecha(e.entradaAt) : fmtHora(e.entradaAt));

/* ───────────── nivel 1: clientes ───────────── */

function Clientes({ d, filas }: { d: NivelClientes; filas: NivelClientes['clientes'] }) {
  if (!d.clientes.length) return <Vacio texto="No hay productos en existencia en ninguna bodega." />;
  if (!filas.length) return <Vacio texto="Ningún cliente cumple el filtro." />;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Cliente</th>
            <th>Bodegas</th>
            <th className="text-right">Productos</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th className="text-right">Canast.</th>
            <th>Vencimiento</th>
            <th className="text-right">Edad prom. / máx.</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((c, k) => (
            <tr key={c.clienteId} className={tr}>
              <td className="text-muted-foreground">{pad(k + 1, filas.length)}</td>
              <td>
                <Link to={`${RUTA_GENERAL_PRODUCTOS}/${c.clienteId}`} className={cn(filtro, 'mr-2')} title={`Productos de ${c.cliente}`} aria-label={`Ver productos de ${c.cliente}`}>
                  <Filter className="size-4" />
                </Link>
                {c.nit ? `${c.nit} - ` : ''}
                {c.cliente}
              </td>
              <td className="max-w-72 text-xs text-muted-foreground">
                <span className="flex flex-wrap gap-1">
                  {c.bodegas.map((b) => (
                    <Link key={b.bodegaId} to={`${RUTA_GENERAL_BODEGAS}/${b.bodegaId}`} className={cn(chip, 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100')} title="Ver la bodega">
                      {b.bodega} · {kg1(b.kg)}
                    </Link>
                  ))}
                </span>
              </td>
              <td className="text-right">{fmtEntero(c.productos)}</td>
              <td className="text-right">{fmtEntero(c.unidades)}</td>
              <td className="text-right font-semibold">{kg2.format(c.kg)}</td>
              <td className="text-right">{fmtEntero(c.canastillas)}</td>
              <td>
                <span className="flex flex-wrap gap-1">
                  {c.vencidas.kg > 0 && <span className={cn(chip, 'bg-red-100 text-red-800')}>{kg1(c.vencidas.kg)} vencidos</span>}
                  {c.porVencer.kg > 0 && <span className={cn(chip, 'bg-amber-100 text-amber-900')}>{kg1(c.porVencer.kg)} por vencer</span>}
                  {c.sinFecha.kg > 0 && <span className={cn(chip, 'bg-muted text-muted-foreground')}>{kg1(c.sinFecha.kg)} sin fecha</span>}
                  {c.viejas.kg > 0 && <span className={cn(chip, 'bg-amber-50 text-amber-900')}>{kg1(c.viejas.kg)} &gt; {d.diasViejo} d</span>}
                  {!c.vencidas.kg && !c.porVencer.kg && !c.sinFecha.kg && <span className="text-xs text-muted-foreground">próx. {soloFecha(c.proximoVencimiento)}</span>}
                </span>
              </td>
              <td className="text-right text-muted-foreground">{c.edadProm != null ? `${c.edadProm} / ${c.edadMax} d` : '—'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={3} className="text-right">
              Totales · {fmtEntero(filas.length)} clientes
            </td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, c) => s + c.productos, 0))}</td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, c) => s + c.unidades, 0))}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(filas.reduce((s, c) => s + c.kg, 0))}</td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, c) => s + c.canastillas, 0))}</td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ───────────── nivel 2: productos ───────────── */

function Productos({ d, filas, diasViejo }: { d: NivelProductos; filas: NivelProductos['productos']; diasViejo: number }) {
  if (!d.productos.length) return <Vacio texto={`${d.cliente.concepto} no tiene productos en existencia.`} />;
  if (!filas.length) return <Vacio texto="Ningún producto cumple el filtro." />;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Producto</th>
            <th>Bodegas</th>
            <th className="text-right">Órdenes</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th className="text-right">Canast.</th>
            <th>Vencimiento</th>
            <th>Edad</th>
            <th>Rotación 7 d</th>
            <th>Avisos</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((p, k) => (
            <tr key={p.codigo} className={cn(tr, p.vencidasKg > 0 && 'bg-red-50/50')}>
              <td className="text-muted-foreground">{pad(k + 1, filas.length)}</td>
              <td>
                <Link to={`${RUTA_GENERAL_PRODUCTOS}/${d.cliente.id}/${encodeURIComponent(p.codigo)}`} className={cn(filtro, 'mr-2')} title={`Órdenes de ${p.producto}`} aria-label={`Ver órdenes de ${p.producto}`}>
                  <Filter className="size-4" />
                </Link>
                <span className="font-semibold">{p.codigo}</span> - {p.producto}
                {p.categoria && <span className="ml-2 text-xs text-muted-foreground">{p.categoria}</span>}
              </td>
              <td className="max-w-64 text-xs">
                <span className="flex flex-wrap gap-1">
                  {p.porBodega.map((b) => (
                    <Link key={b.bodegaId} to={`${RUTA_GENERAL_BODEGAS}/${b.bodegaId}/${encodeURIComponent(p.codigo)}`} className={cn(chip, 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100')} title="Ver en la bodega">
                      {b.bodega} · {kg1(b.kg)}
                    </Link>
                  ))}
                </span>
              </td>
              <td className="text-right">{fmtEntero(p.ordenes)}</td>
              <td className="text-right">{fmtEntero(p.unidades)}</td>
              <td className="text-right font-semibold">{kg2.format(p.kg)}</td>
              <td className="text-right">{fmtEntero(p.canastillas)}</td>
              <td>
                <span className="flex flex-wrap items-center gap-1">
                  <span className="text-xs">{soloFecha(p.proximoVencimiento)}</span>
                  {p.vencidasKg > 0 && <span className={cn(chip, 'bg-red-100 text-red-800')}>{kg1(p.vencidasKg)} vencidos</span>}
                  {p.porVencerKg > 0 && <span className={cn(chip, 'bg-amber-100 text-amber-900')}>{kg1(p.porVencerKg)} por vencer</span>}
                  {p.sinFechaKg > 0 && <span className={cn(chip, 'bg-muted text-muted-foreground')}>{kg1(p.sinFechaKg)} sin fecha</span>}
                </span>
              </td>
              <td>
                <span className="flex items-center gap-2">
                  <BarraEdad tramos={p.tramosEdad} kg={p.kg} />
                  <span className={cn('text-xs', (p.edadMax ?? 0) > diasViejo ? 'font-semibold text-amber-800' : 'text-muted-foreground')}>{p.edadProm != null ? `${p.edadProm} / ${p.edadMax} d` : '—'}</span>
                </span>
              </td>
              <td className="text-xs">
                {p.salida7Kg > 0 ? (
                  <span title={`Última salida ${soloFecha(p.ultimaSalida)} · última entrada ${soloFecha(p.ultimaEntrada)}`}>
                    {kg1(p.salida7Kg)} · cobertura <span className={cn('font-semibold', (p.cobertura ?? 99) > 15 && 'text-amber-800')}>{p.cobertura ?? '—'} d</span>
                  </span>
                ) : (
                  <span className="text-amber-800" title={`Última salida ${soloFecha(p.ultimaSalida)}`}>
                    sin salida
                  </span>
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
            <td colSpan={3} className="text-right">
              Totales · {fmtEntero(filas.length)} productos
            </td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, p) => s + p.ordenes, 0))}</td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, p) => s + p.unidades, 0))}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(filas.reduce((s, p) => s + p.kg, 0))}</td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, p) => s + p.canastillas, 0))}</td>
            <td colSpan={4} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ───────────── nivel 3: órdenes ───────────── */

function Ordenes({ d, filas }: { d: NivelOrdenes; filas: NivelOrdenes['ordenes'] }) {
  if (!d.ordenes.length) return <Vacio texto={`${d.cliente.concepto} ya no tiene existencia de ${d.producto.nombre}.`} />;
  if (!filas.length) return <Vacio texto="Ninguna orden cumple el filtro." />;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th title="Orden de salida sugerido: primero lo que vence primero">FEFO</th>
            <th>Orden No.</th>
            <th>Origen</th>
            <th>Bodegas</th>
            <th className="text-right">Piezas</th>
            <th className="text-right">Cant. (kg)</th>
            <th className="text-right">Canast.</th>
            <th>Fec. sacrificio</th>
            <th>Fec. producción</th>
            <th>Fec. vencimiento</th>
            <th className="text-right">Días</th>
            <th className="text-right">Edad</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((o) => (
            <tr key={o.orden} className={cn(tr, o.dias != null && o.dias < 0 && 'bg-red-50/70', o.dias != null && o.dias >= 0 && o.dias <= d.diasPorVencer && 'bg-amber-50/70')}>
              <td>
                <span className={cn('inline-flex size-6 items-center justify-center rounded-full text-xs font-bold', o.fefo === 1 ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/80')}>{o.fefo}</span>
              </td>
              <td className="font-semibold">
                <Link to={`${RUTA_GENERAL_PRODUCTOS}/${d.cliente.id}/${encodeURIComponent(d.producto.codigo)}/${o.orden}`} className={cn(filtro, 'mr-2')} title={`Canastillas de la ${o.orden}`} aria-label={`Ver canastillas de la ${o.orden}`}>
                  <Filter className="size-4" />
                </Link>
                {o.orden}
                {o.otroCliente && (
                  <span className={cn(chip, 'ml-2 bg-violet-100 text-violet-900')} title="La orden se hizo para otro cliente; llegó por traslado entre bodegas">
                    {o.ordenCliente}
                  </span>
                )}
              </td>
              <td className="text-muted-foreground">{TIPO_EXISTENCIA[o.tipo]}</td>
              <td className="max-w-64 text-xs">
                <span className="flex flex-wrap gap-1">
                  {o.porBodega.map((b) => (
                    <span key={b.bodegaId} className={cn(chip, 'bg-emerald-50 text-emerald-900')}>
                      {b.bodega} · {kg1(b.kg)}
                    </span>
                  ))}
                </span>
              </td>
              <td className="text-right">{fmtEntero(o.unidades)}</td>
              <td className="text-right font-semibold">{kg2.format(o.kg)}</td>
              <td className="text-right">{fmtEntero(o.canastillas)}</td>
              <td>{o.fechaSacrificio ? fmtFecha(o.fechaSacrificio) : '—'}</td>
              <td>{o.fechaProduccion ? fmtFecha(o.fechaProduccion) : '—'}</td>
              <td>{o.fechaVencimiento ? fmtFecha(o.fechaVencimiento) : '—'}</td>
              <td className={cn('text-right', o.dias != null && o.dias < 0 && 'font-semibold text-red-700')}>{o.dias ?? '—'}</td>
              <td className={cn('text-right text-muted-foreground', (o.edadMax ?? 0) > d.diasViejo && 'font-semibold text-amber-800')} title={o.edadMax != null ? `máx. ${o.edadMax} d` : undefined}>
                {o.edadProm != null ? `${o.edadProm} d` : '—'}
              </td>
              <td>
                <Estado dias={o.dias} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={4} className="text-right">
              Totales · {fmtEntero(filas.length)} órdenes
            </td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, o) => s + o.unidades, 0))}</td>
            <td className="text-right tabular-nums text-sm">{kg2.format(filas.reduce((s, o) => s + o.kg, 0))}</td>
            <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, o) => s + o.canastillas, 0))}</td>
            <td colSpan={6} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* ───────────── nivel 4: canastillas + traslado ───────────── */

function Empaques({ d, filas, puedeTrasladar }: { d: NivelEmpaques; filas: EmpaqueInv[]; puedeTrasladar: boolean }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [abierto, setAbierto] = useState(false);
  const [hechos, setHechos] = useState<TrasladoHecho[]>([]);
  const trasladables = filas.filter((e) => e.canastillaId);
  const elegidas = trasladables.filter((e) => sel.has(e.id));
  const toggle = (id: string) => setSel((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  if (!d.empaques.length) return <Vacio texto={`La ${d.orden} ya no tiene canastillas de ${d.producto.nombre} en existencia.`} />;
  if (!filas.length) return <Vacio texto="Ninguna canastilla cumple el filtro." />;
  return (
    <div>
      {puedeTrasladar && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-3 py-2 text-sm">
          <ArrowRightLeft className="size-4 text-muted-foreground" />
          <span className="text-muted-foreground">Marca canastillas para trasladarlas a otra bodega (se mueven completas y queda la remisión TBB).</span>
          <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setSel(new Set(trasladables.map((e) => e.id)))}>
            Todas ({trasladables.length})
          </button>
          {sel.size > 0 && (
            <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setSel(new Set())}>
              Ninguna
            </button>
          )}
          <Button type="button" size="sm" className="ml-auto" disabled={!elegidas.length} onClick={() => setAbierto(true)}>
            Trasladar {elegidas.length ? `(${elegidas.length} · ${kg1(elegidas.reduce((s, e) => s + e.kg, 0))})` : ''}
          </Button>
        </div>
      )}
      {hechos.length > 0 && (
        <p role="status" className="border-b border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Traslado hecho: {hechos.map((h) => `TBB${h.tbb} · ${h.canastillas} canast. · ${kg1(h.kg)} · ${h.origen} → ${h.destino}${h.cambiaDueno ? ' (cambió de dueño)' : ''}`).join(' · ')}
        </p>
      )}
      <TrasladoDialog abierto={abierto} d={d} elegidas={elegidas} onCerrar={() => setAbierto(false)} onHecho={(hs) => {
        setHechos(hs);
        setSel(new Set());
      }} />
      <div className="scrollbar-app overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={th}>
            <tr>
              {puedeTrasladar && <th />}
              <th title="Orden de salida sugerido">FEFO</th>
              <th>Barcode canastilla</th>
              <th>Origen</th>
              <th>Bodega</th>
              <th className="text-right">Piezas</th>
              <th className="text-right">Cant. (kg)</th>
              <th>Entró a bodega</th>
              <th className="text-right">Edad</th>
              <th>Fec. vencimiento</th>
              <th className="text-right">Días</th>
              <th>Estado</th>
              <th>Recorrido (TBB)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filas.map((e) => (
              <tr key={e.id} className={cn(tr, sel.has(e.id) && 'bg-primary/5')}>
                {puedeTrasladar && (
                  <td>
                    <input type="checkbox" aria-label={`Seleccionar canastilla ${e.codigo ?? ''}`} checked={sel.has(e.id)} disabled={!e.canastillaId} onChange={() => toggle(e.id)} className="size-4 accent-primary" />
                  </td>
                )}
                <td>
                  <span className={cn('inline-flex size-6 items-center justify-center rounded-full text-xs font-bold', e.fefo === 1 ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/80')}>{e.fefo}</span>
                </td>
                <td className="font-mono font-semibold">
                  {e.codigo && e.tipo !== 'posta' ? (
                    <Link to={`/embalaje/consultar-etiqueta?codigo=${encodeURIComponent(e.codigo)}`} className="text-primary underline-offset-2 hover:underline" title="Hoja de vida de la canastilla en Consultar etiqueta">
                      {e.codigo}
                    </Link>
                  ) : (
                    (e.codigo ?? '—')
                  )}
                </td>
                <td className="text-muted-foreground">{TIPO_EXISTENCIA[e.tipo]}</td>
                <td>
                  <Link to={`${RUTA_GENERAL_BODEGAS}/${e.bodegaId}`} className="text-primary underline-offset-2 hover:underline">
                    {e.bodega}
                  </Link>
                </td>
                <td className="text-right">{fmtEntero(e.unidades)}</td>
                <td className="text-right font-semibold">{kg2.format(e.kg)}</td>
                <td className="text-xs text-muted-foreground">{entradaTexto(e)}</td>
                <td className={cn('text-right', (e.edad ?? 0) > 15 && 'font-semibold text-amber-800')}>{e.edad != null ? `${e.edad} d` : '—'}</td>
                <td>{e.fechaVencimiento ? fmtFecha(e.fechaVencimiento) : '—'}</td>
                <td className={cn('text-right', e.dias != null && e.dias < 0 && 'font-semibold text-red-700')}>{e.dias ?? '—'}</td>
                <td>
                  <Estado dias={e.dias} />
                </td>
                <td className="max-w-80 text-xs">
                  {e.recorrido.length ? (
                    <span className="flex flex-wrap gap-1">
                      {e.recorrido.map((r) => (
                        <span key={r.tbb} className={cn(chip, 'bg-violet-50 text-violet-900')} title={fmtHora(r.fecha)}>
                          TBB{r.tbb} · {r.origen} → {r.destino}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className={tfoot}>
            <tr>
              <td colSpan={puedeTrasladar ? 5 : 4} className="text-right">
                Totales · {fmtEntero(filas.length)} {filas.length === 1 ? 'canastilla' : 'canastillas'}
              </td>
              <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, e) => s + e.unidades, 0))}</td>
              <td className="text-right tabular-nums text-sm">{kg2.format(filas.reduce((s, e) => s + e.kg, 0))}</td>
              <td colSpan={6} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** Traslado de las canastillas marcadas: una remisión TBB por bodega de origen. */
function TrasladoDialog({ abierto, d, elegidas, onCerrar, onHecho }: { abierto: boolean; d: NivelEmpaques; elegidas: EmpaqueInv[]; onCerrar: () => void; onHecho: (h: TrasladoHecho[]) => void }) {
  const destinos = useBodegasDestino(abierto);
  const trasladar = useTrasladarCanastillas();
  const [destinoId, setDestinoId] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    setDestinoId('');
    setObservaciones('');
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !enviando && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto) return null;
  const origenes = new Map<string, { bodega: string; canastillas: EmpaqueInv[] }>();
  for (const e of elegidas) {
    const o = origenes.get(e.bodegaId) ?? { bodega: e.bodega, canastillas: [] };
    o.canastillas.push(e);
    origenes.set(e.bodegaId, o);
  }
  const destino = destinos.data?.find((b) => b.id === destinoId) ?? null;
  const kgElegidos = elegidas.reduce((s, c) => s + c.kg, 0);
  const puedeGuardar = elegidas.length > 0 && !!destino && !origenes.has(destino.id) && !enviando;

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!puedeGuardar || !destino) return;
    setError(null);
    setEnviando(true);
    const hechos: TrasladoHecho[] = [];
    try {
      for (const [origenBodegaId, o] of origenes) {
        hechos.push(await trasladar.mutateAsync({ origenBodegaId, destinoBodegaId: destino.id, canastillas: o.canastillas.map((c) => ({ id: c.canastillaId!, tipo: c.tipo })), observaciones: observaciones.trim() || undefined }));
      }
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !enviando && onCerrar()}>
      <form onSubmit={guardar} role="dialog" aria-modal aria-labelledby="traslado-titulo" className="scrollbar-app max-h-full w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <ArrowRightLeft className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="traslado-titulo" className="text-base font-semibold">
              Traslado de canastillas entre bodegas
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Las canastillas se mueven completas (con todo lo que llevan) y queda una remisión TBB por bodega de origen. Si la bodega destino es de otro cliente, la existencia pasa a ser de ese cliente.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={enviando}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Orden No." htmlFor="tr-orden">
            <Input id="tr-orden" readOnly tabIndex={-1} value={d.orden} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Cliente" htmlFor="tr-cliente">
            <Input id="tr-cliente" readOnly tabIndex={-1} value={d.cliente.concepto} className={bloqueado} />
          </Campo>
          <Campo etiqueta="Producto" htmlFor="tr-producto" className="sm:col-span-2">
            <Input id="tr-producto" readOnly tabIndex={-1} value={`${d.producto.codigo} - ${d.producto.nombre}`} className={cn(bloqueado, 'text-primary')} />
          </Campo>
          <Campo etiqueta="Origen" htmlFor="tr-origen">
            <Input id="tr-origen" readOnly tabIndex={-1} value={[...origenes.values()].map((o) => `${o.bodega} (${o.canastillas.length})`).join(' · ')} className={bloqueado} />
          </Campo>
          <Campo etiqueta="Destino (cliente - bodega)" htmlFor="tr-destino">
            <Combobox id="tr-destino" value={destinoId} onChange={setDestinoId} options={(destinos.data ?? []).filter((b) => !origenes.has(b.id)).map((b) => ({ value: b.id, label: `${b.cliente} - ${b.code} ${b.nombre}` }))} placeholder={destinos.isLoading ? 'Cargando bodegas…' : 'Escribe el cliente o la bodega'} emptyText="Ninguna bodega coincide" />
          </Campo>
          <Campo etiqueta="Observaciones (opcional)" htmlFor="tr-obs" className="sm:col-span-2">
            <Input id="tr-obs" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} autoComplete="off" />
          </Campo>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Se trasladan {fmtEntero(elegidas.length)} canastilla(s) · {kg1(kgElegidos)}
            {origenes.size > 1 ? ` en ${origenes.size} remisiones` : ''}
            {destino ? ` a ${destino.cliente} - ${destino.code} ${destino.nombre}${destino.clienteId !== d.cliente.id ? ' · cambia de dueño' : ''}.` : '.'}
          </p>
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
              {error}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {enviando && <LoaderCircle className="animate-spin" />}
            Trasladar
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ───────────── kardex ───────────── */

const enlaceRef = (m: KardexInv['movimientos'][number]) => {
  if (!m.referencia || !m.refId) return null;
  if (m.referencia.startsWith('OP')) return `/orden-produccion/listar/desposte/${m.refId}`;
  if (m.referencia.startsWith('OC')) return `/orden-produccion/listar/acondicionamiento/${m.refId}`;
  if (m.referencia.startsWith('DC')) return `/despacho/listar/${m.refId}`;
  return null;
};
const COLOR_MOV: Record<KardexInv['movimientos'][number]['clase'], string> = { entrada: 'bg-emerald-100 text-emerald-900', despacho: 'bg-sky-100 text-sky-900', proceso: 'bg-indigo-100 text-indigo-900', eliminacion: 'bg-red-100 text-red-800', tbb: 'bg-violet-100 text-violet-900' };

function Kardex({ k, dias, setDias, conProducto }: { k: ReturnType<typeof useInvKardex>; dias: number; setDias: (n: number) => void; conProducto: boolean }) {
  const d = k.data;
  const maxDia = d ? Math.max(1, ...d.porDia.map((x) => Math.max(x.entradasKg, x.despachoKg + x.procesoKg + x.eliminadoKg))) : 1;
  const maxSaldo = d ? Math.max(1, ...d.porDia.map((x) => x.saldoKg)) : 1;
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
            <span className={cn(chip, COLOR_MOV.entrada)}>Entradas {kg1(d.totales.entradasKg)}</span>
            <span className={cn(chip, COLOR_MOV.despacho)}>Despachos {kg1(d.totales.despachoKg)}</span>
            <span className={cn(chip, COLOR_MOV.proceso)}>A proceso {kg1(d.totales.procesoKg)}</span>
            <span className={cn(chip, COLOR_MOV.eliminacion)}>Eliminado {kg1(d.totales.eliminadoKg)}</span>
            <span className={cn(chip, COLOR_MOV.tbb)}>Traslados {kg1(d.totales.tbbKg)}</span>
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
                const salidas = x.despachoKg + x.procesoKg + x.eliminadoKg;
                return (
                  <div key={x.fecha} className="flex min-w-6 flex-1 flex-col items-center gap-0.5" title={`${fmtFecha(x.fecha)}: entradas ${kg1(x.entradasKg)} · salidas ${kg1(salidas)} · traslados ${kg1(x.tbbKg)} · saldo ${kg1(x.saldoKg)}`}>
                    <div className="flex h-28 w-full items-end justify-center gap-px">
                      <span className="w-1/3 rounded-t bg-emerald-400" style={{ height: `${(x.entradasKg / maxDia) * 100}%` }} />
                      <span className="w-1/3 rounded-t bg-sky-400" style={{ height: `${(salidas / maxDia) * 100}%` }} />
                      <span className="w-1/3 rounded-t bg-slate-300" style={{ height: `${(x.saldoKg / maxSaldo) * 100}%` }} />
                    </div>
                    <span className="text-[9px] text-muted-foreground">{x.fecha.slice(8)}</span>
                  </div>
                );
              })}
            </div>
            <p className="mt-1 flex gap-3 text-[11px] text-muted-foreground">
              <span>
                <span className="mr-1 inline-block size-2 rounded-sm bg-emerald-400" />
                Entradas
              </span>
              <span>
                <span className="mr-1 inline-block size-2 rounded-sm bg-sky-400" />
                Salidas
              </span>
              <span>
                <span className="mr-1 inline-block size-2 rounded-sm bg-slate-300" />
                Saldo (kg)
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
                    {conProducto && <th>Producto</th>}
                    <th className="text-right">Piezas</th>
                    <th className="text-right">Kg</th>
                    <th>Referencia</th>
                    <th>Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {d.movimientos.map((m, i) => {
                    const to = enlaceRef(m);
                    return (
                      <tr key={i} className={tr}>
                        <td className="text-xs text-muted-foreground">{fmtHora(m.fecha)}</td>
                        <td>
                          <span className={cn(chip, COLOR_MOV[m.clase])}>{CLASE_MOV[m.clase]}</span>
                        </td>
                        {conProducto && (
                          <td className="max-w-72 truncate" title={m.producto}>
                            <span className="font-semibold">{m.productoCodigo}</span> - {m.producto}
                          </td>
                        )}
                        <td className="text-right">{fmtEntero(m.unidades)}</td>
                        <td className={cn('text-right font-semibold', m.clase === 'entrada' ? 'text-emerald-800' : m.clase === 'tbb' ? 'text-violet-900' : 'text-sky-900')}>
                          {m.clase === 'entrada' ? '+' : m.clase === 'tbb' ? '' : '−'}
                          {kg2.format(m.kg)}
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
                        <td className="max-w-80 truncate text-xs text-muted-foreground" title={m.detalle ?? undefined}>
                          {m.detalle ?? '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {d.totales.movimientos > d.movimientos.length && <p className="px-4 py-2 text-xs text-muted-foreground">Se muestran los últimos {d.movimientos.length} de {fmtEntero(d.totales.movimientos)} movimientos; el Excel y el gráfico sí los suman todos.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ───────────── a una fecha / comparar ───────────── */

function AFecha({ aFecha, comparar, fechaA, fechaB, setFechaA, setFechaB }: { aFecha: ReturnType<typeof useInvAFecha>; comparar: ReturnType<typeof useInvComparar>; fechaA: string; fechaB: string; setFechaA: (f: string) => void; setFechaB: (f: string) => void }) {
  const hoy = hoyLocal();
  const a = aFecha.data;
  const c = comparar.data;
  return (
    <div>
      <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3 text-sm">
        <Campo etiqueta="Inventario al cierre del" htmlFor="af-a">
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
        <span className="ml-auto max-w-md text-xs text-muted-foreground">Se reconstruye con las entradas (canastillas cerradas / recibos) y salidas (despachos, proceso, eliminaciones) registradas hasta las 23:59 de ese día.</span>
      </div>
      {fechaB ? (
        comparar.isLoading ? (
          <Cargando />
        ) : comparar.isError || !c ? (
          <Error_ />
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
              <Tarjeta label={`Kg al ${fmtFecha(c.fechaA)}`} valor={kg1(c.totales.a.kg)} sub={`${fmtEntero(c.totales.a.unidades)} pzas · ${c.totales.a.productos} productos`} />
              <Tarjeta label={`Kg al ${fmtFecha(c.fechaB)}`} valor={kg1(c.totales.b.kg)} sub={`${fmtEntero(c.totales.b.unidades)} pzas · ${c.totales.b.productos} productos`} />
              <Tarjeta label="Diferencia" valor={`${c.totales.difKg > 0 ? '+' : ''}${kg1(c.totales.difKg)}`} sub={`${c.totales.difUnidades > 0 ? '+' : ''}${fmtEntero(c.totales.difUnidades)} pzas`} tono={c.totales.difKg < 0 ? 'ambar' : 'azul'} />
              <Tarjeta label="Productos" valor={String(c.filas.length)} sub={`${c.filas.filter((f) => f.difKg !== 0).length} con cambio`} />
            </div>
            <table className="w-full text-sm">
              <thead className={th}>
                <tr>
                  <th>Producto</th>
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
                  <tr key={f.codigo} className={tr}>
                    <td>
                      <span className="font-semibold">{f.codigo}</span> - {f.producto}
                    </td>
                    <td className="text-right">{fmtEntero(f.a.unidades)}</td>
                    <td className="text-right">{kg2.format(f.a.kg)}</td>
                    <td className="text-right">{fmtEntero(f.b.unidades)}</td>
                    <td className="text-right">{kg2.format(f.b.kg)}</td>
                    <td className={cn('text-right', f.difUnidades < 0 && 'text-amber-800', f.difUnidades > 0 && 'text-emerald-800')}>{f.difUnidades > 0 ? '+' : ''}{fmtEntero(f.difUnidades)}</td>
                    <td className={cn('text-right font-semibold', f.difKg < 0 && 'text-amber-800', f.difKg > 0 && 'text-emerald-800')}>{f.difKg > 0 ? '+' : ''}{kg2.format(f.difKg)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className={tfoot}>
                <tr>
                  <td className="text-right">Totales</td>
                  <td className="text-right tabular-nums">{fmtEntero(c.totales.a.unidades)}</td>
                  <td className="text-right tabular-nums">{kg2.format(c.totales.a.kg)}</td>
                  <td className="text-right tabular-nums">{fmtEntero(c.totales.b.unidades)}</td>
                  <td className="text-right tabular-nums">{kg2.format(c.totales.b.kg)}</td>
                  <td className="text-right tabular-nums">{fmtEntero(c.totales.difUnidades)}</td>
                  <td className="text-right tabular-nums">{kg2.format(c.totales.difKg)}</td>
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
        <Vacio texto={`Sin existencia al cierre del ${fmtFecha(a.fecha)}.`} />
      ) : (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={th}>
              <tr>
                <th>No.</th>
                <th>Producto</th>
                <th className="text-right">Piezas</th>
                <th className="text-right">Cant. (kg)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {a.productos.map((p, k) => (
                <tr key={p.codigo} className={tr}>
                  <td className="text-muted-foreground">{pad(k + 1, a.productos.length)}</td>
                  <td>
                    <span className="font-semibold">{p.codigo}</span> - {p.producto}
                  </td>
                  <td className="text-right">{fmtEntero(p.unidades)}</td>
                  <td className="text-right font-semibold">{kg2.format(p.kg)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className={tfoot}>
              <tr>
                <td colSpan={2} className="text-right">
                  Totales al cierre del {fmtFecha(a.fecha)} · {a.totales.productos} productos
                </td>
                <td className="text-right tabular-nums">{fmtEntero(a.totales.unidades)}</td>
                <td className="text-right tabular-nums text-sm">{kg2.format(a.totales.kg)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
