import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Barcode, CalendarDays, FileText, Filter, ListOrdered, LoaderCircle, Lock, LockOpen, ShoppingBasket, Tag, Users, type LucideIcon } from 'lucide-react';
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
import { obtenerMermaFrioDesposte, useInformeDesposte, type FilaDesposte, type FiltroSacrificio } from './api';
import { generarMermaFrioPorRemisionExcel, generarMermaFrioTotalExcel } from './mermas-frio-export';
import type { HojaSacrificio } from './sacrificio-excel';
import { TIPOS, consecutivo, lote, trasladoNo, type ConfigTipo, type TipoInforme } from './tipo-informe';
import { VistaHoja } from './VistaHoja';

/* 01.6 Informe desposte: lista de órdenes de producción (OP) con su orden de traslado de M.P. a
 * sala (la OD que se pistolea en Canal Fría), como en FrigoAPP: rango de fechas + cliente → tabla.
 * La fecha es la de proceso de la OP y el estado se muestra con candado (cerrada / activa). */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const inicioMesLocal = () => `${hoyLocal().slice(0, 7)}-01`;
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const kg = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const fmtKgs = (n: number) => (n ? `${kg.format(n)} kg` : '—');
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');

// Archivos por orden, con los iconos de FrigoAPP: en el encabezado documento, código de barras y
// canastilla; en cada fila el documento (informe de producción) y dos etiquetas (detalle de
// embalaje por etiqueta y el mismo detalle seccionado por tiendas).
const ARCHIVOS: { id: string; icono: LucideIcon; iconoFila: LucideIcon; titulo: string; ruta: (base: string, id: string) => string }[] = [
  { id: 'informe', icono: FileText, iconoFila: FileText, titulo: 'Informe de producción', ruta: (base, id) => `${base}/${id}` },
  { id: 'etiquetas', icono: Barcode, iconoFila: Tag, titulo: 'Detalle de embalaje', ruta: (base, id) => `${base}/${id}/embalaje` },
  { id: 'tiendas', icono: ShoppingBasket, iconoFila: Tag, titulo: 'Detalle de embalaje x tiendas', ruta: (base, id) => `${base}/${id}/embalaje-tiendas` },
];

export const InformeDespostePage = () => <ListaInforme tipo="desposte" />;
export const InformeAcondicionamientoPage = () => <ListaInforme tipo="acondicionamiento" />;

function ListaInforme({ tipo }: { tipo: TipoInforme }) {
  const c = TIPOS[tipo];
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState<FiltroSacrificio>({ desde: inicioMesLocal(), hasta: hoy, cliente: '' });
  const [filtro, setFiltro] = useState<FiltroSacrificio>(borrador);
  const { data, isLoading, isFetching, isError } = useInformeDesposte(tipo, filtro);
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;
  const filas = data?.filas ?? [];
  const total = filas.reduce((a, f) => ({ canales: a.canales + f.canales, kgEntrada: a.kgEntrada + f.kgEntrada, etiquetas: a.etiquetas + f.etiquetas }), { canales: 0, kgEntrada: 0, etiquetas: 0 });

  // Reporte control mermas y frío (solo desposte): todas las OD del filtro aplicado en un Excel,
  // por remisión o total, con vista previa antes de descargar.
  const { user } = useAuth();
  const [archivo, setArchivo] = useState<(DocumentoPdf & { titulo: string; hoja: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const cerrarArchivo = useCallback(() => {
    setArchivo((a) => {
      if (a) URL.revokeObjectURL(a.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarArchivo(), [cerrarArchivo]);
  const hayCanales = c.tipo === 'desposte' && total.canales > 0;
  const generarMermaFrio = async (porRemision: boolean) => {
    setGenerando(true);
    setErrorArchivo(null);
    try {
      const informe = await obtenerMermaFrioDesposte(filtro);
      const r = await (porRemision ? generarMermaFrioPorRemisionExcel : generarMermaFrioTotalExcel)(informe, user?.fullName ?? '');
      const rango = filtro.desde === filtro.hasta ? fmtFecha(filtro.desde) : `${fmtFecha(filtro.desde)} al ${fmtFecha(filtro.hasta)}`;
      setArchivo({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `Control mermas y frío · ${porRemision ? 'Por remisión' : 'Informe total'} · ${rango}${filtro.cliente ? ` · ${filtro.cliente}` : ''}` });
    } catch {
      setErrorArchivo('No se pudo generar el informe. Revisa la conexión con el servidor y vuelve a intentar.');
    } finally {
      setGenerando(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={archivo} cargando={generando} titulo={archivo?.titulo ?? 'Generando informe…'} contenido={archivo ? <VistaHoja hoja={archivo.hoja} /> : undefined} onCerrar={cerrarArchivo} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <ListOrdered className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">{c.titulo}</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{c.tituloLista.replace(/^Lista de ó/, 'Ó')}</h1>
          </div>
        </div>
        {c.tipo === 'desposte' && (
          <div role="toolbar" aria-label="Reporte control mermas y frío" className="-mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:-mb-1 sm:flex-1 sm:basis-auto">
            <button type="button" title="Control mermas y frío por remisión (Excel): cada OP-OD por separado con su total" aria-label="Reporte control mermas y frío por remisión en Excel" onClick={() => void generarMermaFrio(true)} disabled={!hayCanales || generando} className={botonBarra(hayCanales)}>
              <IconoArchivo letra="X" />
            </button>
            <button type="button" title="Control mermas y frío, informe total (Excel): todas las canales en una sola tabla" aria-label="Reporte control mermas y frío total en Excel" onClick={() => void generarMermaFrio(false)} disabled={!hayCanales || generando} className={botonBarra(hayCanales)}>
              <IconoArchivo letra="XT" />
            </button>
            {errorArchivo && <p className="basis-full text-xs text-destructive">{errorArchivo}</p>}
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
            <Combobox id="filtro-cliente-op" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((c) => ({ value: c, label: c }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80 lg:w-96" />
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
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Sin órdenes de producción entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
            {filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                  {ARCHIVOS.map((a) => (
                    <th key={a.id} className="w-10" title={a.titulo}>
                      <a.icono className="mx-auto size-4" aria-label={a.titulo} />
                    </th>
                  ))}
                  <th>Consecutivo</th>
                  <th className="text-left">Cliente</th>
                  <th className="text-left">Producto</th>
                  <th>Orden de producción</th>
                  <th>Traslado de M.P. a sala</th>
                  <th>Fecha</th>
                  <th>{c.entradaCorta}</th>
                  <th>Kg entrada</th>
                  <th>Etiquetas</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => (
                  <FilaOP key={f.id} f={f} c={c} />
                ))}
              </tbody>
              <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                <tr className="text-center tabular-nums [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2.5">
                  <td colSpan={9} className="text-left">
                    {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                  </td>
                  <td>{fmtEntero(total.canales)}</td>
                  <td>{fmtKgs(total.kgEntrada)}</td>
                  <td>{fmtEntero(total.etiquetas)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function FilaOP({ f, c }: { f: FilaDesposte; c: ConfigTipo }) {
  const r = { tipo: c.tipo, op: f.op, od: f.od };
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
      <td className="max-w-64 truncate text-left" title={f.cliente}>
        {f.cliente}
      </td>
      <td className="text-left">
        Postas de res
        {f.productos > 0 && <span className="text-xs text-muted-foreground"> · {f.productos} {f.productos === 1 ? 'producto' : 'productos'}</span>}
      </td>
      <td>{lote(r)}</td>
      <td>{trasladoNo(r)}</td>
      <td>{fmtFecha(f.fecha)}</td>
      <td>{fmtEntero(f.canales)}</td>
      <td>{fmtKgs(f.kgEntrada)}</td>
      <td>{fmtEntero(f.etiquetas)}</td>
      <td>
        <span title={f.cerrada ? 'Cerrada' : 'Activa'} className={cn('inline-flex size-7 items-center justify-center rounded-full', f.cerrada ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
          {f.cerrada ? <Lock className="size-4" aria-label="Cerrada" /> : <LockOpen className="size-4" aria-label="Activa" />}
        </span>
      </td>
    </tr>
  );
}
