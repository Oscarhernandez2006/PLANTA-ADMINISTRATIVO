import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Check, CircleX, FileText, Handshake, LoaderCircle, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero, fmtPct } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { useDetalleSacrificio, type DetalleSacrificio, type SacrificioAnimal } from './api';
import { estadisticaPie, generarInformeProveedorPdf, sexos } from './informe-proveedor-export';
import { generarSacrificioPdf } from './sacrificio-export';
import { generarSacrificioDetalladoCompletoExcel, generarSacrificioDetalladoExcel, generarSacrificioExcel, generarSacrificioMediasExcel, type HojaSacrificio } from './sacrificio-excel';
import { generarSacrificioLogisticaPdf } from './sacrificio-logistica-export';
import { generarSacrificioMediasPdf } from './sacrificio-medias-export';
import { VistaHoja } from './VistaHoja';

/* 02.0 Informe sacrificio → detalle de una orden de beneficio: una fila por animal con peso en
 * pie (PEP), turno, peso en caliente (PEC), piel y rendimiento, y los totales de la orden. */

const botonBarra = (activo: boolean) =>
  cn(
    'flex size-10 items-center justify-center rounded-lg text-foreground/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    activo ? 'hover:bg-accent hover:text-foreground' : 'cursor-default text-muted-foreground/60',
  );

function BotonArchivo({ letra, titulo, onClick, disponible }: { letra: string; titulo: string; onClick?: () => void; disponible: boolean }) {
  return (
    <button type="button" title={disponible ? titulo : `${titulo} (por definir)`} aria-label={titulo} aria-disabled={!disponible} onClick={disponible ? onClick : undefined} className={botonBarra(disponible)}>
      <IconoArchivo letra={letra} />
    </button>
  );
}

const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtKg1 = (n: number | null | undefined) => (n == null ? '—' : kg1.format(n));
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const titulo = (s: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '—');

const ESTADO: Record<string, { texto: string; clase: string }> = {
  activo: { texto: 'Activa', clase: 'bg-amber-100 text-amber-800' },
  procesado: { texto: 'Procesada', clase: 'bg-primary/10 text-primary' },
  anulado: { texto: 'Anulada', clase: 'bg-destructive/10 text-destructive' },
};

export function InformeSacrificioDetallePage() {
  const { ob: obParam } = useParams();
  const ob = Number(obParam);
  const { data, isLoading, isError, isFetching, refetch } = useDetalleSacrificio(Number.isInteger(ob) ? ob : null);
  const { user } = useAuth();
  const operario = user?.fullName ?? '';

  // Vista previa del archivo (PDF o Excel): se genera en el navegador y se muestra antes de descargar.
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
  const verPdf = async (titulo: string, generar: typeof generarSacrificioPdf) => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await generar(data, operario);
      setDocumento({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: `${titulo} · OB${data.reference}` });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async (titulo: string, generar: typeof generarSacrificioExcel) => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await generar(data, operario);
      setDocumento({ url, nombre, hoja, titulo: `${titulo} · OB${data.reference}` });
    } finally {
      setGenerando(false);
    }
  };

  // Barra de archivos del informe, como en FrigoAPP. Cada icono se irá conectando a su documento;
  // los que aún no tienen se muestran sin acción.
  const archivos: { id: string; letra: string; titulo: string; onClick?: () => void }[] = [
    { id: 'pdf', letra: 'PDF', titulo: 'Reporte de beneficio en PDF', onClick: () => void verPdf('Reporte beneficio de animales', generarSacrificioPdf) },
    { id: 'p1', letra: 'P', titulo: 'Reporte de beneficio por medias canales', onClick: () => void verPdf('Reporte beneficio de animales · medias canales', generarSacrificioMediasPdf) },
    { id: 'x', letra: 'X', titulo: 'Reporte de beneficio en Excel', onClick: () => void verExcel('Reporte beneficio de animales · Excel', generarSacrificioExcel) },
    { id: 'p2', letra: 'P', titulo: 'Reporte de beneficio por medias canales en Excel', onClick: () => void verExcel('Reporte beneficio de animales · medias canales · Excel', generarSacrificioMediasExcel) },
  ];
  const archivosDerecha: { id: string; letra: string; titulo: string; onClick?: () => void }[] = [
    { id: 'w', letra: 'W', titulo: 'Reporte de beneficio con logística en PDF', onClick: () => void verPdf('Reporte beneficio de animales · logística', generarSacrificioLogisticaPdf) },
    { id: 'p3', letra: 'P', titulo: 'Reporte de beneficio detallado en Excel', onClick: () => void verExcel('Reporte beneficio de animales detallado · Excel', generarSacrificioDetalladoExcel) },
  ];

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf
        documento={documento}
        cargando={generando}
        titulo={documento?.titulo ?? 'Generando reporte…'}
        contenido={documento?.hoja ? <VistaHoja hoja={documento.hoja} /> : undefined}
        onCerrar={cerrarDocumento}
      />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2 print:hidden">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <FileText className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to="/recibo-materia-prima/informe-sacrificio" className="hover:underline">
                Informe sacrificio
              </Link>
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{data ? `OB${data.reference}` : obParam ? `OB${obParam}` : 'Orden'}</h1>
          </div>
        </div>

        <div role="toolbar" aria-label="Archivos del informe" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          {archivos.map((a) => (
            <BotonArchivo key={a.id} letra={a.letra} titulo={a.titulo} onClick={a.onClick} disponible={!!a.onClick && !!data} />
          ))}
          {archivosDerecha.map((a) => (
            <BotonArchivo key={a.id} letra={a.letra} titulo={a.titulo} onClick={a.onClick} disponible={!!a.onClick && !!data} />
          ))}
          <button
            type="button"
            title="Reporte de beneficio detallado completo en Excel"
            aria-label="Reporte de beneficio detallado completo en Excel"
            aria-disabled={!data}
            onClick={data ? () => void verExcel('Reporte beneficio de animales detallado completo · Excel', generarSacrificioDetalladoCompletoExcel) : undefined}
            className={botonBarra(!!data)}
          >
            <TrendingUp className="size-6" />
          </button>
          <button
            type="button"
            title="Informe para el proveedor (PDF): resumen de la remesa, comparación con sus remesas anteriores y detalle por animal"
            aria-label="Informe para el proveedor en PDF"
            aria-disabled={!data}
            onClick={data ? () => void verPdf('Informe para el proveedor', generarInformeProveedorPdf) : undefined}
            className={botonBarra(!!data)}
          >
            <Handshake className="size-6" />
          </button>
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonBarra(true)}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
        </div>

        <Link to="/recibo-materia-prima/informe-sacrificio" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonBarra(true), 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>
      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && (
        <Card className="px-5 py-6 text-sm text-destructive">
          No se encontró la orden OB{obParam}.{' '}
          <Link to="/recibo-materia-prima/informe-sacrificio" className="underline">
            Volver a la lista
          </Link>
          .
        </Card>
      )}

      {data && (
        <>
          <Card className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Dato etiqueta="Fecha de proceso" valor={fmtFecha(data.date)} />
            <Dato etiqueta="Cliente" valor={data.clienteNit ? `${data.clienteNit} - ${data.cliente}` : data.cliente} />
            <Dato etiqueta="Guías" valor={data.guias.length ? data.guias.join(', ') : '—'} />
            <Dato
              etiqueta="Estado"
              valor={
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', (ESTADO[data.status] ?? { clase: 'bg-muted' }).clase)}>{ESTADO[data.status]?.texto ?? data.status}</span>
                  {data.pielesCerrada && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Pieles cerrada</span>}
                  {data.canalCalienteCerrada && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Canal caliente cerrada</span>}
                </span>
              }
            />
            {data.observaciones && <Dato etiqueta="Observaciones" valor={data.observaciones} className="sm:col-span-2 lg:col-span-4" />}
          </Card>

          <FichaRemesa data={data} />

          <Card className="overflow-hidden">
            <div className="scrollbar-app overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                    <th>Turno</th>
                    <th>Fecha</th>
                    <th>Proveedor</th>
                    <th>Finca</th>
                    <th>Lote</th>
                    <th>Tipo</th>
                    <th>Animal</th>
                    <th className="text-right">PEP (kg)</th>
                    <th className="text-right">PEC (kg)</th>
                    <th className="text-right">Piel (kg)</th>
                    <th className="text-right">Rnd. (%)</th>
                    <th>Ruta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.animales.map((a) => (
                    <FilaAnimal key={a.sequence} a={a} fecha={data.date} ob={data.reference} />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="grid grid-cols-2 divide-x divide-border text-center sm:grid-cols-5">
            <Total etiqueta="Animales" valor={fmtEntero(data.totales.animales)} sub={data.totales.animales < data.animalCount ? `de ${fmtEntero(data.animalCount)} programados` : undefined} />
            <Total etiqueta="PEP (kg)" valor={fmtKg1(data.totales.pepKg)} />
            <Total etiqueta="PEC (kg)" valor={fmtKg1(data.totales.pecKg)} />
            <Total etiqueta="Piel (kg)" valor={fmtKg1(data.totales.pielKg)} />
            <Total etiqueta="Rendimiento" valor={fmtPct(data.totales.rendimiento)} />
          </Card>
          <p className="text-xs text-muted-foreground">PEP: peso en pie · PEC: peso en caliente (canal) · Rnd.: rendimiento PEC/PEP.</p>
        </>
      )}
    </div>
  );
}

function FilaAnimal({ a, fecha, ob }: { a: SacrificioAnimal; fecha: string; ob: number }) {
  const sinPesar = a.pecKg == null;
  const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
  const pasos: { texto: string; ok: boolean; detalle: string }[] = [
    { texto: 'Pie', ok: a.pepKg != null, detalle: a.pepKg != null ? `Báscula en pie: ${fmtKg1(a.pepKg)} kg` : 'Sin peso en pie' },
    { texto: `Box T${a.turno}`, ok: true, detalle: `Sacrificado ${hora(a.stunnedAt)} · turno ${a.turno}` },
    { texto: 'Piel', ok: a.pielKg != null, detalle: a.pielKg != null ? `Piel: ${fmtKg1(a.pielKg)} kg` : 'Piel sin pesar' },
    { texto: 'Canal', ok: !sinPesar, detalle: sinPesar ? 'Canal sin pesar' : `Precinto ${a.gancho} · ${a.piezas.map((p) => `${p.pieza === 'canal' ? 'completa' : p.pieza === 'cizq' ? 'izq.' : 'der.'} ${fmtKg1(p.pesoKg)} kg`).join(' + ')}` },
  ];
  return (
    <tr className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2', sinPesar && 'text-muted-foreground')}>
      <td className="font-semibold">{a.turno}</td>
      <td>{fmtFecha(fecha)}</td>
      <td className="max-w-44 truncate" title={a.proveedor ?? undefined}>
        {a.proveedor ?? '—'}
      </td>
      <td className="max-w-40 truncate" title={a.procedencia ?? undefined}>
        {a.procedencia ?? '—'}
      </td>
      <td>{a.lote ?? `OB${ob}`}</td>
      <td>{titulo(a.tipo)}</td>
      <td>
        <Link to={`/recibo-materia-prima/consultar-animal?codigo=${a.codigo}`} title="Ver la trazabilidad completa del animal" className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {a.codigo}
        </Link>
      </td>
      <td className="text-right">{fmtKg1(a.pepKg)}</td>
      <td className="text-right" title={a.canalTipo ? `${a.canalTipo === 'canal_completa' ? 'Canal completa' : 'Medias canales'}${a.conCola == null ? '' : a.conCola ? ' · con cola' : ' · sin cola'}` : undefined}>
        {sinPesar ? <span className="text-xs">sin pesar</span> : fmtKg1(a.pecKg)}
      </td>
      <td className="text-right">{fmtKg1(a.pielKg)}</td>
      <td className={cn('text-right font-semibold', a.rendimiento != null && a.rendimiento < 48 && 'text-[oklch(0.45_0.12_70)]')}>{a.rendimiento == null ? '—' : a.rendimiento.toFixed(1)}</td>
      <td>
        <span className="inline-flex items-center gap-0.5 text-[11px]">
          {pasos.map((p, i) => (
            <span key={p.texto} className="inline-flex items-center gap-0.5">
              {i > 0 && <ArrowRight className="size-3 text-muted-foreground/60" />}
              <span title={p.detalle} className={cn('inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium', p.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-muted text-muted-foreground line-through')}>
                {p.ok && <Check className="size-3" />}
                {p.texto}
              </span>
            </span>
          ))}
        </span>
      </td>
    </tr>
  );
}

/** Resumen visual de la remesa: distribución de pesos, sexos, promedios y comparación con el proveedor. */
function FichaRemesa({ data }: { data: DetalleSacrificio }) {
  const e = useMemo(() => estadisticaPie(data), [data]);
  const sx = useMemo(() => sexos(data), [data]);
  const bins = useMemo(() => {
    const pesos = data.animales.map((a) => a.pepKg).filter((x): x is number => x != null && x > 0);
    if (!pesos.length) return [];
    const ancho = 25;
    const ini = Math.floor(Math.min(...pesos) / ancho) * ancho;
    const fin = Math.floor(Math.max(...pesos) / ancho) * ancho;
    const out: { rango: string; desde: number; reses: number }[] = [];
    for (let d = ini; d <= fin; d += ancho) out.push({ rango: `${d}–${d + ancho - 1}`, desde: d, reses: pesos.filter((p) => p >= d && p < d + ancho).length });
    return out;
  }, [data]);
  const t = data.totales;
  const pielPct = t.pepKg ? (t.pielKg / t.pepKg) * 100 : null;
  const h = data.historicoProveedor;
  const dif = h && t.rendimiento != null ? t.rendimiento - h.rendimiento : null;
  const Comparado = ({ actual, previo, puntos, dec = 0 }: { actual: number | null; previo: number | null; puntos?: boolean; dec?: number }) => {
    if (actual == null || previo == null) return <span className="text-muted-foreground">—</span>;
    const d = actual - previo;
    const Icono = d > 0.05 ? TrendingUp : d < -0.05 ? TrendingDown : Check;
    return (
      <span className={cn('inline-flex items-center gap-1 font-semibold', d > 0.05 ? 'text-emerald-700' : d < -0.05 ? 'text-red-700' : 'text-muted-foreground')}>
        <Icono className="size-3.5" />
        {d > 0 ? '+' : ''}
        {d.toFixed(puntos ? 1 : dec)}
        {puntos ? ' pts' : ''}
      </span>
    );
  };
  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Card className="p-4 lg:col-span-3">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Resumen de la remesa</h2>
          <span className="text-xs text-muted-foreground">
            {fmtEntero(sx.machos)} machos · {fmtEntero(sx.hembras)} hembras{sx.sinDato ? ` · ${sx.sinDato} sin dato` : ''}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Indicador etiqueta="Peso en pie promedio" valor={e.prom == null ? '—' : `${fmtKg1(e.prom)} kg`} sub={e.desv == null ? undefined : `± ${fmtKg1(e.desv)} · ${fmtKg1(e.min)}–${fmtKg1(e.max)}`} />
          <Indicador etiqueta="Canal promedio" valor={t.promedioKg == null ? '—' : `${fmtKg1(t.promedioKg)} kg`} sub={`${fmtEntero(t.animales)} reses`} />
          <Indicador etiqueta="Rendimiento" valor={fmtPct(t.rendimiento)} sub="canal / pie" destacado />
          <Indicador etiqueta="Piel" valor={pielPct == null ? '—' : `${pielPct.toFixed(1)} %`} sub={`${fmtKg1(t.pielKg)} kg · ${fmtKg1(t.animales ? t.pielKg / t.animales : null)} kg por res`} />
        </div>
        {bins.length > 0 && (
          <div className="mt-3 h-36">
            <p className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Distribución del peso en pie (kg)</p>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bins} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                <XAxis dataKey="rango" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip formatter={(v: number) => [`${v} ${v === 1 ? 'res' : 'reses'}`, '']} labelFormatter={(l) => `${l} kg`} contentStyle={{ fontSize: 12 }} />
                <Bar dataKey="reses" fill="#006b5b" radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
      <Card className="p-4 lg:col-span-2">
        <h2 className="text-sm font-semibold">Comparado con el proveedor</h2>
        {!h ? (
          <p className="mt-3 text-sm text-muted-foreground">Es la primera remesa registrada de este proveedor: todavía no hay con qué comparar.</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-muted-foreground">
              Últimas {h.ordenes.length} remesas de <b>{h.proveedor}</b> · {fmtEntero(h.reses)} reses
            </p>
            <div className={cn('mt-3 rounded-xl border px-3 py-2', dif == null ? 'border-border' : Math.abs(dif) <= 1.5 ? 'border-emerald-200 bg-emerald-50' : dif > 0 ? 'border-emerald-300 bg-emerald-50' : 'border-amber-300 bg-amber-50')}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Rendimiento</span>
                <Comparado actual={t.rendimiento} previo={h.rendimiento} puntos />
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 text-lg font-bold tabular-nums">
                {fmtPct(t.rendimiento)} <span className="text-sm font-normal text-muted-foreground">esta remesa</span>
                <span className="text-sm font-normal text-muted-foreground">· {fmtPct(h.rendimiento)} anteriores</span>
              </div>
            </div>
            <table className="mt-3 w-full text-sm tabular-nums">
              <tbody className="divide-y divide-border">
                <tr className="[&>td]:py-1.5">
                  <td className="text-muted-foreground">Peso en pie promedio</td>
                  <td className="text-right">{e.prom == null ? '—' : `${fmtKg1(e.prom)} kg`}</td>
                  <td className="text-right text-muted-foreground">{h.pepProm == null ? '—' : `${fmtKg1(h.pepProm)} kg`}</td>
                  <td className="text-right">
                    <Comparado actual={e.prom} previo={h.pepProm} dec={1} />
                  </td>
                </tr>
                <tr className="[&>td]:py-1.5">
                  <td className="text-muted-foreground">Canal promedio</td>
                  <td className="text-right">{t.promedioKg == null ? '—' : `${fmtKg1(t.promedioKg)} kg`}</td>
                  <td className="text-right text-muted-foreground">{h.pecProm == null ? '—' : `${fmtKg1(h.pecProm)} kg`}</td>
                  <td className="text-right">
                    <Comparado actual={t.promedioKg} previo={h.pecProm} dec={1} />
                  </td>
                </tr>
                <tr className="[&>td]:py-1.5">
                  <td className="text-muted-foreground">Piel (% del pie)</td>
                  <td className="text-right">{pielPct == null ? '—' : `${pielPct.toFixed(1)} %`}</td>
                  <td className="text-right text-muted-foreground">{h.pielPct == null ? '—' : `${h.pielPct.toFixed(1)} %`}</td>
                  <td className="text-right">
                    <Comparado actual={pielPct} previo={h.pielPct} puntos />
                  </td>
                </tr>
              </tbody>
            </table>
            <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
              {h.ordenes.map((o) => (
                <li key={o.ob} className="flex items-center justify-between gap-2">
                  <Link to={`/recibo-materia-prima/informe-sacrificio/${o.ob}`} className="text-primary hover:underline">
                    OB{o.ob}
                  </Link>
                  <span className="truncate">
                    {fmtFecha(o.fecha)} · {o.finca ?? '—'} · {o.reses} reses
                  </span>
                  <span className="font-semibold tabular-nums text-foreground">{o.rendimiento.toFixed(1)} %</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}

function Indicador({ etiqueta, valor, sub, destacado }: { etiqueta: string; valor: string; sub?: string; destacado?: boolean }) {
  return (
    <div className={cn('rounded-xl border border-border px-3 py-2', destacado && 'border-primary/30 bg-primary/5')}>
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{etiqueta}</p>
      <p className={cn('text-xl font-bold tabular-nums', destacado && 'text-primary')}>{valor}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Dato({ etiqueta, valor, className }: { etiqueta: string; valor: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="text-xs text-muted-foreground">{etiqueta}</p>
      <p className="font-medium">{valor}</p>
    </div>
  );
}

function Total({ etiqueta, valor, sub }: { etiqueta: string; valor: string; sub?: string }) {
  return (
    <div className="px-3 py-3">
      <p className="text-xs font-semibold text-muted-foreground">{etiqueta}</p>
      <p className="text-lg font-semibold tabular-nums">{valor}</p>
      {sub && <p className="text-xs text-[oklch(0.45_0.12_70)]">{sub}</p>}
    </div>
  );
}
