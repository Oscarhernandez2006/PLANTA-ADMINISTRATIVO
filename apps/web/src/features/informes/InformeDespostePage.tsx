import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, BarChart3, Barcode, CalendarDays, FileSpreadsheet, FileText, Filter, ListOrdered, LoaderCircle, Lock, LockOpen, Search, ShoppingBasket, Tag, Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { useConsolidadoDesposte, useInformeDesposte, useOpPorNumero, type ConsolidadoDesposte, type EstadoRealOP, type FilaDesposte, type FiltroSacrificio, type ProcesoAcond, type RangoRnd } from './api';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from './sacrificio-excel';
import { VistaHoja } from './VistaHoja';
import { TIPOS, consecutivo, lote, trasladoNo, type ConfigTipo, type TipoInforme } from './tipo-informe';

/* 01.6 Informe desposte 2.0: lista de órdenes de producción (OP) con su orden de traslado de M.P.
 * a sala, estado real, avance de salida, rendimiento y avisos; filtros rápidos, búsqueda, orden
 * por columna, chips por estado, Excel con vista previa, ?op= y el consolidado del periodo por
 * cliente y producto. La misma vista sirve para Informe acondicionamiento (sin los extras 2.0). */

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
const fmtKgs = (n: number) => (n ? `${kg.format(n)} kg` : '—');
const fmtPct = (n: number | null | undefined) => (n == null ? '—' : `${n1.format(n)} %`);
export const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
export const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '—');
export const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
export const duracion = (min: number | null | undefined) => (min == null ? '—' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`);

export const ESTADO_REAL_OP: Record<EstadoRealOP, { texto: string; clase: string; punto: string }> = {
  programada: { texto: 'Programada', clase: 'bg-muted text-muted-foreground', punto: 'bg-slate-400' },
  en_proceso: { texto: 'En proceso', clase: 'bg-sky-100 text-sky-800', punto: 'bg-sky-500' },
  etiquetada: { texto: 'Etiquetada sin cerrar', clase: 'bg-amber-100 text-amber-900', punto: 'bg-amber-500' },
  cerrada: { texto: 'Cerrada', clase: 'bg-emerald-100 text-emerald-800', punto: 'bg-emerald-500' },
};
const ORDEN_ESTADOS: EstadoRealOP[] = ['programada', 'en_proceso', 'etiquetada', 'cerrada'];
export const PROCESO: Record<ProcesoAcond, { texto: string; clase: string }> = {
  porcionado: { texto: 'Porcionado', clase: 'bg-violet-100 text-violet-800' },
  inyectado: { texto: 'Inyectado', clase: 'bg-cyan-100 text-cyan-800' },
};

const ARCHIVOS: { id: string; icono: LucideIcon; iconoFila: LucideIcon; titulo: string; ruta: (base: string, id: string) => string }[] = [
  { id: 'informe', icono: FileText, iconoFila: FileText, titulo: 'Informe de producción', ruta: (base, id) => `${base}/${id}` },
  { id: 'etiquetas', icono: Barcode, iconoFila: Tag, titulo: 'Detalle de embalaje', ruta: (base, id) => `${base}/${id}/embalaje` },
  { id: 'tiendas', icono: ShoppingBasket, iconoFila: Tag, titulo: 'Detalle de embalaje x tiendas', ruta: (base, id) => `${base}/${id}/embalaje-tiendas` },
];

type Columna = 'op' | 'proceso' | 'cliente' | 'fecha' | 'canales' | 'kgEntrada' | 'kgEtiquetado' | 'rendimiento' | 'etiquetas' | 'avance' | 'avisos' | 'estado' | 'duracion';
const avanceDe = (f: FilaDesposte) => (f.canastillas && f.canastillas.cerradas ? (f.canastillas.trasladadas + f.canastillas.despachadas) / f.canastillas.cerradas : 0);
const VALOR: Record<Columna, (f: FilaDesposte) => string | number> = {
  op: (f) => f.op,
  proceso: (f) => f.proceso ?? '',
  cliente: (f) => f.cliente,
  fecha: (f) => f.fecha,
  canales: (f) => f.canales,
  kgEntrada: (f) => f.kgEntrada,
  kgEtiquetado: (f) => f.kgEtiquetado,
  rendimiento: (f) => f.rendimiento ?? -1,
  etiquetas: (f) => f.etiquetas,
  avance: avanceDe,
  avisos: (f) => (f.avisos ?? []).length + (f.avisos ?? []).filter((a) => a.grave).length * 100,
  estado: (f) => (f.estadoReal ? ORDEN_ESTADOS.indexOf(f.estadoReal) : f.cerrada ? 3 : 1),
  duracion: (f) => f.tiempos?.duracionMin ?? -1,
};

export const InformeDespostePage = () => <ListaInforme tipo="desposte" />;
export const InformeAcondicionamientoPage = () => <ListaInforme tipo="acondicionamiento" />;

function ListaInforme({ tipo }: { tipo: TipoInforme }) {
  const c = TIPOS[tipo];
  const dos = true;
  const acond = tipo === 'acondicionamiento';
  const hoy = hoyLocal();
  const { user } = useAuth();
  const [borrador, setBorrador] = useState<FiltroSacrificio>({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy, cliente: '' });
  const [filtro, setFiltro] = useState<FiltroSacrificio>(borrador);
  const { data, isLoading, isFetching, isError } = useInformeDesposte(tipo, filtro);
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;

  // ?op=11 abre esa OP directamente.
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const opParam = Number(params.get(acond ? 'oc' : 'op')) || null;
  const porNumero = useOpPorNumero(tipo, opParam);
  useEffect(() => {
    if (porNumero.data?.id) navigate(`${c.ruta}/${porNumero.data.id}`, { replace: true });
  }, [porNumero.data, navigate, c.ruta]);

  const lunes = sumarDias(hoy, -((new Date().getDay() + 6) % 7));
  const RAPIDOS = [
    { texto: 'Hoy', desde: hoy, hasta: hoy },
    { texto: 'Ayer', desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, -1) },
    { texto: 'Esta semana', desde: lunes, hasta: hoy },
    { texto: 'Este mes', desde: `${hoy.slice(0, 7)}-01`, hasta: hoy },
    { texto: 'Mes anterior', desde: `${sumarDias(`${hoy.slice(0, 7)}-01`, -1).slice(0, 7)}-01`, hasta: sumarDias(`${hoy.slice(0, 7)}-01`, -1) },
  ];
  const rapido = (desde: string, hasta: string) => {
    const f = { ...borrador, desde, hasta };
    setBorrador(f);
    setFiltro(f);
  };
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState<EstadoRealOP | null>(null);
  const [proceso, setProceso] = useState<ProcesoAcond | null>(null);
  const [soloAvisos, setSoloAvisos] = useState(false);
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean }>({ col: 'op', asc: false });
  const ordenar = (col: Columna) => setOrden((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: col === 'cliente' }));
  const [vista, setVista] = useState<'ordenes' | 'consolidado'>('ordenes');
  const consolidado = useConsolidadoDesposte(tipo, filtro, vista === 'consolidado');

  const todas = useMemo(() => data?.filas ?? [], [data]);
  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const base = todas.filter((f) => (!estado || f.estadoReal === estado) && (!proceso || f.proceso === proceso) && (!soloAvisos || (f.avisos ?? []).length > 0) && (!q || [lote({ tipo, op: f.op, od: f.od }), trasladoNo({ tipo, op: f.op, od: f.od }), f.cliente, f.fecha].some((v) => v.toLowerCase().includes(q))));
    const v = VALOR[orden.col];
    return [...base].sort((a, b) => {
      const x = v(a), y = v(b);
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
      return (orden.asc ? r : -r) || b.op - a.op;
    });
  }, [todas, busqueda, estado, proceso, soloAvisos, orden, tipo]);
  const conteo = (e: EstadoRealOP) => todas.filter((f) => f.estadoReal === e).length;
  const total = filas.reduce((a, f) => ({ canales: a.canales + f.canales, kgEntrada: a.kgEntrada + f.kgEntrada, kgEtiquetado: a.kgEtiquetado + f.kgEtiquetado, etiquetas: a.etiquetas + f.etiquetas, avisos: a.avisos + (f.avisos ?? []).length, graves: a.graves + (f.avisos ?? []).filter((x) => x.grave).length, cerradas: a.cerradas + (f.canastillas?.cerradas ?? 0), salidas: a.salidas + (f.canastillas ? f.canastillas.trasladadas + f.canastillas.despachadas : 0) }), { canales: 0, kgEntrada: 0, kgEtiquetado: 0, etiquetas: 0, avisos: 0, graves: 0, cerradas: 0, salidas: 0 });

  // Excel de la lista / del consolidado con vista previa.
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarDocumento = useCallback(() => {
    setDocumento((d) => {
      if (d) URL.revokeObjectURL(d.url);
      return null;
    });
    setGenerando(false);
  }, []);
  const exportarLista = async () => {
    setGenerando(true);
    try {
      const cols = 14;
      const { filas: hf, fila, vacia, lbl, pie } = constructorHoja(cols);
      encabezadoEmpresa(fila, cols);
      fila(lbl(`${c.titulo.toUpperCase()} · ÓRDENES`, { span: cols, size: 14 }));
      fila(lbl('PERÍODO', { span: 2 }), { valor: `${fmtFecha(filtro.desde)} AL ${fmtFecha(filtro.hasta)}`, span: 4 }, lbl('ÓRDENES', { span: 2 }), { valor: filas.length, span: 2 }, lbl('CLIENTE', { span: 2 }), { valor: filtro.cliente || 'TODOS', span: 2 });
      vacia();
      fila(...[c.orden, c.traslado, 'FECHA', acond ? 'PROCESO · CLIENTE' : 'CLIENTE', c.entradaCorta.toUpperCase(), 'KG ENTRADA', 'KG ETIQUETADOS', 'RND %', 'ETIQUETAS', 'PRODUCTOS', 'INICIO–FIN', 'KG/HORA', 'ESTADO', 'AVISOS'].map((h) => lbl(h)));
      for (const f of filas) fila({ valor: f.op }, { valor: f.od }, { valor: fmtFecha(f.fecha) }, { valor: f.proceso ? `${PROCESO[f.proceso].texto} · ${f.cliente}` : f.cliente, align: 'left' }, { valor: f.canales }, { valor: f.kgEntrada, fmt: '#,##0' }, { valor: f.kgEtiquetado, fmt: '#,##0' }, { valor: f.rendimiento, fmt: '0.0' }, { valor: f.etiquetas }, { valor: f.productos }, { valor: f.tiempos?.primera ? `${hora(f.tiempos.primera)} – ${hora(f.tiempos.ultima)}` : '—' }, { valor: f.tiempos?.kgHora ?? null, fmt: '#,##0' }, { valor: f.estadoReal ? ESTADO_REAL_OP[f.estadoReal].texto : f.cerrada ? 'Cerrada' : 'Activa' }, { valor: (f.avisos ?? []).map((a) => a.texto).join(' · ') || '—', align: 'left' });
      fila(lbl(`TOTALES · ${filas.length} ÓRDENES`, { span: 4, align: 'right' }), { valor: total.canales, bold: true }, { valor: total.kgEntrada, fmt: '#,##0', bold: true }, { valor: total.kgEtiquetado, fmt: '#,##0', bold: true }, { valor: total.kgEntrada ? (total.kgEtiquetado / total.kgEntrada) * 100 : null, fmt: '0.0', bold: true }, { valor: total.etiquetas, bold: true }, { valor: '', span: 5 });
      pie(user?.fullName ?? '');
      const hoja: HojaSacrificio = { nombre: `${c.api}-${filtro.desde}_${filtro.hasta}.xlsx`, anchos: [6, 6, 11, 30, 8, 11, 13, 8, 10, 10, 14, 9, 20, 60], filas: hf, horizontal: true, pestana: 'Órdenes' };
      const r = await escribirXlsx(hoja);
      setDocumento({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `${c.titulo} · ${fmtFecha(filtro.desde)} al ${fmtFecha(filtro.hasta)} · Excel` });
    } finally {
      setGenerando(false);
    }
  };
  const exportarConsolidado = async () => {
    const d = consolidado.data;
    if (!d) return;
    setGenerando(true);
    try {
      const cols = 12;
      const { filas: hf, fila, vacia, lbl, pie } = constructorHoja(cols);
      encabezadoEmpresa(fila, cols);
      fila(lbl(acond ? 'CONSOLIDADO DE ACONDICIONAMIENTO' : 'CONSOLIDADO DE DESPOSTE', { span: cols, size: 14 }));
      fila(lbl('PERÍODO', { span: 2 }), { valor: `${fmtFecha(d.desde)} AL ${fmtFecha(d.hasta)}`, span: 4 }, lbl('ANTERIOR', { span: 2 }), { valor: `${fmtFecha(d.anterior.desde)} AL ${fmtFecha(d.anterior.hasta)}`, span: 4 });
      vacia();
      fila(lbl('TOTALES', { span: cols }));
      fila(...['', 'OP', 'CANALES', 'KG ENTRADA', 'KG SALIDA', 'RND %', 'ETIQUETAS', 'CANASTILLAS', 'ELIMINADAS', 'RETOMAS', 'KG/HORA', ''].map((h) => lbl(h)));
      fila(lbl('PERÍODO'), { valor: d.totales.ops }, { valor: d.totales.canales }, { valor: d.totales.kgEntrada, fmt: '#,##0' }, { valor: d.totales.kgSalida, fmt: '#,##0' }, { valor: d.totales.rendimiento, fmt: '0.0' }, { valor: d.totales.etiquetas }, { valor: d.totales.canastillas }, { valor: d.totales.eliminadas }, { valor: d.totales.retomas }, { valor: d.totales.kgHora, fmt: '#,##0' }, { valor: '' });
      fila(lbl('ANTERIOR'), { valor: d.anterior.ops }, { valor: d.anterior.canales }, { valor: d.anterior.kgEntrada, fmt: '#,##0' }, { valor: d.anterior.kgSalida, fmt: '#,##0' }, { valor: d.anterior.rendimiento, fmt: '0.0' }, { valor: d.anterior.etiquetas }, { valor: d.anterior.canastillas }, { valor: d.anterior.eliminadas }, { valor: d.anterior.retomas }, { valor: '', span: 2 });
      if (d.porProceso) {
        vacia();
        fila(lbl('POR PROCESO', { span: cols }));
        fila(...['PROCESO', 'OC', 'EMPAQUES', 'KG ENTRADA', 'KG SALIDA', 'RND %', 'ETIQUETAS', 'CANASTILLAS', 'ELIMINADAS', 'RETOMAS', 'KG/HORA', 'RND ANTERIOR'].map((h) => lbl(h)));
        for (const x of d.porProceso) fila({ valor: PROCESO[x.proceso].texto, align: 'left' }, { valor: x.ops }, { valor: x.canales }, { valor: x.kgEntrada, fmt: '#,##0' }, { valor: x.kgSalida, fmt: '#,##0' }, { valor: x.rendimiento, fmt: '0.0' }, { valor: x.etiquetas }, { valor: x.canastillas }, { valor: x.eliminadas }, { valor: x.retomas }, { valor: x.kgHora, fmt: '#,##0' }, { valor: x.anterior.rendimiento, fmt: '0.0' });
      }
      vacia();
      fila(lbl('POR CLIENTE', { span: cols }));
      fila(...['CLIENTE', c.orden, 'CANALES', 'KG ENTRADA', 'KG SALIDA', 'RND %', 'ETIQUETAS', 'CANASTILLAS', 'ELIMINADAS', 'RETOMAS', 'KG/HORA', 'AVISOS'].map((h) => lbl(h)));
      for (const x of d.clientes) fila({ valor: x.proceso ? `${x.cliente} · ${PROCESO[x.proceso].texto}` : x.cliente, align: 'left' }, { valor: x.ops }, { valor: x.canales }, { valor: x.kgEntrada, fmt: '#,##0' }, { valor: x.kgSalida, fmt: '#,##0' }, { valor: x.rendimiento, fmt: '0.0' }, { valor: x.etiquetas }, { valor: x.canastillas }, { valor: x.eliminadas }, { valor: x.retomas }, { valor: x.kgHora, fmt: '#,##0' }, { valor: x.graves ? `${x.avisos} (${x.graves} graves)` : x.avisos });
      vacia();
      fila(lbl('POR PRODUCTO', { span: cols }));
      fila(...['CLIENTE', 'CÓDIGO', 'PRODUCTO', 'CATEGORÍA', 'OP', 'UNDS', 'CANASTILLAS', 'KG', 'RND %', 'KG ANTERIOR', 'VAR. %', ''].map((h) => lbl(h)));
      for (const x of d.productos) fila({ valor: x.proceso ? `${x.cliente} · ${PROCESO[x.proceso].texto}` : x.cliente, align: 'left' }, { valor: x.codigo }, { valor: x.producto, align: 'left' }, { valor: x.categoria ?? '—' }, { valor: x.ops }, { valor: x.unds }, { valor: x.canastillas }, { valor: x.kg, fmt: '#,##0.0' }, { valor: x.rnd, fmt: '0.00' }, { valor: x.anteriorKg, fmt: '#,##0.0' }, { valor: x.variacionPct, fmt: '0.0' }, { valor: '' });
      vacia();
      fila(lbl('ÓRDENES', { span: cols }));
      fila(...[c.orden, c.traslado, 'FECHA', 'CLIENTE', 'ESTADO', 'CANALES', 'KG ENTRADA', 'KG SALIDA', 'RND %', 'ETIQUETAS', 'DURACIÓN', 'AVISOS'].map((h) => lbl(h)));
      for (const o of d.ops) fila({ valor: o.op }, { valor: o.od }, { valor: fmtFecha(o.fecha) }, { valor: o.proceso ? `${o.cliente} · ${PROCESO[o.proceso].texto}` : o.cliente, align: 'left' }, { valor: ESTADO_REAL_OP[o.estadoReal].texto }, { valor: o.canales }, { valor: o.kgEntrada, fmt: '#,##0' }, { valor: o.kgEtiquetado, fmt: '#,##0' }, { valor: o.rendimiento, fmt: '0.0' }, { valor: o.etiquetas }, { valor: duracion(o.duracionMin) }, { valor: o.graves ? `${o.avisos} (${o.graves} graves)` : o.avisos });
      pie(user?.fullName ?? '');
      const hoja: HojaSacrificio = { nombre: `consolidado-${c.api}-${d.desde}_${d.hasta}.xlsx`, anchos: [30, 10, 34, 16, 8, 11, 12, 11, 9, 12, 10, 16], filas: hf, horizontal: true, pestana: 'Consolidado' };
      const r = await escribirXlsx(hoja);
      setDocumento({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `Consolidado de ${c.fechaProceso} · ${fmtFecha(d.desde)} al ${fmtFecha(d.hasta)} · Excel` });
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
          <ListOrdered className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">{c.titulo}</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{c.tituloLista.replace(/^Lista de ó/, 'Ó')}</h1>
        </div>
        {dos && (
          <div role="tablist" className="flex rounded-lg border border-border p-0.5 text-xs font-semibold">
            <button type="button" role="tab" aria-selected={vista === 'ordenes'} onClick={() => setVista('ordenes')} className={cn('rounded-md px-3 py-1.5', vista === 'ordenes' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
              Órdenes
            </button>
            <button type="button" role="tab" aria-selected={vista === 'consolidado'} onClick={() => setVista('consolidado')} className={cn('inline-flex items-center gap-1 rounded-md px-3 py-1.5', vista === 'consolidado' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
              <BarChart3 className="size-3.5" /> Consolidado
            </button>
          </div>
        )}
      </header>

      <Card className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (puedeFiltrar) setFiltro({ ...borrador });
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="flex basis-full flex-wrap gap-1.5">
            {RAPIDOS.map((r) => {
              const activo = filtro.desde === r.desde && filtro.hasta === r.hasta;
              return (
                <button key={r.texto} type="button" onClick={() => rapido(r.desde, r.hasta)} className={cn('rounded-full border px-3 py-1 text-xs font-medium', activo ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent')}>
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
            <label htmlFor="filtro-cliente-op" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente-op" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((x) => ({ value: x, label: x }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80 lg:w-96" />
          </div>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
          {!fechasCompletas && <p className="basis-full text-xs text-muted-foreground">Completa las dos fechas para filtrar.</p>}
        </form>
      </Card>

      {dos && vista === 'consolidado' ? (
        <Consolidado q={consolidado} onExcel={() => void exportarConsolidado()} generando={generando} ruta={c.ruta} orden={c.orden} traslado={c.traslado} entrada={c.entradaCorta} />
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder={`${c.orden}, ${c.traslado}, cliente…`} className="h-8 w-56 rounded-md border border-input bg-card pl-8 pr-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Buscar en el resultado" />
            </div>
            {dos && (
              <>
                {ORDEN_ESTADOS.map((e) => (
                  <button key={e} type="button" onClick={() => setEstado(estado === e ? null : e)} className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', ESTADO_REAL_OP[e].clase, estado === e && 'ring-2 ring-ring', !conteo(e) && 'opacity-50')}>
                    <span className={cn('size-1.5 rounded-full', ESTADO_REAL_OP[e].punto)} /> {ESTADO_REAL_OP[e].texto} <span className="tabular-nums">{conteo(e)}</span>
                  </button>
                ))}
                {acond &&
                  (Object.keys(PROCESO) as ProcesoAcond[]).map((pr) => (
                    <button key={pr} type="button" onClick={() => setProceso(proceso === pr ? null : pr)} className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', PROCESO[pr].clase, proceso === pr && 'ring-2 ring-ring')}>
                      {PROCESO[pr].texto} <span className="tabular-nums">{todas.filter((f) => f.proceso === pr).length}</span>
                    </button>
                  ))}
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={soloAvisos} onChange={(e) => setSoloAvisos(e.target.checked)} /> Solo con avisos
                </label>
              </>
            )}
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {filas.length} de {todas.length}
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => void exportarLista()} disabled={!filas.length || generando}>
                <FileSpreadsheet /> Excel
              </Button>
            </div>
          </div>
          {isLoading ? (
            <div className="flex h-40 items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-6 animate-spin" />
            </div>
          ) : isError ? (
            <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar el informe. Revisa la conexión con el servidor y vuelve a intentar.</p>
          ) : filas.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              {todas.length ? 'Ninguna orden coincide con la búsqueda o el estado elegido.' : `Sin órdenes de producción entre ${fmtFecha(filtro.desde)} y ${fmtFecha(filtro.hasta)}${filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas.`}
            </p>
          ) : (
            <>
              {/* Tarjetas en el celular */}
              <ul className="divide-y divide-border md:hidden">
                {filas.map((f) => (
                  <li key={f.id} className="flex flex-col gap-1 px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <Link to={`${c.ruta}/${f.id}`} className="font-semibold text-primary hover:underline">
                        {consecutivo({ tipo, op: f.op, od: f.od })}
                      </Link>
                      <EstadoChip f={f} />
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {f.cliente} · {fmtFecha(f.fecha)}
                    </div>
                    <div className="flex flex-wrap gap-x-3 text-xs tabular-nums">
                      <span>{fmtEntero(f.canales)} {c.entradaCorta.toLowerCase()}</span>
                      <span>{fmtKgs(f.kgEntrada)} → {fmtKgs(f.kgEtiquetado)}</span>
                      <span className={claseRnd(f)}>{fmtPct(f.rendimiento)}</span>
                      {(f.avisos ?? []).length > 0 && <AvisosChip avisos={f.avisos!} />}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="scrollbar-app hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
                    <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                      {ARCHIVOS.map((a) => (
                        <th key={a.id} className="w-9" title={a.titulo}>
                          <a.icono className="mx-auto size-4" aria-label={a.titulo} />
                        </th>
                      ))}
                      <Th col="op">Consecutivo</Th>
                      <Th col="fecha">Fecha</Th>
                      {acond && <Th col="proceso">Proceso</Th>}
                      <Th col="cliente" className="text-left">
                        Cliente
                      </Th>
                      <Th col="canales">{c.entradaCorta}</Th>
                      <Th col="kgEntrada">Kg entrada</Th>
                      <Th col="kgEtiquetado">Kg etiq.</Th>
                      <Th col="rendimiento">Rnd</Th>
                      <Th col="etiquetas">Etiquetas</Th>
                      {dos && <Th col="duracion">Tiempo</Th>}
                      {dos && <Th col="avance">Salida</Th>}
                      {dos && <Th col="avisos">Avisos</Th>}
                      <Th col="estado">Estado</Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filas.map((f) => (
                      <FilaOP key={f.id} f={f} c={c} />
                    ))}
                  </tbody>
                  <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                    <tr className="text-center tabular-nums [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2.5">
                      <td colSpan={acond ? 7 : 6} className="text-left">
                        {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                      </td>
                      <td>{fmtEntero(total.canales)}</td>
                      <td>{fmtKgs(total.kgEntrada)}</td>
                      <td>{fmtKgs(total.kgEtiquetado)}</td>
                      <td>{total.kgEntrada ? fmtPct((total.kgEtiquetado / total.kgEntrada) * 100) : '—'}</td>
                      <td>{fmtEntero(total.etiquetas)}</td>
                      {dos && <td />}
                      {dos && <td>{total.cerradas ? `${Math.round((total.salidas / total.cerradas) * 100)} %` : '—'}</td>}
                      {dos && <td className={cn(total.graves && 'text-red-700')}>{total.avisos ? `${total.avisos}${total.graves ? ` · ${total.graves} graves` : ''}` : '—'}</td>}
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </Card>
      )}
    </div>
  );
}

function encabezadoEmpresa(fila: ReturnType<typeof constructorHoja>['fila'], cols: number) {
  fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
  fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
  fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
  fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
}

export const claseRnd = (f: { rendimiento: number | null; rangoRnd?: RangoRnd; cerrada?: boolean }) => {
  const r = f.rangoRnd;
  if (f.rendimiento == null || !r) return '';
  if (f.rendimiento > r.graveMax || (f.rendimiento < r.graveMin && f.cerrada)) return 'font-semibold text-red-700';
  if (f.rendimiento > r.max || f.rendimiento < r.min) return 'font-semibold text-amber-800';
  return '';
};

export function AvisosChip({ avisos }: { avisos: { texto: string; grave: boolean }[] }) {
  if (!avisos.length) return null;
  const grave = avisos.some((a) => a.grave);
  return (
    <span title={avisos.map((a) => a.texto).join('\n')} className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', grave ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')}>
      <AlertTriangle className="size-3" /> {avisos.length}
    </span>
  );
}

function EstadoChip({ f }: { f: FilaDesposte }) {
  if (f.estadoReal) {
    const e = ESTADO_REAL_OP[f.estadoReal];
    return (
      <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>
        <span className={cn('size-1.5 rounded-full', e.punto)} /> {e.texto}
      </span>
    );
  }
  return (
    <span title={f.cerrada ? 'Cerrada' : 'Activa'} className={cn('inline-flex size-7 items-center justify-center rounded-full', f.cerrada ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
      {f.cerrada ? <Lock className="size-4" aria-label="Cerrada" /> : <LockOpen className="size-4" aria-label="Activa" />}
    </span>
  );
}

function FilaOP({ f, c }: { f: FilaDesposte; c: ConfigTipo }) {
  const r = { tipo: c.tipo, op: f.op, od: f.od };
  const dos = true;
  const acond = c.tipo === 'acondicionamiento';
  const k = f.canastillas;
  const salidas = k ? k.trasladadas + k.despachadas : 0;
  const pct = k && k.cerradas ? Math.min(100, Math.round((salidas / k.cerradas) * 100)) : 0;
  return (
    <tr className="text-center tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-1.5">
      {ARCHIVOS.map((a) => (
        <td key={a.id}>
          <Link to={a.ruta(c.ruta, f.id)} title={`${a.titulo} ${consecutivo(r)}`} aria-label={`${a.titulo} ${consecutivo(r)}`} className="mx-auto flex size-8 items-center justify-center rounded-md text-foreground/80 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <a.iconoFila className="size-4" />
          </Link>
        </td>
      ))}
      <td className="font-semibold text-primary">
        <Link to={`${c.ruta}/${f.id}`} className="rounded underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {consecutivo(r)}
        </Link>
      </td>
      <td>{fmtFecha(f.fecha)}</td>
      {acond && <td>{f.proceso ? <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', PROCESO[f.proceso].clase)}>{PROCESO[f.proceso].texto}</span> : '—'}</td>}
      <td className="max-w-64 truncate text-left" title={f.cliente}>
        {f.cliente}
        {f.productos > 0 && <span className="text-xs text-muted-foreground"> · {f.productos} prod.</span>}
      </td>
      <td>{fmtEntero(f.canales)}</td>
      <td>{fmtKgs(f.kgEntrada)}</td>
      <td>{fmtKgs(f.kgEtiquetado)}</td>
      <td className={claseRnd(f)} title={f.kpi ? `: ${n1.format(f.kpi.valor)} %` : undefined}>
        {fmtPct(f.rendimiento)}
        {f.kpi && <span className="block text-[10px] text-muted-foreground">{f.kpi.nombre === 'Inyección' ? 'iny.' : 'merma'} {n1.format(f.kpi.valor)} %</span>}
      </td>
      <td>{fmtEntero(f.etiquetas)}</td>
      {dos && (
        <td className="text-xs" title={f.tiempos?.primera ? `${hora(f.tiempos.primera)} – ${hora(f.tiempos.ultima)} · ${f.tiempos.kgHora ?? '—'} kg/h · ${f.estaciones} estaciones · ${f.operarios} operarios` : undefined}>
          {f.tiempos?.duracionMin != null ? (
            <>
              {duracion(f.tiempos.duracionMin)}
              <span className="block text-[10px] text-muted-foreground">{f.tiempos.kgHora ? `${kg.format(f.tiempos.kgHora)} kg/h` : ''}</span>
            </>
          ) : (
            '—'
          )}
        </td>
      )}
      {dos && (
        <td title={k ? `${k.cerradas} canastillas cerradas · ${k.trasladadas} ${acond ? 'reprocesadas' : 'a proceso'} (OT) · ${k.despachadas} despachadas (DC)${k.abiertas ? ` · ${k.abiertas} sin cerrar` : ''}` : undefined}>
          {k && k.cerradas ? (
            <div className="mx-auto w-20">
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn('h-full rounded-full', pct === 100 ? 'bg-emerald-500' : 'bg-primary/70')} style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                {salidas}/{k.cerradas}
              </div>
            </div>
          ) : (
            '—'
          )}
        </td>
      )}
      {dos && <td>{f.avisos && f.avisos.length ? <AvisosChip avisos={f.avisos} /> : <span className="text-muted-foreground">—</span>}</td>}
      <td>
        <EstadoChip f={f} />
      </td>
    </tr>
  );
}

/* -------------------------------- Consolidado del periodo -------------------------------- */

function Consolidado({ q, onExcel, generando, ruta, orden, traslado, entrada }: { q: ReturnType<typeof useConsolidadoDesposte>; onExcel: () => void; generando: boolean; ruta: string; orden: string; traslado: string; entrada: string }) {
  const d = q.data;
  const [clienteSel, setClienteSel] = useState<string | null>(null);
  const [verTodos, setVerTodos] = useState(false);
  if (q.isLoading)
    return (
      <Card className="flex h-40 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-6 animate-spin" />
      </Card>
    );
  if (q.isError || !d) return <Card className="px-5 py-6 text-sm text-destructive">No se pudo cargar el consolidado.</Card>;
  const var_ = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null);
  const Dato = ({ titulo, valor, anterior, sufijo = '' }: { titulo: string; valor: number | null; anterior: number | null; sufijo?: string }) => {
    const v = valor != null && anterior != null ? var_(valor, anterior) : null;
    return (
      <div className="rounded-lg border border-border px-3 py-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</div>
        <div className="mt-0.5 text-lg font-bold tabular-nums">{valor == null ? '—' : `${sufijo === '%' ? n1.format(valor) : kg.format(valor)}${sufijo ? ` ${sufijo}` : ''}`}</div>
        <div className="text-[11px] text-muted-foreground tabular-nums">
          ant. {anterior == null ? '—' : sufijo === '%' ? n1.format(anterior) : kg.format(anterior)}
          {v != null && <span className={cn('ml-1 font-semibold', v > 0 ? 'text-emerald-700' : v < 0 ? 'text-red-700' : '')}>{v > 0 ? '+' : ''}{n1.format(v)} %</span>}
        </div>
      </div>
    );
  };
  const productos = d.productos.filter((p) => !clienteSel || p.cliente === clienteSel);
  const lista = verTodos ? productos : productos.slice(0, 25);
  return (
    <>
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">
            Consolidado {fmtFecha(d.desde)} – {fmtFecha(d.hasta)} <span className="font-normal text-muted-foreground">vs {fmtFecha(d.anterior.desde)} – {fmtFecha(d.anterior.hasta)}</span>
          </h2>
          <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={onExcel} disabled={generando}>
            <FileSpreadsheet /> Excel
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <Dato titulo="Órdenes" valor={d.totales.ops} anterior={d.anterior.ops} />
          <Dato titulo={entrada} valor={d.totales.canales} anterior={d.anterior.canales} />
          <Dato titulo="Kg entrada" valor={d.totales.kgEntrada} anterior={d.anterior.kgEntrada} />
          <Dato titulo="Kg etiquetados" valor={d.totales.kgSalida} anterior={d.anterior.kgSalida} />
          <Dato titulo="Rendimiento" valor={d.totales.rendimiento} anterior={d.anterior.rendimiento} sufijo="%" />
          <Dato titulo="Kg / hora" valor={d.totales.kgHora} anterior={null} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {fmtEntero(d.totales.etiquetas)} etiquetas · {fmtEntero(d.totales.canastillas)} canastillas · {fmtEntero(d.totales.eliminadas)} eliminadas · {fmtEntero(d.totales.retomas)} a retoma
        </p>
      </Card>

      {d.porProceso && (
        <Card className="grid gap-3 p-4 sm:grid-cols-2">
          {d.porProceso.map((x) => (
            <div key={x.proceso} className="rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', PROCESO[x.proceso].clase)}>{PROCESO[x.proceso].texto}</span>
                <span className="text-xs text-muted-foreground">{x.ops} órdenes · {fmtEntero(x.canales)} empaques</span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-sm tabular-nums">
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">Kg entrada</div>
                  <div className="font-semibold">{kg.format(x.kgEntrada)}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">Kg salida</div>
                  <div className="font-semibold">{kg.format(x.kgSalida)}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">{x.proceso === 'inyectado' ? 'Inyección' : 'Merma'}</div>
                  <div className="font-semibold">{x.rendimiento == null ? '—' : `${n1.format(x.proceso === 'inyectado' ? x.rendimiento - 100 : 100 - x.rendimiento)} %`}</div>
                </div>
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                rnd {fmtPct(x.rendimiento)} · ant. {fmtPct(x.anterior.rendimiento)}{x.kgHora ? ` · ${kg.format(x.kgHora)} kg/h` : ''} · {fmtEntero(x.eliminadas)} eliminadas
              </div>
            </div>
          ))}
        </Card>
      )}

      <Card className="overflow-hidden">
        <h2 className="border-b border-border bg-muted/50 px-4 py-2.5 text-sm font-semibold">Por cliente</h2>
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
                <th className="text-left">Cliente</th>
                <th>{orden}</th>
                <th>{entrada}</th>
                <th>Kg entrada</th>
                <th>Kg etiq.</th>
                <th>Rnd</th>
                <th>Etiquetas</th>
                <th>Canastillas</th>
                <th>Eliminadas</th>
                <th>Retomas</th>
                <th>Kg/h</th>
                <th>Avisos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-center tabular-nums">
              {d.clientes.map((x) => (
                <tr key={`|${x.proceso ?? ''}`} onClick={() => setClienteSel(clienteSel === x.cliente ? null : x.cliente)} className={cn('cursor-pointer hover:bg-accent/60 [&>td]:px-2 [&>td]:py-1.5', clienteSel === x.cliente && 'bg-primary/5')}>
                  <td className="text-left font-medium">
                    {x.cliente}
                    {x.proceso && <span className={cn('ml-2 rounded-full px-2 py-0.5 text-[10px] font-semibold', PROCESO[x.proceso].clase)}>{PROCESO[x.proceso].texto}</span>}
                  </td>
                  <td>{x.ops}</td>
                  <td>{fmtEntero(x.canales)}</td>
                  <td>{fmtKgs(x.kgEntrada)}</td>
                  <td>{fmtKgs(x.kgSalida)}</td>
                  <td>{fmtPct(x.rendimiento)}</td>
                  <td>{fmtEntero(x.etiquetas)}</td>
                  <td>{fmtEntero(x.canastillas)}</td>
                  <td>{fmtEntero(x.eliminadas)}</td>
                  <td>{fmtEntero(x.retomas)}</td>
                  <td>{x.kgHora ? kg.format(x.kgHora) : '—'}</td>
                  <td className={cn(x.graves && 'font-semibold text-red-700')}>{x.avisos ? `${x.avisos}${x.graves ? ` · ${x.graves} graves` : ''}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-4 py-2.5">
          <h2 className="text-sm font-semibold">Por producto {clienteSel && <span className="font-normal text-muted-foreground">· {clienteSel}</span>}</h2>
          <span className="ml-auto text-xs text-muted-foreground">{productos.length} productos · ordenados por kg</span>
        </div>
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
                {!clienteSel && <th className="text-left">Cliente</th>}
                <th>Código</th>
                <th className="text-left">Producto</th>
                <th>Categoría</th>
                <th>{orden}</th>
                <th>Unds</th>
                <th>Canast.</th>
                <th>Kg</th>
                <th>Rnd</th>
                <th>Kg anterior</th>
                <th>Var.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-center tabular-nums">
              {lista.map((p) => (
                <tr key={`${p.cliente}|${p.proceso ?? ''}|${p.codigo}`} className="hover:bg-accent/60 [&>td]:px-2 [&>td]:py-1.5">
                  {!clienteSel && <td className="max-w-48 truncate text-left text-xs">{p.cliente}</td>}
                  <td>{p.codigo}</td>
                  <td className="text-left">
                    {p.producto}
                    {p.proceso && <span className={cn('ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-semibold', PROCESO[p.proceso].clase)}>{PROCESO[p.proceso].texto}</span>}
                  </td>
                  <td className="text-xs">{p.categoria ?? '—'}</td>
                  <td>{p.ops}</td>
                  <td>{fmtEntero(p.unds)}</td>
                  <td>{fmtEntero(p.canastillas)}</td>
                  <td>{n1.format(p.kg)}</td>
                  <td>{p.rnd == null ? '—' : `${p.rnd.toFixed(2)} %`}</td>
                  <td>{p.anteriorKg == null ? '—' : n1.format(p.anteriorKg)}</td>
                  <td className={cn(p.variacionPct != null && (p.variacionPct > 0 ? 'text-emerald-700' : p.variacionPct < 0 ? 'text-red-700' : ''))}>{p.variacionPct == null ? '—' : `${p.variacionPct > 0 ? '+' : ''}${n1.format(p.variacionPct)} %`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {productos.length > 25 && (
          <button type="button" onClick={() => setVerTodos((v) => !v)} className="w-full border-t border-border px-4 py-2 text-xs text-primary hover:underline">
            {verTodos ? 'Ver menos' : `Ver los ${productos.length} productos`}
          </button>
        )}
      </Card>

      <Card className="overflow-hidden">
        <h2 className="border-b border-border bg-muted/50 px-4 py-2.5 text-sm font-semibold">Órdenes del periodo</h2>
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
                <th>{orden}</th>
                <th>Fecha</th>
                <th className="text-left">Cliente</th>
                <th>Estado</th>
                <th>{entrada}</th>
                <th>Kg entrada</th>
                <th>Kg etiq.</th>
                <th>Rnd</th>
                <th>Tiempo</th>
                <th>Kg/h</th>
                <th>Avisos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-center tabular-nums">
              {d.ops
                .filter((o) => !clienteSel || o.cliente === clienteSel)
                .map((o) => (
                  <tr key={o.id} className="hover:bg-accent/60 [&>td]:px-2 [&>td]:py-1.5">
                    <td>
                      <Link to={`${ruta}/${o.id}`} className="font-semibold text-primary hover:underline">
                        {orden}{o.op}-{traslado}{o.od}
                      </Link>
                    </td>
                    <td>{fmtFecha(o.fecha)}</td>
                    <td className="text-left">
                      {o.cliente}
                      {o.proceso && <span className={cn('ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-semibold', PROCESO[o.proceso].clase)}>{PROCESO[o.proceso].texto}</span>}
                    </td>
                    <td>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', ESTADO_REAL_OP[o.estadoReal].clase)}>{ESTADO_REAL_OP[o.estadoReal].texto}</span>
                    </td>
                    <td>{o.canales}</td>
                    <td>{fmtKgs(o.kgEntrada)}</td>
                    <td>{fmtKgs(o.kgEtiquetado)}</td>
                    <td>{fmtPct(o.rendimiento)}</td>
                    <td>{duracion(o.duracionMin)}</td>
                    <td>{o.kgHora ? kg.format(o.kgHora) : '—'}</td>
                    <td className={cn(o.graves && 'font-semibold text-red-700')}>{o.avisos ? `${o.avisos}${o.graves ? ` · ${o.graves} graves` : ''}` : '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

export type { ConsolidadoDesposte };
