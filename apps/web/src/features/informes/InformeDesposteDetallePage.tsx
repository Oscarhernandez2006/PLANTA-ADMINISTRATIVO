import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronLeft, ChevronRight, CircleX, ClipboardList, FileText, History, Info, LoaderCircle, Lock, LockOpen, MessageCircle, Paperclip, RefreshCw, SquarePen, Truck, Users } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { useInformeProduccion, type InformeProduccion, type ProductoProduccion } from './api';
import { TIPOS, cfg, consecutivo, lote, trasladoNo, type TipoInforme } from './tipo-informe';
import { generarInformeProduccionExcel, generarInformeProduccionPdf } from './informe-produccion-export';
import type { HojaSacrificio } from './sacrificio-excel';
import { VistaHoja } from './VistaHoja';
import { PreparacionTiendas } from './PreparacionTiendas';
import { ModalTrasladoOT } from '@/features/despacho/ModalTrasladoOT';
import { AvisosChip, claseRnd, duracion, ESTADO_REAL_OP, fechaHora, fmtFecha, hora, PROCESO } from './InformeDespostePage';

/* Informe de producción 2.0 de una OP: estado real, anterior/siguiente, avisos, entrada vs salida
 * con comparativo del cliente, tiempos, personal por estación/operario, producción por producto
 * (ordenable, agrupable por categoría/empaque, unidades esperadas vs obtenidas), trazabilidad de
 * salida (OT/DC/OI/bodegas), bitácora, PDF/Excel con vista previa y resumen para WhatsApp.
 * La misma vista sirve para Informe acondicionamiento: lo 2.0 aparece solo si el API lo trae. */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtKg = (n: number | null | undefined) => (n == null ? '—' : kg2.format(n));
const pad2 = (n: number) => String(n).padStart(2, '0');
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');
const capitalizar = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export const InformeDesposteDetallePage = () => <DetalleInforme tipo="desposte" />;
export const InformeAcondicionamientoDetallePage = () => <DetalleInforme tipo="acondicionamiento" />;

/** Resumen listo para pegar en WhatsApp. */
export function textoWhatsApp(r: InformeProduccion) {
  const t = r.totales;
  const l = [
    `*${capitalizar(cfg(r).reporte)} ${consecutivo(r)}*`,
    `${r.cliente} · ${fmtFecha(r.fechaIngreso)}${r.estadoReal ? ` · ${ESTADO_REAL_OP[r.estadoReal].texto}` : r.cerrada ? ' · Cerrada' : ' · Activa'}`,
    `Entrada: ${r.totalesTraslado.piezas} ${cfg(r).materiaPrima} · ${kg0.format(r.totalesTraslado.kg)} kg`,
    `Salida: ${t.unds} unds · ${t.canastillas} canastillas · ${kg0.format(t.kg)} kg`,
    `Rendimiento: ${t.mermaPct == null ? '—' : `${n1.format(100 + t.mermaPct)} %`}${r.kpi ? ` · ${r.kpi.nombre} ${n1.format(r.kpi.valor)} %` : ''}${r.comparativo?.rnd != null ? ` (prom. cliente ${n1.format(r.comparativo.rnd)} %)` : ''}`,
  ];
  if (r.tiempos?.duracionMin != null) l.push(`Tiempo: ${hora(r.tiempos.primera)} – ${hora(r.tiempos.ultima)} (${duracion(r.tiempos.duracionMin)}) · ${r.tiempos.kgHora ? `${kg0.format(r.tiempos.kgHora)} kg/h` : ''}`);
  if (r.canastillas) l.push(`Salida: ${r.canastillas.despachadas} despachadas · ${r.canastillas.trasladadas} ${r.tipo === 'acondicionamiento' ? 'reprocesadas' : 'a proceso'} · ${r.salida?.enInventario ?? 0} en inventario`);
  const top = [...r.produccion].sort((a, b) => b.kg - a.kg).slice(0, 5);
  if (top.length) l.push('', '*Principales productos*', ...top.map((p) => `• ${p.producto}: ${kg0.format(p.kg)} kg (${p.rnd == null ? '—' : `${n1.format(p.rnd)} %`})`));
  if (r.avisos?.length) l.push('', `*${r.avisos.length} ${r.avisos.length === 1 ? 'aviso' : 'avisos'}*`, ...r.avisos.map((a) => `${a.grave ? '🔴' : '🟡'} ${a.texto}`));
  return l.join('\n');
}

function DetalleInforme({ tipo }: { tipo: TipoInforme }) {
  const c = TIPOS[tipo];
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useInformeProduccion(tipo, id);
  const { user } = useAuth();
  const [preparacion, setPreparacion] = useState(false);
  const [otModal, setOtModal] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  const verPdf = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await generarInformeProduccionPdf(data, user?.fullName ?? '');
      setPdf({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: `${capitalizar(c.reporte)} · ${consecutivo(data)}` });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await generarInformeProduccionExcel(data, user?.fullName ?? '');
      setPdf({ url, nombre, hoja, titulo: `${capitalizar(c.reporte)} · Excel · ${consecutivo(data)}` });
    } finally {
      setGenerando(false);
    }
  };
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoWhatsApp(data);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };
  const estado = data?.estadoReal ? ESTADO_REAL_OP[data.estadoReal] : null;
  const dos = !!data?.estadoReal;

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <FileText className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">
              <Link to={c.ruta} className="hover:underline">
                {c.titulo}
              </Link>
            </p>
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
              Informe de producción {data ? consecutivo(data) : ''}
              {estado && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', estado.clase)}>{estado.texto}</span>}
              {data?.proceso && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', PROCESO[data.proceso].clase)}>{PROCESO[data.proceso].texto}</span>}
              {data && <span className="text-base font-normal text-muted-foreground">{data.cliente} · {fmtFecha(data.fechaIngreso)}</span>}
            </h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Archivos del informe" className="flex flex-wrap items-center gap-1">
          {dos && data && (
            <>
              <Link to={data.anterior ? `${c.ruta}/${data.anterior.id}` : '#'} aria-disabled={!data.anterior} title={data.anterior ? `${c.orden}${data.anterior.opNumber}` : 'No hay anterior'} className={cn(botonIcono, !data.anterior && 'pointer-events-none opacity-30')}>
                <ChevronLeft className="size-5" />
              </Link>
              <Link to={data.siguiente ? `${c.ruta}/${data.siguiente.id}` : '#'} aria-disabled={!data.siguiente} title={data.siguiente ? `${c.orden}${data.siguiente.opNumber}` : 'No hay siguiente'} className={cn(botonIcono, !data.siguiente && 'pointer-events-none opacity-30')}>
                <ChevronRight className="size-5" />
              </Link>
              <span className="mx-1 h-6 w-px bg-border" />
              <Link to={`/orden-produccion/listar/${tipo}/${data.id}`} title="Ficha de la orden (Listar)" className={botonIcono}>
                <ClipboardList className="size-5" />
              </Link>
              <Link to={`/orden-produccion/editar/${tipo}/${data.id}`} title={`Editar información de la ${c.orden}`} className={botonIcono}>
                <SquarePen className="size-5" />
              </Link>
              <span className="mx-1 h-6 w-px bg-border" />
            </>
          )}
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonBarra(true)}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          {c.preparacion && (
            <button type="button" title="Preparación: canales por tienda" aria-label="Preparación: canales por tienda" aria-pressed={preparacion} onClick={() => setPreparacion((v) => !v)} disabled={!data} className={cn(botonBarra(!!data), preparacion && 'bg-accent text-foreground')}>
              <Paperclip className="size-6" />
            </button>
          )}
          <button type="button" title={`${c.reporte} en PDF`} aria-label={`${c.reporte} en PDF`} onClick={() => void verPdf()} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title={`${c.reporte} en Excel`} aria-label={`${c.reporte} en Excel`} onClick={() => void verExcel()} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="X" />
          </button>
          <button type="button" title="Copiar resumen para WhatsApp" aria-label="Copiar resumen para WhatsApp" onClick={() => void copiarWhatsApp()} disabled={!data} className={botonBarra(!!data)}>
            {copiado ? <Check className="size-6 text-primary" /> : <MessageCircle className="size-6" />}
          </button>
          <Link to={c.ruta} title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
            <CircleX className="size-6" />
          </Link>
        </div>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de producción o no se pudo cargar.</Card>}
      {data && id && c.preparacion && <PreparacionTiendas opId={id} abierto={preparacion} onCerrar={() => setPreparacion(false)} />}
      {data && <Cuerpo r={data} tipo={tipo} onVerOT={setOtModal} />}
      <ModalTrasladoOT otId={otModal} onCerrar={() => setOtModal(null)} />
    </div>
  );
}

/* ------------------------------------ Cuerpo ------------------------------------ */

type ColProd = 'codigo' | 'producto' | 'categoria' | 'empaque' | 'canastillas' | 'unds' | 'kg' | 'rnd' | 'esperadas' | 'hist';
const VALOR_PROD: Record<ColProd, (p: ProductoProduccion) => string | number> = {
  codigo: (p) => p.codigo,
  producto: (p) => p.producto,
  categoria: (p) => p.categoria ?? '',
  empaque: (p) => p.empaque,
  canastillas: (p) => p.canastillas,
  unds: (p) => p.unds,
  kg: (p) => p.kg,
  rnd: (p) => p.rnd ?? -1,
  esperadas: (p) => p.diferencia ?? -9999,
  hist: (p) => p.historico?.diferenciaRnd ?? -9999,
};

export function Cuerpo({ r, tipo, onVerOT }: { r: InformeProduccion; tipo: TipoInforme; onVerOT?: (otId: string) => void }) {
  const t = r.totales;
  const dos = !!r.estadoReal;
  const acond = tipo === 'acondicionamiento';
  const [orden, setOrden] = useState<{ col: ColProd; asc: boolean }>({ col: 'codigo', asc: true });
  const [agrupar, setAgrupar] = useState<'ninguno' | 'categoria' | 'empaque'>('ninguno');
  const ordenar = (col: ColProd) => setOrden((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: ['codigo', 'producto', 'categoria', 'empaque'].includes(col) }));
  const produccion = useMemo(() => {
    const v = VALOR_PROD[orden.col];
    return [...r.produccion].sort((a, b) => {
      const x = v(a), y = v(b);
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true });
      return orden.asc ? d : -d;
    });
  }, [r.produccion, orden]);
  const grupos = useMemo(() => {
    if (agrupar === 'ninguno') return [{ nombre: null as string | null, filas: produccion }];
    const m = new Map<string, ProductoProduccion[]>();
    for (const p of produccion) {
      const k = agrupar === 'categoria' ? (p.categoria ?? 'SIN CATEGORÍA') : p.empaque;
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return [...m.entries()].map(([nombre, filas]) => ({ nombre, filas })).sort((a, b) => b.filas.reduce((s, p) => s + p.kg, 0) - a.filas.reduce((s, p) => s + p.kg, 0));
  }, [produccion, agrupar]);
  const hayEsperadas = r.produccion.some((p) => p.esperadas != null);
  const hayHist = r.produccion.some((p) => p.historico?.rnd != null);
  const Th = ({ col, children, className }: { col?: ColProd; children: React.ReactNode; className?: string }) => (
    <th className={cn(col && 'cursor-pointer select-none hover:text-foreground', className)} onClick={col ? () => ordenar(col) : undefined}>
      <span className="inline-flex items-center gap-1">
        {children}
        {col && (orden.col === col ? orden.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />)}
      </span>
    </th>
  );
  const rnd = t.mermaPct == null ? null : 100 + t.mermaPct;
  const claseRndCab = claseRnd({ rendimiento: rnd, rangoRnd: r.rangoRnd, cerrada: r.cerrada }) || 'text-primary';
  const k = r.canastillas;
  const nCols = 7 + (hayEsperadas ? 2 : 0) + (hayHist ? 1 : 0) + (dos ? 1 : 0);

  return (
    <>
      {r.avisos && r.avisos.length > 0 && (
        <Card className="p-4">
          <ul className="flex flex-col gap-1 text-sm">
            {r.avisos.map((a, i) => (
              <li key={i} className={cn('flex items-start gap-1.5', a.grave ? 'text-destructive' : 'text-amber-800')}>
                {a.grave ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> : <Info className="mt-0.5 size-3.5 shrink-0" />}
                <span>{a.texto}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="overflow-hidden">
        <dl className="grid divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Cliente" valor={r.clienteNit ? `${r.clienteNit} - ${r.cliente}` : r.cliente} />
          <Dato etiqueta="Producto terminado" valor={r.productoTerminado} destacado />
        </dl>
      </Card>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Consecutivo" valor={consecutivo(r)} destacado />
          <Dato etiqueta="Fecha de sacrificio" valor={r.fechasSacrificio.map(fmtFecha).join(', ') || '—'} />
          <Dato etiqueta="Fecha de ingreso" valor={fmtFecha(r.fechaIngreso)} />
          <Dato etiqueta="Lote" valor={lote(r)} />
          <Dato
            etiqueta="Estado"
            valor={
              <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', r.cerrada ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
                {r.cerrada ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                {r.cerrada ? 'Finalizada' : 'Activa'}
                {r.cerradaAt && <span className="font-normal">· {fechaHora(r.cerradaAt)}{r.cerradaPor && r.cerradaPor !== '—' ? ` · ${r.cerradaPor}` : ''}</span>}
              </span>
            }
          />
        </dl>
      </Card>

      {dos && (
        <Card className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
          <Tarjeta titulo="Entrada" valor={`${kg0.format(r.totalesTraslado.kg)} kg`} sub={acond ? `${r.totalesTraslado.piezas} empaques${r.ot?.origen.length ? ` · de ${r.ot.origen.map((o) => `${o.tipo}${o.numero}`).join(', ')}` : ''}${r.otCompartida ? ` · OT compartida con ${r.otCompartida} OC` : ''}` : `${r.totalesTraslado.piezas} piezas · ${r.totalesTraslado.canalesEquivalentes ?? '—'} canales${r.totalesTraslado.conFrio != null && r.totalesTraslado.conFrio < r.totalesTraslado.piezas ? ` · ${r.totalesTraslado.piezas - r.totalesTraslado.conFrio} sin repesar en frío` : ''}`} />
          <Tarjeta titulo="Salida etiquetada" valor={`${kg0.format(t.kg)} kg`} sub={`${fmtEntero(t.unds)} unds · ${fmtEntero(t.canastillas)} canastillas · ${r.produccion.length} productos`} />
          <Tarjeta titulo={r.kpi ? r.kpi.nombre : 'Rendimiento'} valor={r.kpi ? `${n1.format(r.kpi.valor)} %` : rnd == null ? '—' : `${n1.format(rnd)} %`} clase={claseRndCab} sub={`${r.kpi && rnd != null ? `rnd ${n1.format(rnd)} % · ` : ''}${r.comparativo?.rnd != null ? `prom. cliente ${n1.format(r.comparativo.rnd)} % (${r.comparativo.ops} ${cfg(r).orden}) · ` : ''}${t.mermaKg >= 0 ? '+' : ''}${kg0.format(t.mermaKg)} kg vs entrada`} />
          <Tarjeta titulo="Tiempo" valor={r.tiempos?.duracionMin != null ? duracion(r.tiempos.duracionMin) : '—'} sub={r.tiempos?.primera ? `${hora(r.tiempos.primera)} – ${hora(r.tiempos.ultima)} · ${r.tiempos.kgHora ? `${kg0.format(r.tiempos.kgHora)} kg/h` : ''}${r.tiempos.etiquetasHora ? ` · ${kg0.format(r.tiempos.etiquetasHora)} etq/h` : ''}` : 'sin etiquetas'} />
          <Tarjeta titulo="Salida de sala" valor={k ? `${k.despachadas + k.trasladadas}/${k.cerradas}` : '—'} sub={k ? `${k.despachadas} despachadas · ${k.trasladadas} ${acond ? 'reprocesadas' : 'a proceso'} · ${r.salida?.enInventario ?? 0} en inventario${k.abiertas ? ` · ${k.abiertas} sin cerrar` : ''}` : ''} barra={k && k.cerradas ? ((k.despachadas + k.trasladadas) / k.cerradas) * 100 : null} />
        </Card>
      )}

      <Card className="overflow-hidden">
        {tipo === 'desposte' ? (
          <Link to={`${TIPOS.desposte.ruta}/${r.id}/traslado`} title="Ver la orden de traslado canal por canal (como en Canal Fría)" className="flex w-full items-center justify-center gap-2 border-b border-border bg-muted/50 px-4 py-2.5 text-center text-sm font-semibold text-primary underline-offset-4 hover:bg-muted hover:underline">
            <Truck className="size-4" /> Orden de traslado de M.P. ({cfg(r).materiaPrima}) a sala No. {trasladoNo(r)}
          </Link>
        ) : r.odId ? (
          <button type="button" onClick={() => onVerOT?.(r.odId!)} title="Ver el traslado empaque por empaque y descargarlo en Excel" className="flex w-full items-center justify-center gap-2 border-b border-border bg-muted/50 px-4 py-2.5 text-center text-sm font-semibold text-primary underline-offset-4 hover:bg-muted hover:underline">
            <Truck className="size-4" /> Orden de traslado de M.P. ({cfg(r).materiaPrima}) a sala No. {trasladoNo(r)}
          </button>
        ) : (
          <h2 className="border-b border-border bg-muted/50 px-4 py-2.5 text-center text-sm font-semibold">Orden de traslado de M.P. ({cfg(r).materiaPrima}) a sala No. {trasladoNo(r)}</h2>
        )}
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th className="w-14">No.</th>
                <th className="w-24">Código</th>
                <th>Producto</th>
                <th className="w-28">Piezas</th>
                <th className="w-32">Cant. (kg)</th>
                {dos && <th className="w-32">{acond ? 'Kg etiqueta' : 'Kg caliente'}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-center tabular-nums">
              {r.traslado.map((x, i) => (
                <tr key={`${x.codigo}-${x.producto}`} className="[&>td]:px-3 [&>td]:py-2">
                  <td>{pad2(i + 1)}</td>
                  <td>{x.codigo}</td>
                  <td>
                    {x.producto}
                    {!!x.reproceso && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-900">reproceso {x.reproceso}</span>}
                  </td>
                  <td>{fmtEntero(x.piezas)}</td>
                  <td>{fmtKg(x.kg)}</td>
                  {dos && <td className="text-muted-foreground">{x.kgCaliente == null ? '—' : fmtKg(x.kgCaliente)}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-border bg-muted/30 text-center text-sm font-semibold tabular-nums">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td colSpan={3} className="text-right">
                  Totales
                </td>
                <td>{fmtEntero(r.totalesTraslado.piezas)}</td>
                <td>{fmtKg(r.totalesTraslado.kg)}</td>
                {dos && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/50 px-4 py-2">
          <h2 className="text-sm font-semibold">Orden de producción (pesaje y etiquetado) No. {lote(r)}</h2>
          {dos && (
            <div className="ml-auto flex items-center gap-1 text-xs">
              <span className="text-muted-foreground">Agrupar:</span>
              {(['ninguno', 'categoria', 'empaque'] as const).map((g) => (
                <button key={g} type="button" onClick={() => setAgrupar(g)} className={cn('rounded-full border px-2 py-0.5', agrupar === g ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent')}>
                  {g === 'ninguno' ? 'No' : g === 'categoria' ? 'Categoría' : 'Empaque'}
                </button>
              ))}
            </div>
          )}
        </div>
        {r.produccion.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Esta orden aún no tiene producto etiquetado.</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-center text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th className="w-14">No.</th>
                  <Th col="codigo">Código</Th>
                  <Th col="producto" className="text-left">
                    Producto
                  </Th>
                  {dos && <Th col="empaque">Empaque</Th>}
                  <Th col="canastillas">Canastillas</Th>
                  <Th col="unds">Unds</Th>
                  {hayEsperadas && <Th col="esperadas">Esperadas</Th>}
                  {hayEsperadas && <th>Dif.</th>}
                  <Th col="kg">Cant. (kg)</Th>
                  <Th col="rnd">Rnd (%)</Th>
                  {hayHist && <Th col="hist">Prom. cliente</Th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-center tabular-nums">
                {grupos.map((g) => {
                  const kgG = g.filas.reduce((s, p) => s + p.kg, 0);
                  return [
                    g.nombre != null && (
                      <tr key={`g-${g.nombre}`} className="bg-muted/30 text-xs font-semibold [&>td]:px-3 [&>td]:py-1.5">
                        <td colSpan={nCols} className="text-left">
                          {g.nombre} <span className="font-normal text-muted-foreground">· {g.filas.length} productos · {kg2.format(kgG)} kg · {r.totalesTraslado.kg ? `${n1.format((kgG / r.totalesTraslado.kg) * 100)} %` : '—'}</span>
                        </td>
                      </tr>
                    ),
                    ...g.filas.map((p, i) => (
                      <tr key={p.codigo} className="hover:bg-accent/60 [&>td]:px-3 [&>td]:py-1.5">
                        <td>{pad2(i + 1)}</td>
                        <td title={p.sinPlu ? 'Sin PLU del cliente: código general' : undefined} className={cn(p.sinPlu && 'text-amber-800')}>
                          {p.codigo}
                        </td>
                        <td className="text-left" title={p.primera ? `${hora(p.primera)} – ${hora(p.ultima)}${p.retomas ? ` · ${p.retomas} a retoma` : ''}${p.sobrantes ? ` · ${p.sobrantes} sobrantes` : ''}` : undefined}>
                          {p.producto}
                          {!!p.retomas && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-900">retoma {p.retomas}</span>}
                        </td>
                        {dos && <td className="text-xs">{p.empaque}</td>}
                        <td>{fmtEntero(p.canastillas)}</td>
                        <td>{fmtEntero(p.unds)}</td>
                        {hayEsperadas && <td className="text-muted-foreground">{p.esperadas ?? '—'}</td>}
                        {hayEsperadas && <td className={cn(p.diferencia != null && Math.abs(p.diferencia) > Math.max(2, (p.esperadas ?? 0) * 0.2) && 'font-semibold text-amber-800')}>{p.diferencia == null ? '—' : `${p.diferencia > 0 ? '+' : ''}${p.diferencia}`}</td>}
                        <td>{fmtKg(p.kg)}</td>
                        <td>{fmtKg(p.rnd)}</td>
                        {hayHist && (
                          <td className="text-xs" title={p.historico ? `Promedio de ${p.historico.ops} OP del cliente` : undefined}>
                            {p.historico?.rnd == null ? '—' : (
                              <>
                                {p.historico.rnd.toFixed(2)}
                                <span className={cn('ml-1', (p.historico.diferenciaRnd ?? 0) > 0.3 ? 'text-emerald-700' : (p.historico.diferenciaRnd ?? 0) < -0.3 ? 'text-red-700' : 'text-muted-foreground')}>
                                  ({(p.historico.diferenciaRnd ?? 0) > 0 ? '+' : ''}
                                  {p.historico.diferenciaRnd?.toFixed(2)})
                                </span>
                              </>
                            )}
                          </td>
                        )}
                      </tr>
                    )),
                  ];
                })}
              </tbody>
              <tfoot className="border-t border-border bg-muted/30 text-center text-sm font-semibold tabular-nums">
                <tr className="[&>td]:px-3 [&>td]:py-2.5">
                  <td colSpan={dos ? 4 : 3} className="text-right">
                    Totales
                  </td>
                  <td>{fmtEntero(t.canastillas)}</td>
                  <td>{fmtEntero(t.unds)}</td>
                  {hayEsperadas && <td className="text-muted-foreground">{t.esperadas ?? '—'}</td>}
                  {hayEsperadas && <td />}
                  <td>{fmtKg(t.kg)}</td>
                  <td colSpan={hayHist ? 2 : 1}>
                    <span className="block text-xs text-muted-foreground">Merma</span>
                    <span className={cn(t.mermaKg < 0 ? 'text-[oklch(0.5_0.16_30)]' : 'text-primary')}>
                      {t.mermaKg >= 0 ? '+' : ''}
                      {fmtKg(t.mermaKg)} kg | {t.mermaPct == null ? '—' : `${t.mermaPct >= 0 ? '+' : ''}${fmtKg(t.mermaPct)} %`}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Canastillas = canastillas cerradas · Unds = unidades etiquetadas (empaques al vacío o canastillas a granel) · Rnd = kg del producto sobre los kg que entraron a sala · Merma = kg etiquetados − kg de entrada{hayEsperadas ? ' · Esperadas = piezas por canal (Piezas desposte) × canales que entraron, solo empaque al vacío' : ''}{hayHist ? ' · Prom. cliente = rendimiento promedio del producto en las últimas OP cerradas del cliente' : ''}.
        </p>
      </Card>

      {acond && r.ot && <OrdenTraslado r={r} onVerOT={onVerOT} />}
      {acond && r.transformacion && r.transformacion.length > 0 && <Transformacion r={r} />}
      {dos && r.personal && r.personal.length > 0 && <Personal r={r} />}
      {dos && r.salida && <Salida r={r} />}
      {dos && r.bitacora && <Bitacora r={r} />}
    </>
  );
}

function OrdenTraslado({ r, onVerOT }: { r: InformeProduccion; onVerOT?: (otId: string) => void }) {
  const ot = r.ot!;
  return (
    <Card className="grid gap-0 divide-y divide-border p-0 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
      <div className="p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          OT{r.od} · {ot.proceso}
        </h3>
        <p className="mt-1 text-sm">
          Estado <b>{ot.estado}</b>
          {ot.cerradaAt && <span className="text-muted-foreground"> · cerrada {fechaHora(ot.cerradaAt)}</span>}
        </p>
        {ot.origen.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Materia prima de {ot.origen.map((o) => `${o.tipo}${o.numero} (${o.items} · ${kg0.format(o.kg)} kg)`).join(', ')}</p>}
        {ot.otrasOC.length > 0 && <p className="mt-1 text-xs font-semibold text-destructive">OT compartida con {ot.otrasOC.map((o) => `OC${o.oc} (${o.estado})`).join(', ')}: la entrada se cuenta repetida.</p>}
        {r.odId && (
          <button type="button" onClick={() => onVerOT?.(r.odId!)} className="mt-2 text-xs text-primary hover:underline">
            Ver la OT empaque por empaque
          </button>
        )}
      </div>
      <div className="p-4 lg:col-span-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Arrumes de la OT (porcionado)</h3>
        {ot.arrumes.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">{ot.proceso === 'inyectado' ? 'En inyectado la OT se pistolea etiqueta por etiqueta: no hay arrume.' : 'Sin arrumes registrados.'}</p>
        ) : (
          <table className="mt-1 w-full text-sm">
            <thead className="text-center text-xs text-muted-foreground">
              <tr className="[&>th]:px-2 [&>th]:py-1 [&>th]:font-semibold">
                <th>Arrume</th>
                <th>Bruto</th>
                <th>Tara canastillas</th>
                <th>Tara estiba</th>
                <th>Neto</th>
                <th>Terminado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-center tabular-nums">
              {ot.arrumes.map((a) => (
                <tr key={a.numero} className="[&>td]:px-2 [&>td]:py-1">
                  <td>{a.numero}</td>
                  <td>{fmtKg(a.brutoKg)}</td>
                  <td>{fmtKg(a.taraCanastillasKg)}</td>
                  <td>{fmtKg(a.taraEstibaKg)}</td>
                  <td className="font-semibold">{fmtKg(a.netoKg)}</td>
                  <td>{a.terminadoAt ? fechaHora(a.terminadoAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}

function Transformacion({ r }: { r: InformeProduccion }) {
  return (
    <Card className="overflow-hidden">
      <h2 className="border-b border-border bg-muted/50 px-4 py-2.5 text-sm font-semibold">
        Transformación entrada → salida <span className="font-normal text-muted-foreground">· por categoría</span>
      </h2>
      <div className="scrollbar-app overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-center text-xs text-muted-foreground">
            <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
              <th className="text-left">Categoría</th>
              <th className="text-left">Entró</th>
              <th>Kg entrada</th>
              <th className="text-left">Salió</th>
              <th>Kg salida</th>
              <th>%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-center tabular-nums">
            {r.transformacion!.map((x) => (
              <tr key={x.categoria} className="[&>td]:px-3 [&>td]:py-1.5">
                <td className="text-left font-medium">{x.categoria}</td>
                <td className="max-w-64 truncate text-left text-xs" title={x.productosEntrada.join(', ')}>
                  {x.productosEntrada.join(', ') || '—'}
                </td>
                <td>{x.kgEntrada ? fmtKg(x.kgEntrada) : '—'}</td>
                <td className="max-w-64 truncate text-left text-xs" title={x.productosSalida.join(', ')}>
                  {x.productosSalida.join(', ') || '—'}
                </td>
                <td>{x.kgSalida ? fmtKg(x.kgSalida) : '—'}</td>
                <td className={cn(x.pct != null && claseRnd({ rendimiento: x.pct, rangoRnd: r.rangoRnd, cerrada: r.cerrada }))}>{x.pct == null ? '—' : `${n1.format(x.pct)} %`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">Lo que entró por la OT y lo que salió etiquetado, por categoría del producto: en porcionado el % debe ser ≤ 100 (merma de corte) y en inyectado &gt; 100 (gana salmuera). Una categoría que sale sin haber entrado indica que el producto cambió de familia (p. ej. cogote → carne molida).</p>
    </Card>
  );
}

function Tarjeta({ titulo, valor, sub, clase, barra }: { titulo: string; valor: string; sub?: string; clase?: string; barra?: number | null }) {
  return (
    <div className="rounded-lg border border-border px-3 py-2">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</div>
      <div className={cn('mt-0.5 text-lg font-bold tabular-nums', clase)}>{valor}</div>
      {barra != null && (
        <div className="my-1 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className={cn('h-full rounded-full', barra >= 100 ? 'bg-emerald-500' : 'bg-primary/70')} style={{ width: `${Math.min(100, barra)}%` }} />
        </div>
      )}
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function Personal({ r }: { r: InformeProduccion }) {
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const toggle = (e: string) =>
    setAbiertas((s) => {
      const n = new Set(s);
      if (n.has(e)) n.delete(e);
      else n.add(e);
      return n;
    });
  const maxHora = Math.max(1, ...(r.porHora ?? []).map((h) => h.kg));
  return (
    <Card className="overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-border bg-muted/50 px-4 py-2.5 text-sm font-semibold">
        <Users className="size-4 text-primary" /> Tiempos y personal <span className="font-normal text-muted-foreground">· {r.personal!.length} estaciones · {r.personal!.reduce((s, e) => s + e.operarios.length, 0)} operarios</span>
      </h2>
      {r.porHora && r.porHora.length > 1 && (
        <div className="flex items-end gap-1 border-b border-border px-4 py-3" title="Kg etiquetados por hora">
          {r.porHora.map((h) => (
            <div key={h.hora} className="flex flex-1 flex-col items-center gap-0.5" title={`${hora(h.hora)}: ${h.etiquetas} etiquetas · ${kg0.format(h.kg)} kg`}>
              <div className="w-full rounded-t bg-primary/70" style={{ height: `${Math.max(3, (h.kg / maxHora) * 48)}px` }} />
              <span className="text-[9px] text-muted-foreground">{hora(h.hora).slice(0, 2)}h</span>
            </div>
          ))}
        </div>
      )}
      <div className="scrollbar-app overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-center text-xs text-muted-foreground">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
              <th className="text-left">Estación / operario</th>
              <th>Etiquetas</th>
              <th>Canastillas</th>
              <th>Kg</th>
              <th>% del total</th>
              <th>Inicio – fin</th>
              <th>Tiempo</th>
              <th>Kg/h</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-center tabular-nums">
            {r.personal!.map((e) => (
              <Fragmento key={e.estacion}>
                <tr onClick={() => toggle(e.estacion)} className="cursor-pointer font-medium hover:bg-accent/60 [&>td]:px-3 [&>td]:py-1.5">
                  <td className="text-left">
                    <ChevronDown className={cn('mr-1 inline size-3.5 transition-transform', abiertas.has(e.estacion) && 'rotate-180')} />
                    {e.estacion} <span className="text-xs font-normal text-muted-foreground">· {e.operarios.length} {e.operarios.length === 1 ? 'operario' : 'operarios'}</span>
                  </td>
                  <td>{fmtEntero(e.etiquetas)}</td>
                  <td>{fmtEntero(e.canastillas)}</td>
                  <td>{kg0.format(e.kg)}</td>
                  <td>
                    <div className="mx-auto flex w-24 items-center gap-1">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary/70" style={{ width: `${e.pct}%` }} />
                      </div>
                      <span className="text-xs">{n1.format(e.pct)}</span>
                    </div>
                  </td>
                  <td>
                    {hora(e.primera)} – {hora(e.ultima)}
                  </td>
                  <td>{duracion(e.duracionMin)}</td>
                  <td>{e.kgHora ? kg0.format(e.kgHora) : '—'}</td>
                </tr>
                {abiertas.has(e.estacion) &&
                  e.operarios.map((o) => (
                    <tr key={`${e.estacion}-${o.usuario}`} className="bg-muted/20 text-xs [&>td]:px-3 [&>td]:py-1">
                      <td className="pl-9 text-left">{o.usuario}</td>
                      <td>{fmtEntero(o.etiquetas)}</td>
                      <td>{fmtEntero(o.canastillas)}</td>
                      <td>{kg0.format(o.kg)}</td>
                      <td className="text-muted-foreground">{o.productos} productos</td>
                      <td>
                        {hora(o.primera)} – {hora(o.ultima)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  ))}
              </Fragmento>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const Fragmento = ({ children }: { children: React.ReactNode }) => <>{children}</>;

function Salida({ r }: { r: InformeProduccion }) {
  const s = r.salida!;
  return (
    <Card className="overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-border bg-muted/50 px-4 py-2.5 text-sm font-semibold">
        <Truck className="size-4 text-primary" /> Trazabilidad de salida <span className="font-normal text-muted-foreground">· a dónde se fue lo producido</span>
      </h2>
      <div className="grid gap-0 divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        <div>
          <h3 className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Documentos</h3>
          {s.documentos.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">Nada ha salido todavía: todo sigue en inventario.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-center text-xs text-muted-foreground">
                <tr className="[&>th]:px-3 [&>th]:py-1.5 [&>th]:font-semibold">
                  <th className="text-left">Documento</th>
                  <th>Fecha</th>
                  <th className="text-left">Destino</th>
                  <th>Canast.</th>
                  <th>Kg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-center tabular-nums">
                {s.documentos.map((d) => (
                  <tr key={`${d.tipo}${d.numero}`} className="[&>td]:px-3 [&>td]:py-1.5">
                    <td className="text-left font-medium">
                      {d.tipo === 'ot' ? `OT${d.numero}` : `DC${d.numero}`} <span className="text-xs font-normal text-muted-foreground">{d.tipo === 'ot' ? (d.destino ?? 'a proceso') : 'despacho'}{d.estado !== 'activo' ? ` · ${d.estado}` : ''}</span>
                    </td>
                    <td>{fmtFecha(d.fecha)}</td>
                    <td className="max-w-56 truncate text-left text-xs" title={d.destino ?? ''}>
                      {d.destino ?? '—'}
                    </td>
                    <td>{d.canastillas}</td>
                    <td>{kg0.format(d.kg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {s.inventarios.length > 0 && (
            <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
              Punteos: {s.inventarios.map((i) => `OI${i.oi} (${i.canastillas} canastillas${i.cerrada ? ', cerrada' : ''})`).join(' · ')}
            </p>
          )}
        </div>
        <div>
          <h3 className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Bodega de destino al etiquetar</h3>
          <table className="w-full text-sm">
            <thead className="text-center text-xs text-muted-foreground">
              <tr className="[&>th]:px-3 [&>th]:py-1.5 [&>th]:font-semibold">
                <th className="text-left">Bodega</th>
                <th>Etiquetas</th>
                <th>Canast.</th>
                <th>Kg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-center tabular-nums">
              {s.bodegas.map((b) => (
                <tr key={b.bodega} className="[&>td]:px-3 [&>td]:py-1.5">
                  <td className="text-left">{b.bodega}</td>
                  <td>{fmtEntero(b.etiquetas)}</td>
                  <td>{fmtEntero(b.canastillas)}</td>
                  <td>{kg0.format(b.kg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.tiendasPreparacion && r.tiendasPreparacion.length > 0 && (
            <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
              Preparación: {r.tiendasPreparacion.map((t) => `${t.codigo} ${t.nombre} (${t.canales})`).join(' · ')}
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

const ACCION: Record<string, string> = { traslado: 'Traslado a sala', arrume: 'Arrume', traslado_cerrado: 'OT cerrada', creada: 'Registrada', preparacion: 'Preparación', etiquetado: 'Etiquetado', eliminadas: 'Eliminadas', inventario: 'Punteo', traslado_proceso: 'A proceso', despacho: 'Despacho', cerrada: 'Cerrada' };

function Bitacora({ r }: { r: InformeProduccion }) {
  const [todas, setTodas] = useState(false);
  const lista = todas ? r.bitacora! : r.bitacora!.slice(0, 15);
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <History className="size-4 text-primary" /> Bitácora <span className="text-xs font-normal text-muted-foreground">(reconstruida de los registros de la OP)</span>
      </h2>
      <ul className="mt-2 divide-y divide-border text-xs">
        {lista.map((e, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5">
            <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{fechaHora(e.fecha)}</span>
            <span className="font-medium">{e.usuario}</span>
            <span className="rounded bg-muted px-1.5 text-[10px] font-semibold uppercase">{ACCION[e.accion] ?? e.accion}</span>
            <span className="basis-full pl-[6.75rem]">{e.detalle}</span>
          </li>
        ))}
      </ul>
      {r.bitacora!.length > 15 && (
        <button type="button" onClick={() => setTodas((v) => !v)} className="mt-2 text-xs text-primary hover:underline">
          {todas ? 'Ver menos' : `Ver las ${r.bitacora!.length}`}
        </button>
      )}
    </Card>
  );
}

export { AvisosChip };
