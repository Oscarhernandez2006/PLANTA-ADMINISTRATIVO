import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Beef, CalendarDays, ChevronDown, ChevronRight, Filter, History, Layers, LoaderCircle, MapPin, Minus, Pencil, Scale, Search, ShieldCheck, Target, TrendingDown, TrendingUp, Trophy, Users } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { useInformeConsolidado, type FilaConsolidado, type FiltroConsolidado, type InformeConsolidado } from './api';
import { generarConsolidadoHistoricoExcel, generarConsolidadoHistoricoPdf } from './consolidado-historico-export';
import { acumular, AGRUPAR, agrupar, ausentes, avisosLote, buscarFilas, contextoCalidad, ordenarFilas, pepPromDe, porDiaSemana, promKgDe, ranking, rendimientoDe, resumenCalidad, serieMensual, TIPOS, type Acumulado, type Agrupar, type ColumnaOrden, type Entidad } from './consolidado-historico-calculos';
import { EditarLoteDialog } from './EditarLoteDialog';
import type { HojaSacrificio } from './sacrificio-excel';
import { VistaHoja } from './VistaHoja';

/* 02.0 Informe consolidado histórico 2.0: lotes del histórico de beneficio (Excel de la planta +
 * OB de SIGPRO) en un rango de fechas con filtros por firmador, proveedor, cliente y municipio.
 * Arriba el panel del periodo (contra el periodo anterior y el mismo periodo del año pasado), la
 * proyección de cierre del año, las gráficas (mensual año contra año, mezcla por tipo, día de la
 * semana), el ranking por firmador/proveedor/municipio y la calidad del dato; abajo la tabla
 * ordenable, agrupable con subtotales, con avisos por lote y corrección con historial. */

const MODULO = '/recibo-materia-prima/consolidado-historico';
const FILTRO_KEY = 'sigpro.consolidado-historico.filtro';
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const inicioMesLocal = () => `${hoyLocal().slice(0, 7)}-01`;
const n0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f0 = (v: number | null) => (v == null ? '—' : n0.format(v));
const f1 = (v: number | null) => (v == null ? '—' : n1.format(v));
const fmtKgs = (n: number) => (n ? `${n0.format(n)} kg` : '—');
const fmtT = (n: number) => (n >= 100_000 ? `${n1.format(n / 1000)} t` : fmtKgs(n));
const fmtPct = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)} %`);
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');
const FILTRO_VACIO: FiltroConsolidado = { desde: inicioMesLocal(), hasta: hoyLocal(), firmador: '', proveedor: '', cliente: '', municipio: '' };

function filtroGuardado(): FiltroConsolidado {
  try {
    const g = JSON.parse(localStorage.getItem(FILTRO_KEY) ?? '') as Partial<FiltroConsolidado>;
    if (g.desde && g.hasta && ES_FECHA.test(g.desde) && ES_FECHA.test(g.hasta)) return { ...FILTRO_VACIO, ...g };
  } catch {
    /* sin filtro guardado */
  }
  return FILTRO_VACIO;
}

export function InformeConsolidadoHistoricoPage() {
  const [borrador, setBorrador] = useState<FiltroConsolidado>(filtroGuardado);
  const [filtro, setFiltro] = useState<FiltroConsolidado>(borrador);
  const { data, isLoading, isFetching, isError } = useInformeConsolidado(filtro);
  const { user } = useAuth();
  const puede = usePuede(MODULO);
  const puedeEditar = puede('editar');
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;
  useEffect(() => localStorage.setItem(FILTRO_KEY, JSON.stringify(filtro)), [filtro]);

  const aplicar = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (puedeFiltrar) setFiltro({ ...borrador });
  };
  const aplicarParcial = (p: Partial<FiltroConsolidado>) => {
    const f = { ...borrador, ...p };
    setBorrador(f);
    setFiltro(f);
  };
  const hoy = hoyLocal();
  const [anioHoy, mesHoy] = hoy.split('-').map(Number);
  const ymd = (y: number, m: number, d: number) => {
    const x = new Date(y, m, d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };
  const RAPIDOS: { texto: string; desde: string; hasta: string }[] = [
    { texto: 'Este mes', desde: inicioMesLocal(), hasta: hoy },
    { texto: 'Mes anterior', desde: ymd(anioHoy, mesHoy - 2, 1), hasta: ymd(anioHoy, mesHoy - 1, 0) },
    { texto: 'Últimos 3 meses', desde: ymd(anioHoy, mesHoy - 3, 1), hasta: hoy },
    { texto: 'Este año', desde: `${anioHoy}-01-01`, hasta: hoy },
    { texto: 'Año anterior', desde: `${anioHoy - 1}-01-01`, hasta: `${anioHoy - 1}-12-31` },
  ];

  // Búsqueda, orden y agrupación dentro del resultado.
  const [busqueda, setBusqueda] = useState('');
  const [orden, setOrden] = useState<{ col: ColumnaOrden; asc: boolean }>({ col: 'fecha', asc: true });
  const [agrupacion, setAgrupacion] = useState<Agrupar>('ninguno');
  const [colapsados, setColapsados] = useState<Set<string>>(new Set());
  const ordenar = (col: ColumnaOrden) => setOrden((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: ['proveedor', 'firmador', 'cliente', 'procedencia', 'municipio', 'fecha'].includes(col) }));
  const todas = useMemo(() => data?.filas ?? [], [data]);
  const filas = useMemo(() => ordenarFilas(buscarFilas(todas, busqueda), orden.col, orden.asc), [todas, busqueda, orden]);
  const grupos = useMemo(() => agrupar(filas, agrupacion), [filas, agrupacion]);
  const calidadCtx = useMemo(() => contextoCalidad(todas), [todas]);
  const total = useMemo(() => acumular(filas), [filas]);
  const totalPeriodo = useMemo(() => acumular(todas), [todas]);
  const calidad = useMemo(() => resumenCalidad(todas), [todas]);
  const anioInforme = Number((data?.hasta ?? hoy).slice(0, 4));
  const [loteEditar, setLoteEditar] = useState<FilaConsolidado | null>(null);
  const cerrarEdicion = useCallback(() => setLoteEditar(null), []);

  // Exportación (PDF / Excel) de lo que se ve, con vista previa.
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarDocumento = useCallback(() => {
    setDocumento((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarDocumento(), [cerrarDocumento]);
  const exportar = async (tipo: 'pdf' | 'excel') => {
    if (!data) return;
    setGenerando(true);
    try {
      const informe: InformeConsolidado = { ...data, filas };
      const operario = user?.fullName ?? '';
      if (tipo === 'excel') {
        const r = await generarConsolidadoHistoricoExcel(informe, operario);
        setDocumento({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `Informe consolidado histórico · ${fmtFecha(data.desde)} al ${fmtFecha(data.hasta)} · Excel` });
      } else {
        const r = await generarConsolidadoHistoricoPdf(informe, operario);
        setDocumento({ url: URL.createObjectURL(r.doc.output('blob')), nombre: r.nombre, titulo: `Informe consolidado histórico · ${fmtFecha(data.desde)} al ${fmtFecha(data.hasta)}` });
      }
    } finally {
      setGenerando(false);
    }
  };

  const Th = ({ col, children, className }: { col?: ColumnaOrden; children: React.ReactNode; className?: string }) => (
    <th className={cn(col && 'cursor-pointer select-none hover:text-foreground', className)} onClick={col ? () => ordenar(col) : undefined} aria-sort={col && orden.col === col ? (orden.asc ? 'ascending' : 'descending') : undefined}>
      <span className="inline-flex items-center gap-1">
        {children}
        {col && (orden.col === col ? orden.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />)}
      </span>
    </th>
  );
  const alternarGrupo = (clave: string) =>
    setColapsados((s) => {
      const n = new Set(s);
      if (n.has(clave)) n.delete(clave);
      else n.add(clave);
      return n;
    });
  const hayFiltroTexto = !!(filtro.firmador || filtro.proveedor || filtro.cliente || filtro.municipio);
  const combo = (clave: 'firmador' | 'proveedor' | 'cliente' | 'municipio', etiqueta: string, Icono: typeof Users, opciones: string[], ancho: string) => (
    <div className={cn('flex min-w-0 flex-1 basis-52 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none', ancho)}>
      <label htmlFor={`filtro-${clave}`} className="inline-flex items-center gap-1">
        <Icono className="size-3.5" /> {etiqueta}
      </label>
      <Combobox id={`filtro-${clave}`} value={borrador[clave]} onChange={(v) => setBorrador({ ...borrador, [clave]: v })} options={opciones.map((c) => ({ value: c, label: c }))} placeholder={`Todos · escribe para buscar`} emptyText="Sin coincidencias" className="w-full" />
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando informe…'} contenido={documento?.hoja ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <EditarLoteDialog lote={loteEditar} puedeEditar={puedeEditar} onCerrar={cerrarEdicion} />

      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <History className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">Recibo de materia prima</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Informe consolidado histórico</h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Descargar informe" className="-mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Informe consolidado histórico en PDF (resumen del periodo, ranking y lotes)" aria-label="Informe en PDF" onClick={() => void exportar('pdf')} disabled={!filas.length || generando} className={botonBarra(filas.length > 0)}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title="Informe consolidado histórico en Excel" aria-label="Informe en Excel" onClick={() => void exportar('excel')} disabled={!filas.length || generando} className={botonBarra(filas.length > 0)}>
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
                <button key={r.texto} type="button" onClick={() => aplicarParcial({ desde: r.desde, hasta: r.hasta })} className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors', activo ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground')}>
                  {r.texto}
                </button>
              );
            })}
            {hayFiltroTexto && (
              <button type="button" onClick={() => aplicarParcial({ firmador: '', proveedor: '', cliente: '', municipio: '' })} className="ml-auto rounded-full border border-dashed border-border px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
                Quitar filtros de firmador / proveedor / cliente / municipio
              </button>
            )}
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
          {combo('firmador', 'Firmador', Users, data?.opciones.firmadores ?? [], 'sm:w-64')}
          {combo('proveedor', 'Proveedor', Beef, data?.opciones.proveedores ?? [], 'sm:w-64')}
          {combo('cliente', 'Cliente', Users, data?.opciones.clientes ?? [], 'sm:w-56')}
          {combo('municipio', 'Municipio', MapPin, data?.opciones.municipios ?? [], 'sm:w-56')}
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          <label className="relative ml-auto flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Search className="size-3.5" /> Buscar en el resultado
            </span>
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Proveedor, firmador, finca, municipio, guía o lote" className="w-full sm:w-80" />
          </label>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
          {!fechasCompletas && <p className="basis-full text-xs text-muted-foreground">Completa las dos fechas para filtrar.</p>}
        </form>
      </Card>

      {data && todas.length > 0 && (
        <>
          <Panel data={data} total={totalPeriodo} />
          <div className="grid gap-5 xl:grid-cols-2">
            <Card className="p-4">
              <Graficas data={data} filas={todas} anio={anioInforme} />
            </Card>
            <Card className="overflow-hidden">
              <Ranking data={data} filas={todas} onFiltrar={(entidad, nombre) => aplicarParcial({ [entidad]: nombre })} />
            </Card>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Proyeccion data={data} />
            <Calidad calidad={calidad} total={todas.length} onBuscar={setBusqueda} onAbrir={setLoteEditar} />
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
              <>Ningún lote coincide con “{busqueda}”.</>
            ) : (
              <>
                Sin lotes de sacrificio entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
                {hayFiltroTexto ? ' con esos filtros' : ''}. Amplía el rango de fechas.
              </>
            )}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs">
              <Layers className="size-3.5 text-muted-foreground" />
              <span className="font-semibold text-muted-foreground">Agrupar</span>
              {AGRUPAR.map((a) => (
                <button key={a.clave} type="button" onClick={() => setAgrupacion(a.clave)} className={cn('rounded-full border px-2.5 py-0.5 font-medium transition-colors', agrupacion === a.clave ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground')}>
                  {a.texto}
                </button>
              ))}
              {agrupacion !== 'ninguno' && (
                <span className="ml-auto flex gap-2 text-muted-foreground">
                  <button type="button" className="hover:text-foreground" onClick={() => setColapsados(new Set(grupos.map((g) => g.clave)))}>
                    Contraer todo
                  </button>
                  ·
                  <button type="button" className="hover:text-foreground" onClick={() => setColapsados(new Set())}>
                    Expandir todo
                  </button>
                </span>
              )}
            </div>

            {/* Celular: tarjetas */}
            <ul className="divide-y divide-border md:hidden">
              {grupos.map((g) => (
                <li key={g.clave || 'todo'}>
                  {agrupacion !== 'ninguno' && (
                    <button type="button" onClick={() => alternarGrupo(g.clave)} className="flex w-full items-center justify-between gap-2 bg-muted/40 px-4 py-2 text-left text-xs font-semibold">
                      <span className="inline-flex items-center gap-1">
                        {colapsados.has(g.clave) ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                        {g.titulo}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {fmtEntero(g.total.lotes)} lotes · {fmtEntero(g.total.reses)} reses · {fmtPct(rendimientoDe(g.total))}
                      </span>
                    </button>
                  )}
                  {!colapsados.has(g.clave) && (
                    <ul className="divide-y divide-border">
                      {g.filas.map((f) => (
                        <TarjetaLote key={f.id} f={f} ctx={calidadCtx} onAbrir={() => setLoteEditar(f)} />
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              <li className="flex items-center justify-between px-4 py-3 text-xs font-semibold">
                <span>
                  {fmtEntero(total.lotes)} {total.lotes === 1 ? 'lote' : 'lotes'}
                </span>
                <span>
                  {fmtEntero(total.reses)} reses · {fmtKgs(total.kgCanal)} · {fmtPct(rendimientoDe(total))}
                </span>
              </li>
            </ul>

            {/* Escritorio: tabla */}
            <div className="scrollbar-app hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                    <Th col="fecha">Fecha</Th>
                    <Th col="proveedor">Proveedor</Th>
                    <Th col="firmador">Firmador</Th>
                    <Th col="cliente">Cliente</Th>
                    <Th col="procedencia">Procedencia</Th>
                    <Th col="municipio">Municipio</Th>
                    <Th>Guía</Th>
                    <Th col="lote">Lote</Th>
                    <Th>Novillo</Th>
                    <Th>Novilla</Th>
                    <Th>Vaca</Th>
                    <Th>Toro</Th>
                    <Th>Búfalo(a)</Th>
                    <Th col="totales">Totales</Th>
                    <Th col="pielKg">Piel (kg)</Th>
                    <Th col="pepKg">PEP (kg)</Th>
                    <Th col="pecKg">PEC (kg)</Th>
                    <Th col="promKg">Prom. (kg)</Th>
                    <Th col="rendimiento">Rnd.</Th>
                    <Th>Avisos</Th>
                    <Th>
                      <span className="sr-only">Acciones</span>
                    </Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {grupos.map((g) => (
                    <GrupoFilas key={g.clave || 'todo'} grupo={g} agrupado={agrupacion !== 'ninguno'} colapsado={colapsados.has(g.clave)} onAlternar={() => alternarGrupo(g.clave)} ctx={calidadCtx} onAbrir={setLoteEditar} />
                  ))}
                </tbody>
                <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                  <tr className="text-center tabular-nums [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2.5">
                    <td colSpan={8} className="text-left">
                      {fmtEntero(total.lotes)} {total.lotes === 1 ? 'lote' : 'lotes'}
                      {busqueda.trim() && todas.length !== filas.length ? ` (de ${fmtEntero(todas.length)})` : ''}
                    </td>
                    <td>{fmtEntero(total.novillo)}</td>
                    <td>{fmtEntero(total.novilla)}</td>
                    <td>{fmtEntero(total.vaca)}</td>
                    <td>{fmtEntero(total.toro)}</td>
                    <td>{fmtEntero(total.bufalo)}</td>
                    <td>{fmtEntero(total.reses)}</td>
                    <td>{f0(total.kgPiel)}</td>
                    <td>{f0(total.kgPie)}</td>
                    <td>{f1(total.kgCanal)}</td>
                    <td>{f1(promKgDe(total))}</td>
                    <td>{fmtPct(rendimientoDe(total))}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">PEP: peso en pie · PEC: peso en caliente (canal) · Prom.: PEC / reses · Rnd.: PEC / PEP. Los lotes con el icono de OB vienen de una orden de SIGPRO; los demás, del histórico cargado.</p>
    </div>
  );
}

/* ---------------------------------- Panel ---------------------------------- */

function Variacion({ actual, anterior, puntos = false, etiqueta }: { actual: number | null; anterior: number | null; puntos?: boolean; etiqueta: string }) {
  if (actual == null || anterior == null || (!puntos && anterior === 0)) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <Minus className="size-3" /> sin {etiqueta}
      </span>
    );
  }
  const dif = puntos ? actual - anterior : ((actual - anterior) / anterior) * 100;
  const sube = dif > 0.05, baja = dif < -0.05;
  const Icono = sube ? TrendingUp : baja ? TrendingDown : Minus;
  return (
    <span className={cn('inline-flex items-center gap-1 text-[11px] font-semibold', sube ? 'text-emerald-700' : baja ? 'text-red-700' : 'text-muted-foreground')}>
      <Icono className="size-3" />
      {dif > 0 ? '+' : ''}
      {dif.toFixed(1)}
      {puntos ? ' pts' : ' %'}
      <span className="font-normal text-muted-foreground"> vs {etiqueta}</span>
    </span>
  );
}

function Panel({ data, total }: { data: InformeConsolidado; total: Acumulado }) {
  const ant = data.anterior, aa = data.anioAnterior;
  const hayAA = aa.lotes > 0;
  const rnd = rendimientoDe(total), prom = promKgDe(total), pep = pepPromDe(total);
  const antPep = ant.reses && ant.kgPie ? ant.kgPie / ant.reses : null;
  const aaPep = aa.reses && aa.kgPie ? aa.kgPie / aa.reses : null;
  const tarjetas: { icono: typeof Beef; titulo: string; valor: string; sub: string; actual: number | null; ant: number | null; aa: number | null; puntos?: boolean }[] = [
    { icono: Layers, titulo: 'Lotes', valor: fmtEntero(total.lotes), sub: `${fmtEntero(new Set(data.filas.map((f) => f.fecha)).size)} días de sacrificio`, actual: total.lotes, ant: ant.lotes, aa: aa.lotes },
    { icono: Beef, titulo: 'Reses', valor: fmtEntero(total.reses), sub: TIPOS.map((t) => `${fmtEntero(total[t.clave])} ${t.texto.toLowerCase()}`).filter((s) => !s.startsWith('0 ')).join(' · ') || '—', actual: total.reses, ant: ant.reses, aa: aa.reses },
    { icono: Scale, titulo: 'Peso canal', valor: fmtT(total.kgCanal), sub: `${fmtT(total.kgPie)} en pie · ${fmtT(total.kgPiel)} de piel`, actual: total.kgCanal, ant: ant.kgCanal, aa: aa.kgCanal },
    { icono: Target, titulo: 'Promedio por res', valor: prom == null ? '—' : `${n1.format(prom)} kg`, sub: pep ? `${n0.format(pep)} kg en pie por res` : '—', actual: prom, ant: ant.promKg, aa: aa.promKg },
    { icono: TrendingUp, titulo: 'Rendimiento', valor: fmtPct(rnd), sub: antPep ? `pie prom. anterior ${n0.format(antPep)} kg` : aaPep ? `pie prom. año anterior ${n0.format(aaPep)} kg` : 'PEC / PEP de los lotes con ambos pesos', actual: rnd, ant: ant.rendimiento, aa: aa.rendimiento, puntos: true },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {tarjetas.map((t) => (
        <Card key={t.titulo} className="flex flex-col gap-1 p-4">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t.titulo}
            <t.icono className="size-4" />
          </div>
          <div className="text-2xl font-bold tabular-nums tracking-tight xl:text-3xl">{t.valor}</div>
          <div className="truncate text-xs text-muted-foreground" title={t.sub}>
            {t.sub}
          </div>
          <Variacion actual={t.actual} anterior={t.ant} puntos={t.puntos} etiqueta="periodo anterior" />
          <Variacion actual={t.actual} anterior={hayAA ? t.aa : null} puntos={t.puntos} etiqueta="año anterior" />
        </Card>
      ))}
      <p className="text-[11px] text-muted-foreground sm:col-span-2 xl:col-span-5">
        Periodo anterior: {fmtFecha(ant.desde)} al {fmtFecha(ant.hasta)} · {fmtEntero(ant.lotes)} lotes · {fmtEntero(ant.reses)} reses · {fmtT(ant.kgCanal)} · {fmtPct(ant.rendimiento)}. Año anterior: {fmtFecha(aa.desde)} al {fmtFecha(aa.hasta)} ·{' '}
        {hayAA ? `${fmtEntero(aa.lotes)} lotes · ${fmtEntero(aa.reses)} reses · ${fmtT(aa.kgCanal)} · ${fmtPct(aa.rendimiento)}` : 'sin datos cargados (cuando se cargue el histórico de ese año, la comparación sale sola)'}.
      </p>
    </div>
  );
}

/* ---------------------------------- Proyección ---------------------------------- */

function Proyeccion({ data }: { data: InformeConsolidado }) {
  const p = data.proyeccion;
  const aa = data.mensual.filter((m) => m.anio === Number(data.hasta.slice(0, 4)) - 1);
  const resesAA = aa.reduce((s, m) => s + m.reses, 0);
  const kgAA = aa.reduce((s, m) => s + m.kgCanal, 0);
  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex items-center gap-2">
        <Target className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">Cierre del año {p?.anio ?? data.hasta.slice(0, 4)}</h2>
        <span className="ml-auto text-[11px] text-muted-foreground">{data.filtros.firmador || data.filtros.proveedor || data.filtros.cliente || data.filtros.municipio ? 'con los filtros aplicados' : 'toda la planta'}</span>
      </div>
      {!p ? (
        <p className="text-sm text-muted-foreground">Sin lotes en este año.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Indicador etiqueta={`Reses al ${fmtFecha(p.ultimaFecha)}`} valor={fmtEntero(p.resesALaFecha)} />
            <Indicador etiqueta="Proyección de reses" valor={`≈ ${fmtEntero(p.resesProyectadas)}`} resaltado />
            <Indicador etiqueta="Canal a la fecha" valor={fmtT(p.kgCanalALaFecha)} />
            <Indicador etiqueta="Proyección canal" valor={`≈ ${fmtT(p.kgCanalProyectado)}`} resaltado />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Ritmo de los últimos 90 días con datos: {n1.format(p.resesPorDia)} reses y {fmtKgs(p.kgCanalPorDia)} de canal por día calendario, por {p.diasRestantes} días que faltan del año.
            {resesAA > 0 ? ` Año anterior completo: ${fmtEntero(resesAA)} reses · ${fmtT(kgAA)} (${p.resesProyectadas >= resesAA ? '+' : ''}${(((p.resesProyectadas - resesAA) / resesAA) * 100).toFixed(1)} % proyectado).` : ' Cuando se cargue el año anterior, aquí sale la comparación año contra año.'}
          </p>
        </>
      )}
    </Card>
  );
}

function Indicador({ etiqueta, valor, resaltado = false }: { etiqueta: string; valor: string; resaltado?: boolean }) {
  return (
    <div className={cn('rounded-lg border border-border px-3 py-2', resaltado && 'border-primary/30 bg-primary/5')}>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{etiqueta}</div>
      <div className="text-lg font-bold tabular-nums">{valor}</div>
    </div>
  );
}

/* ---------------------------------- Gráficas ---------------------------------- */

type Vista = 'mensual' | 'tipo' | 'semana';

function Graficas({ data, filas, anio }: { data: InformeConsolidado; filas: FilaConsolidado[]; anio: number }) {
  const [vista, setVista] = useState<Vista>('mensual');
  const mensual = useMemo(() => serieMensual(data.mensual, anio), [data.mensual, anio]);
  const semana = useMemo(() => porDiaSemana(filas), [filas]);
  const hayAA = mensual.some((m) => m.resesAnterior != null);
  const VISTAS: { clave: Vista; texto: string; nota: string }[] = [
    { clave: 'mensual', texto: `Mensual ${anio}${hayAA ? ` vs ${anio - 1}` : ''}`, nota: 'barras: reses por mes · línea: rendimiento' },
    { clave: 'tipo', texto: 'Mezcla por tipo', nota: `novillo / novilla / vaca / toro / búfalo por mes de ${anio}` },
    { clave: 'semana', texto: 'Día de la semana', nota: 'reses del periodo filtrado por día de la semana · línea: promedio por día' },
  ];
  const actual = VISTAS.find((v) => v.clave === vista)!;
  const tooltip = { contentStyle: { fontSize: 12 } };
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {VISTAS.map((v) => (
            <button key={v.clave} type="button" onClick={() => setVista(v.clave)} className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors', vista === v.clave ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground')}>
              {v.texto}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[11px] text-muted-foreground">{actual.nota}</span>
      </div>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          {vista === 'mensual' ? (
            <ComposedChart data={mensual} margin={{ top: 8, right: 8, bottom: 0, left: -10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
              <YAxis yAxisId="reses" tick={{ fontSize: 11 }} allowDecimals={false} />
              <YAxis yAxisId="rnd" orientation="right" domain={[44, 60]} tick={{ fontSize: 11 }} unit="%" width={44} />
              <Tooltip {...tooltip} formatter={(v: number, n: string) => (n.startsWith('Rendimiento') ? [`${v.toFixed(1)} %`, n] : [fmtEntero(v), n])} labelFormatter={(l, p) => `${l} · ${fmtEntero((p?.[0]?.payload as { lotes?: number })?.lotes ?? 0)} lotes · ${fmtT((p?.[0]?.payload as { kgCanal?: number })?.kgCanal ?? 0)} canal`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {hayAA && <Bar yAxisId="reses" dataKey="resesAnterior" name={`Reses ${anio - 1}`} fill="#e2e8f0" radius={[4, 4, 0, 0]} maxBarSize={28} />}
              <Bar yAxisId="reses" dataKey="reses" name={`Reses ${anio}`} fill="#94a3b8" radius={[4, 4, 0, 0]} maxBarSize={28} />
              <Line yAxisId="rnd" type="monotone" dataKey="rendimiento" name={`Rendimiento ${anio}`} stroke="#006b5b" strokeWidth={2.5} dot={{ r: 3, fill: '#006b5b' }} connectNulls />
              {hayAA && <Line yAxisId="rnd" type="monotone" dataKey="rendimientoAnterior" name={`Rendimiento ${anio - 1}`} stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={2} dot={false} connectNulls />}
            </ComposedChart>
          ) : vista === 'tipo' ? (
            <ComposedChart data={mensual} margin={{ top: 8, right: 8, bottom: 0, left: -10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <Tooltip {...tooltip} formatter={(v: number, n: string) => [fmtEntero(v), n]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {TIPOS.map((t) => (
                <Bar key={t.clave} dataKey={t.clave} name={t.texto} stackId="tipo" fill={t.color} maxBarSize={36} />
              ))}
            </ComposedChart>
          ) : (
            <ComposedChart data={semana} margin={{ top: 8, right: 8, bottom: 0, left: -10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
              <YAxis yAxisId="reses" tick={{ fontSize: 11 }} allowDecimals={false} />
              <YAxis yAxisId="prom" orientation="right" tick={{ fontSize: 11 }} allowDecimals={false} width={40} />
              <Tooltip {...tooltip} formatter={(v: number, n: string) => [fmtEntero(v), n]} labelFormatter={(l, p) => `${l} · ${fmtEntero((p?.[0]?.payload as { dias?: number })?.dias ?? 0)} días · ${fmtEntero((p?.[0]?.payload as { lotes?: number })?.lotes ?? 0)} lotes`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="reses" dataKey="reses" name="Reses del periodo" fill="#94a3b8" radius={[4, 4, 0, 0]} maxBarSize={40} />
              <Line yAxisId="prom" type="monotone" dataKey="promedio" name="Promedio por día" stroke="#006b5b" strokeWidth={2.5} dot={{ r: 4, fill: '#006b5b' }} />
            </ComposedChart>
          )}
        </ResponsiveContainer>
      </div>
    </>
  );
}

/* ---------------------------------- Ranking ---------------------------------- */

function Ranking({ data, filas, onFiltrar }: { data: InformeConsolidado; filas: FilaConsolidado[]; onFiltrar: (entidad: Entidad, nombre: string) => void }) {
  const [entidad, setEntidad] = useState<Entidad>('firmador');
  const lista = useMemo(() => ranking(filas, entidad, data.anteriorPor[entidad]), [filas, entidad, data.anteriorPor]);
  const perdidos = useMemo(() => ausentes(filas, entidad, data.anteriorPor[entidad]), [filas, entidad, data.anteriorPor]);
  const maxReses = lista[0]?.reses ?? 0;
  const ENTIDADES: { clave: Entidad; texto: string }[] = [
    { clave: 'firmador', texto: 'Firmadores' },
    { clave: 'proveedor', texto: 'Proveedores' },
    { clave: 'municipio', texto: 'Municipios' },
  ];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
        <Trophy className="size-4 text-amber-500" />
        <h2 className="text-sm font-semibold">Ranking</h2>
        <div className="ml-auto flex gap-1">
          {ENTIDADES.map((e) => (
            <button key={e.clave} type="button" onClick={() => setEntidad(e.clave)} className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors', entidad === e.clave ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground')}>
              {e.texto}
            </button>
          ))}
        </div>
      </div>
      <p className="px-4 pt-1 text-[11px] text-muted-foreground">{lista.length} en el periodo · clic en uno para filtrar el informe · variación de reses contra el periodo anterior</p>
      <div className="scrollbar-app mt-2 max-h-80 overflow-auto px-2 pb-2">
        <table className="w-full text-sm">
          <thead className="text-left text-[11px] uppercase text-muted-foreground">
            <tr className="[&>th]:px-2 [&>th]:py-1.5 [&>th]:font-semibold">
              <th>#</th>
              <th>{entidad === 'firmador' ? 'Firmador' : entidad === 'proveedor' ? 'Proveedor' : 'Municipio'}</th>
              <th className="text-right">Reses</th>
              <th className="text-right">Part.</th>
              <th className="hidden text-right 2xl:table-cell">Canal</th>
              <th className="hidden text-right 2xl:table-cell">Prom.</th>
              <th className="text-right">Rend.</th>
              <th className="text-right">Var.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {lista.map((r, i) => (
              <tr key={r.nombre} className="cursor-pointer tabular-nums hover:bg-accent/60 [&>td]:px-2 [&>td]:py-1.5" onClick={() => onFiltrar(entidad, r.nombre)} title={`Filtrar el informe por ${r.nombre}`}>
                <td className="font-semibold text-muted-foreground">{i + 1}</td>
                <td>
                  <div className="font-medium leading-tight">{r.nombre}</div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      {r.lotes} {r.lotes === 1 ? 'lote' : 'lotes'}
                    </span>
                    <span className="hidden h-1 w-16 overflow-hidden rounded-full bg-muted sm:block">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${maxReses ? (r.reses / maxReses) * 100 : 0}%` }} />
                    </span>
                  </div>
                </td>
                <td className="text-right font-semibold">{fmtEntero(r.reses)}</td>
                <td className="text-right text-muted-foreground">{r.participacion.toFixed(1)} %</td>
                <td className="hidden text-right 2xl:table-cell">{fmtT(r.kgCanal)}</td>
                <td className="hidden text-right 2xl:table-cell">{r.promKg == null ? '—' : `${n0.format(r.promKg)} kg`}</td>
                <td className="text-right font-semibold">{fmtPct(r.rendimiento)}</td>
                <td className={cn('text-right text-xs font-semibold', r.variacion == null ? 'text-muted-foreground' : r.variacion > 0.05 ? 'text-emerald-700' : r.variacion < -0.05 ? 'text-red-700' : 'text-muted-foreground')} title={r.resesAnterior == null ? 'No traía ganado en el periodo anterior' : `${fmtEntero(r.resesAnterior)} reses en el periodo anterior`}>
                  {r.variacion == null ? (r.resesAnterior == null ? 'nuevo' : '—') : `${r.variacion > 0 ? '+' : ''}${r.variacion.toFixed(0)} %`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {perdidos.length > 0 && (
          <div className="mx-2 mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <b>Sin ganado en este periodo</b> (sí traían en el anterior): {perdidos.slice(0, 8).map((p) => `${p.nombre} (${fmtEntero(p.reses)})`).join(' · ')}
            {perdidos.length > 8 && ` · y ${perdidos.length - 8} más`}
          </div>
        )}
      </div>
    </>
  );
}

/* ---------------------------------- Calidad del dato ---------------------------------- */

function Calidad({ calidad, total, onBuscar, onAbrir }: { calidad: ReturnType<typeof resumenCalidad>; total: number; onBuscar: (q: string) => void; onAbrir: (f: FilaConsolidado) => void }) {
  const pct = total ? ((total - calidad.lotesConAviso) / total) * 100 : 100;
  const fmtDia = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex items-center gap-2">
        <ShieldCheck className={cn('size-4', pct >= 95 ? 'text-emerald-600' : pct >= 85 ? 'text-amber-500' : 'text-red-600')} />
        <h2 className="text-sm font-semibold">Calidad del dato</h2>
        <span className="ml-auto text-xs text-muted-foreground">
          <b className="text-foreground">{pct.toFixed(1)} %</b> de los lotes sin avisos · {fmtEntero(calidad.lotesConAviso)} con algo por revisar
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', pct >= 95 ? 'bg-emerald-500' : pct >= 85 ? 'bg-amber-500' : 'bg-red-500')} style={{ width: `${pct}%` }} />
      </div>
      {calidad.porTipo.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todos los lotes del periodo tienen peso en pie, peso en caliente, guía y rendimiento dentro de lo normal.</p>
      ) : (
        <ul className="grid gap-1 text-xs">
          {calidad.porTipo.map((a) => (
            <li key={a.clave}>
              <details open={a.lotes.length <= 6}>
                <summary className="flex cursor-pointer items-center gap-2 rounded py-0.5 hover:bg-muted/60">
                  <span className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded-full', a.grave ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800')}>
                    <AlertTriangle className="size-3" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{a.texto}</span>
                  <b className="tabular-nums">{fmtEntero(a.lotes.length)}</b>
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </summary>
                <div className="flex flex-wrap gap-1 py-1 pl-7">
                  {a.lotes.map((f) =>
                    f.deOrden && f.ob != null ? (
                      <Link key={f.id} to={`/recibo-materia-prima/informe-sacrificio/${f.ob}`} title={`${fmtFecha(f.fecha)} · ${f.proveedor ?? '—'} · ${f.totales} reses · abrir el informe de la OB${f.ob}`} className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-2 py-0.5 font-semibold text-primary hover:bg-primary/10">
                        OB{f.ob} <span className="font-normal text-muted-foreground">{fmtDia(f.fecha)}</span>
                      </Link>
                    ) : (
                      <button key={f.id} type="button" onClick={() => onAbrir(f)} title={`${fmtFecha(f.fecha)} · ${f.proveedor ?? '—'} · ${f.totales} reses · ver / corregir el lote`} className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 font-semibold hover:bg-muted">
                        Lote {f.lote ?? '—'} <span className="font-normal text-muted-foreground">{fmtDia(f.fecha)}</span>
                      </button>
                    ),
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {calidad.parecidos.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer font-semibold text-muted-foreground hover:text-foreground">
            {calidad.parecidos.length} {calidad.parecidos.length === 1 ? 'proveedor escrito' : 'proveedores escritos'} de varias formas (unificar el nombre mejora los rankings)
          </summary>
          <ul className="mt-1 max-h-40 space-y-1 overflow-auto">
            {calidad.parecidos.map((g) => (
              <li key={g[0].nombre}>
                {g.map((p, i) => (
                  <span key={p.nombre}>
                    {i > 0 && <span className="text-muted-foreground"> ≈ </span>}
                    <button type="button" className="rounded text-primary underline-offset-2 hover:underline" onClick={() => onBuscar(p.nombre)} title="Buscar estos lotes en la tabla">
                      {p.nombre}
                    </button>
                    <span className="text-muted-foreground"> ({p.lotes})</span>
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-[11px] text-muted-foreground">Los avisos salen también por lote en la tabla. Quien tenga la acción “editar” del módulo puede corregir el lote; cada cambio queda en el historial con usuario, fecha, valor anterior y nuevo.</p>
    </Card>
  );
}

/* ---------------------------------- Filas ---------------------------------- */

function AvisosLote({ f, ctx }: { f: FilaConsolidado; ctx: ReturnType<typeof contextoCalidad> }) {
  const lista = avisosLote(f, ctx);
  if (!lista.length) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1">
      {lista.map((a) => (
        <span key={a.clave} title={a.texto} className={cn('inline-flex size-6 items-center justify-center rounded-full', a.grave ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800')}>
          <AlertTriangle className="size-3.5" />
        </span>
      ))}
    </span>
  );
}

function Rnd({ v }: { v: number | null }) {
  const clase = v == null ? 'bg-muted text-muted-foreground' : v < 40 || v > 70 ? 'bg-red-100 text-red-800' : v < 45 || v > 62 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800';
  return <span className={cn('inline-block min-w-14 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums', clase)}>{fmtPct(v)}</span>;
}

function GrupoFilas({ grupo, agrupado, colapsado, onAlternar, ctx, onAbrir }: { grupo: ReturnType<typeof agrupar>[number]; agrupado: boolean; colapsado: boolean; onAlternar: () => void; ctx: ReturnType<typeof contextoCalidad>; onAbrir: (f: FilaConsolidado) => void }) {
  const t = grupo.total;
  return (
    <>
      {agrupado && (
        <tr className="cursor-pointer bg-muted/40 text-center text-xs font-semibold tabular-nums hover:bg-muted/70 [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2" onClick={onAlternar}>
          <td colSpan={8} className="text-left">
            <span className="inline-flex items-center gap-1">
              {colapsado ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              {grupo.titulo}
              <span className="font-normal text-muted-foreground">
                · {fmtEntero(t.lotes)} {t.lotes === 1 ? 'lote' : 'lotes'}
              </span>
            </span>
          </td>
          <td>{fmtEntero(t.novillo)}</td>
          <td>{fmtEntero(t.novilla)}</td>
          <td>{fmtEntero(t.vaca)}</td>
          <td>{fmtEntero(t.toro)}</td>
          <td>{fmtEntero(t.bufalo)}</td>
          <td>{fmtEntero(t.reses)}</td>
          <td>{f0(t.kgPiel)}</td>
          <td>{f0(t.kgPie)}</td>
          <td>{f1(t.kgCanal)}</td>
          <td>{f1(promKgDe(t))}</td>
          <td>{fmtPct(rendimientoDe(t))}</td>
          <td colSpan={2} />
        </tr>
      )}
      {!colapsado && grupo.filas.map((f) => <FilaLote key={f.id} f={f} ctx={ctx} onAbrir={() => onAbrir(f)} />)}
    </>
  );
}

function FilaLote({ f, ctx, onAbrir }: { f: FilaConsolidado; ctx: ReturnType<typeof contextoCalidad>; onAbrir: () => void }) {
  return (
    <tr className="text-center tabular-nums hover:bg-accent/60 [&>td]:px-2 [&>td]:py-2 [&>td]:align-middle">
      <td className="whitespace-nowrap">{fmtFecha(f.fecha)}</td>
      <td className="min-w-40 whitespace-normal">{f.proveedor ?? '—'}</td>
      <td className="min-w-40 whitespace-normal">{f.firmador ?? '—'}</td>
      <td className="min-w-40 whitespace-normal">{f.cliente ?? '—'}</td>
      <td className="min-w-32 whitespace-normal">{f.procedencia ?? '—'}</td>
      <td className="min-w-32 whitespace-normal">{f.municipio ?? '—'}</td>
      <td className="whitespace-nowrap text-xs">{f.guia ?? '—'}</td>
      <td className="whitespace-nowrap font-semibold">
        {f.deOrden && f.ob != null ? (
          <Link to={`/recibo-materia-prima/informe-sacrificio/${f.ob}`} title={`Lote generado por SIGPRO desde la OB${f.ob} · ver el informe de sacrificio`} className="inline-flex items-center gap-1 rounded text-primary underline-offset-2 hover:underline">
            {f.lote ?? `OB${f.ob}`}
            <span className="rounded bg-primary/10 px-1 text-[10px] font-semibold">OB</span>
          </Link>
        ) : (
          (f.lote ?? '—')
        )}
      </td>
      <td>{fmtEntero(f.novillo)}</td>
      <td>{fmtEntero(f.novilla)}</td>
      <td>{fmtEntero(f.vaca)}</td>
      <td>{fmtEntero(f.toro)}</td>
      <td>{fmtEntero(f.bufalo)}</td>
      <td className="font-semibold">{fmtEntero(f.totales)}</td>
      <td>{f0(f.pielKg)}</td>
      <td>{f0(f.pepKg)}</td>
      <td>{f1(f.pecKg)}</td>
      <td>{f1(f.promKg)}</td>
      <td>
        <Rnd v={f.rendimiento} />
      </td>
      <td className="whitespace-nowrap">
        <AvisosLote f={f} ctx={ctx} />
      </td>
      <td>
        <button type="button" onClick={onAbrir} title={f.ediciones ? `Ver el lote · ${f.ediciones} ${f.ediciones === 1 ? 'corrección' : 'correcciones'}` : 'Ver / corregir el lote'} className="relative inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <Pencil className="size-3.5" />
          {f.ediciones > 0 && <span className="absolute -right-0.5 -top-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">{f.ediciones}</span>}
        </button>
      </td>
    </tr>
  );
}

function TarjetaLote({ f, ctx, onAbrir }: { f: FilaConsolidado; ctx: ReturnType<typeof contextoCalidad>; onAbrir: () => void }) {
  const lista = avisosLote(f, ctx);
  return (
    <li>
      <button type="button" onClick={onAbrir} className="block w-full px-4 py-3 text-left hover:bg-accent/60">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">
            {fmtFecha(f.fecha)} · lote {f.lote ?? '—'}
          </span>
          {f.deOrden && <span className="rounded bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">OB{f.ob}</span>}
          <Rnd v={f.rendimiento} />
        </div>
        <div className="mt-1 text-sm">{f.proveedor ?? '—'}</div>
        <div className="text-xs text-muted-foreground">
          {f.firmador ?? '—'} · {f.municipio ?? '—'}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
          <span>
            <b>{fmtEntero(f.totales)}</b> reses
          </span>
          <span>
            pie <b>{f0(f.pepKg)}</b>
          </span>
          <span>
            canal <b>{f1(f.pecKg)}</b>
          </span>
          <span>
            prom. <b>{f1(f.promKg)}</b>
          </span>
          {lista.length > 0 && <AvisosLote f={f} ctx={ctx} />}
        </div>
      </button>
    </li>
  );
}
