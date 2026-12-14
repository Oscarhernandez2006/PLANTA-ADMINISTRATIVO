import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, Filter, LoaderCircle, Plus, Printer, Search, Trash2, Truck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarPinDialog } from '@/components/ui/confirmar-pin-dialog';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn, plantToday } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { generarGuiaTransportePdf } from './guia-transporte-pdf';
import { cargarDocumentoGuia, filtroValido, TIPO_DESPACHO, useCandidatosGuia, useCrearGuia, useEliminarGuia, useGuiasTransporte, type FiltroGuias, type GuiaTransporte, type OrdenSinGuia } from './ordenes-api';

/* 08A Despacho → Guías de transporte: la "Lista de guías de transporte" de FrigoAPP (imprimir,
 * guía, fecha, destino, despacho) con el vehículo y el conductor. Agregar guía pide el vehículo y
 * la orden de despacho alistada que lleva (ahí se relaciona la guía con la remisión); en un
 * despacho posta por tiendas se marcan las tiendas que van en ese camión. Eliminar pide el PIN
 * del supervisor y suelta la remisión para asociarle otra guía. Imprimir abre la guía de
 * movilización (una hoja por remisión). */

export const MODULO_GUIAS = '/despacho/guias-transporte';
const inicioMes = () => `${plantToday().slice(0, 7)}-01`;
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));

export function GuiasTransportePage() {
  const [params, setParams] = useSearchParams();
  const buscarInicial = params.get('buscar') ?? '';
  // ?dc=<id>: llega desde Listar / la ficha de una DC alistada sin guía con la orden ya elegida.
  const dcInicial = params.get('dc');
  const [borrador, setBorrador] = useState<FiltroGuias>({ desde: buscarInicial ? '2000-01-01' : inicioMes(), hasta: plantToday(), buscar: buscarInicial });
  const [filtro, setFiltro] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useGuiasTransporte(filtro);
  const filas = data?.filas ?? [];
  const puedeFiltrar = filtroValido(borrador);
  const puede = usePuede(MODULO_GUIAS);
  const { user } = useAuth();
  const eliminar = useEliminarGuia();

  const [agregando, setAgregando] = useState(!!dcInicial);
  const [aEliminar, setAEliminar] = useState<GuiaTransporte | null>(null);
  const cerrarAgregar = useCallback(() => {
    setAgregando(false);
    if (params.get('dc') !== null) setParams({}, { replace: true });
  }, [params, setParams]);
  const cerrarEliminar = useCallback(() => setAEliminar(null), []);
  const [aviso, setAviso] = useState<string | null>(null);
  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string }) | null>(null);
  const [generando, setGenerando] = useState<string | null>(null);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);

  const imprimir = async (g: GuiaTransporte) => {
    setGenerando(g.id);
    setAviso(null);
    try {
      const d = await cargarDocumentoGuia(g.id);
      const r = await generarGuiaTransportePdf(d, user?.fullName ?? '');
      setPdf({ url: URL.createObjectURL(r.doc.output('blob')), nombre: r.nombre, titulo: `Guía de transporte ${g.codigo}` });
    } catch (err) {
      setAviso(mensajeError(err, 'No se pudo generar la guía.'));
    } finally {
      setGenerando(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={!!generando} titulo={pdf?.titulo ?? 'Generando guía…'} onCerrar={cerrarPdf} />
      <AgregarGuiaDialog abierto={agregando} ordenInicial={dcInicial} onCerrar={cerrarAgregar} onCreada={(g) => setAviso(`Guía ${g.codigo} agregada${g.ordenes[0] ? ` a la DC${g.ordenes[0].dc}` : ''}.`)} />
      <ConfirmarPinDialog
        abierto={!!aEliminar}
        titulo={`Eliminar la guía ${aEliminar?.codigo ?? ''}`}
        descripcion={
          <>
            La guía deja de aparecer en la lista y {aEliminar?.ordenes.length ? `la remisión de la DC${aEliminar.ordenes.map((o) => o.dc).join(', DC')} queda sin guía para asociarle otra` : 'no lleva ninguna orden'}. El consecutivo {aEliminar?.codigo} no se vuelve a usar.
          </>
        }
        accion="Eliminar"
        destructiva
        onCerrar={cerrarEliminar}
        onConfirmar={async (pin) => {
          if (!aEliminar) return null;
          try {
            const r = await eliminar.mutateAsync({ id: aEliminar.id, pin });
            setAviso(`Guía ${r.codigo} eliminada${r.ordenes.length ? ` · ${r.ordenes.join(', ')} sin guía` : ''}.`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar la guía.');
          }
        }}
      />

      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Truck className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Despacho</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Guías de transporte</h1>
        </div>
        <Button type="button" onClick={() => setAgregando(true)} className="h-9 w-full sm:w-auto">
          <Plus /> Agregar guía
        </Button>
      </header>

      <Card className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!puedeFiltrar) return;
            setFiltro({ ...borrador });
            if (params.get('buscar') !== null) setParams({}, { replace: true });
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
          <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Search className="size-3.5" /> Buscar
            </span>
            <Input value={borrador.buscar} onChange={(e) => setBorrador({ ...borrador, buscar: e.target.value })} placeholder="Guía, DC, placa, conductor o cliente" className="w-full sm:w-72" />
          </label>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          {borrador.desde > borrador.hasta && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
        </form>
      </Card>

      {aviso && (
        <Card className="flex items-center gap-3 border-primary/30 bg-primary/5 px-4 py-2 text-sm">
          <p className="flex-1">{aviso}</p>
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar aviso" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </Card>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las guías. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Sin guías de transporte entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
            {filtro.buscar ? ` que coincidan con "${filtro.buscar}"` : ''}. Amplía el rango de fechas o agrega una guía.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th className="w-12">Imprimir</th>
                  <th>Guía</th>
                  <th>Fecha</th>
                  <th>Destino</th>
                  <th>Despacho</th>
                  <th>Vehículo</th>
                  <th>Conductor</th>
                  <th>Registró</th>
                  {puede('eliminar') && <th className="w-12" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((g) => (
                  <tr key={g.id} className={cn('hover:bg-accent/60 [&>td]:px-3 [&>td]:py-1.5', !g.ordenes.length && 'text-muted-foreground')}>
                    <td>
                      <button type="button" title="Imprimir guía de movilización" aria-label={`Imprimir guía ${g.codigo}`} onClick={() => void imprimir(g)} disabled={!!generando} className={cn(botonIcono, 'size-9')}>
                        {generando === g.id ? <LoaderCircle className="size-5 animate-spin" /> : <Printer className="size-5" />}
                      </button>
                    </td>
                    <td className="whitespace-nowrap font-mono font-semibold">{g.codigo}</td>
                    <td className="whitespace-nowrap tabular-nums">{fmtFecha(g.fecha)}</td>
                    <td className="max-w-80 truncate" title={g.destino ?? undefined}>
                      {g.destino ?? <span className="text-amber-800">Sin orden de despacho</span>}
                    </td>
                    <td className="whitespace-nowrap">
                      {g.ordenes.map((o) => (
                        <span key={o.id} className="mr-2 inline-flex items-center gap-1">
                          <Link to={`/despacho/listar/${o.id}`} className="font-semibold text-primary underline-offset-2 hover:underline" title={`${TIPO_DESPACHO[o.tipo].label} · ${o.remisiones.map((r) => r.codigo).join(', ')}`}>
                            DC{o.dc}
                          </Link>
                          <span className="text-xs text-muted-foreground">
                            {TIPO_DESPACHO[o.tipo].corto}
                            {o.remisiones.length > 1 ? ` · ${o.remisiones.length} remisiones` : ''}
                          </span>
                        </span>
                      ))}
                      {!g.ordenes.length && '—'}
                    </td>
                    <td className="whitespace-nowrap">
                      {g.tipoVehiculo} <span className="font-mono">{g.placa}</span>
                    </td>
                    <td className="max-w-56 truncate" title={g.conductor}>
                      {g.conductor}
                      {g.cedula ? <span className="text-xs text-muted-foreground"> · C.C. {g.cedula}</span> : ''}
                    </td>
                    <td className="max-w-48 truncate text-xs text-muted-foreground" title={g.creadaPor}>
                      {g.creadaPor} · {fmtHora(g.creadaAt)}
                    </td>
                    {puede('eliminar') && (
                      <td>
                        <button type="button" title="Eliminar guía" aria-label={`Eliminar guía ${g.codigo}`} onClick={() => setAEliminar(g)} className={cn(botonIcono, 'size-9 hover:text-destructive')}>
                          <Trash2 className="size-5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={puede('eliminar') ? 9 : 8}>
                    {fmtEntero(filas.length)} {filas.length === 1 ? 'guía' : 'guías'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

const opcionOrden = (o: OrdenSinGuia) => `DC${o.dc} · ${TIPO_DESPACHO[o.tipo].corto} · ${o.cliente}${o.destino ? ` · ${o.destino}` : ''} · ${fmtEntero(o.empaques)} ${o.tipo === 'posta' ? 'empaques' : 'canales'} · alistada ${fmtHora(o.cerradaAt)}`;

/** Agregar guía: vehículo + orden de despacho alistada (y sus tiendas si va por remisiones). */
export function AgregarGuiaDialog({ abierto, ordenInicial, onCerrar, onCreada }: { abierto: boolean; ordenInicial?: string | null; onCerrar: () => void; onCreada: (g: GuiaTransporte) => void }) {
  const candidatos = useCandidatosGuia(abierto);
  const crear = useCrearGuia();
  const [ordenId, setOrdenId] = useState('');
  const [tiendas, setTiendas] = useState<string[]>([]);
  const [tipoVehiculo, setTipoVehiculo] = useState('');
  const [placa, setPlaca] = useState('');
  const [conductor, setConductor] = useState('');
  const [cedula, setCedula] = useState('');
  const [observacion, setObservacion] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setOrdenId(ordenInicial ?? '');
    setTiendas([]);
    setTipoVehiculo('');
    setPlaca('');
    setConductor('');
    setCedula('');
    setObservacion('');
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !crear.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  const ordenes = candidatos.data?.ordenes ?? [];
  const orden = ordenes.find((o) => o.id === ordenId) ?? null;
  // Al elegir la orden se marcan todas sus tiendas sin guía (solo al cambiar de orden, no en cada refresco).
  useEffect(() => {
    setTiendas(orden?.remisiones.filter((r) => !r.conGuia).map((r) => r.pickingId) ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordenId, orden?.remisiones.length]);

  if (!abierto) return null;
  const porTienda = !!orden && orden.remisiones.length > 0;
  const puedeGuardar = !!orden && (!porTienda || tiendas.length > 0) && tipoVehiculo.trim().length >= 2 && placa.trim().length >= 3 && conductor.trim().length >= 3 && !crear.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar || !orden) return;
    setError(null);
    try {
      const g = await crear.mutateAsync({ canalDispatchOrderId: orden.id, pickingIds: porTienda ? tiendas : undefined, tipoVehiculo: tipoVehiculo.trim(), placa: placa.trim(), conductor: conductor.trim(), cedula: cedula.trim() || undefined, observacion: observacion.trim() || undefined });
      onCreada(g);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo agregar la guía.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !crear.isPending && onCerrar()}>
      <form onSubmit={guardar} role="dialog" aria-modal aria-labelledby="guia-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <Truck className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="guia-dialog-titulo" className="text-base font-semibold">
              Agregar guía de transporte
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">El camión y la orden de despacho alistada que lleva. La guía queda relacionada con la remisión de esa orden.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={crear.isPending}>
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Guía" htmlFor="g-codigo">
            <Input id="g-codigo" readOnly tabIndex={-1} value={candidatos.data?.siguiente.codigo ?? ''} className={cn(bloqueado, 'font-mono font-semibold text-primary')} title="Consecutivo del año; se asigna al guardar" />
          </Campo>
          <Campo etiqueta="Fecha" htmlFor="g-fecha">
            <Input id="g-fecha" readOnly tabIndex={-1} value={candidatos.data ? fmtFecha(candidatos.data.fecha) : ''} className={bloqueado} title="Siempre es el día de hoy" />
          </Campo>
          <Campo etiqueta="Orden de despacho (remisión)" htmlFor="g-orden" className="sm:col-span-2">
            <Combobox
              id="g-orden"
              value={ordenId}
              onChange={setOrdenId}
              options={ordenes.map((o) => ({ value: o.id, label: opcionOrden(o) }))}
              placeholder={candidatos.isLoading ? 'Cargando órdenes…' : ordenes.length ? 'Escribe el DC o el cliente' : 'No hay órdenes alistadas sin guía'}
              emptyText="Ninguna orden alistada sin guía coincide"
            />
          </Campo>
          {porTienda && orden && (
            <fieldset className="rounded-lg border border-border p-3 sm:col-span-2">
              <legend className="px-1 text-xs font-medium text-muted-foreground">Tiendas que van en este camión</legend>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {orden.remisiones.map((r) => (
                  <label key={r.pickingId} className={cn('flex items-center gap-2 rounded px-1 py-0.5 text-sm', r.conGuia && 'text-muted-foreground')}>
                    <input type="checkbox" className="size-4 accent-primary" disabled={r.conGuia} checked={tiendas.includes(r.pickingId)} onChange={(e) => setTiendas((t) => (e.target.checked ? [...t, r.pickingId] : t.filter((x) => x !== r.pickingId)))} />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-mono text-xs">{r.codigo}</span> · {r.tienda ?? 'Pre-orden'}
                      {r.ocNumero ? ` · OC ${r.ocNumero}` : ''} · {fmtEntero(r.empaques)} emp.
                    </span>
                    {r.conGuia && <span className="text-xs">ya tiene guía</span>}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Campo etiqueta="Tipo de vehículo" htmlFor="g-tipo">
            <Input id="g-tipo" list="g-tipos" value={tipoVehiculo} onChange={(e) => setTipoVehiculo(e.target.value.toUpperCase())} placeholder="FURGÓN, TURBO, CAMIÓN…" autoComplete="off" />
            <datalist id="g-tipos">
              {(candidatos.data?.tiposVehiculo ?? []).map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Campo>
          <Campo etiqueta="Placa" htmlFor="g-placa">
            <Input id="g-placa" value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} placeholder="ABC123" className="font-mono" autoComplete="off" />
          </Campo>
          <Campo etiqueta="Conductor" htmlFor="g-conductor">
            <Input id="g-conductor" value={conductor} onChange={(e) => setConductor(e.target.value.toUpperCase())} placeholder="Nombre y apellido" autoComplete="off" />
          </Campo>
          <Campo etiqueta="Cédula (opcional)" htmlFor="g-cedula">
            <Input id="g-cedula" inputMode="numeric" value={cedula} onChange={(e) => setCedula(e.target.value.replace(/[^\d.]/g, ''))} autoComplete="off" />
          </Campo>
          <Campo etiqueta="Observación (opcional)" htmlFor="g-obs" className="sm:col-span-2">
            <Input id="g-obs" value={observacion} onChange={(e) => setObservacion(e.target.value)} placeholder="Sale en la guía impresa" autoComplete="off" />
          </Campo>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={crear.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {crear.isPending && <LoaderCircle className="animate-spin" />}
            Guardar guía
          </Button>
        </div>
      </form>
    </div>
  );
}
