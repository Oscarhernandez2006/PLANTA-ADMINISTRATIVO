import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Filter, History, LoaderCircle, Users } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { useInformeConsolidado, type FilaConsolidado, type FiltroConsolidado } from './api';
import { generarConsolidadoHistoricoExcel, generarConsolidadoHistoricoPdf, totalesConsolidado } from './consolidado-historico-export';
import type { HojaSacrificio } from './sacrificio-excel';
import { VistaHoja } from './VistaHoja';

/* 02.0 Informe consolidado histórico: una fila por lote de sacrificio (histórico de beneficio) en
 * un rango de fechas y, opcionalmente, de un firmador: reses por tipo, piel, PEP, PEC y promedio.
 * Se descarga en PDF y Excel con vista previa, como los demás informes. */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const inicioMesLocal = () => `${hoyLocal().slice(0, 7)}-01`;
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

const n0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f0 = (v: number | null) => (v == null ? '—' : n0.format(v));
const f1 = (v: number | null) => (v == null ? '—' : n1.format(v));
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');

export function InformeConsolidadoHistoricoPage() {
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState<FiltroConsolidado>({ desde: inicioMesLocal(), hasta: hoy, firmador: '' });
  const [filtro, setFiltro] = useState<FiltroConsolidado>(borrador);
  const { data, isLoading, isFetching, isError } = useInformeConsolidado(filtro);
  const { user } = useAuth();
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;

  const aplicar = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (puedeFiltrar) setFiltro({ ...borrador });
  };

  // Informes (PDF / Excel) con vista previa, igual que en los demás módulos.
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
  const generar = async (fn: () => Promise<{ doc?: { output: (t: 'blob') => Blob }; url?: string; nombre: string; hoja?: HojaSacrificio }>, titulo: string) => {
    if (!data) return;
    setGenerando(true);
    try {
      const r = await fn();
      setPdf({ url: r.url ?? URL.createObjectURL(r.doc!.output('blob')), nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${fmtFecha(data.desde)} al ${fmtFecha(data.hasta)}` });
    } finally {
      setGenerando(false);
    }
  };
  const operario = user?.fullName ?? '';

  const filas = data?.filas ?? [];
  const hayFilas = filas.length > 0;
  const t = totalesConsolidado(filas);

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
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
          <button type="button" title="Informe consolidado histórico (PDF)" aria-label="Informe consolidado histórico en PDF" onClick={() => void generar(() => generarConsolidadoHistoricoPdf(data!, operario), 'Informe consolidado histórico')} disabled={!hayFilas || generando} className={botonBarra(hayFilas)}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title="Informe consolidado histórico (Excel)" aria-label="Informe consolidado histórico en Excel" onClick={() => void generar(() => generarConsolidadoHistoricoExcel(data!, operario), 'Informe consolidado histórico · Excel')} disabled={!hayFilas || generando} className={botonBarra(hayFilas)}>
            <IconoArchivo letra="X" />
          </button>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form onSubmit={aplicar} className="flex flex-wrap items-end gap-3">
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
            <label htmlFor="filtro-firmador" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Firmador
            </label>
            <Combobox
              id="filtro-firmador"
              value={borrador.firmador}
              onChange={(v) => setBorrador({ ...borrador, firmador: v })}
              options={(data?.firmadores ?? []).map((c) => ({ value: c, label: c }))}
              placeholder="Todos los firmadores · escribe para buscar"
              emptyText="Ningún firmador coincide"
              className="w-full sm:w-80 lg:w-96"
            />
          </div>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
          {!fechasCompletas && <p className="basis-full text-xs text-muted-foreground">Completa las dos fechas para filtrar.</p>}
        </form>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar el informe. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : !hayFilas ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Sin lotes de sacrificio entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
            {filtro.firmador ? ` para ${filtro.firmador}` : ''}. Amplía el rango de fechas.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>Fecha</th>
                  <th>Proveedor</th>
                  <th>Firmador</th>
                  <th>Cliente</th>
                  <th>Procedencia</th>
                  <th>Municipio</th>
                  <th>Guía</th>
                  <th className="text-right">Lote</th>
                  <th className="text-right">Novillo</th>
                  <th className="text-right">Novilla</th>
                  <th className="text-right">Vaca</th>
                  <th className="text-right">Toro</th>
                  <th className="text-right">Búfalo(a)</th>
                  <th className="text-right">Totales</th>
                  <th className="text-right">Piel (kg)</th>
                  <th className="text-right">PEP (kg)</th>
                  <th className="text-right">PEC (kg)</th>
                  <th className="text-right">Prom. (kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => (
                  <Fila key={f.id} f={f} />
                ))}
              </tbody>
              <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2.5 tabular-nums">
                  <td colSpan={8}>
                    {fmtEntero(t.lotes)} {t.lotes === 1 ? 'lote' : 'lotes'}
                  </td>
                  <td className="text-right">{fmtEntero(t.novillo)}</td>
                  <td className="text-right">{fmtEntero(t.novilla)}</td>
                  <td className="text-right">{fmtEntero(t.vaca)}</td>
                  <td className="text-right">{fmtEntero(t.toro)}</td>
                  <td className="text-right">{fmtEntero(t.bufalo)}</td>
                  <td className="text-right">{fmtEntero(t.totales)}</td>
                  <td className="text-right">{f0(t.pielKg)}</td>
                  <td className="text-right">{f0(t.pepKg)}</td>
                  <td className="text-right">{f1(t.pecKg)}</td>
                  <td className="text-right">{f1(t.promKg)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Fila({ f }: { f: FilaConsolidado }) {
  return (
    <tr className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2">
      <td>{fmtFecha(f.fecha)}</td>
      <td className="max-w-48 truncate" title={f.proveedor ?? undefined}>
        {f.proveedor ?? '—'}
      </td>
      <td className="max-w-48 truncate" title={f.firmador ?? undefined}>
        {f.firmador ?? '—'}
      </td>
      <td className="max-w-48 truncate" title={f.cliente ?? undefined}>
        {f.cliente ?? '—'}
      </td>
      <td className="max-w-36 truncate" title={f.procedencia ?? undefined}>
        {f.procedencia ?? '—'}
      </td>
      <td className="max-w-36 truncate" title={f.municipio ?? undefined}>
        {f.municipio ?? '—'}
      </td>
      <td className="text-xs">{f.guia ?? '—'}</td>
      <td className="text-right font-semibold" title={f.deOrden ? 'Orden de beneficio registrada en SIGPRO' : 'Lote del histórico'}>
        {f.lote ?? '—'}
      </td>
      <td className="text-right">{fmtEntero(f.novillo)}</td>
      <td className="text-right">{fmtEntero(f.novilla)}</td>
      <td className="text-right">{fmtEntero(f.vaca)}</td>
      <td className="text-right">{fmtEntero(f.toro)}</td>
      <td className="text-right">{fmtEntero(f.bufalo)}</td>
      <td className="text-right font-semibold">{fmtEntero(f.totales)}</td>
      <td className="text-right">{f0(f.pielKg)}</td>
      <td className="text-right">{f0(f.pepKg)}</td>
      <td className="text-right">{f1(f.pecKg)}</td>
      <td className="text-right">{f1(f.promKg)}</td>
    </tr>
  );
}
