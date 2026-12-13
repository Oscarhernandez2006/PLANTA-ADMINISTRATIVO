import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import autoTable from 'jspdf-autotable';
import { AlertTriangle, Eraser as Broom, ChevronDown, ChevronRight, FileSpreadsheet, FileText, History, LoaderCircle, Lock, MessageCircle, PackageOpen, RefreshCw, SquarePen, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmarPinDialog } from '@/components/ui/confirmar-pin-dialog';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { formatPieza } from '@/components/etiqueta-desposte-geometria';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { Aviso } from '@/features/clientes/comunes';
import { finalY, GRAY, iniciarPdf } from '@/features/informes/sacrificio-export';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { useCerrarCanastillaPendiente, useEliminarPendientes, useEtiquetasPendientes, useLimpiarCanastillasVacias, type EtiquetaPendiente, type EtiquetasPendientes, type OrdenPendiente } from './api';

/* 07 Embalaje → 07.5 Etiquetas pendientes · 2.0
 * Paquetes impresos que no quedaron en una canastilla cerrada (sueltos o en canastilla abierta): no
 * cuentan en inventario, no se despachan y no dejan cerrar la orden. Por orden, con diagnóstico (edad,
 * estación, operario, orden cerrada, canastilla con N/capacidad) y qué hacer: cerrar la canastilla
 * aquí, reabrir la orden (Editar) o eliminar con PIN + motivo (eliminación 2.0). Pestañas con las
 * canastillas abiertas vacías (limpieza) y el histórico de 30 días. Excel, PDF y WhatsApp. */

const kg = (n: number) => `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
const edad = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h)} h` : `${Math.floor(h / 24)} días`);
const rutaEditar = (o: { tipo: string; ordenId: string }) => `/orden-produccion/editar/${o.tipo}/${o.ordenId}`;
const enlaceEtiqueta = (e: { codigo: string | null; id: string }) => `/embalaje/consultar-etiqueta?${e.codigo ? `codigo=${encodeURIComponent(e.codigo)}&` : ''}id=${e.id}`;

type Objetivo = { titulo: string; descripcion: string; ids: string[] };
type Pestana = 'pendientes' | 'vacias' | 'historico';

export function EtiquetasPendientesPage() {
  const { data, isLoading, isFetching, isError, error, refetch } = useEtiquetasPendientes();
  const eliminar = useEliminarPendientes();
  const cerrarCanastilla = useCerrarCanastillaPendiente();
  const limpiar = useLimpiarCanastillasVacias();
  const puede = usePuede('/embalaje/etiquetas-pendientes');
  const { user } = useAuth();
  const [pestana, setPestana] = useState<Pestana>('pendientes');
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [objetivo, setObjetivo] = useState<Objetivo | null>(null);
  const [cerrando, setCerrando] = useState<{ id: string; numero: number; piezas: number; kg: number; orden: string } | null>(null);
  const [limpiando, setLimpiando] = useState<string[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const ordenes = useMemo(() => data?.ordenes ?? [], [data]);
  const t = data?.totales;
  const idsValidos = useMemo(() => new Set(ordenes.flatMap((o) => o.etiquetas.map((e) => e.id))), [ordenes]);
  const seleccion = [...marcadas].filter((id) => idsValidos.has(id));
  useEffect(() => {
    if (ordenes.length && !abiertas.size) setAbiertas(new Set(ordenes.filter((o) => o.grave).map((o) => o.orden)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordenes.length]);

  const alternarOrden = (orden: string) => setAbiertas((s) => { const n = new Set(s); if (n.has(orden)) n.delete(orden); else n.add(orden); return n; });
  const marcar = (ids: string[], valor: boolean) => setMarcadas((s) => { const n = new Set(s); for (const id of ids) if (valor) n.add(id); else n.delete(id); return n; });

  const confirmarEliminar = async (pin: string, motivo: string) => {
    if (!objetivo) return null;
    try {
      const r = await eliminar.mutateAsync({ ids: objetivo.ids, pin, motivo });
      setMarcadas(new Set());
      setAviso(`${fmtEntero(r.eliminadas)} ${r.eliminadas === 1 ? 'etiqueta eliminada' : 'etiquetas eliminadas'}${r.errores.length ? ` · ${fmtEntero(r.errores.length)} no se pudieron eliminar: ${r.errores[0].error}` : '.'}`);
      return null;
    } catch (err) {
      return mensajeError(err, 'No se pudieron eliminar las etiquetas.');
    }
  };

  // Exportes.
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
  useEffect(() => () => cerrarDocumento(), [cerrarDocumento]);
  const verPdf = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await generarPendientesPdf(data, user?.fullName ?? '');
      setDocumento({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: 'Etiquetas pendientes · PDF' });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await escribirXlsx(hojaPendientes(data, user?.fullName ?? ''));
      setDocumento({ url, nombre, hoja, titulo: 'Etiquetas pendientes · Excel' });
    } finally {
      setGenerando(false);
    }
  };
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoWhatsAppPendientes(data);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando…'} contenido={documento?.hoja ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <ConfirmarPinDialog abierto={!!objetivo} titulo={objetivo?.titulo ?? ''} descripcion={objetivo?.descripcion ?? ''} accion="Eliminar" destructiva motivo={{ placeholder: 'Ej.: piezas que no existen físicamente / se volvieron a etiquetar' }} onCerrar={() => setObjetivo(null)} onConfirmar={confirmarEliminar} />
      <ConfirmarPinDialog
        abierto={!!cerrando}
        titulo={cerrando ? `Cerrar la canastilla ${cerrando.numero} de la ${cerrando.orden}` : ''}
        descripcion={cerrando ? `${cerrando.piezas} piezas · ${kg(cerrando.kg)}. Se cierra como lo haría la estación (unds = piezas, neto = suma, tara = la de sus piezas) y sus piezas pasan a contar en inventario. La etiqueta de la canastilla se reimprime desde la estación si hace falta.` : ''}
        accion="Cerrar canastilla"
        onCerrar={() => setCerrando(null)}
        onConfirmar={async (pin) => {
          if (!cerrando) return null;
          try {
            const r = await cerrarCanastilla.mutateAsync({ canastillaId: cerrando.id, pin });
            setAviso(`Canastilla ${r.numero} cerrada: ${r.unds} piezas · ${kg(r.netoKg)} neto · ${kg(r.brutoKg)} bruto.`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo cerrar la canastilla.');
          }
        }}
      />
      <ConfirmarPinDialog
        abierto={!!limpiando}
        destructiva
        titulo={`Borrar ${limpiando?.length ?? 0} ${limpiando?.length === 1 ? 'canastilla abierta vacía' : 'canastillas abiertas vacías'}`}
        descripcion="No tienen piezas ni historia (inventario, OT, despacho): solo quedaron creadas en la estación. Se borran del todo para que no estorben al elegir canastilla."
        accion="Borrar"
        onCerrar={() => setLimpiando(null)}
        onConfirmar={async (pin) => {
          if (!limpiando) return null;
          try {
            const r = await limpiar.mutateAsync({ ids: limpiando, pin });
            setAviso(`${r.borradas} ${r.borradas === 1 ? 'canastilla borrada' : 'canastillas borradas'}${r.errores.length ? ` · ${r.errores.length} no: ${r.errores[0].error}` : '.'}`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudieron borrar las canastillas.');
          }
        }}
      />

      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <PackageOpen className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Embalaje</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Etiquetas pendientes</h1>
        </div>
        <button type="button" onClick={() => void verExcel()} disabled={!data || generando} title="Excel" className={botonIcono}>
          <FileSpreadsheet className="size-5 text-emerald-700" />
        </button>
        <button type="button" onClick={() => void verPdf()} disabled={!data || generando} title="PDF" className={botonIcono}>
          <FileText className="size-5 text-red-700" />
        </button>
        <button type="button" onClick={() => void copiarWhatsApp()} disabled={!data} title="Copiar resumen para WhatsApp" className={botonIcono}>
          <MessageCircle className={cn('size-5', copiado ? 'text-emerald-600' : 'text-emerald-700')} />
        </button>
        <button type="button" title="Actualizar (se refresca solo cada minuto)" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-5', isFetching && 'animate-spin')} />
        </button>
        {seleccion.length > 0 && puede('eliminar') && (
          <Button type="button" variant="outline" onClick={() => setObjetivo({ titulo: `Eliminar ${fmtEntero(seleccion.length)} etiquetas marcadas`, descripcion: 'Quedan marcadas como eliminadas con quién pidió, qué supervisor autorizó y el motivo (su hoja de vida se conserva) y dejan de estorbar para cerrar las órdenes.', ids: seleccion })} className="h-9 w-full border-red-200 text-red-700 hover:bg-red-50 sm:w-auto">
            <Trash2 /> Eliminar marcadas ({fmtEntero(seleccion.length)})
          </Button>
        )}
      </header>

      {aviso && <Aviso texto={aviso} onCerrar={() => setAviso(null)} />}

      {t && (
        <dl className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {[
            { label: 'Etiquetas pendientes', valor: fmtEntero(t.etiquetas), detalle: kg(t.kg), clase: t.etiquetas ? 'border-amber-200 bg-amber-50' : '' },
            { label: 'Sueltas', valor: fmtEntero(t.sueltas), detalle: 'sin canastilla', clase: t.sueltas ? 'border-amber-200 bg-amber-50' : '' },
            { label: 'Canastillas abiertas', valor: fmtEntero(t.canastillasAbiertas), detalle: 'con piezas' },
            { label: 'En órdenes cerradas', valor: fmtEntero(t.ordenesCerradas), detalle: t.ordenesCerradas ? 'órdenes: reabrir o eliminar' : 'ninguna', clase: t.ordenesCerradas ? 'border-red-200 bg-red-50' : '' },
            { label: 'La más vieja', valor: t.etiquetas ? edad(t.mayorHoras) : '—', detalle: t.mayorHoras > 24 ? 'más de un día' : 'reciente', clase: t.mayorHoras > 24 ? 'border-red-200 bg-red-50' : '' },
            { label: 'Canastillas vacías', valor: fmtEntero(t.vacias), detalle: 'abiertas sin piezas', clase: t.vacias ? 'border-border bg-muted/40' : '' },
          ].map((k) => (
            <Card key={k.label} className={cn('px-4 py-3', k.clase)}>
              <dt className="text-xs text-muted-foreground">{k.label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{k.valor}</dd>
              <dd className="text-xs text-muted-foreground">{k.detalle}</dd>
            </Card>
          ))}
        </dl>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-1 border-b px-3 py-2">
          {(
            [
              { clave: 'pendientes', titulo: 'Pendientes', n: t?.etiquetas, icono: PackageOpen },
              { clave: 'vacias', titulo: 'Canastillas vacías', n: t?.vacias, icono: Broom },
              { clave: 'historico', titulo: 'Histórico 30 días', n: data?.historico.totales.etiquetas, icono: History },
            ] as { clave: Pestana; titulo: string; n?: number; icono: typeof PackageOpen }[]
          ).map((p) => (
            <button key={p.clave} type="button" onClick={() => setPestana(p.clave)} className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold', pestana === p.clave ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/80 hover:bg-accent')}>
              <p.icono className="size-3.5" /> {p.titulo}
              {p.n != null && <span className="tabular-nums opacity-80">{p.n}</span>}
            </button>
          ))}
        </div>
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError || !data ? (
          <p className="px-5 py-6 text-sm text-destructive">{mensajeError(error, 'No se pudieron cargar las etiquetas pendientes.')}</p>
        ) : pestana === 'pendientes' ? (
          ordenes.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">No hay etiquetas pendientes: todo lo impreso está en canastillas cerradas.</p>
          ) : (
            <div className="divide-y divide-border">
              {ordenes.map((o) => (
                <Orden key={o.orden} o={o} abierta={abiertas.has(o.orden)} onAlternar={() => alternarOrden(o.orden)} marcadas={marcadas} onMarcar={marcar} puedeEliminar={puede('eliminar')} puedeCerrar={puede('cerrar')} onEliminar={(ids, titulo, descripcion) => setObjetivo({ titulo, descripcion, ids })} onCerrarCanastilla={(c) => setCerrando({ id: c.id, numero: c.numero, piezas: c.piezas, kg: c.kg, orden: o.orden })} />
              ))}
            </div>
          )
        ) : pestana === 'vacias' ? (
          <Vacias data={data} puedeEliminar={puede('eliminar')} onLimpiar={(ids) => setLimpiando(ids)} />
        ) : (
          <Historico data={data} />
        )}
      </Card>
    </div>
  );
}

function Orden({ o, abierta, onAlternar, marcadas, onMarcar, puedeEliminar, puedeCerrar, onEliminar, onCerrarCanastilla }: { o: OrdenPendiente; abierta: boolean; onAlternar: () => void; marcadas: Set<string>; onMarcar: (ids: string[], v: boolean) => void; puedeEliminar: boolean; puedeCerrar: boolean; onEliminar: (ids: string[], titulo: string, descripcion: string) => void; onCerrarCanastilla: (c: OrdenPendiente['canastillas'][number]) => void }) {
  const ids = o.etiquetas.map((e) => e.id);
  const todas = ids.every((id) => marcadas.has(id));
  const Chevron = abierta ? ChevronDown : ChevronRight;
  return (
    <div>
      <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3', o.grave && 'bg-red-50/60')}>
        <button type="button" onClick={onAlternar} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={abierta}>
          <Chevron className="size-4 shrink-0 text-muted-foreground" />
          <span className="font-semibold">{o.orden}</span>
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', o.activa ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800')}>{o.activa ? 'Abierta' : 'Cerrada con pendientes'}</span>
          <span className="truncate text-sm text-muted-foreground">
            {o.cliente} · {o.unds} {o.unds === 1 ? 'pieza' : 'piezas'} · {kg(o.kg)}
            {o.sinCanastilla ? ` · ${o.sinCanastilla} sueltas` : ''}
            {o.canastillasAbiertas ? ` · ${o.canastillasAbiertas} canast. abiertas` : ''} · la más vieja {edad(o.mayorHoras)}
          </span>
        </button>
        <span className="text-xs text-muted-foreground">
          {o.estaciones.map((e) => e.replace('BOV-', '')).join(', ')}
          {o.operarios.length ? ` · ${o.operarios.join(', ')}` : ''}
        </span>
        <Link to={rutaEditar(o)} title={o.activa ? 'Editar la orden' : 'Reabrir la orden en Editar para encajar las piezas'} className={cn(botonIcono, 'size-8')}>
          <SquarePen className="size-4" />
        </Link>
        {puedeEliminar && (
          <Button type="button" variant="outline" size="sm" onClick={() => onEliminar(ids, `Eliminar las ${fmtEntero(o.unds)} etiquetas pendientes de la ${o.orden}`, `${o.cliente} · ${kg(o.kg)}. Quedan marcadas como eliminadas con quién pidió, qué supervisor autorizó y el motivo.`)} className="h-8 border-red-200 text-red-700 hover:bg-red-50">
            <Trash2 className="size-4" /> Eliminar todas
          </Button>
        )}
      </div>
      <p className={cn('flex items-start gap-2 px-4 pb-3 text-xs', o.grave ? 'bg-red-50/60 text-red-900' : 'text-amber-900')}>
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        <span>
          {o.sugerencia}
          {!o.activa && (
            <>
              {' '}
              <Link to={rutaEditar(o)} className="font-semibold underline-offset-2 hover:underline">
                Reabrir en Editar
              </Link>
              .
            </>
          )}
        </span>
      </p>
      {abierta && (
        <>
          {o.canastillas.length > 0 && (
            <div className="border-t bg-muted/20 px-4 py-2">
              <p className="mb-1 text-xs font-medium text-muted-foreground">Canastillas abiertas con piezas</p>
              <ul className="flex flex-col gap-1">
                {o.canastillas.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="font-semibold">N.º {c.numero}</span>
                    <span className="text-muted-foreground">
                      {c.productoCodigo} - {c.productoNombre} · {c.piezas}
                      {c.capacidad ? ` / ${c.capacidad}` : ''} piezas · {kg(c.kg)} · última {fechaHora(c.ultima)} ({edad(c.horas)}){c.estacion ? ` · ${c.estacion.replace('BOV-', '')}` : ''}
                    </span>
                    <span className={cn('text-xs', c.capacidad && c.piezas >= c.capacidad ? 'font-semibold text-emerald-800' : 'text-amber-900')}>{c.sugerencia}</span>
                    {puedeCerrar && (
                      <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => onCerrarCanastilla(c)}>
                        <Lock className="size-3.5" /> Cerrar canastilla
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <table className="w-full border-t text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                {puedeEliminar && (
                  <th className="w-8">
                    <input type="checkbox" aria-label={`Marcar todas las de ${o.orden}`} checked={ids.length > 0 && todas} onChange={(e) => onMarcar(ids, e.target.checked)} />
                  </th>
                )}
                <th>Código</th>
                <th>Producto</th>
                <th>Tienda</th>
                <th>Pieza</th>
                <th className="text-right">Neto</th>
                <th>Empaque</th>
                <th>Dónde</th>
                <th>Impresa</th>
                <th>Estación · operario</th>
                <th>Hace</th>
                {puedeEliminar && <th />}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {o.etiquetas.map((e) => (
                <Fila key={e.id} e={e} marcada={marcadas.has(e.id)} onMarcar={(v) => onMarcar([e.id], v)} puedeEliminar={puedeEliminar} onEliminar={() => onEliminar([e.id], `Eliminar la etiqueta ${e.codigo ?? ''}`, `${e.productoCodigo} - ${e.productoNombre} · ${kg(e.netoKg)} · ${o.orden}.`)} />
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

function Fila({ e, marcada, onMarcar, puedeEliminar, onEliminar }: { e: EtiquetaPendiente; marcada: boolean; onMarcar: (v: boolean) => void; puedeEliminar: boolean; onEliminar: () => void }) {
  return (
    <tr className={cn('tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', marcada && 'bg-red-50/60')}>
      {puedeEliminar && (
        <td>
          <input type="checkbox" aria-label={`Marcar ${e.codigo ?? ''}`} checked={marcada} onChange={(ev) => onMarcar(ev.target.checked)} />
        </td>
      )}
      <td className="font-mono">
        <Link to={enlaceEtiqueta(e)} className="text-primary underline-offset-2 hover:underline">
          {e.codigo ?? '—'}
        </Link>
      </td>
      <td className="max-w-56 truncate" title={`${e.productoCodigo} - ${e.productoNombre}`}>
        {e.productoCodigo} - {e.productoNombre}
      </td>
      <td className="max-w-40 truncate" title={e.tienda}>
        {e.tienda}
      </td>
      <td>{formatPieza(e.pieza)}</td>
      <td className="text-right">{kg(e.netoKg)}</td>
      <td className="text-xs">{e.empaque}</td>
      <td>{e.canastilla != null ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Canastilla {e.canastilla} abierta</span> : <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-800">Suelta</span>}</td>
      <td>{e.impresa ? 'Sí' : <span className="font-semibold text-red-700">No</span>}</td>
      <td className="text-xs">
        {e.estacion?.replace('BOV-', '') ?? '—'} · {e.usuario}
      </td>
      <td className={cn('text-xs', e.horas > 24 && 'font-semibold text-red-700')} title={fechaHora(e.fecha)}>
        {edad(e.horas)}
      </td>
      {puedeEliminar && (
        <td>
          <button type="button" onClick={onEliminar} title="Eliminar esta etiqueta" className="flex size-7 items-center justify-center rounded-md text-red-700 hover:bg-red-50">
            <Trash2 className="size-4" />
          </button>
        </td>
      )}
    </tr>
  );
}

function Vacias({ data, puedeEliminar, onLimpiar }: { data: EtiquetasPendientes; puedeEliminar: boolean; onLimpiar: (ids: string[]) => void }) {
  const viejas = data.vacias.filter((v) => v.horas >= 24);
  return (
    <div>
      <div className="flex flex-wrap items-start gap-2 px-4 py-3 text-sm">
        <Broom className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Canastillas abiertas sin piezas · {data.vacias.length}</p>
          <p className="text-xs text-muted-foreground">Quedaron creadas en la estación (se eligió el producto y no se etiquetó nada). No son inventario ni etiquetas: solo estorban al elegir canastilla. Las que llevan más de un día se pueden borrar.</p>
        </div>
        {puedeEliminar && viejas.length > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => onLimpiar(viejas.map((v) => v.id))} className="border-red-200 text-red-700 hover:bg-red-50">
            <Trash2 className="size-4" /> Borrar {viejas.length} con más de 1 día
          </Button>
        )}
      </div>
      {data.vacias.length === 0 ? (
        <p className="px-5 pb-8 text-center text-sm text-muted-foreground">Ninguna.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
              <th>Orden</th>
              <th>Cliente</th>
              <th>Canastilla</th>
              <th>Producto</th>
              <th>Estación</th>
              <th>Creada</th>
              <th>Hace</th>
              {puedeEliminar && <th />}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.vacias.map((v) => (
              <tr key={v.id} className="tabular-nums [&>td]:px-3 [&>td]:py-1.5">
                <td>
                  {v.orden} <span className={cn('ml-1 rounded-full px-1.5 py-px text-[10px] font-semibold', v.ordenActiva ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')}>{v.ordenActiva ? 'abierta' : 'cerrada'}</span>
                </td>
                <td className="max-w-40 truncate">{v.cliente}</td>
                <td>N.º {v.numero}</td>
                <td className="max-w-56 truncate">
                  {v.productoCodigo} - {v.productoNombre}
                </td>
                <td className="text-xs">{v.estacion?.replace('BOV-', '') ?? '—'}</td>
                <td>{fechaHora(v.creadaAt)}</td>
                <td className={cn('text-xs', v.horas >= 24 && 'text-red-700')}>{edad(v.horas)}</td>
                {puedeEliminar && (
                  <td>
                    <button type="button" onClick={() => onLimpiar([v.id])} title="Borrar esta canastilla vacía" className="flex size-7 items-center justify-center rounded-md text-red-700 hover:bg-red-50">
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Historico({ data }: { data: EtiquetasPendientes }) {
  const h = data.historico;
  const Grupo = ({ titulo, filas }: { titulo: string; filas: { clave: string; etiquetas: number; kg: number }[] }) => (
    <div className="rounded-md border p-3">
      <p className="mb-1 text-xs font-medium text-muted-foreground">{titulo}</p>
      <ul className="flex flex-col gap-0.5 text-xs">
        {filas.slice(0, 8).map((f) => (
          <li key={f.clave} className="flex justify-between gap-2 tabular-nums">
            <span className="truncate">{f.clave.replace('BOV-', '')}</span>
            <span>
              {f.etiquetas} · {kg(f.kg)}
            </span>
          </li>
        ))}
        {!filas.length && <li className="text-muted-foreground">—</li>}
      </ul>
    </div>
  );
  return (
    <div>
      <div className="flex items-start gap-2 px-4 py-3 text-sm">
        <History className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div>
          <p className="font-semibold">
            Pendientes eliminados en 30 días · {h.totales.etiquetas} · {kg(h.totales.kg)}
          </p>
          <p className="text-xs text-muted-foreground">Etiquetas eliminadas cuando aún no estaban en una canastilla cerrada (aquí o en la estación): dónde y quién las genera.</p>
        </div>
      </div>
      <div className="grid gap-3 px-4 pb-3 sm:grid-cols-3">
        <Grupo titulo="Por orden" filas={h.porOrden} />
        <Grupo titulo="Por estación" filas={h.porEstacion} />
        <Grupo titulo="Por operario" filas={h.porOperario} />
      </div>
      <div className="scrollbar-app max-h-96 overflow-auto border-t">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted/60 text-left text-xs text-muted-foreground">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
              <th>Eliminada</th>
              <th>Código</th>
              <th>Orden</th>
              <th>Producto</th>
              <th className="text-right">Neto</th>
              <th>Estación · operario</th>
              <th>Eliminó</th>
              <th>Motivo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {h.etiquetas.slice(0, 400).map((e) => (
              <tr key={e.id} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                <td>{fechaHora(e.eliminadaAt)}</td>
                <td className="font-mono">
                  <Link to={enlaceEtiqueta(e)} className="text-primary underline-offset-2 hover:underline">
                    {e.codigo ?? '—'}
                  </Link>
                </td>
                <td>{e.orden}</td>
                <td className="max-w-56 truncate">
                  {e.productoCodigo} - {e.productoNombre}
                </td>
                <td className="text-right">{kg(e.netoKg)}</td>
                <td className="text-xs">
                  {e.estacion?.replace('BOV-', '') ?? '—'} · {e.operario}
                </td>
                <td className="text-xs">{e.eliminadaPor}</td>
                <td className="max-w-56 truncate text-xs" title={e.motivo ?? ''}>
                  {e.motivo ?? <span className="text-muted-foreground">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ───────────── Exportes ───────────── */

async function generarPendientesPdf(d: EtiquetasPendientes, operario: string) {
  const { doc, inicioY, base, cabecera, pie } = await iniciarPdf('landscape');
  autoTable(doc, { ...base, startY: inicioY, styles: { ...base.styles, fontSize: 11, fontStyle: 'bold', fillColor: GRAY }, body: [[`ETIQUETAS PENDIENTES · ${d.totales.etiquetas} PIEZAS · ${kg(d.totales.kg)} · ${d.totales.ordenes} ÓRDENES`]] });
  const body: (string | { content: string; colSpan?: number; styles?: Record<string, unknown> })[][] = [];
  for (const o of d.ordenes) {
    body.push([{ content: `${o.orden} · ${o.cliente} · ${o.activa ? 'abierta' : 'CERRADA'} · ${o.unds} piezas · ${kg(o.kg)} · ${o.sugerencia}`, colSpan: 9, styles: { fontStyle: 'bold', fillColor: [243, 244, 246], halign: 'left' } }]);
    for (const e of o.etiquetas) body.push([e.codigo ?? '—', `${e.productoCodigo} - ${e.productoNombre}`, e.tienda, formatPieza(e.pieza), kg(e.netoKg), e.canastilla != null ? `Canastilla ${e.canastilla} abierta` : 'Suelta', e.impresa ? 'Sí' : 'No', `${e.estacion?.replace('BOV-', '') ?? '—'} · ${e.usuario}`, edad(e.horas)]);
  }
  autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [['Código', 'Producto', 'Tienda', 'Pieza', 'Neto', 'Dónde', 'Impresa', 'Estación · operario', 'Hace']], body, columnStyles: { 1: { halign: 'left' }, 2: { halign: 'left' }, 7: { halign: 'left' } } });
  if (d.vacias.length) {
    autoTable(doc, { ...base, startY: finalY(doc) + 3, headStyles: cabecera, head: [[{ content: `CANASTILLAS ABIERTAS VACÍAS · ${d.vacias.length}`, colSpan: 5 }], ['Orden', 'Canastilla', 'Producto', 'Estación', 'Hace']], body: d.vacias.map((v) => [v.orden, `N.º ${v.numero}`, `${v.productoCodigo} - ${v.productoNombre}`, v.estacion?.replace('BOV-', '') ?? '—', edad(v.horas)]) });
  }
  pie(operario);
  return { doc, nombre: `Etiquetas-pendientes-${new Date().toISOString().slice(0, 10)}.pdf` };
}

function hojaPendientes(d: EtiquetasPendientes, operario: string): HojaSacrificio {
  const columnas = 12;
  const h = constructorHoja(columnas);
  h.fila({ valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: columnas, bold: true });
  h.fila(h.lbl(`ETIQUETAS PENDIENTES · ${d.totales.etiquetas} piezas · ${kg(d.totales.kg)}`, { span: columnas, size: 13 }));
  h.vacia();
  h.fila(...['Orden', 'Estado orden', 'Cliente', 'Código', 'Producto', 'Tienda', 'Pieza', 'Neto kg', 'Dónde', 'Impresa', 'Estación · operario', 'Impresa el'].map((v) => h.lbl(v)));
  for (const o of d.ordenes) for (const e of o.etiquetas) h.fila({ valor: o.orden }, { valor: o.activa ? 'Abierta' : 'Cerrada' }, { valor: o.cliente, align: 'left' }, { valor: e.codigo ?? '' }, { valor: `${e.productoCodigo} - ${e.productoNombre}`, align: 'left' }, { valor: e.tienda, align: 'left' }, { valor: e.pieza }, { valor: e.netoKg, fmt: '#,##0.00' }, { valor: e.canastilla != null ? `Canastilla ${e.canastilla} abierta` : 'Suelta' }, { valor: e.impresa ? 'Sí' : 'No' }, { valor: `${e.estacion ?? ''} · ${e.usuario}`, align: 'left' }, { valor: fechaHora(e.fecha) });
  h.pie(operario);
  return { nombre: `Etiquetas-pendientes-${new Date().toISOString().slice(0, 10)}.xlsx`, pestana: 'Pendientes', anchos: [8, 10, 26, 12, 32, 24, 8, 9, 20, 8, 30, 14], filas: h.filas, horizontal: true };
}

function textoWhatsAppPendientes(d: EtiquetasPendientes) {
  const t = d.totales;
  const lineas = [`*Etiquetas pendientes* · ${t.etiquetas} piezas · ${kg(t.kg)}${t.ordenesCerradas ? ` · ${t.ordenesCerradas} en órdenes cerradas` : ''}`];
  for (const o of d.ordenes) lineas.push(`• ${o.orden} (${o.cliente}${o.activa ? '' : ', CERRADA'}): ${o.unds} pz · ${kg(o.kg)}${o.sinCanastilla ? ` · ${o.sinCanastilla} sueltas` : ''}${o.canastillasAbiertas ? ` · ${o.canastillasAbiertas} canast. abiertas` : ''} · ${o.estaciones.map((e) => e.replace('BOV-', '')).join(', ')} · hace ${edad(o.mayorHoras)}`);
  if (t.vacias) lineas.push(`${t.vacias} canastillas abiertas vacías en la estación.`);
  return lineas.join('\n');
}
