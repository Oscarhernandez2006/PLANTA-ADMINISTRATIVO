import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import autoTable from 'jspdf-autotable';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Barcode, CalendarDays, Check, CircleCheckBig, FileSpreadsheet, FileText, Filter, ListOrdered, LoaderCircle, Lock, LockOpen, MessageCircle, Printer, Search, ShoppingBasket, SquarePen, Star, Tag, Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { AvisosChip, claseRnd, duracion, ESTADO_REAL_OP, hora, PROCESO } from '@/features/informes/InformeDespostePage';
import type { EstadoRealOP } from '@/features/informes/api';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { finalY, iniciarPdf, num } from '@/features/informes/sacrificio-export';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { useCerrarLoteOP, useOrdenesProduccion, useOrdenPorNumero, type CierreLoteResultado, type FilaOrdenProduccion, type FiltroOrdenesProduccion, type ListaOrdenesProduccion, type ResumenOrdenes, type ServicioOP } from './api';

/* 04.1 Listar órdenes de producción 2.0: una sola lista con las OP (desposte) y las OC
 * (acondicionamiento) con los mismos cálculos de los informes 2.0 (estado real, kg, rendimiento
 * con rango por proceso, tiempos, salida, avisos), resumen del periodo, filtros rápidos, búsqueda,
 * orden, chips por servicio y estado, Excel, PDF "Órdenes del día", WhatsApp y ?op= / ?oc=.
 * La misma lista sirve para 04.5 Editar información (`para="editar"`): muestra qué se puede editar. */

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

export const SERVICIOS: Record<ServicioOP, { label: string; prefijo: string; traslado: string; mp: string; informe: string; clase: string }> = {
  desposte: { label: 'Desposte', prefijo: 'OP', traslado: 'OD', mp: 'canales', informe: '/orden-produccion/informe-desposte', clase: 'bg-emerald-100 text-emerald-800' },
  acondicionamiento: { label: 'Acondicionamiento', prefijo: 'OC', traslado: 'OT', mp: 'postas', informe: '/orden-produccion/informe-acondicionamiento', clase: 'bg-indigo-100 text-indigo-800' },
};
export const nombreOrden = (servicio: ServicioOP, numero: number) => `${SERVICIOS[servicio].prefijo}${numero}`;
const ORDEN_ESTADOS: EstadoRealOP[] = ['programada', 'en_proceso', 'etiquetada', 'cerrada'];

type Columna = 'numero' | 'servicio' | 'cliente' | 'fecha' | 'canales' | 'kgEntrada' | 'kgEtiquetado' | 'rendimiento' | 'etiquetas' | 'duracion' | 'avance' | 'avisos' | 'estado';
const VALOR: Record<Columna, (f: FilaOrdenProduccion) => string | number> = {
  numero: (f) => f.numero,
  servicio: (f) => `${f.servicio}${f.proceso ?? ''}`,
  cliente: (f) => f.cliente,
  fecha: (f) => f.fecha,
  canales: (f) => f.canales,
  kgEntrada: (f) => f.kgEntrada,
  kgEtiquetado: (f) => f.kgEtiquetado,
  rendimiento: (f) => f.rendimiento ?? -1,
  etiquetas: (f) => f.etiquetas,
  duracion: (f) => f.tiempos?.duracionMin ?? -1,
  avance: (f) => (f.canastillas && f.canastillas.cerradas ? (f.canastillas.trasladadas + f.canastillas.despachadas) / f.canastillas.cerradas : 0),
  avisos: (f) => (f.avisos ?? []).length + (f.avisos ?? []).filter((a) => a.grave).length * 100,
  estado: (f) => (f.estadoReal ? ORDEN_ESTADOS.indexOf(f.estadoReal) : 0),
};

export const ListarOrdenesProduccionPage = () => <ListaOrdenesProduccion modulo="Listar" titulo="Lista de órdenes de producción" icono={ListOrdered} ruta="/orden-produccion/listar" para="listar" />;
/** 04.5 Editar información: la misma lista; al tocar una orden se abre su edición. */
export const EditarOrdenesProduccionPage = () => <ListaOrdenesProduccion modulo="Editar información" titulo="Lista de órdenes de producción" icono={SquarePen} ruta="/orden-produccion/editar" para="editar" />;

/** Resumen del día para WhatsApp. */
function textoResumen(d: ListaOrdenesProduccion, filas: FilaOrdenProduccion[]) {
  const r = d.resumen;
  const l = [
    `*Órdenes de producción ${d.desde === d.hasta ? fmtFecha(d.desde) : `${fmtFecha(d.desde)} – ${fmtFecha(d.hasta)}`}*`,
    `${r.todas.total} órdenes: ${r.desposte.total} OP · ${r.acondicionamiento.total} OC`,
    `En proceso ${r.todas.enProceso} · sin cerrar ${r.todas.sinCerrar} · cerradas ${r.todas.cerradas} · programadas ${r.todas.programadas}`,
    `Entrada ${kg.format(r.todas.kgEntrada)} kg → etiquetado ${kg.format(r.todas.kgSalida)} kg · ${fmtEntero(r.todas.etiquetas)} etiquetas`,
  ];
  if (r.todas.avisos) l.push(`${r.todas.avisos} avisos${r.todas.graves ? ` (${r.todas.graves} graves)` : ''}`);
  const pendientes = filas.filter((f) => f.estadoReal === 'etiquetada' || f.estadoReal === 'en_proceso');
  if (pendientes.length) l.push('', '*Abiertas*', ...pendientes.map((f) => `• ${nombreOrden(f.servicio, f.numero)} ${f.cliente}: ${kg.format(f.kgEtiquetado)} kg (${fmtPct(f.rendimiento)})${f.estadoReal === 'etiquetada' ? ' · falta cerrar' : ''}`));
  const graves = filas.flatMap((f) => (f.avisos ?? []).filter((a) => a.grave).map((a) => `🔴 ${nombreOrden(f.servicio, f.numero)}: ${a.texto}`));
  if (graves.length) l.push('', ...graves);
  return l.join('\n');
}

function ListaOrdenesProduccion({ modulo, titulo, icono: Icono, ruta, para }: { modulo: string; titulo: string; icono: LucideIcon; ruta: string; para: 'listar' | 'editar' }) {
  const hoy = hoyLocal();
  const { user } = useAuth();
  const [borrador, setBorrador] = useState<FiltroOrdenesProduccion>({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy, servicio: '', cliente: '' });
  const [filtro, setFiltro] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useOrdenesProduccion(filtro, para);
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;

  // ?op=11 / ?oc=16 abren la orden directamente.
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const opParam = Number(params.get('op')) || null;
  const ocParam = Number(params.get('oc')) || null;
  const porNumero = useOrdenPorNumero(opParam ? 'desposte' : ocParam ? 'acondicionamiento' : null, opParam ?? ocParam);
  useEffect(() => {
    if (porNumero.data) navigate(`${ruta}/${porNumero.data.servicio}/${porNumero.data.id}`, { replace: true });
  }, [porNumero.data, navigate, ruta]);

  const lunes = sumarDias(hoy, -((new Date().getDay() + 6) % 7));
  const RAPIDOS = [
    { texto: 'Hoy', desde: hoy, hasta: hoy },
    { texto: 'Ayer', desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, -1) },
    { texto: 'Esta semana', desde: lunes, hasta: hoy },
    { texto: 'Este mes', desde: `${hoy.slice(0, 7)}-01`, hasta: hoy },
  ];
  const rapido = (desde: string, hasta: string) => {
    const f = { ...borrador, desde, hasta };
    setBorrador(f);
    setFiltro(f);
  };
  const [busqueda, setBusqueda] = useState('');
  const [servicio, setServicio] = useState<ServicioOP | null>(null);
  const [estado, setEstado] = useState<EstadoRealOP | null>(null);
  const [soloAvisos, setSoloAvisos] = useState(false);
  // Editar: pendientes de cierre (etiquetadas sin cerrar) y selección para el cierre en lote.
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [lote, setLote] = useState<{ abierto: boolean; cerrarCanastillas: boolean; motivo: string; resultado: CierreLoteResultado | null }>({ abierto: false, cerrarCanastillas: false, motivo: '', resultado: null });
  const cerrarLote = useCerrarLoteOP();
  const puede = usePuede('/orden-produccion/editar');
  const puedeCerrar = para === 'editar' && puede('cerrar');
  const clave = (f: FilaOrdenProduccion) => `${f.servicio}-${f.id}`;
  const pendiente = (f: FilaOrdenProduccion) => f.estadoReal === 'etiquetada' || (f.estadoReal === 'en_proceso' && f.fecha < hoy);
  // Se puede cerrar desde la lista: abierta y con etiquetas (lo demás lo valida el servidor).
  const seleccionable = (f: FilaOrdenProduccion) => f.estadoReal !== 'cerrada' && f.etiquetas > 0;
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean }>({ col: 'fecha', asc: false });
  const ordenar = (col: Columna) => setOrden((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: ['cliente', 'servicio'].includes(col) }));
  const todas = useMemo(() => data?.filas ?? [], [data]);
  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const base = todas.filter((f) => (!servicio || f.servicio === servicio) && (!estado || f.estadoReal === estado) && (!soloAvisos || (f.avisos ?? []).length > 0) && (!soloPendientes || pendiente(f)) && (!q || [nombreOrden(f.servicio, f.numero), `${SERVICIOS[f.servicio].traslado}${f.traslado}`, f.cliente, f.proceso ?? '', f.fecha].some((v) => v.toLowerCase().includes(q))));
    const v = VALOR[orden.col];
    return [...base].sort((a, b) => {
      const x = v(a), y = v(b);
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
      return (orden.asc ? r : -r) || (a.fecha === b.fecha ? b.numero - a.numero : a.fecha < b.fecha ? 1 : -1);
    });
  }, [todas, busqueda, servicio, estado, soloAvisos, soloPendientes, orden]);
  const conteoEstado = (e: EstadoRealOP) => todas.filter((f) => f.estadoReal === e && (!servicio || f.servicio === servicio)).length;
  const total = filas.reduce((a, f) => ({ canales: a.canales + f.canales, kgEntrada: a.kgEntrada + f.kgEntrada, kgEtiquetado: a.kgEtiquetado + f.kgEtiquetado, etiquetas: a.etiquetas + f.etiquetas, avisos: a.avisos + (f.avisos ?? []).length, graves: a.graves + (f.avisos ?? []).filter((x) => x.grave).length }), { canales: 0, kgEntrada: 0, kgEtiquetado: 0, etiquetas: 0, avisos: 0, graves: 0 });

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
  const periodo = `${fmtFecha(filtro.desde)}${filtro.desde === filtro.hasta ? '' : ` al ${fmtFecha(filtro.hasta)}`}`;
  const exportarExcel = async () => {
    setGenerando(true);
    try {
      const cols = 15;
      const { filas: hf, fila, vacia, lbl, pie } = constructorHoja(cols);
      fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
      fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
      fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
      fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
      fila(lbl('ÓRDENES DE PRODUCCIÓN', { span: cols, size: 14 }));
      fila(lbl('PERÍODO', { span: 2 }), { valor: periodo.toUpperCase(), span: 4 }, lbl('ÓRDENES', { span: 2 }), { valor: filas.length, span: 2 }, lbl('CLIENTE', { span: 2 }), { valor: filtro.cliente || 'TODOS', span: 3 });
      vacia();
      fila(...['ORDEN', 'SERVICIO', 'TRASLADO', 'FECHA', 'CLIENTE', 'M.P.', 'KG ENTRADA', 'KG ETIQUETADOS', 'RND %', 'ETIQUETAS', 'INICIO–FIN', 'KG/HORA', 'SALIDA', 'ESTADO', 'AVISOS'].map((h) => lbl(h)));
      for (const f of filas) fila({ valor: nombreOrden(f.servicio, f.numero) }, { valor: `${SERVICIOS[f.servicio].label}${f.proceso ? ` · ${PROCESO[f.proceso].texto}` : ''}` }, { valor: `${SERVICIOS[f.servicio].traslado}${f.traslado}` }, { valor: fmtFecha(f.fecha) }, { valor: f.cliente, align: 'left' }, { valor: f.canales }, { valor: f.kgEntrada, fmt: '#,##0' }, { valor: f.kgEtiquetado, fmt: '#,##0' }, { valor: f.rendimiento, fmt: '0.0' }, { valor: f.etiquetas }, { valor: f.tiempos?.primera ? `${hora(f.tiempos.primera)} – ${hora(f.tiempos.ultima)}` : '—' }, { valor: f.tiempos?.kgHora ?? null, fmt: '#,##0' }, { valor: f.canastillas ? `${f.canastillas.despachadas + f.canastillas.trasladadas}/${f.canastillas.cerradas}` : '—' }, { valor: f.estadoReal ? ESTADO_REAL_OP[f.estadoReal].texto : f.cerrada ? 'Cerrada' : 'Activa' }, { valor: (f.avisos ?? []).map((a) => a.texto).join(' · ') || '—', align: 'left' });
      fila(lbl(`TOTALES · ${filas.length} ÓRDENES`, { span: 5, align: 'right' }), { valor: total.canales, bold: true }, { valor: total.kgEntrada, fmt: '#,##0', bold: true }, { valor: total.kgEtiquetado, fmt: '#,##0', bold: true }, { valor: total.kgEntrada ? (total.kgEtiquetado / total.kgEntrada) * 100 : null, fmt: '0.0', bold: true }, { valor: total.etiquetas, bold: true }, { valor: '', span: 5 });
      pie(user?.fullName ?? '');
      const hoja: HojaSacrificio = { nombre: `ordenes-produccion-${filtro.desde}_${filtro.hasta}.xlsx`, anchos: [8, 22, 8, 11, 30, 7, 11, 13, 8, 10, 14, 9, 9, 20, 60], filas: hf, horizontal: true, pestana: 'Órdenes' };
      const r = await escribirXlsx(hoja);
      setDocumento({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `Órdenes de producción · ${periodo} · Excel` });
    } finally {
      setGenerando(false);
    }
  };
  /** PDF "Órdenes del día" para imprimir en planta. */
  const exportarPdf = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, inicioY, base, lbl, cabecera, pie } = await iniciarPdf('landscape');
      const r = data.resumen;
      autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: [243, 244, 246] }, body: [[`ÓRDENES DE PRODUCCIÓN · ${periodo.toUpperCase()}${filtro.cliente ? ` · ${filtro.cliente}` : ''}`]] });
      autoTable(doc, {
        ...base,
        startY: finalY(doc),
        body: [
          ['ÓRDENES', 'DESPOSTE (OP)', 'ACONDICIONAMIENTO (OC)', 'EN PROCESO', 'SIN CERRAR', 'CERRADAS', 'KG ENTRADA', 'KG ETIQUETADOS', 'AVISOS'].map((h) => ({ content: h, styles: lbl })),
          [String(r.todas.total), String(r.desposte.total), String(r.acondicionamiento.total), String(r.todas.enProceso), String(r.todas.sinCerrar), String(r.todas.cerradas), num(r.todas.kgEntrada, 0), num(r.todas.kgSalida, 0), r.todas.graves ? `${r.todas.avisos} (${r.todas.graves} graves)` : String(r.todas.avisos)],
        ],
      });
      autoTable(doc, {
        ...base,
        startY: finalY(doc) + 3,
        headStyles: cabecera,
        head: [['ORDEN', 'SERVICIO', 'TRASLADO', 'FECHA', 'CLIENTE', 'M.P.', 'KG ENT.', 'KG ETIQ.', 'RND %', 'ETIQ.', 'INICIO–FIN', 'SALIDA', 'ESTADO', 'AVISOS', 'CERRÓ / FIRMA']],
        columnStyles: { 4: { halign: 'left', cellWidth: 44 }, 13: { halign: 'left', cellWidth: 60, fontSize: 6 }, 14: { cellWidth: 28 } },
        body: filas.map((f) => [nombreOrden(f.servicio, f.numero), `${SERVICIOS[f.servicio].label}${f.proceso ? ` · ${PROCESO[f.proceso].texto}` : ''}`, `${SERVICIOS[f.servicio].traslado}${f.traslado}`, fmtFecha(f.fecha), f.cliente, String(f.canales), num(f.kgEntrada, 0), num(f.kgEtiquetado, 0), num(f.rendimiento, 1), String(f.etiquetas), f.tiempos?.primera ? `${hora(f.tiempos.primera)} – ${hora(f.tiempos.ultima)}` : '—', f.canastillas ? `${f.canastillas.despachadas + f.canastillas.trasladadas}/${f.canastillas.cerradas}` : '—', f.estadoReal ? ESTADO_REAL_OP[f.estadoReal].texto : f.cerrada ? 'Cerrada' : 'Activa', (f.avisos ?? []).map((a) => `${a.grave ? '(!) ' : ''}${a.texto}`).join(' · '), '']),
      });
      pie(user?.fullName ?? '');
      setDocumento({ url: URL.createObjectURL(doc.output('blob')), nombre: `ordenes-produccion-${filtro.desde}_${filtro.hasta}.pdf`, titulo: `Órdenes de producción · ${periodo} · PDF` });
    } finally {
      setGenerando(false);
    }
  };
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoResumen(data, filas);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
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
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando…'} contenido={documento?.hoja ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <header className="flex flex-wrap items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Icono className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">{modulo}</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{titulo}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={() => void exportarPdf()} disabled={!filas.length || generando} title="Órdenes del periodo para imprimir en planta">
            <Printer /> PDF
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void exportarExcel()} disabled={!filas.length || generando}>
            <FileSpreadsheet /> Excel
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void copiarWhatsApp()} disabled={!data} title="Copia el resumen del periodo para WhatsApp">
            {copiado ? <Check /> : <MessageCircle />} {copiado ? 'Copiado' : 'WhatsApp'}
          </Button>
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
            <label htmlFor="filtro-cliente-listar" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente-listar" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((c) => ({ value: c, label: c }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80" />
          </div>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
        </form>
      </Card>

      {data && <Resumen r={data.resumen} servicio={servicio} />}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="OP, OC, OD, OT, cliente…" className="h-8 w-52 rounded-md border border-input bg-card pl-8 pr-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Buscar en el resultado" />
          </div>
          {(Object.keys(SERVICIOS) as ServicioOP[]).map((s) => (
            <button key={s} type="button" onClick={() => setServicio(servicio === s ? null : s)} className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', SERVICIOS[s].clase, servicio === s && 'ring-2 ring-ring')}>
              {SERVICIOS[s].prefijo} · {SERVICIOS[s].label} <span className="tabular-nums">{todas.filter((f) => f.servicio === s).length}</span>
            </button>
          ))}
          <span className="h-5 w-px bg-border" />
          {ORDEN_ESTADOS.map((e) => (
            <button key={e} type="button" onClick={() => setEstado(estado === e ? null : e)} className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', ESTADO_REAL_OP[e].clase, estado === e && 'ring-2 ring-ring', !conteoEstado(e) && 'opacity-50')}>
              <span className={cn('size-1.5 rounded-full', ESTADO_REAL_OP[e].punto)} /> {ESTADO_REAL_OP[e].texto} <span className="tabular-nums">{conteoEstado(e)}</span>
            </button>
          ))}
          <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={soloAvisos} onChange={(e) => setSoloAvisos(e.target.checked)} /> Solo con avisos
          </label>
          {para === 'editar' && (
            <label className="flex items-center gap-1.5 text-xs" title="Etiquetadas sin cerrar o en proceso de días anteriores">
              <input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} /> Pendientes de cierre <span className="tabular-nums text-muted-foreground">{todas.filter(pendiente).length}</span>
            </label>
          )}
          {puedeCerrar && seleccion.size > 0 && (
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setLote((l) => ({ ...l, abierto: true, resultado: null }))}>
              <CircleCheckBig className="size-3.5" /> Cerrar {seleccion.size} {seleccion.size === 1 ? 'orden' : 'órdenes'}
            </Button>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {filas.length} de {todas.length}
          </span>
        </div>
        {para === 'editar' && (lote.abierto || lote.resultado) && (
          <div className="mx-4 mb-3 flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            {lote.abierto && (
              <>
                <p className="font-semibold">
                  <AlertTriangle className="mr-1 inline size-4" />
                  Cerrar {seleccion.size} {seleccion.size === 1 ? 'orden' : 'órdenes'} como lo haría el supervisor: {[...seleccion].map((k) => { const f = todas.find((x) => clave(x) === k); return f ? nombreOrden(f.servicio, f.numero) : ''; }).filter(Boolean).join(', ')}
                </p>
                <p className="text-xs">Cada orden se valida sola (etiquetas, canastillas abiertas); las que no se puedan cerrar quedan en la lista con su motivo.</p>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={lote.cerrarCanastillas} onChange={(e) => setLote((l) => ({ ...l, cerrarCanastillas: e.target.checked }))} /> Cerrar también las canastillas con producto que sigan abiertas
                </label>
                <Input value={lote.motivo} maxLength={300} onChange={(e) => setLote((l) => ({ ...l, motivo: e.target.value }))} placeholder="Motivo (opcional, queda en la bitácora de cada orden)" className="h-8 bg-background text-xs" />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={cerrarLote.isPending}
                    onClick={async () => {
                      const items = [...seleccion].map((k) => todas.find((x) => clave(x) === k)).filter((f): f is FilaOrdenProduccion => !!f).map((f) => ({ servicio: f.servicio, id: f.id }));
                      try {
                        const r = await cerrarLote.mutateAsync({ items, cerrarCanastillas: lote.cerrarCanastillas, motivo: lote.motivo.trim() || undefined });
                        setLote((l) => ({ ...l, abierto: false, resultado: r }));
                        setSeleccion(new Set(r.errores.map((e) => `${e.servicio}-${e.id}`)));
                      } catch {
                        setLote((l) => ({ ...l, abierto: false, resultado: { cerradas: [], errores: items.map((i) => ({ ...i, numero: null, error: 'No se pudo conectar con el servidor.' })) } }));
                      }
                    }}
                  >
                    {cerrarLote.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />} Cerrar ahora
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setLote((l) => ({ ...l, abierto: false }))}>
                    Cancelar
                  </Button>
                </div>
              </>
            )}
            {lote.resultado && (
              <div className="text-xs">
                {lote.resultado.cerradas.length > 0 && (
                  <p className="text-emerald-800">
                    <Check className="mr-1 inline size-3.5" />
                    Cerradas: {lote.resultado.cerradas.map((c) => nombreOrden(c.servicio, c.numero)).join(', ')}.
                  </p>
                )}
                {lote.resultado.errores.map((e) => {
                  const f = todas.find((x) => x.servicio === e.servicio && x.id === e.id);
                  return (
                    <p key={`${e.servicio}-${e.id}`} className="text-red-800">
                      <AlertTriangle className="mr-1 inline size-3.5" />
                      {f ? nombreOrden(f.servicio, f.numero) : e.id}: {e.error}
                    </p>
                  );
                })}
                <button type="button" className="mt-1 font-semibold underline-offset-2 hover:underline" onClick={() => setLote((l) => ({ ...l, resultado: null }))}>
                  Ocultar
                </button>
              </div>
            )}
          </div>
        )}
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las órdenes. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">{todas.length ? 'Ninguna orden coincide con la búsqueda o los filtros.' : `Sin órdenes de producción entre ${fmtFecha(filtro.desde)} y ${fmtFecha(filtro.hasta)}. Amplía el rango de fechas.`}</p>
        ) : (
          <>
            <ul className="divide-y divide-border md:hidden">
              {filas.map((f) => (
                <li key={`${f.servicio}-${f.id}`} className="flex flex-col gap-1 px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={`${ruta}/${f.servicio}/${f.id}`} className="font-semibold text-primary hover:underline">
                      {nombreOrden(f.servicio, f.numero)} <span className="text-xs font-normal text-muted-foreground">· {SERVICIOS[f.servicio].traslado}{f.traslado}</span>
                    </Link>
                    <Estado f={f} />
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {SERVICIOS[f.servicio].label}
                    {f.proceso ? ` · ${PROCESO[f.proceso].texto}` : ''} · {f.cliente} · {fmtFecha(f.fecha)}
                  </div>
                  <div className="flex flex-wrap gap-x-3 text-xs tabular-nums">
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
                    {puedeCerrar && (
                      <th className="w-8">
                        <input type="checkbox" aria-label="Seleccionar todas las pendientes de cierre" checked={filas.some((f) => seleccionable(f)) && filas.filter(seleccionable).every((f) => seleccion.has(clave(f)))} onChange={(e) => setSeleccion(e.target.checked ? new Set(filas.filter(seleccionable).map(clave)) : new Set())} />
                      </th>
                    )}
                    <th className="w-24" />
                    <Th col="numero" className="text-left">
                      Orden
                    </Th>
                    <Th col="servicio" className="text-left">
                      Servicio
                    </Th>
                    <Th col="cliente" className="text-left">
                      Cliente
                    </Th>
                    <th>Traslado</th>
                    <Th col="fecha">Fecha</Th>
                    <Th col="canales">M.P.</Th>
                    <Th col="kgEntrada">Kg entrada</Th>
                    <Th col="kgEtiquetado">Kg etiq.</Th>
                    <Th col="rendimiento">Rnd</Th>
                    <Th col="etiquetas">Etiquetas</Th>
                    <Th col="duracion">Tiempo</Th>
                    <Th col="avance">Salida</Th>
                    <Th col="avisos">Avisos</Th>
                    <Th col="estado">Estado</Th>
                    {para === 'editar' && <th>Editar</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filas.map((f) => (
                    <Fila key={clave(f)} f={f} ruta={ruta} para={para} hoy={hoy} conSeleccion={puedeCerrar} seleccionable={puedeCerrar && seleccionable(f)} seleccionada={seleccion.has(clave(f))} onSeleccionar={(v) => setSeleccion((s) => { const n = new Set(s); if (v) n.add(clave(f)); else n.delete(clave(f)); return n; })} />
                  ))}
                </tbody>
                <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                  <tr className="text-center tabular-nums [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2.5">
                    <td colSpan={puedeCerrar ? 7 : 6} className="text-left">
                      {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                      <span className="font-normal text-muted-foreground"> · {filas.filter((f) => f.servicio === 'desposte').length} OP · {filas.filter((f) => f.servicio === 'acondicionamiento').length} OC</span>
                    </td>
                    <td>{fmtEntero(total.canales)}</td>
                    <td>{fmtKgs(total.kgEntrada)}</td>
                    <td>{fmtKgs(total.kgEtiquetado)}</td>
                    <td>{total.kgEntrada ? fmtPct((total.kgEtiquetado / total.kgEntrada) * 100) : '—'}</td>
                    <td>{fmtEntero(total.etiquetas)}</td>
                    <td colSpan={2} />
                    <td className={cn(total.graves && 'text-red-700')}>{total.avisos ? `${total.avisos}${total.graves ? ` · ${total.graves} graves` : ''}` : '—'}</td>
                    <td colSpan={para === 'editar' ? 2 : 1} />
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

function Resumen({ r, servicio }: { r: ListaOrdenesProduccion['resumen']; servicio: ServicioOP | null }) {
  const x: ResumenOrdenes = servicio ? r[servicio] : r.todas;
  const Dato = ({ titulo, valor, sub, clase }: { titulo: string; valor: string; sub?: string; clase?: string }) => (
    <div className="rounded-lg border border-border px-3 py-2">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</div>
      <div className={cn('mt-0.5 text-lg font-bold tabular-nums', clase)}>{valor}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
  return (
    <Card className="grid gap-3 p-4 sm:grid-cols-3 xl:grid-cols-6">
      <Dato titulo="Órdenes" valor={String(x.total)} sub={servicio ? SERVICIOS[servicio].label : `${r.desposte.total} OP · ${r.acondicionamiento.total} OC`} />
      <Dato titulo="En proceso" valor={String(x.enProceso)} sub={`${x.programadas} programadas`} clase="text-sky-700" />
      <Dato titulo="Sin cerrar" valor={String(x.sinCerrar)} sub="etiquetadas sin cerrar" clase={x.sinCerrar ? 'text-amber-800' : undefined} />
      <Dato titulo="Cerradas" valor={String(x.cerradas)} clase="text-emerald-700" />
      <Dato titulo="Kg entrada → etiquetados" valor={`${kg.format(x.kgEntrada)} → ${kg.format(x.kgSalida)}`} sub={`${fmtEntero(x.etiquetas)} etiquetas${x.kgEntrada ? ` · ${n1.format((x.kgSalida / x.kgEntrada) * 100)} %` : ''}`} />
      <Dato titulo="Avisos" valor={String(x.avisos)} sub={x.graves ? `${x.graves} graves` : 'ninguno grave'} clase={x.graves ? 'text-red-700' : x.avisos ? 'text-amber-800' : undefined} />
    </Card>
  );
}

function Estado({ f }: { f: FilaOrdenProduccion }) {
  if (!f.estadoReal) return <Lock className="size-4" />;
  const e = ESTADO_REAL_OP[f.estadoReal];
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>
      <span className={cn('size-1.5 rounded-full', e.punto)} /> {e.texto}
    </span>
  );
}

const iconoBoton = 'flex size-7 items-center justify-center rounded-md text-foreground/70 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function Fila({ f, ruta, para, hoy, conSeleccion, seleccionable, seleccionada, onSeleccionar }: { f: FilaOrdenProduccion; ruta: string; para: 'listar' | 'editar'; hoy: string; conSeleccion: boolean; seleccionable: boolean; seleccionada: boolean; onSeleccionar: (v: boolean) => void }) {
  const s = SERVICIOS[f.servicio];
  const k = f.canastillas;
  const salidas = k ? k.trasladadas + k.despachadas : 0;
  const pct = k && k.cerradas ? Math.min(100, Math.round((salidas / k.cerradas) * 100)) : 0;
  // Días que lleva abierta desde su fecha de proceso (solo abiertas).
  const dias = f.estadoReal && f.estadoReal !== 'cerrada' ? Math.max(0, Math.round((Date.parse(hoy) - Date.parse(f.fecha)) / 86_400_000)) : 0;
  return (
    <tr className={cn('text-center tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-1.5', seleccionada && 'bg-amber-50/60')}>
      {conSeleccion && <td>{seleccionable && <input type="checkbox" aria-label={`Seleccionar ${nombreOrden(f.servicio, f.numero)} para cerrar`} checked={seleccionada} onChange={(e) => onSeleccionar(e.target.checked)} />}</td>}
      <td>
        <div className="flex items-center gap-0.5">
          <Link to={`/orden-produccion/listar/${f.servicio}/${f.id}`} title="Ficha" className={iconoBoton}>
            <Star className="size-4" />
          </Link>
          <Link to={`${s.informe}/${f.id}`} title="Informe de producción" className={iconoBoton}>
            <FileText className="size-4" />
          </Link>
          <Link to={`${s.informe}/${f.id}/embalaje`} title="Detalle de embalaje" className={iconoBoton}>
            <Tag className="size-4" />
          </Link>
          {f.servicio === 'desposte' && (
            <Link to={`${s.informe}/${f.id}/embalaje-tiendas`} title="Embalaje x tiendas" className={iconoBoton}>
              <ShoppingBasket className="size-4" />
            </Link>
          )}
          {f.servicio === 'desposte' && (
            <Link to={`${s.informe}/${f.id}/traslado`} title="OD canal por canal" className={iconoBoton}>
              <Barcode className="size-4" />
            </Link>
          )}
          <Link to={`/orden-produccion/editar/${f.servicio}/${f.id}`} title="Editar información" className={iconoBoton}>
            <SquarePen className="size-4" />
          </Link>
        </div>
      </td>
      <td className="text-left font-semibold">
        <Link to={`${ruta}/${f.servicio}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {nombreOrden(f.servicio, f.numero)}
        </Link>
      </td>
      <td className="text-left">
        <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', s.clase)}>{s.label}</span>
        {f.proceso && <span className={cn('ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', PROCESO[f.proceso].clase)}>{PROCESO[f.proceso].texto}</span>}
      </td>
      <td className="max-w-64 truncate text-left" title={f.cliente}>
        {f.cliente}
        {f.productos > 0 && <span className="text-xs text-muted-foreground"> · {f.productos} prod.</span>}
      </td>
      <td title={`${s.traslado}${f.traslado} (${s.mp}) · ${f.trasladoEstado ?? ''}`}>
        {s.traslado}
        {f.traslado}
        {f.trasladoAbierto && <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800">abierta</span>}
        {f.trasladoEstado === 'inactivo' && <span className="ml-1 rounded-full bg-muted px-1.5 py-px text-[10px] font-semibold text-muted-foreground">inactiva</span>}
        {!!f.otCompartida && <span className="ml-1 rounded-full bg-red-100 px-1.5 py-px text-[10px] font-semibold text-red-800" title="Otra OC usa la misma OT">compartida</span>}
      </td>
      <td>{fmtFecha(f.fecha)}</td>
      <td>{fmtEntero(f.canales)}</td>
      <td>{fmtKgs(f.kgEntrada)}</td>
      <td>{fmtKgs(f.kgEtiquetado)}</td>
      <td className={claseRnd(f)} title={f.kpi ? `${f.kpi.nombre}: ${n1.format(f.kpi.valor)} %` : undefined}>
        {fmtPct(f.rendimiento)}
        {f.kpi && <span className="block text-[10px] text-muted-foreground">{f.kpi.nombre === 'Inyección' ? 'iny.' : 'merma'} {n1.format(f.kpi.valor)} %</span>}
      </td>
      <td>{fmtEntero(f.etiquetas)}</td>
      <td className="text-xs" title={f.tiempos?.primera ? `${hora(f.tiempos.primera)} – ${hora(f.tiempos.ultima)} · ${f.estaciones} estaciones · ${f.operarios} operarios` : undefined}>
        {f.tiempos?.duracionMin != null ? (
          <>
            {duracion(f.tiempos.duracionMin)}
            <span className="block text-[10px] text-muted-foreground">{f.tiempos.kgHora ? `${kg.format(f.tiempos.kgHora)} kg/h` : ''}</span>
          </>
        ) : (
          '—'
        )}
      </td>
      <td title={k ? `${k.cerradas} canastillas cerradas · ${k.trasladadas} ${f.servicio === 'acondicionamiento' ? 'reprocesadas' : 'a proceso'} · ${k.despachadas} despachadas${k.abiertas ? ` · ${k.abiertas} sin cerrar` : ''}` : undefined}>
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
      <td>{f.avisos && f.avisos.length ? <AvisosChip avisos={f.avisos} /> : <span className="text-muted-foreground">—</span>}</td>
      <td>
        <Estado f={f} />
      </td>
      {para === 'editar' && (
        <td className="text-xs">
          <div className="flex items-center justify-center gap-1">
            {dias >= 2 && <span className="rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800" title={`Abierta desde su fecha de proceso ${fmtFecha(f.fecha)}`}>{dias} días</span>}
            {f.estadoReal === 'cerrada' ? (
              <Link to={`/orden-produccion/editar/${f.servicio}/${f.id}`} title="Reabrir (en Editar, con motivo)" className={iconoBoton}>
                <LockOpen className="size-4" />
              </Link>
            ) : seleccionable ? (
              <button type="button" title="Cerrar esta orden (seleccionar para el cierre)" className={cn(iconoBoton, seleccionada && 'bg-amber-100 text-amber-800')} onClick={() => onSeleccionar(!seleccionada)}>
                <Lock className="size-4" />
              </button>
            ) : (
              <span title={f.conMovimientos ? 'Ya tiene movimientos: solo se cambian estado, fechas y tipo' : 'Sin movimientos: se puede cambiar servicio, OD/cliente, fechas, estado o anular'} className={cn('rounded-full px-2 py-0.5 font-semibold', f.conMovimientos ? 'bg-muted text-muted-foreground' : 'bg-emerald-100 text-emerald-800')}>
                {f.conMovimientos ? 'estado · tipo' : 'todo'}
              </span>
            )}
          </div>
        </td>
      )}
    </tr>
  );
}
