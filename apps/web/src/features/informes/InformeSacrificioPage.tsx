import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Beef, CalendarDays, Clock, Filter, Keyboard, ListOrdered, LoaderCircle, Minus, Scale, Search, TrendingDown, TrendingUp, Trophy, Users } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero, fmtPct } from '@/features/dashboard/formato';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { useInformeSacrificio, type FilaSacrificio, type FiltroSacrificio, type InformeSacrificio } from './api';
import { generarListaSacrificioExcel, generarListaSacrificioPdf, rankingProveedores, serieDiaria, totalesLista } from './sacrificio-lista-export';
import type { HojaSacrificio } from './sacrificio-excel';
import { VistaHoja } from './VistaHoja';

/* 02.0 Informe sacrificio: panel del periodo (reses, kg canal, rendimiento, peso en pie promedio
 * con variación contra el periodo anterior), rendimiento por día, ranking de proveedores/fincas y
 * la lista de órdenes de beneficio con semáforo de rendimiento (contra el histórico del
 * proveedor) y avisos de datos incompletos. Filtros rápidos, búsqueda, orden por columna,
 * exportación de la lista y vista en tarjetas para el celular. Solo hasta Canal Caliente. */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const sumarDias = (f: string, n: number) => {
  const [y, m, d] = f.split('-').map(Number);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const inicioMesLocal = () => `${hoyLocal().slice(0, 7)}-01`;
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const FILTRO_KEY = 'sigpro.informe-sacrificio.filtro';

const kg = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const fmtKgs = (n: number) => (n ? `${kg.format(n)} kg` : '—');
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const fmtDiaCorto = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short' }).format(new Date(y, m - 1, d)).replace('.', '');
};

const ESTADO: Record<string, { texto: string; clase: string }> = {
  activo: { texto: 'Activa', clase: 'bg-amber-100 text-amber-800' },
  procesado: { texto: 'Procesada', clase: 'bg-primary/10 text-primary' },
  anulado: { texto: 'Anulada', clase: 'bg-destructive/10 text-destructive' },
};

/** Semáforo del rendimiento: contra el histórico del proveedor; sin histórico, contra 52–60 %. */
function semaforo(f: FilaSacrificio): { nivel: 'ok' | 'aviso' | 'alerta' | 'na'; texto: string } {
  if (f.rendimiento == null) return { nivel: 'na', texto: 'Sin rendimiento: faltan pesos en pie o canales.' };
  const ref = f.referenciaProveedor;
  if (ref) {
    const dif = f.rendimiento - ref.rendimiento;
    const texto = `${f.rendimiento.toFixed(1)} % frente a ${ref.rendimiento.toFixed(1)} % histórico de ${f.proveedor} (${ref.ordenes} ${ref.ordenes === 1 ? 'orden' : 'órdenes'} en 120 días): ${dif >= 0 ? '+' : ''}${dif.toFixed(1)} puntos.`;
    return { nivel: Math.abs(dif) <= 1.5 ? 'ok' : Math.abs(dif) <= 3 ? 'aviso' : 'alerta', texto };
  }
  const texto = `${f.rendimiento.toFixed(1)} % (sin histórico del proveedor; rango normal 52–60 %).`;
  return { nivel: f.rendimiento >= 52 && f.rendimiento <= 60 ? 'ok' : f.rendimiento >= 48 && f.rendimiento <= 64 ? 'aviso' : 'alerta', texto };
}
const CLASE_SEMAFORO = { ok: 'bg-emerald-100 text-emerald-800', aviso: 'bg-amber-100 text-amber-900', alerta: 'bg-red-100 text-red-800', na: 'bg-muted text-muted-foreground' } as const;

/** Avisos de datos incompletos o dudosos de una orden. */
function avisos(f: FilaSacrificio) {
  const out: { icono: typeof AlertTriangle; texto: string; grave: boolean }[] = [];
  if (f.sacrificados < f.animales && f.estado !== 'activo') out.push({ icono: AlertTriangle, texto: `${f.animales - f.sacrificados} sin sacrificar`, grave: true });
  if (f.pieles < f.sacrificados) out.push({ icono: AlertTriangle, texto: `${f.sacrificados - f.pieles} ${f.sacrificados - f.pieles === 1 ? 'piel' : 'pieles'} sin pesar`, grave: !f.pielesCerrada });
  if (f.conCanal < f.sacrificados) out.push({ icono: Scale, texto: `${f.sacrificados - f.conCanal} ${f.sacrificados - f.conCanal === 1 ? 'canal' : 'canales'} sin pesar`, grave: !f.cerrada });
  if (f.horasAbierta != null && f.horasAbierta >= 24) out.push({ icono: Clock, texto: `Abierta hace ${f.horasAbierta >= 48 ? `${Math.floor(f.horasAbierta / 24)} días` : `${f.horasAbierta} h`}`, grave: false });
  if (f.digitadaPosterior) out.push({ icono: Keyboard, texto: 'Digitada después (ráfaga en Box o Canal Caliente): el rendimiento por animal es estimado', grave: false });
  return out;
}

type Columna = 'ob' | 'fecha' | 'proveedor' | 'animales' | 'sacrificados' | 'piezas' | 'kgPie' | 'kgCanal' | 'rendimiento';
const VALOR: Record<Columna, (f: FilaSacrificio) => number | string> = {
  ob: (f) => f.ob,
  fecha: (f) => f.fecha,
  proveedor: (f) => f.proveedor ?? '',
  animales: (f) => f.animales,
  sacrificados: (f) => f.sacrificados,
  piezas: (f) => f.piezas,
  kgPie: (f) => f.kgPie,
  kgCanal: (f) => f.kgCanal,
  rendimiento: (f) => f.rendimiento ?? -1,
};

function filtroGuardado(): FiltroSacrificio {
  try {
    const g = JSON.parse(localStorage.getItem(FILTRO_KEY) ?? '') as FiltroSacrificio;
    if (ES_FECHA.test(g.desde) && ES_FECHA.test(g.hasta)) return { desde: g.desde, hasta: g.hasta, cliente: g.cliente ?? '' };
  } catch {
    /* sin filtro guardado */
  }
  return { desde: inicioMesLocal(), hasta: hoyLocal(), cliente: '' };
}

export function InformeSacrificioPage() {
  const [borrador, setBorrador] = useState<FiltroSacrificio>(filtroGuardado);
  const [filtro, setFiltro] = useState<FiltroSacrificio>(borrador);
  const { data, isLoading, isFetching, isError } = useInformeSacrificio(filtro);
  const { user } = useAuth();
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;
  useEffect(() => localStorage.setItem(FILTRO_KEY, JSON.stringify(filtro)), [filtro]);

  const aplicar = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (puedeFiltrar) setFiltro({ ...borrador });
  };
  const rapido = (desde: string, hasta: string) => {
    const f = { ...borrador, desde, hasta };
    setBorrador(f);
    setFiltro(f);
  };
  const hoy = hoyLocal();
  const lunes = sumarDias(hoy, -((new Date().getDay() + 6) % 7));
  const mesAnterior = (() => {
    const [y, m] = hoy.split('-').map(Number);
    const ini = new Date(y, m - 2, 1);
    const fin = new Date(y, m - 1, 0);
    const f = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    return [f(ini), f(fin)] as const;
  })();
  const RAPIDOS: { texto: string; desde: string; hasta: string }[] = [
    { texto: 'Hoy', desde: hoy, hasta: hoy },
    { texto: 'Ayer', desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, -1) },
    { texto: 'Esta semana', desde: lunes, hasta: hoy },
    { texto: 'Este mes', desde: inicioMesLocal(), hasta: hoy },
    { texto: 'Mes anterior', desde: mesAnterior[0], hasta: mesAnterior[1] },
  ];

  // Búsqueda dentro del resultado: OB, guía, proveedor, finca o cliente.
  const [busqueda, setBusqueda] = useState('');
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean }>({ col: 'fecha', asc: false });
  const ordenar = (col: Columna) => setOrden((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: col === 'proveedor' }));
  const todas = data?.filas ?? [];
  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const base = q
      ? todas.filter((f) => `ob${f.ob}`.includes(q) || String(f.ob) === q || f.guias.some((g) => g.toLowerCase().includes(q)) || (f.proveedor ?? '').toLowerCase().includes(q) || (f.procedencia ?? '').toLowerCase().includes(q) || f.cliente.toLowerCase().includes(q))
      : todas;
    const v = VALOR[orden.col];
    return [...base].sort((a, b) => {
      const x = v(a), y = v(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
      return (orden.asc ? c : -c) || b.fecha.localeCompare(a.fecha) || b.ob - a.ob;
    });
  }, [todas, busqueda, orden]);
  const esCodigoAnimal = /^\d{8}$/.test(busqueda.trim());

  const total = totalesLista(filas);
  const totalPeriodo = totalesLista(todas);
  const serie = useMemo(() => serieDiaria(todas), [todas]);
  const ranking = useMemo(() => rankingProveedores(todas), [todas]);

  // Exportación de la lista (Excel / PDF) con vista previa.
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrar = () => {
    setDocumento((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  };
  const exportar = async (tipo: 'excel' | 'pdf') => {
    if (!data) return;
    setGenerando(true);
    try {
      const informe: InformeSacrificio = { ...data, filas };
      const operario = user?.fullName ?? '';
      const r = tipo === 'excel' ? await generarListaSacrificioExcel(informe, operario) : await generarListaSacrificioPdf(informe, operario);
      setDocumento({ ...r, titulo: `Informe de sacrificio · ${fmtFecha(data.desde)} al ${fmtFecha(data.hasta)}${tipo === 'excel' ? ' · Excel' : ''}` });
    } finally {
      setGenerando(false);
    }
  };

  const Th = ({ col, children, className }: { col?: Columna; children: React.ReactNode; className?: string }) => (
    <th className={cn(col && 'cursor-pointer select-none hover:text-foreground', className)} onClick={col ? () => ordenar(col) : undefined} aria-sort={col && orden.col === col ? (orden.asc ? 'ascending' : 'descending') : undefined}>
      <span className="inline-flex items-center gap-1">
        {children}
        {col && (orden.col === col ? orden.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />)}
      </span>
    </th>
  );

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando informe…'} contenido={documento?.hoja ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrar} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <ListOrdered className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">Informe sacrificio</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Órdenes de beneficio</h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Exportar la lista" className="-mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Lista de órdenes en PDF (con el panel del periodo y el ranking)" aria-label="Lista en PDF" onClick={() => void exportar('pdf')} disabled={!filas.length || generando} className={cn(botonIcono, !filas.length && 'cursor-default text-muted-foreground/60 hover:bg-transparent')}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title="Lista de órdenes en Excel" aria-label="Lista en Excel" onClick={() => void exportar('excel')} disabled={!filas.length || generando} className={cn(botonIcono, !filas.length && 'cursor-default text-muted-foreground/60 hover:bg-transparent')}>
            <IconoArchivo letra="X" />
          </button>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form onSubmit={aplicar} className="flex flex-wrap items-end gap-3">
          <div className="flex basis-full flex-wrap gap-1.5">
            {RAPIDOS.map((r) => {
              const activo = filtro.desde === r.desde && filtro.hasta === r.hasta;
              return (
                <button key={r.texto} type="button" onClick={() => rapido(r.desde, r.hasta)} className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors', activo ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground')}>
                  {r.texto}
                </button>
              );
            })}
          </div>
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
            <label htmlFor="filtro-cliente" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((c) => ({ value: c, label: c }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-72 lg:w-80" />
          </div>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          <label className="relative ml-auto flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Search className="size-3.5" /> Buscar en el resultado
            </span>
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="OB, guía, proveedor, finca o código de animal" className="w-full sm:w-72" />
          </label>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
          {!fechasCompletas && <p className="basis-full text-xs text-muted-foreground">Completa las dos fechas para filtrar.</p>}
          {esCodigoAnimal && (
            <p className="basis-full text-xs">
              ¿Buscas el animal <b>{busqueda.trim()}</b>?{' '}
              <Link to={`/recibo-materia-prima/consultar-animal?codigo=${busqueda.trim()}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                Ver su trazabilidad completa →
              </Link>
            </p>
          )}
        </form>
      </Card>

      {data && todas.length > 0 && (
        <>
          <Panel data={data} total={totalPeriodo} />
          <div className="grid gap-5 lg:grid-cols-5">
            <Card className="p-4 lg:col-span-3">
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">Rendimiento por día</h2>
                <span className="text-xs text-muted-foreground">línea: rendimiento · barras: reses · franja: ±1.5 puntos del promedio</span>
              </div>
              <GraficaDiaria serie={serie} promedio={totalPeriodo.rendimiento} />
            </Card>
            <Card className="overflow-hidden lg:col-span-2">
              <div className="flex items-center gap-2 px-4 pt-4">
                <Trophy className="size-4 text-amber-500" />
                <h2 className="text-sm font-semibold">Ranking de proveedores y fincas</h2>
              </div>
              <Ranking ranking={ranking} />
            </Card>
          </div>
        </>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar el informe. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {todas.length ? (
              <>Ninguna orden coincide con “{busqueda}”.</>
            ) : (
              <>
                Sin órdenes de beneficio entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
                {filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas.
              </>
            )}
          </p>
        ) : (
          <>
            {/* Celular: tarjetas */}
            <ul className="divide-y divide-border md:hidden">
              {filas.map((f) => (
                <TarjetaOB key={f.ob} f={f} />
              ))}
              <li className="flex items-center justify-between px-4 py-3 text-xs font-semibold">
                <span>
                  {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                </span>
                <span>
                  {fmtEntero(total.sacrificados)} reses · {fmtKgs(total.kgCanal)} · {fmtPct(total.rendimiento)}
                </span>
              </li>
            </ul>
            {/* Escritorio: tabla */}
            <div className="scrollbar-app hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                    <Th col="ob">OB No.</Th>
                    <Th col="fecha">Fec. de proceso</Th>
                    <Th>Cliente</Th>
                    <Th col="proveedor">Proveedor</Th>
                    <Th>Procedencia</Th>
                    <Th>Guía</Th>
                    <Th col="animales">N.º animales</Th>
                    <Th col="sacrificados">N.º sacrificados</Th>
                    <Th col="piezas">N.º canales</Th>
                    <Th col="kgPie">Total peso pie</Th>
                    <Th col="kgCanal">Total peso canal</Th>
                    <Th col="rendimiento">Rend.</Th>
                    <Th>Avisos</Th>
                    <Th>Estado</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filas.map((f) => (
                    <FilaOS key={f.ob} f={f} />
                  ))}
                </tbody>
                <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                  <tr className="text-center tabular-nums [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2.5">
                    <td colSpan={6} className="text-left">
                      {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                      {busqueda.trim() && todas.length !== filas.length ? ` (de ${fmtEntero(todas.length)})` : ''}
                    </td>
                    <td>{fmtEntero(total.animales)}</td>
                    <td>{fmtEntero(total.sacrificados)}</td>
                    <td>{fmtEntero(total.piezas)}</td>
                    <td>{fmtKgs(total.kgPie)}</td>
                    <td>{fmtKgs(total.kgCanal)}</td>
                    <td>{fmtPct(total.rendimiento)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------- Panel ---------------------------------- */

function Variacion({ actual, anterior, unidad = '', puntos = false, invertir = false }: { actual: number | null; anterior: number | null; unidad?: string; puntos?: boolean; invertir?: boolean }) {
  if (actual == null || anterior == null || (!puntos && anterior === 0)) return <span className="text-xs text-muted-foreground">sin periodo anterior</span>;
  const dif = puntos ? actual - anterior : ((actual - anterior) / anterior) * 100;
  const sube = dif > 0.05, baja = dif < -0.05;
  const bueno = invertir ? baja : sube;
  const Icono = sube ? TrendingUp : baja ? TrendingDown : Minus;
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', sube || baja ? (bueno ? 'text-emerald-700' : 'text-red-700') : 'text-muted-foreground')}>
      <Icono className="size-3.5" />
      {dif > 0 ? '+' : ''}
      {dif.toFixed(1)}
      {puntos ? ' pts' : ' %'}
      {unidad}
      <span className="font-normal text-muted-foreground"> vs periodo anterior</span>
    </span>
  );
}

function Panel({ data, total }: { data: InformeSacrificio; total: ReturnType<typeof totalesLista> }) {
  const ant = data.anterior;
  const pepProm = total.sacrificados ? total.kgPie / total.sacrificados : null;
  const antPepProm = ant.reses ? ant.kgPie / ant.reses : null;
  const tarjetas = [
    { icono: Beef, titulo: 'Reses sacrificadas', valor: fmtEntero(total.sacrificados), sub: `${fmtEntero(total.ordenes)} ${total.ordenes === 1 ? 'orden' : 'órdenes'}`, var: <Variacion actual={total.sacrificados} anterior={ant.reses} /> },
    { icono: Scale, titulo: 'Total peso canal', valor: fmtKgs(total.kgCanal), sub: `${fmtKgs(total.kgPie)} en pie`, var: <Variacion actual={total.kgCanal} anterior={ant.kgCanal} /> },
    { icono: TrendingUp, titulo: 'Rendimiento promedio', valor: fmtPct(total.rendimiento), sub: `piel ${total.kgPie ? ((total.kgPiel / total.kgPie) * 100).toFixed(1) : '—'} % del peso en pie`, var: <Variacion actual={total.rendimiento} anterior={ant.rendimiento} puntos /> },
    { icono: Users, titulo: 'Peso promedio en pie', valor: pepProm ? `${kg.format(pepProm)} kg` : '—', sub: total.sacrificados ? `canal ${kg.format(total.kgCanal / total.sacrificados)} kg por res` : '—', var: <Variacion actual={pepProm} anterior={antPepProm} /> },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tarjetas.map((t) => (
        <Card key={t.titulo} className="flex flex-col gap-1 p-4">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t.titulo}
            <t.icono className="size-4" />
          </div>
          <div className="text-3xl font-bold tabular-nums tracking-tight">{t.valor}</div>
          <div className="text-xs text-muted-foreground">{t.sub}</div>
          {t.var}
        </Card>
      ))}
      <p className="text-[11px] text-muted-foreground sm:col-span-2 xl:col-span-4">
        Periodo anterior: {fmtFecha(ant.desde)} al {fmtFecha(ant.hasta)} · {fmtEntero(ant.reses)} reses · {fmtKgs(ant.kgCanal)} · {fmtPct(ant.rendimiento)}
      </p>
    </div>
  );
}

function GraficaDiaria({ serie, promedio }: { serie: ReturnType<typeof serieDiaria>; promedio: number | null }) {
  if (!serie.length) return <p className="py-8 text-center text-sm text-muted-foreground">Sin datos.</p>;
  const datos = serie.map((d) => ({ ...d, dia: fmtDiaCorto(d.fecha) }));
  const rnds = serie.map((d) => d.rendimiento).filter((x): x is number => x != null);
  const min = Math.floor(Math.min(...rnds, promedio ?? 99) - 3);
  const max = Math.ceil(Math.max(...rnds, promedio ?? 0) + 3);
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={datos} margin={{ top: 8, right: 8, bottom: 0, left: -10 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
          <YAxis yAxisId="reses" tick={{ fontSize: 11 }} allowDecimals={false} />
          <YAxis yAxisId="rnd" orientation="right" domain={[min, max]} tick={{ fontSize: 11 }} unit="%" width={44} />
          {promedio != null && <ReferenceArea yAxisId="rnd" y1={promedio - 1.5} y2={promedio + 1.5} fill="#10b981" fillOpacity={0.08} />}
          <Tooltip
            formatter={(v: number, n: string) => (n === 'Rendimiento' ? [`${v.toFixed(1)} %`, n] : [fmtEntero(v), n])}
            labelFormatter={(l, p) => {
              const d = p?.[0]?.payload as (typeof datos)[number] | undefined;
              return d ? `${fmtFecha(d.fecha)} · ${d.ordenes} ${d.ordenes === 1 ? 'orden' : 'órdenes'} · ${kg.format(d.kgCanal)} kg canal` : String(l);
            }}
            contentStyle={{ fontSize: 12 }}
          />
          <Bar yAxisId="reses" dataKey="reses" name="Reses" fill="#cbd5e1" radius={[4, 4, 0, 0]} maxBarSize={36} />
          <Line yAxisId="rnd" type="monotone" dataKey="rendimiento" name="Rendimiento" stroke="#006b5b" strokeWidth={2.5} dot={{ r: 4, fill: '#006b5b' }} connectNulls />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Ranking({ ranking }: { ranking: ReturnType<typeof rankingProveedores> }) {
  if (!ranking.length) return <p className="px-4 py-8 text-center text-sm text-muted-foreground">Sin proveedores en el periodo.</p>;
  const maxRnd = Math.max(...ranking.map((r) => r.rendimiento ?? 0));
  return (
    <div className="scrollbar-app max-h-72 overflow-auto px-2 pb-2">
      <table className="w-full text-sm">
        <thead className="text-left text-[11px] uppercase text-muted-foreground">
          <tr className="[&>th]:px-2 [&>th]:py-1.5 [&>th]:font-semibold">
            <th>#</th>
            <th>Proveedor · finca</th>
            <th className="text-right">Reses</th>
            <th className="text-right">Pie prom.</th>
            <th className="text-right">Canal prom.</th>
            <th className="text-right">Rend.</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {ranking.map((r, i) => (
            <tr key={`${r.proveedor}|${r.finca}`} className="tabular-nums [&>td]:px-2 [&>td]:py-1.5">
              <td className="font-semibold text-muted-foreground">{i + 1}</td>
              <td>
                <div className="font-medium leading-tight">{r.proveedor}</div>
                <div className="text-xs text-muted-foreground">
                  {r.finca ?? '—'} · {r.ordenes} {r.ordenes === 1 ? 'orden' : 'órdenes'}
                </div>
              </td>
              <td className="text-right">{fmtEntero(r.reses)}</td>
              <td className="text-right">{r.pepProm ? `${kg.format(r.pepProm)} kg` : '—'}</td>
              <td className="text-right">{r.pecProm ? `${kg.format(r.pecProm)} kg` : '—'}</td>
              <td className="text-right">
                <div className="flex items-center justify-end gap-2">
                  <div className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-muted xl:block">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${r.rendimiento && maxRnd ? (r.rendimiento / maxRnd) * 100 : 0}%` }} />
                  </div>
                  <span className="font-semibold">{r.rendimiento == null ? '—' : `${r.rendimiento.toFixed(1)} %`}</span>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------- Filas ---------------------------------- */

function Avisos({ f }: { f: FilaSacrificio }) {
  const lista = avisos(f);
  if (!lista.length) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1">
      {lista.map((a, i) => (
        <span key={i} title={a.texto} className={cn('inline-flex size-6 items-center justify-center rounded-full', a.grave ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800')}>
          <a.icono className="size-3.5" />
        </span>
      ))}
    </span>
  );
}

function Rendimiento({ f }: { f: FilaSacrificio }) {
  const s = semaforo(f);
  return (
    <span title={s.texto} className={cn('inline-block min-w-16 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums', CLASE_SEMAFORO[s.nivel])}>
      {fmtPct(f.rendimiento)}
    </span>
  );
}

function FilaOS({ f }: { f: FilaSacrificio }) {
  const estado = ESTADO[f.estado] ?? { texto: f.estado, clase: 'bg-muted text-muted-foreground' };
  const incompleta = f.sacrificados < f.animales;
  return (
    <tr className="text-center tabular-nums hover:bg-accent/60 [&>td]:h-14 [&>td]:px-2 [&>td]:py-2 [&>td]:align-middle">
      <td className="font-semibold">
        <Link to={`/recibo-materia-prima/informe-sacrificio/${f.ob}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          OB{f.ob}
        </Link>
      </td>
      <td className="whitespace-nowrap">{fmtFecha(f.fecha)}</td>
      <td className="min-w-44 whitespace-normal">{f.cliente}</td>
      <td className="min-w-40 whitespace-normal">{f.proveedor ?? '—'}</td>
      <td className="min-w-36 whitespace-normal">{f.procedencia ?? '—'}</td>
      <td className="whitespace-normal text-xs">{f.guias.length ? f.guias.map((g) => <div key={g}>{g}</div>) : '—'}</td>
      <td className="whitespace-nowrap">
        {fmtEntero(f.animales)}
        {/* La línea va siempre (vacía si no hay sexo) para que todas las filas midan lo mismo. */}
        <div className="text-[10px] leading-tight text-muted-foreground">{f.machos + f.hembras > 0 ? `${f.machos} M · ${f.hembras} H` : '\u00a0'}</div>
      </td>
      <td className={cn('whitespace-nowrap', incompleta && 'text-[oklch(0.45_0.12_70)]')} title={incompleta ? `${f.animales - f.sacrificados} sin sacrificar` : undefined}>
        {fmtEntero(f.sacrificados)}
      </td>
      <td className="whitespace-nowrap">{fmtEntero(f.piezas)}</td>
      <td className="whitespace-nowrap">{fmtKgs(f.kgPie)}</td>
      <td className="whitespace-nowrap">{fmtKgs(f.kgCanal)}</td>
      <td className="whitespace-nowrap">
        <Rendimiento f={f} />
      </td>
      <td className="whitespace-nowrap">
        <Avisos f={f} />
      </td>
      <td>
        <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', estado.clase)}>{estado.texto}</span>
      </td>
    </tr>
  );
}

function TarjetaOB({ f }: { f: FilaSacrificio }) {
  const estado = ESTADO[f.estado] ?? { texto: f.estado, clase: 'bg-muted text-muted-foreground' };
  const lista = avisos(f);
  return (
    <li>
      <Link to={`/recibo-materia-prima/informe-sacrificio/${f.ob}`} className="block px-4 py-3 hover:bg-accent/60">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-primary">OB{f.ob}</span>
          <span className="text-xs text-muted-foreground">{fmtFecha(f.fecha)}</span>
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', estado.clase)}>{estado.texto}</span>
        </div>
        <div className="mt-1 text-sm">{f.proveedor ?? '—'}</div>
        <div className="text-xs text-muted-foreground">
          {f.procedencia ?? '—'} · {f.cliente}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
          <span>
            <b>{fmtEntero(f.sacrificados)}</b>/{fmtEntero(f.animales)} reses
          </span>
          <span>
            pie <b>{fmtKgs(f.kgPie)}</b>
          </span>
          <span>
            canal <b>{fmtKgs(f.kgCanal)}</b>
          </span>
          <Rendimiento f={f} />
          {lista.length > 0 && <Avisos f={f} />}
        </div>
      </Link>
    </li>
  );
}

