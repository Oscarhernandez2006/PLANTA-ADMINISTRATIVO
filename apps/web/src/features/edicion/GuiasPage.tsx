import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, Check, ChevronLeft, ChevronRight, CircleX, FileText, Filter, FileSignature, History, LoaderCircle, Paperclip, Save, ScanLine, Search, Trash2, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { EscanerDocumento } from '@/components/EscanerDocumento';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { urlAdjuntoGuia, useAdjuntarGuia, useAdjuntosGuia, useBitacoraGuia, useEditarGuia, useEliminarAdjuntoGuia, useGuia, useGuiaPorNumero, useGuias, type EditarGuiaInput, type EstadoGuia, type EstadoRealGuia, type GuiaDetalle, type GuiaFila } from './api';

/* Editar guía 2.0: lista de guías de movilización con recorrido, pesos camión vs báscula, estado
 * real y avisos; ficha de la guía con todo lo editable (cliente, procedencia, proveedor, placa,
 * conductor, declarados, lote, fechas ICA, estado, nota), los animales, la guía escaneada (PDF
 * desde el celular o el computador) y la bitácora. `?guia=26B…` abre esa guía. */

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
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '—');
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
const ESTADOS: { value: EstadoGuia; label: string }[] = [
  { value: 'activo', label: 'Activo · guía abierta en báscula' },
  { value: 'inactivo', label: 'Inactivo · guía cerrada' },
];
const ESTADO_REAL: Record<EstadoRealGuia, { texto: string; clase: string; punto: string }> = {
  en_bascula: { texto: 'En báscula', clase: 'bg-sky-100 text-sky-800', punto: 'bg-sky-500' },
  pesada_sin_orden: { texto: 'Pesada sin orden', clase: 'bg-amber-100 text-amber-900', punto: 'bg-amber-500' },
  parcial: { texto: 'Parcial en orden', clase: 'bg-amber-100 text-amber-900', punto: 'bg-amber-600' },
  en_orden: { texto: 'En orden', clase: 'bg-violet-100 text-violet-800', punto: 'bg-violet-500' },
  en_sacrificio: { texto: 'En sacrificio', clase: 'bg-primary/10 text-primary', punto: 'bg-primary' },
  cerrada: { texto: 'Cerrada', clase: 'bg-emerald-100 text-emerald-800', punto: 'bg-emerald-500' },
};
const ORDEN_ESTADOS: EstadoRealGuia[] = ['en_bascula', 'pesada_sin_orden', 'parcial', 'en_orden', 'en_sacrificio', 'cerrada'];

type Columna = 'reference' | 'date' | 'cliente' | 'proveedor' | 'placa' | 'pesados' | 'netoKg' | 'kgPie' | 'diferenciaPct' | 'estadoReal' | 'llegadaAt';
const VALOR: Record<Columna, (f: GuiaFila) => string | number> = {
  reference: (f) => f.reference,
  date: (f) => f.date,
  cliente: (f) => f.cliente ?? '',
  proveedor: (f) => f.proveedor ?? '',
  placa: (f) => f.placa ?? '',
  pesados: (f) => f.pesados,
  netoKg: (f) => f.netoKg ?? -1,
  kgPie: (f) => f.kgPie,
  diferenciaPct: (f) => Math.abs(f.diferenciaPct ?? 0),
  estadoReal: (f) => ORDEN_ESTADOS.indexOf(f.estadoReal),
  llegadaAt: (f) => f.llegadaAt,
};

/* ---------------------------------- Lista ---------------------------------- */

export function GuiasPage() {
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy });
  const [rango, setRango] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useGuias(rango.desde, rango.hasta);
  const { user } = useAuth();
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;

  const [params] = useSearchParams();
  const navigate = useNavigate();
  const guiaParam = params.get('guia');
  const porNumero = useGuiaPorNumero(guiaParam);
  useEffect(() => {
    if (porNumero.data?.id) navigate(`/recibo-materia-prima/editar-guia/${porNumero.data.id}`, { replace: true });
  }, [porNumero.data, navigate]);

  const lunes = sumarDias(hoy, -((new Date().getDay() + 6) % 7));
  const RAPIDOS = [
    { texto: 'Hoy', desde: hoy, hasta: hoy },
    { texto: 'Ayer', desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, -1) },
    { texto: 'Esta semana', desde: lunes, hasta: hoy },
    { texto: 'Este mes', desde: `${hoy.slice(0, 7)}-01`, hasta: hoy },
  ];
  const rapido = (desde: string, hasta: string) => {
    setBorrador({ desde, hasta });
    setRango({ desde, hasta });
  };
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState<EstadoRealGuia | null>(null);
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean }>({ col: 'reference', asc: false });
  const ordenar = (col: Columna) => setOrden((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: ['cliente', 'proveedor', 'placa'].includes(col) }));
  const todas = useMemo(() => data?.filas ?? [], [data]);
  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const base = todas.filter((f) => (!estado || f.estadoReal === estado) && (!q || [f.guia ?? '', `bc${f.reference}`, f.placa ?? '', f.conductor ?? '', f.proveedor ?? '', f.procedencia ?? '', f.cliente ?? '', f.referenciaLote ?? '', ...f.ordenes.map((o) => `ob${o.reference}`)].some((v) => v.toLowerCase().includes(q))));
    const v = VALOR[orden.col];
    return [...base].sort((a, b) => {
      const x = v(a), y = v(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
      return (orden.asc ? c : -c) || b.reference - a.reference;
    });
  }, [todas, busqueda, estado, orden]);
  const conteo = (e: EstadoRealGuia) => todas.filter((f) => f.estadoReal === e).length;
  const total = filas.reduce((s, f) => ({ declarados: s.declarados + (f.cantidad ?? 0), pesados: s.pesados + f.pesados, neto: s.neto + (f.netoKg ?? 0), pie: s.pie + f.kgPie, avisos: s.avisos + f.avisos.length }), { declarados: 0, pesados: 0, neto: 0, pie: 0, avisos: 0 });

  // Exportar la lista a Excel con vista previa.
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarDocumento = useCallback(() => {
    setDocumento((d) => {
      if (d) URL.revokeObjectURL(d.url);
      return null;
    });
    setGenerando(false);
  }, []);
  const exportar = async () => {
    setGenerando(true);
    try {
      const cols = 16;
      const { filas: hf, fila, vacia, lbl, pie } = constructorHoja(cols);
      fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
      fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
      fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
      fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
      fila(lbl('GUÍAS DE MOVILIZACIÓN', { span: cols, size: 14 }));
      fila(lbl('PERÍODO', { span: 2 }), { valor: `${fmtFecha(rango.desde)} AL ${fmtFecha(rango.hasta)}`, span: 4 }, lbl('GUÍAS', { span: 2 }), { valor: filas.length, span: 2 }, lbl('DECLARADOS / PESADOS', { span: 3 }), { valor: `${total.declarados} / ${total.pesados}`, span: 3 });
      vacia();
      fila(...['BC', 'FECHA', 'GUÍA', 'CLIENTE', 'PROVEEDOR', 'PROCEDENCIA', 'PLACA', 'DECLARADOS', 'PESADOS', 'NETO CAMIÓN (kg)', 'KG EN PIE', 'DIF. (kg)', 'DIF. %', 'OB', 'ESTADO', 'AVISOS'].map((h) => lbl(h)));
      for (const f of filas) fila({ valor: f.reference }, { valor: fmtFecha(f.date) }, { valor: f.guia ?? '—' }, { valor: f.cliente ?? '—', align: 'left' }, { valor: f.proveedor ?? '—', align: 'left' }, { valor: f.procedencia ?? '—', align: 'left' }, { valor: f.placa ?? '—' }, { valor: f.cantidad }, { valor: f.pesados }, { valor: f.netoKg, fmt: '#,##0' }, { valor: f.kgPie, fmt: '#,##0.0' }, { valor: f.diferenciaKg, fmt: '#,##0.0' }, { valor: f.diferenciaPct, fmt: '0.00' }, { valor: f.ordenes.map((o) => `OB${o.reference}`).join(', ') || '—' }, { valor: ESTADO_REAL[f.estadoReal].texto }, { valor: f.avisos.map((a) => a.texto).join(' · ') || '—', align: 'left' });
      fila(lbl(`TOTALES · ${filas.length} GUÍAS`, { span: 7, align: 'right' }), { valor: total.declarados, bold: true }, { valor: total.pesados, bold: true }, { valor: total.neto, fmt: '#,##0', bold: true }, { valor: total.pie, fmt: '#,##0.0', bold: true }, { valor: total.neto - total.pie, fmt: '#,##0.0', bold: true }, { valor: total.neto ? ((total.neto - total.pie) / total.neto) * 100 : null, fmt: '0.00', bold: true }, { valor: '', span: 3 });
      pie(user?.fullName ?? '');
      const hoja: HojaSacrificio = { nombre: `guias-${rango.desde}_${rango.hasta}.xlsx`, anchos: [6, 11, 20, 28, 26, 22, 9, 9, 8, 12, 10, 9, 7, 12, 14, 50], filas: hf, horizontal: true, pestana: 'Guías' };
      const r = await escribirXlsx(hoja);
      setDocumento({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `Guías de movilización · ${fmtFecha(rango.desde)} al ${fmtFecha(rango.hasta)} · Excel` });
    } finally {
      setGenerando(false);
    }
  };

  const Th = ({ col, children, className }: { col?: Columna; children: React.ReactNode; className?: string }) => (
    <th className={cn(col && 'cursor-pointer select-none hover:text-foreground', className)} onClick={col ? () => ordenar(col) : undefined}>
      <span className="inline-flex items-center gap-1">
        {children}
        {col && (orden.col === col ? orden.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />)}
      </span>
    </th>
  );

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando Excel…'} contenido={documento ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <header className="flex flex-wrap items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <FileSignature className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Editar guía</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Guías de movilización</h1>
        </div>
        <button type="button" title="Lista en Excel (con vista previa)" onClick={() => void exportar()} disabled={!filas.length || generando} className={cn(botonIcono, !filas.length && 'opacity-40')}>
          <IconoArchivo letra="X" />
        </button>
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
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Guía, BC, placa, conductor, proveedor, finca, cliente, OB" className="w-full sm:w-80" />
          </label>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
          {guiaParam && porNumero.isError && <p className="basis-full text-xs text-destructive">No existe la guía {guiaParam}.</p>}
          {todas.length > 0 && (
            <div className="flex basis-full flex-wrap gap-1.5 text-xs">
              <button type="button" onClick={() => setEstado(null)} className={cn('rounded-full border px-2.5 py-0.5 font-medium', !estado ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted')}>
                Todas · {todas.length}
              </button>
              {ORDEN_ESTADOS.filter((e) => conteo(e) > 0).map((e) => (
                <button key={e} type="button" onClick={() => setEstado(estado === e ? null : e)} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium', estado === e ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted')}>
                  <span className={cn('size-2 rounded-full', ESTADO_REAL[e].punto)} />
                  {ESTADO_REAL[e].texto} · {conteo(e)}
                </button>
              ))}
              {total.avisos > 0 && (
                <span className="ml-auto inline-flex items-center gap-1 text-amber-800">
                  <AlertTriangle className="size-3.5" /> {total.avisos} avisos en {filas.filter((f) => f.avisos.length).length} guías
                </span>
              )}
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
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las guías. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">{todas.length ? 'Ninguna guía coincide con la búsqueda o el estado.' : <>Sin guías entre {fmtFecha(rango.desde)} y {fmtFecha(rango.hasta)}. Amplía el rango de fechas.</>}</p>
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {filas.map((g) => (
                <li key={g.id}>
                  <Link to={`/recibo-materia-prima/editar-guia/${g.id}`} className="block px-4 py-3 hover:bg-accent/60">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-primary">{g.guia ?? `BC${g.reference}`}</span>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', ESTADO_REAL[g.estadoReal].clase)}>{ESTADO_REAL[g.estadoReal].texto}</span>
                    </div>
                    <div className="mt-1 text-sm">{g.cliente ?? '—'}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtFecha(g.date)} · {g.proveedor ?? '—'} · {g.procedencia ?? '—'} · {g.placa ?? '—'}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
                      <span>
                        <b>{g.pesados}</b>/{g.cantidad ?? '—'} animales
                      </span>
                      <span>camión {g.netoKg == null ? '—' : kg.format(g.netoKg)} kg</span>
                      <span>pie {kg.format(g.kgPie)} kg</span>
                      {g.diferenciaPct != null && <span className={cn(Math.abs(g.diferenciaPct) > 2 && 'font-semibold text-amber-800')}>{g.diferenciaPct > 0 ? '+' : ''}{g.diferenciaPct} %</span>}
                      {g.avisos.length > 0 && <span className="text-amber-800">{g.avisos.length} avisos</span>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="scrollbar-app hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                    <Th col="reference">BC · lote</Th>
                    <Th col="llegadaAt">Llegada</Th>
                    <Th>Guía</Th>
                    <Th col="cliente">Cliente</Th>
                    <Th col="proveedor">Proveedor · finca</Th>
                    <Th col="placa">Placa · conductor</Th>
                    <Th col="pesados">Decl. / pesados</Th>
                    <Th col="netoKg">Neto camión</Th>
                    <Th col="kgPie">Kg en pie</Th>
                    <Th col="diferenciaPct">Diferencia</Th>
                    <Th>Prom.</Th>
                    <Th>Recorrido</Th>
                    <Th>OB</Th>
                    <Th col="estadoReal">Estado</Th>
                    <Th>Avisos</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filas.map((g) => (
                    <tr key={g.id} className="text-center tabular-nums hover:bg-accent/60 [&>td]:px-2 [&>td]:py-2 [&>td]:align-middle">
                      <td className="font-semibold">
                        <Link to={`/recibo-materia-prima/editar-guia/${g.id}`} className="rounded text-primary underline-offset-2 hover:underline">
                          BC{g.reference}
                        </Link>
                        {g.referenciaLote && <div className="text-[10px] text-muted-foreground">lote {g.referenciaLote}</div>}
                      </td>
                      <td className="whitespace-nowrap">
                        {fmtFecha(g.date)}
                        <div className="text-[10px] text-muted-foreground">
                          {hora(g.llegadaAt)} · {g.creadaPor}
                        </div>
                      </td>
                      <td className="font-mono text-xs">
                        <Link to={`/recibo-materia-prima/editar-guia/${g.id}`} className="text-primary underline-offset-2 hover:underline">
                          {g.guia ?? '—'}
                        </Link>
                        {g.adjuntos > 0 && (
                          <span className="ml-1 inline-flex items-center text-muted-foreground" title={`${g.adjuntos} adjunto(s)`}>
                            <Paperclip className="size-3" />
                          </span>
                        )}
                      </td>
                      <td className="min-w-40 whitespace-normal">{g.cliente ?? '—'}</td>
                      <td className="min-w-40 whitespace-normal text-left">
                        <div>{g.proveedor ?? '—'}</div>
                        <div className="text-xs text-muted-foreground">{g.procedencia ?? '—'}</div>
                      </td>
                      <td className="whitespace-nowrap">
                        {g.placa ?? '—'}
                        <div className="text-[10px] text-muted-foreground">{g.conductor ?? ''}</div>
                      </td>
                      <td className={cn('whitespace-nowrap', g.cantidad != null && g.pesados > 0 && g.cantidad !== g.pesados && 'font-semibold text-amber-800')}>
                        {g.cantidad ?? '—'} / <b>{g.pesados}</b>
                        {g.libres > 0 && <div className="text-[10px] text-amber-800">{g.libres} sin orden</div>}
                      </td>
                      <td>{g.netoKg == null ? '—' : kg.format(g.netoKg)}</td>
                      <td>{g.kgPie ? n1.format(g.kgPie) : '—'}</td>
                      <td className={cn('whitespace-nowrap', g.diferenciaPct != null && Math.abs(g.diferenciaPct) > 2 && 'font-semibold text-amber-800')}>
                        {g.diferenciaKg == null ? '—' : `${g.diferenciaKg > 0 ? '+' : ''}${n1.format(g.diferenciaKg)}`}
                        {g.diferenciaPct != null && <div className="text-[10px]">{g.diferenciaPct > 0 ? '+' : ''}{g.diferenciaPct} %</div>}
                      </td>
                      <td className="whitespace-nowrap text-xs">
                        {g.pesoPromedioKg == null ? '—' : kg.format(g.pesoPromedioKg)} → {g.pesoPromedioPie == null ? '—' : n1.format(g.pesoPromedioPie)}
                        {g.promediado && <div className="text-[10px] text-amber-800">por lote</div>}
                      </td>
                      <td>
                        <Recorrido g={g} />
                      </td>
                      <td className="whitespace-nowrap text-xs">
                        {g.ordenes.length
                          ? g.ordenes.map((o) => (
                              <Link key={o.id} to={`/recibo-materia-prima/editar/${o.id}`} className="mr-1 text-primary underline-offset-2 hover:underline">
                                OB{o.reference}
                              </Link>
                            ))
                          : '—'}
                      </td>
                      <td>
                        <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', ESTADO_REAL[g.estadoReal].clase)}>{ESTADO_REAL[g.estadoReal].texto}</span>
                      </td>
                      <td>
                        <Avisos avisos={g.avisos} compacto />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                  <tr className="text-center tabular-nums [&>td]:px-2 [&>td]:py-2.5">
                    <td colSpan={6} className="text-left">
                      {fmtEntero(filas.length)} {filas.length === 1 ? 'guía' : 'guías'}
                      {filas.length !== todas.length ? ` (de ${todas.length})` : ''}
                    </td>
                    <td>
                      {fmtEntero(total.declarados)} / {fmtEntero(total.pesados)}
                    </td>
                    <td>{kg.format(total.neto)}</td>
                    <td>{n1.format(total.pie)}</td>
                    <td>
                      {n1.format(total.neto - total.pie)}
                      {total.neto > 0 && <div className="font-normal">{(((total.neto - total.pie) / total.neto) * 100).toFixed(2)} %</div>}
                    </td>
                    <td colSpan={5} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">Diferencia = neto del camión − suma de la báscula en pie (merma de transporte/espera o diferencia de básculas). Prom. = promedio en camión → promedio en pie. Recorrido: báscula · Box · pieles · canal.</p>
    </div>
  );
}

function Recorrido({ g }: { g: GuiaFila }) {
  const total = Math.max(1, g.pesados || g.cantidad || 1);
  const pasos = [
    { t: 'Báscula', n: g.pesados },
    { t: 'OB', n: g.enOrden },
    { t: 'Box', n: g.box },
    { t: 'Pieles', n: g.pieles },
    { t: 'Canal', n: g.canal },
  ];
  return (
    <div className="flex items-center justify-center gap-1" title={pasos.map((p) => `${p.t} ${p.n}/${total}`).join(' · ')}>
      {pasos.map((p) => (
        <span key={p.t} className="flex flex-col items-center gap-0.5 text-[9px] text-muted-foreground">
          <span className={cn('h-1.5 w-7 rounded-full', p.n >= total && total > 0 ? 'bg-emerald-500' : p.n > 0 ? 'bg-primary/60' : 'bg-muted')} />
          {p.t}
        </span>
      ))}
    </div>
  );
}

function Avisos({ avisos, compacto = false }: { avisos: { texto: string; grave: boolean }[]; compacto?: boolean }) {
  if (!avisos.length) return compacto ? <span className="text-xs text-muted-foreground">—</span> : <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-sm text-emerald-900"><Check className="size-4" /> Guía sin novedades.</p>;
  if (compacto) {
    const graves = avisos.filter((a) => a.grave).length;
    return (
      <span title={avisos.map((a) => a.texto).join('\n')} className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold', graves ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')}>
        <AlertTriangle className="size-3" /> {avisos.length}
      </span>
    );
  }
  return (
    <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm">
      {avisos.map((a) => (
        <li key={a.texto} className={cn('flex items-start gap-2', a.grave ? 'text-red-800' : 'text-amber-900')}>
          <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', a.grave ? 'bg-red-600' : 'bg-amber-500')} />
          {a.texto}
        </li>
      ))}
    </ul>
  );
}

/* ---------------------------------- Ficha ---------------------------------- */

interface Form {
  cliente: string;
  procedencia: string;
  proveedor: string;
  placa: string;
  conductor: string;
  cantidad: string;
  referenciaLote: string;
  guiaExpedicion: string;
  guiaVence: string;
  estado: EstadoGuia;
  observaciones: string;
  motivo: string;
}
const aForm = (d: GuiaDetalle): Form => ({ cliente: d.cliente ?? '', procedencia: d.procedencia ?? '', proveedor: d.proveedor ?? '', placa: d.placa ?? '', conductor: d.conductor ?? '', cantidad: d.cantidad == null ? '' : String(d.cantidad), referenciaLote: d.referenciaLote ?? '', guiaExpedicion: d.guiaExpedicion ?? '', guiaVence: d.guiaVence ?? '', estado: d.estado, observaciones: d.observaciones ?? '', motivo: '' });

export function EditarGuiaPage() {
  const { id } = useParams();
  const { data, isLoading, isError } = useGuia(id);
  const editar = useEditarGuia(id);
  const [form, setForm] = useState<Form | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  useEffect(() => {
    if (data) setForm(aForm(data));
    setError(null);
  }, [data]);

  if (!data || !form) {
    return (
      <div className="flex flex-col gap-5">
        <Cabecera data={null} />
        {isLoading && (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        )}
        {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la guía o no se pudo cargar.</Card>}
      </div>
    );
  }

  const conActual = (lista: { valor: string; etiqueta: string }[], actual: string | null) => (actual && !lista.some((o) => o.valor === actual) ? [{ valor: actual, etiqueta: actual }, ...lista] : lista);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const cambios: EditarGuiaInput = {};
  if (form.cliente && form.cliente !== (data.cliente ?? '')) cambios.cliente = form.cliente;
  if (form.procedencia && form.procedencia !== (data.procedencia ?? '')) cambios.procedencia = form.procedencia;
  if (form.proveedor && form.proveedor !== (data.proveedor ?? '')) cambios.proveedor = form.proveedor;
  if (form.placa.trim().toUpperCase() !== (data.placa ?? '')) cambios.placa = form.placa.trim() || null;
  if (form.conductor.trim().toUpperCase() !== (data.conductor ?? '')) cambios.conductor = form.conductor.trim() || null;
  if ((form.cantidad === '' ? null : Number(form.cantidad)) !== data.cantidad) cambios.cantidad = form.cantidad === '' ? null : Number(form.cantidad);
  if (form.referenciaLote.trim() !== (data.referenciaLote ?? '')) cambios.referenciaLote = form.referenciaLote.trim() || null;
  if ((form.guiaExpedicion || null) !== data.guiaExpedicion) cambios.guiaExpedicion = form.guiaExpedicion || null;
  if ((form.guiaVence || null) !== data.guiaVence) cambios.guiaVence = form.guiaVence || null;
  if (form.estado !== data.estado) cambios.estado = form.estado;
  if (form.observaciones !== (data.observaciones ?? '')) cambios.observaciones = form.observaciones;
  const nCambios = Object.keys(cambios).length;
  if (nCambios && form.motivo.trim()) cambios.motivo = form.motivo.trim();
  const tocaAnimales = !!(cambios.cliente || cambios.procedencia || cambios.proveedor || cambios.placa !== undefined || cambios.conductor !== undefined);
  const vigenciaInvalida = !!form.guiaExpedicion && !!form.guiaVence && form.guiaVence < form.guiaExpedicion;
  const puedeGuardar = nCambios > 0 && !!form.cliente && !vigenciaInvalida && !editar.isPending;

  const guardar = async () => {
    if (!puedeGuardar) return;
    setError(null);
    setMensaje(null);
    try {
      const r = await editar.mutateAsync(cambios);
      setMensaje(r.cambios.length ? `Guía ${r.guia ?? ''} actualizada: ${r.cambios.join(' · ')}${r.animalesActualizados ? ` · ${r.animalesActualizados} animales de Peso en Pie actualizados` : ''}.` : 'Sin cambios.');
      setConfirmar(false);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la guía.'));
      setConfirmar(false);
    }
  };
  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    if (tocaAnimales && data.ordenes.length) setConfirmar(true);
    else void guardar();
  };

  return (
    <div className="flex flex-col gap-5">
      <Cabecera data={data} />
      <Ficha data={data} />
      <Avisos avisos={data.avisos} />

      <form onSubmit={enviar} className="flex flex-col gap-5">
        <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <Campo etiqueta="Guía No." htmlFor="g-guia">
            <Input id="g-guia" readOnly tabIndex={-1} value={data.guia ?? `BC${data.reference}`} className={cn(bloqueado, 'font-mono font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Estado" htmlFor="g-estado">
            <Select id="g-estado" value={form.estado} onChange={(e) => set('estado', e.target.value as EstadoGuia)}>
              {ESTADOS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="Cliente" htmlFor="g-cliente">
            <Combobox id="g-cliente" value={form.cliente} onChange={(v) => set('cliente', v)} options={conActual(data.opciones.clientes, data.cliente).map((o) => ({ value: o.valor, label: o.etiqueta }))} placeholder="Escribe para buscar el cliente" emptyText="Ningún cliente coincide" />
          </Campo>
          <Campo etiqueta="Proveedor" htmlFor="g-proveedor">
            <Combobox id="g-proveedor" value={form.proveedor} onChange={(v) => set('proveedor', v)} options={conActual(data.opciones.proveedores, data.proveedor).map((o) => ({ value: o.valor, label: o.etiqueta }))} placeholder="Escribe para buscar el proveedor" emptyText="Ningún proveedor coincide" />
          </Campo>
          <Campo etiqueta="Procedencia (finca)" htmlFor="g-procedencia">
            <Combobox id="g-procedencia" value={form.procedencia} onChange={(v) => set('procedencia', v)} options={conActual(data.opciones.procedencias, data.procedencia).map((o) => ({ value: o.valor, label: o.etiqueta }))} placeholder="Escribe para buscar la procedencia" emptyText="Ninguna procedencia coincide" />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Placa" htmlFor="g-placa">
              <Input id="g-placa" value={form.placa} onChange={(e) => set('placa', e.target.value.toUpperCase())} maxLength={12} className="uppercase" />
            </Campo>
            <Campo etiqueta="Conductor" htmlFor="g-conductor">
              <Input id="g-conductor" value={form.conductor} onChange={(e) => set('conductor', e.target.value.toUpperCase())} maxLength={120} className="uppercase" />
            </Campo>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Animales declarados" htmlFor="g-cantidad">
              <Input id="g-cantidad" type="number" min={0} value={form.cantidad} onChange={(e) => set('cantidad', e.target.value)} className="text-center" />
            </Campo>
            <Campo etiqueta="Referencia de lote" htmlFor="g-lote">
              <Input id="g-lote" value={form.referenciaLote} onChange={(e) => set('referenciaLote', e.target.value)} maxLength={40} className="text-center" />
            </Campo>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Guía ICA · expedida" htmlFor="g-expedicion">
              <Input id="g-expedicion" type="date" value={form.guiaExpedicion} onChange={(e) => set('guiaExpedicion', e.target.value)} />
            </Campo>
            <Campo etiqueta="Guía ICA · vence" htmlFor="g-vence">
              <Input id="g-vence" type="date" value={form.guiaVence} onChange={(e) => set('guiaVence', e.target.value)} aria-invalid={vigenciaInvalida} />
            </Campo>
          </div>
          <Campo etiqueta="Observaciones (nota de la guía)" htmlFor="g-obs" className="sm:col-span-2">
            <textarea id="g-obs" value={form.observaciones} onChange={(e) => set('observaciones', e.target.value)} rows={2} className="flex w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="Nota de la guía (opcional)" />
          </Campo>
          <Campo etiqueta="Motivo del cambio (opcional, queda en la bitácora)" htmlFor="g-motivo" className="sm:col-span-2">
            <Input id="g-motivo" value={form.motivo} onChange={(e) => set('motivo', e.target.value)} maxLength={300} placeholder="Ej. la placa venía mal digitada" />
          </Campo>
          <ul className="space-y-1 text-xs text-muted-foreground sm:col-span-2">
            <li>Cliente, procedencia, proveedor, placa y conductor se copian a los {data.pesados} animales de Peso en Pie de esta guía. El cliente de la OB se cambia en Editar información.</li>
            {vigenciaInvalida && <li className="text-destructive">La guía no puede vencer antes de expedirse.</li>}
            {!form.cliente && <li className="text-destructive">El cliente es obligatorio.</li>}
          </ul>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
          {mensaje && (
            <p role="status" className="text-sm font-medium text-primary sm:col-span-2">
              {mensaje}
            </p>
          )}
        </Card>
        <div className="flex items-center justify-center gap-3">
          <Button type="submit" size="lg" disabled={!puedeGuardar} title="Guardar cambios (Enter)" className="h-14 w-14 p-0 [&_svg]:size-7">
            {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
            <span className="sr-only">Guardar cambios</span>
          </Button>
          <span className="text-sm text-muted-foreground">{nCambios ? `${nCambios} ${nCambios === 1 ? 'cambio' : 'cambios'} por guardar` : 'Sin cambios'}</span>
        </div>
      </form>

      {confirmar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !editar.isPending && setConfirmar(false)}>
          <div role="dialog" aria-modal className="w-full max-w-lg rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
            <h2 className="text-base font-semibold">Confirmar cambios en la guía {data.guia}</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              La guía ya está en {data.ordenes.map((o) => `OB${o.reference}`).join(', ')}. Los datos nuevos se copian a sus {data.pesados} animales de Peso en Pie; la orden conserva su cliente (se cambia en Editar información).
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirmar(false)} disabled={editar.isPending}>
                Cancelar
              </Button>
              <Button type="button" onClick={() => void guardar()} disabled={editar.isPending}>
                {editar.isPending && <LoaderCircle className="animate-spin" />} Guardar
              </Button>
            </div>
          </div>
        </div>
      )}

      <Adjuntos data={data} />
      <Animales data={data} />
      <Bitacora id={data.id} />
    </div>
  );
}

function Cabecera({ data }: { data: GuiaDetalle | null }) {
  const estado = data ? ESTADO_REAL[data.estadoReal] : null;
  return (
    <header className="flex flex-wrap items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
        <FileSignature className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted-foreground">
          <Link to="/recibo-materia-prima/editar-guia" className="hover:underline">
            Editar guía
          </Link>
        </p>
        <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
          <span className="font-mono">{data ? (data.guia ?? `BC${data.reference}`) : 'Guía'}</span>
          {estado && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', estado.clase)}>{estado.texto}</span>}
          {data && <span className="text-sm font-normal text-muted-foreground">BC{data.reference}{data.referenciaLote ? ` · lote ${data.referenciaLote}` : ''}</span>}
        </h1>
      </div>
      {data && (
        <div role="toolbar" className="flex flex-wrap items-center gap-1">
          <Link to={data.anterior ? `/recibo-materia-prima/editar-guia/${data.anterior.id}` : '#'} title={data.anterior ? `BC${data.anterior.reference} · ${data.anterior.guia ?? ''}` : 'No hay anterior'} className={cn(botonIcono, !data.anterior && 'pointer-events-none opacity-30')}>
            <ChevronLeft className="size-5" />
          </Link>
          <Link to={data.siguiente ? `/recibo-materia-prima/editar-guia/${data.siguiente.id}` : '#'} title={data.siguiente ? `BC${data.siguiente.reference} · ${data.siguiente.guia ?? ''}` : 'No hay siguiente'} className={cn(botonIcono, !data.siguiente && 'pointer-events-none opacity-30')}>
            <ChevronRight className="size-5" />
          </Link>
          <span className="mx-1 h-6 w-px bg-border" />
          {data.guia && (
            <Link to={`/recibo-materia-prima/consultar-animal?codigo=${data.guia}`} title="Animales de la guía en Consultar por número de animal" className={botonIcono}>
              <Search className="size-5" />
            </Link>
          )}
          {data.libres > 0 && (
            <Link to="/recibo-materia-prima/registrar" title={`Abrir orden con los ${data.libres} animales libres`} className={botonIcono}>
              <FileText className="size-5" />
            </Link>
          )}
          <Link to="/recibo-materia-prima/editar-guia" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
            <CircleX className="size-6" />
          </Link>
        </div>
      )}
    </header>
  );
}

function Ficha({ data }: { data: GuiaDetalle }) {
  const total = Math.max(1, data.pesados || data.cantidad || 1);
  const Paso = ({ titulo, n, sub }: { titulo: string; n: number; sub?: string }) => (
    <div className="rounded-lg border border-border px-3 py-2">
      <div className="flex items-baseline justify-between text-xs text-muted-foreground">
        <span className="font-semibold uppercase tracking-wide">{titulo}</span>
        <span className="tabular-nums">
          <b className="text-base text-foreground">{n}</b>/{total}
        </span>
      </div>
      <div className="my-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', n >= total ? 'bg-emerald-500' : 'bg-primary/60')} style={{ width: `${Math.min(100, (n / total) * 100)}%` }} />
      </div>
      <div className="text-[11px] text-muted-foreground">{sub ?? ''}</div>
    </div>
  );
  return (
    <Card className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-6">
      <div className="xl:col-span-2">
        <div className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Truck className="size-3.5" /> Camión
        </div>
        <div className="mt-1 font-semibold">{data.cliente ?? '—'}</div>
        <div className="text-sm">
          {data.proveedor ?? '—'} · {data.procedencia ?? '—'}
        </div>
        <div className="mt-1 text-xs text-muted-foreground tabular-nums">
          Llegó {fmtFecha(data.date)} {hora(data.llegadaAt)} · {data.placa ?? '—'} {data.conductor ? `· ${data.conductor}` : ''} · registrada por {data.creadaPor}
        </div>
        <div className="mt-1 text-xs text-muted-foreground tabular-nums">
          Entrada {data.entradaKg == null ? '—' : kg.format(data.entradaKg)} − salida {data.salidaKg == null ? '—' : kg.format(data.salidaKg)} = <b className="text-foreground">neto {data.netoKg == null ? '—' : kg.format(data.netoKg)} kg</b>
          {data.pesoPromedioKg != null && ` · prom. ${n1.format(data.pesoPromedioKg)} kg`}
          {data.repesajeRonda > 0 && ` · ${data.repesajeRonda} repesaje(s)`}
        </div>
      </div>
      <Paso titulo="Báscula en pie" n={data.pesados} sub={data.pesados ? `${hora(data.primerPesaje)} – ${hora(data.ultimoPesaje)}${data.corrales.length ? ` · corral ${data.corrales.join(', ')}` : ''}` : 'pendiente'} />
      <Paso titulo="Orden" n={data.enOrden} sub={data.ordenes.length ? data.ordenes.map((o) => `OB${o.reference}`).join(', ') : data.libres ? `${data.libres} libres` : 'pendiente'} />
      <Paso titulo="Box · Pieles · Canal" n={data.canal} sub={`box ${data.box} · pieles ${data.pieles} · canal ${data.canal}`} />
      <div className="rounded-lg border border-border px-3 py-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Camión vs báscula</div>
        <div className="mt-1 text-sm tabular-nums">
          <div>
            pie <b>{data.kgPie ? n1.format(data.kgPie) : '—'}</b> kg{data.pesoPromedioPie != null && <span className="text-xs text-muted-foreground"> · prom. {n1.format(data.pesoPromedioPie)}</span>}
          </div>
          <div className={cn('text-lg font-bold', data.diferenciaPct != null && Math.abs(data.diferenciaPct) > 2 ? 'text-amber-700' : 'text-primary')}>{data.diferenciaKg == null ? '—' : `${data.diferenciaKg > 0 ? '+' : ''}${n1.format(data.diferenciaKg)} kg`}</div>
          <div className="text-xs text-muted-foreground">{data.diferenciaPct == null ? 'sin comparar' : `${data.diferenciaPct > 0 ? '+' : ''}${data.diferenciaPct} % del neto`}</div>
        </div>
      </div>
    </Card>
  );
}

const ESTADO_ANIMAL: Record<string, { texto: string; clase: string }> = {
  libre: { texto: 'sin orden', clase: 'bg-amber-100 text-amber-900' },
  en_orden: { texto: 'en orden', clase: 'bg-violet-100 text-violet-800' },
  box: { texto: 'sacrificado', clase: 'bg-sky-100 text-sky-800' },
  piel: { texto: 'piel pesada', clase: 'bg-sky-100 text-sky-800' },
  canal: { texto: 'canal pesada', clase: 'bg-emerald-100 text-emerald-800' },
};

function Animales({ data }: { data: GuiaDetalle }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-accent/40">
        <h2 className="text-sm font-semibold">Animales de la guía</h2>
        <span className="text-xs text-muted-foreground">
          {data.animales.length} pesados · {data.libres} sin orden · {data.canal} con canal
        </span>
        <span className="ml-auto text-xs text-primary">{abierto ? 'Ocultar' : 'Ver'}</span>
      </button>
      {abierto && (
        <div className="scrollbar-app overflow-x-auto border-t border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
                <th>Báscula</th>
                <th>Hora</th>
                <th>Corral</th>
                <th>Tipo</th>
                <th>PEP (kg)</th>
                <th>Repesaje</th>
                <th>OB · pos.</th>
                <th>Código</th>
                <th>Turno</th>
                <th>Piel</th>
                <th>Canal (kg)</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.animales.map((a) => (
                <tr key={a.pieId} className="text-center tabular-nums [&>td]:px-2 [&>td]:py-1.5">
                  <td className="text-xs">
                    BP{a.bp} · {a.referencia}
                  </td>
                  <td>{hora(a.pesadoAt)}</td>
                  <td>{a.corral ?? '—'}</td>
                  <td className="text-xs">{a.tipo ?? '—'}</td>
                  <td>
                    {a.pesoKg == null ? '—' : n1.format(a.pesoKg)}
                    {a.promediado && <span className="ml-0.5 text-[10px] text-amber-700">≈</span>}
                  </td>
                  <td className="text-xs">{a.repesajes.length ? a.repesajes.map((r) => `${n1.format(r.antes)}→${n1.format(r.despues)}`).join(' · ') : '—'}</td>
                  <td>
                    {a.ob ? (
                      <Link to={`/recibo-materia-prima/editar/${a.obId}`} className="text-primary underline-offset-2 hover:underline">
                        OB{a.ob} · {a.posicion}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{a.codigo ? <Link to={`/recibo-materia-prima/consultar-animal?codigo=${a.codigo}`} className="font-mono text-primary underline-offset-2 hover:underline">{a.codigo}</Link> : '—'}</td>
                  <td className="font-semibold">{a.turno ?? '—'}</td>
                  <td>{a.pielKg == null ? '—' : n1.format(a.pielKg)}</td>
                  <td>{a.canalKg == null ? '—' : n1.format(a.canalKg)}</td>
                  <td>
                    <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', ESTADO_ANIMAL[a.estado].clase)}>{ESTADO_ANIMAL[a.estado].texto}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Adjuntos({ data }: { data: GuiaDetalle }) {
  const adjuntos = useAdjuntosGuia(data.id);
  const adjuntar = useAdjuntarGuia(data.id);
  const eliminar = useEliminarAdjuntoGuia();
  const [escaner, setEscaner] = useState(false);
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string }) | null>(null);
  const [cargando, setCargando] = useState(false);
  const cerrar = useCallback(() => {
    setDocumento((d) => {
      if (d) URL.revokeObjectURL(d.url);
      return null;
    });
    setCargando(false);
  }, []);
  const ver = async (a: { id: string; nombre: string }) => {
    setCargando(true);
    try {
      setDocumento({ url: await urlAdjuntoGuia(a.id), nombre: a.nombre, titulo: a.nombre });
    } finally {
      setCargando(false);
    }
  };
  const subirPdf = async (f: File | undefined) => {
    if (!f) return;
    const base64 = await new Promise<string>((ok, err) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(',')[1]);
      r.onerror = () => err(new Error('No se pudo leer el archivo.'));
      r.readAsDataURL(f);
    });
    await adjuntar.mutateAsync({ nombre: f.name, mime: f.type === 'application/pdf' ? 'application/pdf' : f.type === 'image/png' ? 'image/png' : 'image/jpeg', base64 });
  };
  const lista = adjuntos.data ?? [];
  return (
    <Card className="p-4">
      <VisorPdf documento={documento} cargando={cargando} titulo={documento?.titulo ?? 'Abriendo…'} onCerrar={cerrar} />
      <EscanerDocumento abierto={escaner} titulo={`Escanear guía ${data.guia ?? `BC${data.reference}`}`} nombreSugerido={`guia-${data.guia ?? `BC${data.reference}`}`} onCerrar={() => setEscaner(false)} onGuardar={async (r) => { await adjuntar.mutateAsync({ nombre: r.nombre, mime: 'application/pdf', base64: r.base64, paginas: r.paginas, descripcion: 'Guía escaneada en SIGPRO' }); }} />
      <div className="flex flex-wrap items-center gap-2">
        <Paperclip className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">Guía escaneada y adjuntos</h2>
        <span className="text-xs text-muted-foreground">{lista.length ? `${lista.length} archivo(s)` : 'sin adjuntos'}</span>
        <div className="ml-auto flex flex-wrap gap-1.5">
          <Button type="button" size="sm" onClick={() => setEscaner(true)}>
            <ScanLine /> Escanear guía
          </Button>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-muted">
            <FileText className="size-3.5" /> Subir PDF / foto
            <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => void subirPdf(e.target.files?.[0])} />
          </label>
        </div>
      </div>
      {adjuntar.isError && <p className="mt-2 text-sm text-destructive">{mensajeError(adjuntar.error, 'No se pudo guardar el adjunto.')}</p>}
      {lista.length > 0 && (
        <ul className="mt-3 divide-y divide-border text-sm">
          {lista.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <button type="button" onClick={() => void ver(a)} className="inline-flex items-center gap-2 font-medium text-primary underline-offset-2 hover:underline">
                <IconoArchivo letra={a.mime === 'application/pdf' ? 'PDF' : 'X'} /> {a.nombre}
              </button>
              <span className="text-xs text-muted-foreground">
                {a.paginas ? `${a.paginas} pág. · ` : ''}
                {Math.round(a.bytes / 1024)} KB · {a.usuario} · {fechaHora(a.fecha)}
                {a.descripcion ? ` · ${a.descripcion}` : ''}
              </span>
              <button type="button" onClick={() => window.confirm(`¿Eliminar ${a.nombre}?`) && eliminar.mutate({ id: a.id })} className="ml-auto rounded-md p-1 text-muted-foreground hover:bg-red-50 hover:text-red-700" title="Eliminar adjunto">
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-muted-foreground">Escanear guía: toma la foto con la cámara del celular o sube una imagen; SIGPRO detecta los bordes (se pueden ajustar), endereza la hoja, aplica el filtro de documento y arma el PDF con vista previa antes de guardarlo.</p>
    </Card>
  );
}

const ACCION: Record<string, string> = { creada: 'Registrada', editada: 'Editada', adjunto: 'Adjunto', adjunto_eliminado: 'Adjunto eliminado' };

function Bitacora({ id }: { id: string }) {
  const bitacora = useBitacoraGuia(id);
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <History className="size-4 text-primary" /> Bitácora
      </h2>
      {bitacora.isLoading ? (
        <p className="mt-2 text-xs text-muted-foreground">Cargando…</p>
      ) : !bitacora.data?.length ? (
        <p className="mt-2 text-xs text-muted-foreground">Sin anotaciones.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border text-xs">
          {bitacora.data.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5">
              <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{fechaHora(e.fecha)}</span>
              <span className="font-medium">{e.usuario}</span>
              <span className="rounded bg-muted px-1.5 text-[10px] font-semibold uppercase">{ACCION[e.accion] ?? e.accion}</span>
              <span className="basis-full pl-[6.75rem]">{e.detalle}</span>
              {e.motivo && <span className="basis-full pl-[6.75rem] italic text-muted-foreground">“{e.motivo}”</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
