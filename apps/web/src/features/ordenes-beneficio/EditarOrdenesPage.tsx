import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, Filter, ListOrdered, LoaderCircle, Search, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useOrdenesBeneficio, useOrdenPorReferencia, type EstadoReal, type OrdenBeneficioFila } from './api';
import { ESTADOS_OB, fmtFecha } from './campos';
import { ESTADO_REAL, hora, ORDEN_ESTADO_REAL } from './estado-real';

/* Lista de órdenes de ingreso de M.P. (OB) 2.0, compartida por 02.2 Editar información, Mover
 * animales y Editar canal caliente: filtros rápidos, búsqueda, orden por columna, proveedor y finca,
 * avance por estación (Box · Pieles · Canal caliente), estado real y quién la abrió. Tarjetas en el
 * celular. `?ob=27` abre directamente esa orden. */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const sumarDias = (f: string, n: number) => {
  const [y, m, d] = f.split('-').map(Number);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const kg = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

const ESTADO_CLASE: Record<string, string> = {
  activo: 'bg-primary/10 text-primary',
  inactivo: 'bg-muted text-muted-foreground',
  procesado: 'bg-slate-200 text-slate-700',
};

type Columna = 'reference' | 'date' | 'cliente' | 'proveedor' | 'animalCount' | 'kgPie' | 'box' | 'canal' | 'estadoReal' | 'creadaAt';
const VALOR: Record<Columna, (f: OrdenBeneficioFila) => string | number> = {
  reference: (f) => f.reference,
  date: (f) => f.date,
  cliente: (f) => f.cliente,
  proveedor: (f) => f.proveedor ?? '',
  animalCount: (f) => f.animalCount,
  kgPie: (f) => f.kgPie,
  box: (f) => f.box.n / Math.max(1, f.animalCount),
  canal: (f) => f.canal.n / Math.max(1, f.animalCount),
  estadoReal: (f) => ORDEN_ESTADO_REAL.indexOf(f.estadoReal),
  creadaAt: (f) => f.creadaAt,
};

export function EditarOrdenesPage() {
  return <ListaOrdenesPage modulo="Editar información" titulo="Lista de órdenes de ingreso de M.P." icono={ListOrdered} ruta="/recibo-materia-prima/editar" para="editar" />;
}

export function ListaOrdenesPage({ modulo, titulo, icono: Icono, ruta, para }: { modulo: string; titulo: string; icono: LucideIcon; ruta: string; para: 'editar' | 'mover' | 'canal' }) {
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy });
  const [rango, setRango] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useOrdenesBeneficio(rango.desde, rango.hasta, para);
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;

  // ?ob=27 → abre esa orden directamente.
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const obParam = Number(params.get('ob'));
  const porRef = useOrdenPorReferencia(obParam > 0 ? obParam : null);
  useEffect(() => {
    if (porRef.data?.id) navigate(`${ruta}/${porRef.data.id}`, { replace: true });
  }, [porRef.data, navigate, ruta]);

  const rapido = (desde: string, hasta: string) => {
    setBorrador({ desde, hasta });
    setRango({ desde, hasta });
  };
  const lunes = sumarDias(hoy, -((new Date().getDay() + 6) % 7));
  const RAPIDOS = [
    { texto: 'Hoy', desde: hoy, hasta: hoy },
    { texto: 'Ayer', desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, -1) },
    { texto: 'Esta semana', desde: lunes, hasta: hoy },
    { texto: 'Este mes', desde: `${hoy.slice(0, 7)}-01`, hasta: hoy },
  ];

  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState<EstadoReal | null>(null);
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean }>({ col: 'reference', asc: false });
  const ordenar = (col: Columna) => setOrden((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: col === 'cliente' || col === 'proveedor' }));
  const todas = useMemo(() => data?.filas ?? [], [data]);
  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const base = todas.filter((f) => (!estado || f.estadoReal === estado) && (!q || [`ob${f.reference}`, String(f.reference), f.cliente, f.proveedor ?? '', f.procedencia ?? '', ...f.guias, f.creadaPor].some((v) => v.toLowerCase().includes(q))));
    const v = VALOR[orden.col];
    return [...base].sort((a, b) => {
      const x = v(a), y = v(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
      return (orden.asc ? c : -c) || b.reference - a.reference;
    });
  }, [todas, busqueda, estado, orden]);
  const conteo = (e: EstadoReal) => todas.filter((f) => f.estadoReal === e).length;
  const total = filas.reduce((s, f) => ({ animales: s.animales + f.animalCount, box: s.box + f.box.n, canal: s.canal + f.canal.n, kgPie: s.kgPie + f.kgPie, kgCanal: s.kgCanal + f.canal.kg }), { animales: 0, box: 0, canal: 0, kgPie: 0, kgCanal: 0 });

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
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Icono className="size-6" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">{modulo}</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{titulo}</h1>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (puedeFiltrar) setRango({ ...borrador });
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="flex basis-full flex-wrap gap-1.5">
            {RAPIDOS.map((r) => {
              const activo = rango.desde === r.desde && rango.hasta === r.hasta;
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
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          <label className="relative ml-auto flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Search className="size-3.5" /> Buscar en el resultado
            </span>
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="OB, cliente, proveedor, finca, guía o quién la abrió" className="w-full sm:w-80" />
          </label>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
          {obParam > 0 && porRef.isError && <p className="basis-full text-xs text-destructive">No existe la OB{obParam}.</p>}
          {todas.length > 0 && (
            <div className="flex basis-full flex-wrap gap-1.5 text-xs">
              <button type="button" onClick={() => setEstado(null)} className={cn('rounded-full border px-2.5 py-0.5 font-medium', !estado ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted')}>
                Todas · {todas.length}
              </button>
              {ORDEN_ESTADO_REAL.filter((e) => conteo(e) > 0).map((e) => (
                <button key={e} type="button" onClick={() => setEstado(estado === e ? null : e)} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium', estado === e ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted')}>
                  <span className={cn('size-2 rounded-full', ESTADO_REAL[e].punto)} />
                  {ESTADO_REAL[e].texto} · {conteo(e)}
                </button>
              ))}
            </div>
          )}
        </form>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las órdenes. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {todas.length ? 'Ninguna orden coincide con la búsqueda o el estado.' : <>Sin órdenes entre {fmtFecha(rango.desde)} y {fmtFecha(rango.hasta)}. Amplía el rango de fechas.</>}
          </p>
        ) : (
          <>
            {/* Celular: tarjetas */}
            <ul className="divide-y divide-border md:hidden">
              {filas.map((f) => (
                <li key={f.id}>
                  <Link to={`${ruta}/${f.id}`} className="block px-4 py-3 hover:bg-accent/60">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-primary">OB{f.reference}</span>
                      <span className="text-xs text-muted-foreground">{fmtFecha(f.date)}</span>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', ESTADO_REAL[f.estadoReal].clase)}>{ESTADO_REAL[f.estadoReal].texto}</span>
                    </div>
                    <div className="mt-1 text-sm">{f.cliente}</div>
                    <div className="text-xs text-muted-foreground">
                      {f.proveedor ?? '—'} · {f.procedencia ?? '—'} · {f.guias.join(' / ')}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
                      <span>
                        <b>{f.animalCount}</b> animales
                      </span>
                      <span>
                        Box <b>{f.box.n}</b>
                      </span>
                      <span>
                        Pieles <b>{f.pieles.n}</b>
                      </span>
                      <span>
                        Canal <b>{f.canal.n}</b>
                      </span>
                      {f.rendimiento != null && <span>{f.rendimiento.toFixed(1)} %</span>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {/* Escritorio: tabla */}
            <div className="scrollbar-app hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                    <Th col="reference">OB No.</Th>
                    <Th col="date">Fec. de proceso</Th>
                    <Th col="cliente">Cliente</Th>
                    <Th col="proveedor">Proveedor · finca</Th>
                    <Th>Guía</Th>
                    <Th>Corral</Th>
                    <Th col="animalCount">Animales</Th>
                    <Th col="kgPie">Kg pie</Th>
                    <Th col="box">Box</Th>
                    <Th>Pieles</Th>
                    <Th col="canal">Canal caliente</Th>
                    <Th>Rend.</Th>
                    <Th col="estadoReal">Estado</Th>
                    <Th col="creadaAt">Abierta</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filas.map((f) => {
                    const estadoCampo = ESTADOS_OB.find((e) => e.value === f.status);
                    return (
                      <tr key={f.id} className="text-center tabular-nums hover:bg-accent/60 [&>td]:px-2 [&>td]:py-2 [&>td]:align-middle">
                        <td className="font-semibold">
                          <Link to={`${ruta}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            OB{f.reference}
                          </Link>
                          {f.ordenDia != null && (
                            <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[10px] font-bold text-amber-900" title="Posición planeada del día">
                              {f.ordenDia}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap">{fmtFecha(f.date)}</td>
                        <td className="min-w-44 whitespace-normal">{f.cliente}</td>
                        <td className="min-w-44 whitespace-normal text-left">
                          <div>{f.proveedor ?? '—'}</div>
                          <div className="text-xs text-muted-foreground">{f.procedencia ?? '—'}</div>
                        </td>
                        <td className="text-xs">{f.guias.join(' / ') || '—'}</td>
                        <td>
                          {f.corrales.join(', ') || '—'}
                          {f.corralSalida && <div className="text-[10px] text-muted-foreground">sale {f.corralSalida}</div>}
                        </td>
                        <td>
                          <b>{fmtEntero(f.animalCount)}</b>
                          <div className="text-[10px] text-muted-foreground">{f.tipos.map((t) => `${t.cantidad} ${t.tipo.toLowerCase()}`).join(' · ')}</div>
                        </td>
                        <td>{f.kgPie ? kg.format(f.kgPie) : '—'}</td>
                        <td>
                          <Avance n={f.box.n} total={f.animalCount} sub={f.box.n ? `${hora(f.box.primera)}–${hora(f.box.ultima)}` : ''} />
                        </td>
                        <td>
                          <Avance n={f.pieles.n} total={f.animalCount} sub={f.pieles.cerradaAt ? `cerrada ${hora(f.pieles.cerradaAt)}` : ''} cerrada={!!f.pieles.cerradaAt} />
                        </td>
                        <td>
                          <Avance n={f.canal.n} total={f.animalCount} sub={f.canal.cerradaAt ? `cerrada ${hora(f.canal.cerradaAt)}` : f.canal.kg ? `${kg.format(f.canal.kg)} kg` : ''} cerrada={!!f.canal.cerradaAt} />
                        </td>
                        <td className="font-semibold">{f.rendimiento == null ? '—' : `${f.rendimiento.toFixed(1)} %`}</td>
                        <td className="whitespace-nowrap">
                          <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', ESTADO_REAL[f.estadoReal].clase)}>{ESTADO_REAL[f.estadoReal].texto}</span>
                          <div className="mt-0.5">
                            <span className={cn('rounded-full px-1.5 text-[10px] font-semibold', ESTADO_CLASE[f.status] ?? 'bg-muted text-muted-foreground')} title={estadoCampo?.descripcion ?? 'cerrada en Box'}>
                              {estadoCampo?.label ?? 'Procesada'}
                            </span>
                          </div>
                        </td>
                        <td className="text-xs">
                          {hora(f.creadaAt)}
                          <div className="text-[10px] text-muted-foreground">{f.creadaPor}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                  <tr className="text-center tabular-nums [&>td]:px-2 [&>td]:py-2.5">
                    <td colSpan={6} className="text-left">
                      {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                      {filas.length !== todas.length ? ` (de ${fmtEntero(todas.length)})` : ''}
                    </td>
                    <td>{fmtEntero(total.animales)}</td>
                    <td>{kg.format(total.kgPie)}</td>
                    <td>{fmtEntero(total.box)}</td>
                    <td />
                    <td>
                      {fmtEntero(total.canal)}
                      <div className="font-normal text-muted-foreground">{kg.format(total.kgCanal)} kg</div>
                    </td>
                    <td>{total.kgPie > 0 && total.canal === total.animales ? `${((total.kgCanal / total.kgPie) * 100).toFixed(1)} %` : '—'}</td>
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

function Avance({ n, total, sub, cerrada = false }: { n: number; total: number; sub: string; cerrada?: boolean }) {
  const pct = total ? Math.min(100, Math.round((n / total) * 100)) : 0;
  return (
    <div className="min-w-20">
      <div className="text-xs">
        <b>{n}</b>/{total}
      </div>
      <div className="mx-auto h-1.5 w-16 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', cerrada ? 'bg-emerald-500' : pct === 100 ? 'bg-primary' : 'bg-primary/60')} style={{ width: `${pct}%` }} />
      </div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}
