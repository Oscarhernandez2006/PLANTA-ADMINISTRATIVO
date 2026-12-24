import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Calculator, CalendarDays, Check, CircleAlert, CloudUpload, Hourglass, LoaderCircle, RefreshCw, RotateCcw, Search, Settings2, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { sumarDias } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { BASES, NOMBRE_BASE, type BaseCompra } from './calculo';
import { NumeroInput } from './NumeroInput';
import { ESTADOS, fmtKg, fmtPesos, RUTA_LIQUIDACIONES, useBandeja, useConfigLiquidacion, useConfigProveedor, useConfigProveedores, useCrearLiquidacion, useGuardarConfig, useGuardarConfigProveedor, useLiquidaciones, type ConfigLiquidacion, type EstadoLiquidacion, type FilaLiquidacion, type OrdenBandeja, type PropiosProveedor } from './api';

/* 08C. Liquidaciones (2.0). Arriba, cómo va todo; luego dos vistas:
 *  - Por liquidar: una tarjeta por proveedor con sus órdenes de beneficio propias ya cerradas en
 *    Canal Caliente y sin liquidación; "Liquidar" crea la liquidación con las que se dejen marcadas.
 *  - Liquidaciones: tablero Pendiente | Liquidado | Cargado a SIESA. */

const hoy = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const diasDesde = (fecha: string) => {
  const [y, m, d] = fecha.split('-').map(Number);
  return Math.max(0, Math.floor((Date.now() - new Date(y, m - 1, d).getTime()) / 86_400_000));
};
const fmtCorta = (fecha: string) => {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' }).format(new Date(y, m - 1, d)).replace('.', '');
};
const fmtPesosCorto = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toLocaleString('es-CO', { maximumFractionDigits: 2 })} mil M` : n >= 1e6 ? `$${(n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M` : fmtPesos(n));
const PALETA = ['bg-emerald-600', 'bg-sky-600', 'bg-violet-600', 'bg-amber-600', 'bg-rose-600', 'bg-teal-600', 'bg-indigo-600', 'bg-lime-700'];
const colorDe = (s: string) => PALETA[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETA.length];
const iniciales = (s: string) =>
  s
    .replace(/\b(SAS|S\.A\.S|LTDA|SA)\b/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('');

export function EstadoChip({ estado, className }: { estado: EstadoLiquidacion; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap', ESTADOS[estado].clase, className)}>
      <span className={cn('size-1.5 rounded-full', ESTADOS[estado].punto)} />
      {ESTADOS[estado].label}
    </span>
  );
}

interface Grupo {
  clave: string;
  proveedor: string;
  ordenes: OrdenBandeja[];
}

export function LiquidacionesPage() {
  const [vista, setVista] = useState<'bandeja' | 'tablero'>('bandeja');
  const [configAbierta, setConfigAbierta] = useState(false);
  const [desde, setDesde] = useState(() => sumarDias(hoy(), -60));
  const [hasta, setHasta] = useState('');
  const bandeja = useBandeja(desde, hasta);
  const lista = useLiquidaciones('');
  const [nueva, setNueva] = useState<Grupo | null>(null);
  const [configProveedor, setConfigProveedor] = useState<string | null>(null);

  const filas = lista.data?.liquidaciones ?? [];
  const mes = hoy().slice(0, 7);
  const delMes = filas.filter((f) => f.estado !== 'pendiente' && f.liquidadaAt && f.liquidadaAt.slice(0, 7) === mes);
  const porSiesa = filas.filter((f) => f.estado === 'liquidado');
  const pendientes = filas.filter((f) => f.estado === 'pendiente');
  const ordenes = bandeja.data?.ordenes ?? [];

  return (
    <div className="flex flex-col gap-5">
      <ConfigDialog abierto={configAbierta} onCerrar={() => setConfigAbierta(false)} />
      {nueva && <NuevaLiquidacionDialog grupo={nueva} onCerrar={() => setNueva(null)} />}
      {configProveedor && <ConfigProveedorDialog proveedor={configProveedor} onCerrar={() => setConfigProveedor(null)} />}

      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Calculator className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Liquidaciones</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Liquidación de ganado</h1>
        </div>
        <button type="button" title="Actualizar" onClick={() => void Promise.all([bandeja.refetch(), lista.refetch()])} className={botonIcono}>
          <RefreshCw className={cn('size-6', (bandeja.isFetching || lista.isFetching) && 'animate-spin')} />
        </button>
        <button type="button" title="Configuración: tarifas, merma y clientes propios" onClick={() => setConfigAbierta(true)} className={botonIcono}>
          <Settings2 className="size-6" />
        </button>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador icono={<Hourglass />} tono="text-primary bg-primary/10" titulo="Por liquidar" valor={bandeja.data ? `${ordenes.length} órdenes` : '…'} detalle={bandeja.data ? `${ordenes.reduce((s, o) => s + o.animales, 0)} animales · ${new Set(ordenes.map((o) => normalizar(o.proveedor))).size} proveedores` : ''} onClick={() => setVista('bandeja')} />
        <Indicador icono={<Calculator />} tono="text-amber-700 bg-amber-100" titulo="Pendientes" valor={String(pendientes.length)} detalle={pendientes.length ? `${fmtPesosCorto(pendientes.reduce((s, f) => s + (f.costo ?? 0), 0))} provisional` : 'Ninguna abierta'} onClick={() => setVista('tablero')} />
        <Indicador icono={<Check />} tono="text-emerald-700 bg-emerald-100" titulo="Liquidado este mes" valor={fmtPesosCorto(delMes.reduce((s, f) => s + (f.costo ?? 0), 0))} detalle={`${delMes.length} liquidaciones · ${delMes.reduce((s, f) => s + f.animales, 0)} animales`} onClick={() => setVista('tablero')} />
        <Indicador icono={<CloudUpload />} tono="text-sky-700 bg-sky-100" titulo="Por cargar a SIESA" valor={String(porSiesa.length)} detalle={porSiesa.length ? fmtPesosCorto(porSiesa.reduce((s, f) => s + (f.costo ?? 0), 0)) : 'Al día'} onClick={() => setVista('tablero')} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-xl bg-muted/70 p-1" role="tablist">
          {(
            [
              ['bandeja', 'Por liquidar', ordenes.length],
              ['tablero', 'Liquidaciones', filas.length],
            ] as const
          ).map(([v, label, n]) => (
            <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setVista(v)} className={cn('flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all', vista === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {label}
              <span className={cn('rounded-full px-1.5 text-xs tabular-nums', vista === v ? 'bg-primary/10 text-primary' : 'bg-background/70')}>{n}</span>
            </button>
          ))}
        </div>
      </div>

      {vista === 'bandeja' ? <Bandeja desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} consulta={bandeja} onLiquidar={setNueva} onConfigurar={setConfigProveedor} /> : <Tablero filas={filas} cargando={lista.isLoading} error={lista.isError} />}
    </div>
  );
}

function Indicador({ icono, tono, titulo, valor, detalle, onClick }: { icono: React.ReactNode; tono: string; titulo: string; valor: string; detalle: string; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl [&_svg]:size-5', tono)}>{icono}</span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-muted-foreground">{titulo}</span>
        <span className="block truncate text-xl font-bold tracking-tight tabular-nums">{valor}</span>
        <span className="block truncate text-xs text-muted-foreground">{detalle}</span>
      </span>
    </button>
  );
}

/* ───────────────────────── Por liquidar ───────────────────────── */

function Bandeja({ desde, hasta, setDesde, setHasta, consulta, onLiquidar, onConfigurar }: { desde: string; hasta: string; setDesde: (v: string) => void; setHasta: (v: string) => void; consulta: ReturnType<typeof useBandeja>; onLiquidar: (g: Grupo) => void; onConfigurar: (proveedor: string) => void }) {
  const puede = usePuede(RUTA_LIQUIDACIONES);
  const propias = useConfigProveedores();
  const conPropias = new Set((propias.data ?? []).map((p) => p.clave));
  const [buscar, setBuscar] = useState('');
  const { data, isLoading, isError } = consulta;

  const grupos = useMemo(() => {
    const q = normalizar(buscar);
    const m = new Map<string, Grupo>();
    for (const o of data?.ordenes ?? []) {
      if (q && !normalizar(`${o.proveedor} OB${o.reference} ${o.guias.join(' ')} ${o.procedencia ?? ''}`).includes(q)) continue;
      const k = normalizar(o.proveedor);
      if (!m.has(k)) m.set(k, { clave: k, proveedor: o.proveedor, ordenes: [] });
      m.get(k)!.ordenes.push(o);
    }
    // Primero el que más lleva esperando.
    return [...m.values()].map((g) => ({ ...g, ordenes: g.ordenes.sort((a, b) => a.date.localeCompare(b.date) || a.reference - b.reference) })).sort((a, b) => a.ordenes[0].date.localeCompare(b.ordenes[0].date));
  }, [data, buscar]);

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-0 flex-1 basis-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Buscar" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar proveedor, OB, guía o procedencia" className="h-10 pl-9" />
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <CalendarDays className="size-4" /> Sacrificio desde
          <Input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} className="h-10 w-40" />
        </label>
        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          hasta
          <Input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} className="h-10 w-40" />
        </label>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-64 animate-pulse rounded-2xl bg-muted/60" />
          ))}
        </div>
      ) : isError ? (
        <Card className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las órdenes por liquidar. Revisa la conexión con el servidor.</Card>
      ) : grupos.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-5 py-14 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <Sparkles className="size-7" />
          </span>
          <p className="text-base font-semibold">{buscar ? 'Nada coincide con la búsqueda' : '¡Todo liquidado!'}</p>
          <p className="max-w-md text-sm text-muted-foreground">{buscar ? 'Prueba con otro proveedor, OB o guía.' : 'No hay órdenes por liquidar en estas fechas. Las órdenes aparecen aquí cuando se cierran en Canal Caliente.'}</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {grupos.map((g) => (
            <TarjetaProveedor key={g.clave} g={g} puedeLiquidar={puede('editar')} propia={conPropias.has(g.clave)} onLiquidar={() => onLiquidar(g)} onConfigurar={() => onConfigurar(g.proveedor)} />
          ))}
        </div>
      )}
      {data && <p className="text-xs text-muted-foreground">Órdenes de {data.clientesPropios.join(' y ')} cerradas en Canal Caliente que aún no están en una liquidación. Una liquidación es de un solo proveedor.</p>}
    </>
  );
}

function TarjetaProveedor({ g, puedeLiquidar, propia, onLiquidar, onConfigurar }: { g: Grupo; puedeLiquidar: boolean; propia: boolean; onLiquidar: () => void; onConfigurar: () => void }) {
  const animales = g.ordenes.reduce((s, o) => s + o.animales, 0);
  const kg = g.ordenes.reduce((s, o) => s + o.kgCanal, 0);
  const dias = diasDesde(g.ordenes[0].date);
  const procedencias = [...new Set(g.ordenes.map((o) => o.procedencia).filter(Boolean))].join(' · ');
  const primera = g.ordenes[0].date;
  const ultima = g.ordenes[g.ordenes.length - 1].date;
  const visibles = g.ordenes.slice(0, 8);
  return (
    <div className="group flex flex-col rounded-2xl border border-border bg-card shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg">
      <div className="flex items-start gap-3 p-4 pb-3">
        <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white', colorDe(g.clave))}>{iniciales(g.proveedor) || '?'}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold" title={g.proveedor}>
            {g.proveedor}
          </h3>
          <p className="truncate text-xs text-muted-foreground" title={procedencias}>
            {procedencias || 'Sin procedencia'}
          </p>
        </div>
        <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold', dias >= 15 ? 'bg-rose-100 text-rose-700' : dias >= 7 ? 'bg-amber-100 text-amber-800' : 'bg-muted text-muted-foreground')} title="Días desde el sacrificio de la orden más antigua">
          {dias === 0 ? 'Hoy' : `${dias} ${dias === 1 ? 'día' : 'días'}`}
        </span>
        <button type="button" onClick={onConfigurar} title={propia ? 'Tarifas propias de este proveedor · cambiar' : 'Usa las tarifas estándar · configurar las de este proveedor'} aria-label={`Tarifas de ${g.proveedor}`} className={cn('relative -mt-1 -mr-1.5 flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-accent', propia ? 'text-primary' : 'text-muted-foreground')}>
          <SlidersHorizontal className="size-4" />
          {propia && <span className="absolute top-1 right-1 size-2 rounded-full bg-primary ring-2 ring-card" />}
        </button>
      </div>
      <div className="mx-4 grid grid-cols-3 divide-x divide-border rounded-xl bg-muted/50 py-2.5 text-center">
        <Dato valor={String(g.ordenes.length)} etiqueta={g.ordenes.length === 1 ? 'orden' : 'órdenes'} />
        <Dato valor={String(animales)} etiqueta="animales" />
        <Dato valor={kg.toLocaleString('es-CO', { maximumFractionDigits: 0 })} etiqueta="kg canal" />
      </div>
      <div className="flex flex-1 flex-wrap content-start gap-1.5 p-4 pb-3">
        {visibles.map((o) => (
          <span key={o.id} className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] font-medium tabular-nums" title={`${fmtFecha(o.date)} · ${o.guias.join(', ')}`}>
            OB{o.reference} <span className="text-muted-foreground">· {o.animales}</span>
          </span>
        ))}
        {g.ordenes.length > visibles.length && <span className="px-1 py-0.5 text-[11px] font-medium text-muted-foreground">+{g.ordenes.length - visibles.length} más</span>}
      </div>
      <div className="flex items-center gap-2 border-t border-border px-4 py-3">
        <span className="flex-1 text-xs text-muted-foreground tabular-nums">{primera === ultima ? fmtCorta(primera) : `${fmtCorta(primera)} – ${fmtCorta(ultima)}`}</span>
        {puedeLiquidar && (
          <Button type="button" onClick={onLiquidar} className="h-9 gap-1.5">
            Liquidar <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

function Dato({ valor, etiqueta }: { valor: string; etiqueta: string }) {
  return (
    <div className="min-w-0 px-2">
      <p className="truncate text-base font-bold tabular-nums">{valor}</p>
      <p className="text-[11px] text-muted-foreground">{etiqueta}</p>
    </div>
  );
}

/** Elegir qué órdenes del proveedor entran (todas marcadas) y crear la liquidación. */
function NuevaLiquidacionDialog({ grupo, onCerrar }: { grupo: Grupo; onCerrar: () => void }) {
  const navigate = useNavigate();
  const crear = useCrearLiquidacion();
  const [sel, setSel] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const elegidas = grupo.ordenes.filter((o) => sel.has(o.id));
  const codigo = `LI-${elegidas.map((o) => o.reference).sort((a, b) => a - b).join('-')}`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !crear.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [crear.isPending, onCerrar]);

  const alternar = (id: string) => setSel((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const enviar = async () => {
    setError(null);
    try {
      const r = await crear.mutateAsync([...sel]);
      navigate(`${RUTA_LIQUIDACIONES}/${r.id}`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo crear la liquidación.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !crear.isPending && onCerrar()}>
      <div role="dialog" aria-modal aria-label={`Nueva liquidación de ${grupo.proveedor}`} className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-start gap-3 border-b border-border p-5">
          <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white', colorDe(grupo.clave))}>{iniciales(grupo.proveedor)}</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-muted-foreground">Nueva liquidación</p>
            <h2 className="truncate text-lg font-semibold">{grupo.proveedor}</h2>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-9')} disabled={crear.isPending}>
            <X className="size-5" />
          </button>
        </div>
        <div className="flex items-center justify-between px-5 pt-4 text-xs text-muted-foreground">
          <span>Marca las órdenes que vas a liquidar.</span>
          <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSel(sel.size === grupo.ordenes.length ? new Set() : new Set(grupo.ordenes.map((o) => o.id)))}>
            {sel.size === grupo.ordenes.length ? 'Desmarcar todas' : 'Marcar todas'}
          </button>
        </div>
        <ul className="scrollbar-app min-h-0 flex-1 space-y-2 overflow-y-auto p-5 pt-3">
          {grupo.ordenes.map((o) => {
            const marcada = sel.has(o.id);
            return (
              <li key={o.id}>
                <button type="button" onClick={() => alternar(o.id)} className={cn('flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors', marcada ? 'border-primary/50 bg-primary/5' : 'border-border hover:bg-accent/50')}>
                  <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md border', marcada ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background')}>{marcada && <Check className="size-3.5" />}</span>
                  <span className="w-16 font-semibold tabular-nums">OB{o.reference}</span>
                  <span className="w-20 text-sm text-muted-foreground tabular-nums">{fmtCorta(o.date)}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{o.guias.join(', ')}</span>
                  <span className="text-sm tabular-nums">
                    <b>{o.animales}</b> <span className="text-muted-foreground">anim.</span>
                  </span>
                  <span className="w-24 text-right text-sm tabular-nums">{fmtKg(o.kgCanal)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-3 border-t border-border bg-muted/30 p-5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold tabular-nums">{elegidas.length ? codigo : 'Ninguna orden marcada todavía'}</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {elegidas.length} {elegidas.length === 1 ? 'orden' : 'órdenes'} · {elegidas.reduce((s, o) => s + o.animales, 0)} animales · {fmtKg(elegidas.reduce((s, o) => s + o.kgCanal, 0))} en canal
            </p>
            {error && (
              <p role="alert" className="mt-1 text-xs font-medium text-destructive">
                {error}
              </p>
            )}
          </div>
          <Button type="button" onClick={() => void enviar()} disabled={!sel.size || crear.isPending} className="h-11 px-5 text-base">
            {crear.isPending ? <LoaderCircle className="animate-spin" /> : <Calculator />} Empezar a liquidar
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Tablero ───────────────────────── */

function Tablero({ filas, cargando, error }: { filas: FilaLiquidacion[]; cargando: boolean; error: boolean }) {
  if (cargando)
    return (
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-80 animate-pulse rounded-2xl bg-muted/60" />
        ))}
      </div>
    );
  if (error) return <Card className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las liquidaciones.</Card>;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      {(Object.keys(ESTADOS) as EstadoLiquidacion[]).map((e) => {
        const col = filas.filter((f) => f.estado === e);
        const total = col.reduce((s, f) => s + (f.costo ?? 0), 0);
        return (
          <section key={e} className={cn('flex flex-col rounded-2xl border border-border', ESTADOS[e].suave)}>
            <header className="flex items-center gap-2 px-4 py-3">
              <span className={cn('size-2.5 rounded-full', ESTADOS[e].punto)} />
              <h2 className="flex-1 text-sm font-semibold">{ESTADOS[e].label}</h2>
              <span className="text-xs text-muted-foreground tabular-nums">{col.length ? fmtPesosCorto(total) : ''}</span>
              <span className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold tabular-nums shadow-sm">{col.length}</span>
            </header>
            <div className="scrollbar-app flex max-h-[68vh] flex-col gap-2.5 overflow-y-auto px-3 pb-3">
              {col.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">{e === 'pendiente' ? 'Sin liquidaciones abiertas. Empieza desde "Por liquidar".' : e === 'liquidado' ? 'Nada esperando a SIESA.' : 'Aún no hay liquidaciones en SIESA.'}</p>
              ) : (
                col.map((f) => <TarjetaLiquidacion key={f.id} f={f} />)
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function TarjetaLiquidacion({ f }: { f: FilaLiquidacion }) {
  return (
    <Link to={`${RUTA_LIQUIDACIONES}/${f.id}`} className="group relative block overflow-hidden rounded-xl border border-border bg-card p-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md">
      <span className={cn('absolute inset-y-0 left-0 w-1', ESTADOS[f.estado].banda)} />
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold tabular-nums" title={f.codigo}>
            {f.codigo}
          </p>
          <p className="truncate text-xs text-muted-foreground">{f.proveedor}</p>
        </div>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
      </div>
      <div className="mt-2.5 flex items-end justify-between gap-2">
        <div>
          <p className={cn('text-lg leading-tight font-bold tabular-nums', f.estado === 'pendiente' && 'text-foreground/70')}>{fmtPesos(f.costo)}</p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {f.animales} animales{f.costoKgCaliente ? ` · ${fmtPesos(f.costoKgCaliente)}/kg` : ''}
          </p>
        </div>
        <p className="text-right text-[11px] text-muted-foreground tabular-nums">{f.desde ? (f.desde === f.hasta ? fmtCorta(f.desde) : `${fmtCorta(f.desde)} – ${fmtCorta(f.hasta!)}`) : ''}</p>
      </div>
      {f.estado === 'pendiente' && f.costo == null && <p className="mt-2 text-[11px] font-medium text-amber-700">Faltan pesos o precios</p>}
      {f.siesaDocumento && <p className="mt-2 text-[11px] font-medium text-sky-700">Documento SIESA {f.siesaDocumento}</p>}
      {f.estado === 'liquidado' && f.siesaError && (
        <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-destructive" title={f.siesaError}>
          <CircleAlert className="size-3.5" /> Falló la carga a SIESA
        </p>
      )}
    </Link>
  );
}

/* ───────────────────────── Configuración ───────────────────────── */

const CAMPOS_TARIFA = [
  ['sacrificioAnimal', 'Sacrificio por animal', '$', 0],
  ['retomaAnimal', 'Retoma por animal', '$', 0],
  ['viscerasAnimal', 'Vísceras por animal', '$', 0],
  ['pielKg', 'Piel · precio por kg', '$', 0],
  ['grasaKgAnimal', 'Grasa · kg por animal', 'kg', 2],
  ['grasaPrecioKg', 'Grasa · precio por kg', '$', 0],
] as const;

function ConfigDialog({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const { data } = useConfigLiquidacion();
  const guardar = useGuardarConfig();
  const puede = usePuede(RUTA_LIQUIDACIONES);
  const [v, setV] = useState<Partial<Record<keyof ConfigLiquidacion, number | null>>>({});
  const [clientes, setClientes] = useState('');
  const [base, setBase] = useState<BaseCompra>('finca');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto || !data) return;
    setV({ ...Object.fromEntries(CAMPOS_TARIFA.map(([k]) => [k, data[k]])), mermaFrioPct: data.mermaFrioPct });
    setClientes(data.clientesPropios.join('\n'));
    setBase(data.baseDefecto);
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, data]);

  if (!abierto) return null;
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await guardar.mutateAsync({
        ...Object.fromEntries(CAMPOS_TARIFA.map(([k]) => [k, v[k] ?? 0])),
        mermaFrioPct: v.mermaFrioPct ?? 0,
        baseDefecto: base,
        clientesPropios: clientes.split('\n').map((c) => c.trim()).filter(Boolean),
      });
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la configuración.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="lq-config-titulo" className="scrollbar-app max-h-full w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Settings2 className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="lq-config-titulo" className="text-base font-semibold">
              Configuración estándar
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Estándar para todos los proveedores. Cada proveedor puede tener sus propias tarifas desde el botón de ajustes de su tarjeta. Las liquidaciones ya creadas conservan las suyas.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </div>
        {!data ? (
          <div className="flex h-32 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            {CAMPOS_TARIFA.map(([k, label, unidad, dec]) => (
              <Campo key={k} etiqueta={label} htmlFor={`cfg-${k}`}>
                <NumeroInput id={`cfg-${k}`} value={v[k] ?? null} decimales={dec} prefijo={unidad === '$' ? '$' : undefined} sufijo={unidad === 'kg' ? 'kg' : undefined} disabled={!puede('editar')} onChange={(n) => setV((s) => ({ ...s, [k]: n }))} />
              </Campo>
            ))}
            <Campo etiqueta="Merma para estimar el frío" htmlFor="cfg-merma">
              <NumeroInput id="cfg-merma" value={v.mermaFrioPct ?? null} decimales={2} sufijo="%" disabled={!puede('editar')} onChange={(n) => setV((s) => ({ ...s, mermaFrioPct: n }))} />
            </Campo>
            <Campo etiqueta="Base de compra por defecto" htmlFor="cfg-base" className="sm:col-span-2">
              <Select id="cfg-base" value={base} disabled={!puede('editar')} onChange={(e) => setBase(e.target.value as BaseCompra)}>
                {BASES.map((b) => (
                  <option key={b} value={b}>
                    {NOMBRE_BASE[b]}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo etiqueta="Clientes propios (uno por línea)" htmlFor="cfg-clientes" className="sm:col-span-3">
              <textarea id="cfg-clientes" rows={3} value={clientes} disabled={!puede('editar')} onChange={(e) => setClientes(e.target.value.toUpperCase())} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" />
            </Campo>
            <p className="text-xs text-muted-foreground sm:col-span-3">
              Solo se liquidan las órdenes de estos clientes. Conexión con SIESA: {data.siesaConfigurado ? <b className="text-emerald-700">configurada</b> : <b className="text-amber-700">pendiente (se registra el documento a mano)</b>}.
            </p>
            {error && (
              <p role="alert" className="text-sm font-medium text-destructive sm:col-span-3">
                {error}
              </p>
            )}
          </div>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar}>
            Cancelar
          </Button>
          {puede('editar') && (
            <Button type="submit" disabled={guardar.isPending || !data}>
              {guardar.isPending && <LoaderCircle className="animate-spin" />} Guardar
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

/* ───────────────────────── Configuración por proveedor ───────────────────────── */

const fmtEstandar = (n: number, unidad: string) => (unidad === '$' ? fmtPesos(n) : `${n.toLocaleString('es-CO', { maximumFractionDigits: 2 })} kg`);

/** Lo que un proveedor tiene distinto del estándar; lo que se deja en blanco usa el estándar. */
function ConfigProveedorDialog({ proveedor, onCerrar }: { proveedor: string; onCerrar: () => void }) {
  const { data, isLoading } = useConfigProveedor(proveedor);
  const guardar = useGuardarConfigProveedor();
  const puede = usePuede(RUTA_LIQUIDACIONES);
  const editable = puede('editar');
  // En los campos va el valor con el que se liquida (el propio o el estándar); es propio solo si difiere.
  const [v, setV] = useState<PropiosProveedor | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data) setV({ ...data.efectivo });
  }, [data]);
  const esPropio = (k: keyof PropiosProveedor) => !!data && !!v && v[k] != null && v[k] !== data.estandar[k];
  const alEstandar = () => data && setV({ ...data.estandar });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [guardar.isPending, onCerrar]);

  const cambiados = v ? CAMPOS_TARIFA.filter(([k]) => esPropio(k)).length + (esPropio('baseDefecto') ? 1 : 0) : 0;
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v) return;
    setError(null);
    try {
      const propios = Object.fromEntries((Object.keys(v) as (keyof PropiosProveedor)[]).map((k) => [k, esPropio(k) ? v[k] : null])) as PropiosProveedor;
      await guardar.mutateAsync({ proveedor, ...propios });
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron guardar las tarifas del proveedor.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-label={`Tarifas de ${proveedor}`} className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-start gap-3 border-b border-border p-5">
          <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white', colorDe(normalizar(proveedor)))}>{iniciales(proveedor)}</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-muted-foreground">Tarifas del proveedor</p>
            <h2 className="truncate text-lg font-semibold">{proveedor}</h2>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-9')} disabled={guardar.isPending}>
            <X className="size-5" />
          </button>
        </div>

        {isLoading || !data || !v ? (
          <div className="flex h-48 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : (
          <div className="scrollbar-app min-h-0 flex-1 overflow-y-auto p-5">
            <p className="text-sm text-muted-foreground">Vienen las tarifas estándar; cambia solo lo que este proveedor tiene distinto. Aplica a sus liquidaciones nuevas.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {CAMPOS_TARIFA.map(([k, label, unidad, dec]) => {
                const propio = esPropio(k);
                return (
                  <div key={k} className={cn('rounded-xl border p-3 transition-colors', propio ? 'border-primary/50 bg-primary/5' : 'border-border')}>
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="flex-1 text-xs font-semibold text-muted-foreground">{label}</span>
                      {propio ? <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">Propio</span> : <span className="text-[10px] font-medium text-muted-foreground">Estándar</span>}
                    </div>
                    <NumeroInput value={v[k]} decimales={dec} prefijo={unidad === '$' ? '$' : undefined} sufijo={unidad === 'kg' ? 'kg' : undefined} placeholder={data.estandar[k].toLocaleString('es-CO', { maximumFractionDigits: dec })} disabled={!editable} onChange={(n) => setV({ ...v, [k]: n })} onBlur={() => v[k] == null && setV((s) => (s ? { ...s, [k]: data.estandar[k] } : s))} aria-label={label} />
                    <p className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="flex-1">Estándar: {fmtEstandar(data.estandar[k], unidad)}</span>
                      {propio && editable && (
                        <button type="button" className="font-medium text-primary hover:underline" onClick={() => setV({ ...v, [k]: data.estandar[k] })}>
                          Usar estándar
                        </button>
                      )}
                    </p>
                  </div>
                );
              })}
              <div className={cn('rounded-xl border p-3 sm:col-span-2', esPropio('baseDefecto') ? 'border-primary/50 bg-primary/5' : 'border-border')}>
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="flex-1 text-xs font-semibold text-muted-foreground">Base de compra con la que se arranca</span>
                  {esPropio('baseDefecto') ? <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">Propio</span> : <span className="text-[10px] font-medium text-muted-foreground">Estándar</span>}
                </div>
                <Select value={v.baseDefecto ?? data.estandar.baseDefecto} disabled={!editable} onChange={(e) => setV({ ...v, baseDefecto: e.target.value as BaseCompra })} aria-label="Base de compra">
                  {BASES.map((b) => (
                    <option key={b} value={b}>
                      {NOMBRE_BASE[b]}
                      {b === data.estandar.baseDefecto ? ' (estándar)' : ''}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm font-medium text-destructive">
                {error}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/30 px-5 py-4">
          <span className="flex-1 text-xs text-muted-foreground">{cambiados ? `${cambiados} ${cambiados === 1 ? 'valor propio' : 'valores propios'}; lo demás es el estándar.` : 'Usa todo el estándar.'}</span>
          {editable && v && cambiados > 0 && (
            <Button type="button" variant="ghost" onClick={alEstandar}>
              <RotateCcw /> Todo al estándar
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onCerrar} disabled={guardar.isPending}>
            Cancelar
          </Button>
          {editable && (
            <Button type="submit" disabled={guardar.isPending || !v}>
              {guardar.isPending && <LoaderCircle className="animate-spin" />} Guardar
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}