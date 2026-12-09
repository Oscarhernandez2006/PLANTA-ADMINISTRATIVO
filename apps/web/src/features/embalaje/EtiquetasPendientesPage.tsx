import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronDown, ChevronRight, LoaderCircle, PackageOpen, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmarPinDialog } from '@/components/ui/confirmar-pin-dialog';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { formatPieza } from '@/components/etiqueta-desposte-geometria';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { Aviso } from '@/features/clientes/comunes';
import { useEliminarPendientes, useEtiquetasPendientes, type EtiquetaPendiente, type OrdenPendiente } from './api';

/* 07 Embalaje → 07.5 Etiquetas pendientes: paquetes que se imprimieron pero no quedaron en una
 * canastilla cerrada (sueltos o en una canastilla que sigue abierta). No cuentan en inventario,
 * no se pueden despachar y no dejan cerrar la orden. Aquí se ven agrupados por OP/OC y se
 * eliminan uno a uno, los marcados o todos los de la orden, con PIN de supervisor (quedan
 * marcados como eliminados: su hoja de vida se sigue consultando). */

const kg = (n: number) => `${n.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

type Objetivo = { titulo: string; descripcion: string; ids: string[] };

export function EtiquetasPendientesPage() {
  const { data, isLoading, isFetching, isError, error, refetch } = useEtiquetasPendientes();
  const eliminar = useEliminarPendientes();
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [objetivo, setObjetivo] = useState<Objetivo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const ordenes = useMemo(() => data?.ordenes ?? [], [data]);
  const t = data?.totales;
  const idsValidos = useMemo(() => new Set(ordenes.flatMap((o) => o.etiquetas.map((e) => e.id))), [ordenes]);
  const seleccion = [...marcadas].filter((id) => idsValidos.has(id));

  const alternarOrden = (orden: string) =>
    setAbiertas((s) => {
      const n = new Set(s);
      if (n.has(orden)) n.delete(orden);
      else n.add(orden);
      return n;
    });
  const marcar = (ids: string[], valor: boolean) =>
    setMarcadas((s) => {
      const n = new Set(s);
      for (const id of ids) if (valor) n.add(id);
      else n.delete(id);
      return n;
    });

  const confirmar = async (pin: string) => {
    if (!objetivo) return null;
    try {
      const r = await eliminar.mutateAsync({ ids: objetivo.ids, pin });
      setMarcadas(new Set());
      setAviso(`${fmtEntero(r.eliminadas)} ${r.eliminadas === 1 ? 'etiqueta eliminada' : 'etiquetas eliminadas'}${r.errores.length ? ` · ${fmtEntero(r.errores.length)} no se pudieron eliminar: ${r.errores[0].error}` : '.'}`);
      return null;
    } catch (err) {
      return mensajeError(err, 'No se pudieron eliminar las etiquetas.');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <ConfirmarPinDialog abierto={!!objetivo} titulo={objetivo?.titulo ?? ''} descripcion={objetivo?.descripcion ?? ''} accion="Eliminar" destructiva onCerrar={() => setObjetivo(null)} onConfirmar={confirmar} />

      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <PackageOpen className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Embalaje</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Etiquetas pendientes</h1>
        </div>
        <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
        </button>
        {seleccion.length > 0 && (
          <Button type="button" variant="outline" onClick={() => setObjetivo({ titulo: `Eliminar ${fmtEntero(seleccion.length)} etiquetas marcadas`, descripcion: 'Quedan marcadas como eliminadas (su hoja de vida se conserva) y dejan de estorbar para cerrar las órdenes.', ids: seleccion })} className="h-9 w-full border-red-200 text-red-700 hover:bg-red-50 sm:w-auto">
            <Trash2 /> Eliminar marcadas ({fmtEntero(seleccion.length)})
          </Button>
        )}
      </header>

      <p className="text-sm text-muted-foreground">
        Paquetes impresos que no quedaron en una canastilla cerrada: sueltos o en una canastilla que sigue abierta. No cuentan en inventario, no se pueden despachar y no dejan cerrar la orden. Si la estación ya no los va a cerrar, elimínalos aquí (PIN de supervisor); cada código abre su hoja de vida.
      </p>

      {t && (
        <dl className="grid gap-3 sm:grid-cols-3">
          {[
            { label: 'Órdenes con pendientes', valor: fmtEntero(t.ordenes), detalle: t.ordenes ? 'OP y OC' : 'Todo cerrado' },
            { label: 'Etiquetas pendientes', valor: fmtEntero(t.etiquetas), detalle: kg(t.kg), clase: t.etiquetas ? 'border-amber-200 bg-amber-50' : '' },
            { label: 'Marcadas', valor: fmtEntero(seleccion.length), detalle: seleccion.length ? 'listas para eliminar' : 'marca filas o una orden completa' },
          ].map((k) => (
            <Card key={k.label} className={cn('px-4 py-3', k.clase)}>
              <dt className="text-xs text-muted-foreground">{k.label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{k.valor}</dd>
              <dd className="text-xs text-muted-foreground">{k.detalle}</dd>
            </Card>
          ))}
        </dl>
      )}

      <Aviso texto={aviso} onCerrar={() => setAviso(null)} />

      {isLoading ? (
        <Card className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </Card>
      ) : isError ? (
        <Card className="px-5 py-6 text-sm text-destructive" role="alert">
          {mensajeError(error, 'No se pudieron cargar las etiquetas pendientes.')}
        </Card>
      ) : ordenes.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">No hay etiquetas pendientes: todos los paquetes impresos están en canastillas cerradas.</Card>
      ) : (
        ordenes.map((o) => <OrdenCard key={o.orden} o={o} abierta={abiertas.has(o.orden)} marcadas={marcadas} onAlternar={() => alternarOrden(o.orden)} onMarcar={marcar} onEliminar={setObjetivo} />)
      )}
    </div>
  );
}

function OrdenCard({ o, abierta, marcadas, onAlternar, onMarcar, onEliminar }: { o: OrdenPendiente; abierta: boolean; marcadas: Set<string>; onAlternar: () => void; onMarcar: (ids: string[], valor: boolean) => void; onEliminar: (obj: Objetivo) => void }) {
  const ids = o.etiquetas.map((e) => e.id);
  const todasMarcadas = ids.every((id) => marcadas.has(id));
  const algunaMarcada = ids.some((id) => marcadas.has(id));
  const detalleRuta = o.tipo === 'desposte' ? `/orden-produccion/informe-desposte/${o.ordenId}/embalaje` : `/orden-produccion/informe-acondicionamiento/${o.ordenId}/embalaje`;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4">
        <button type="button" onClick={onAlternar} aria-expanded={abierta} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {abierta ? <ChevronDown className="size-5 shrink-0 text-muted-foreground" /> : <ChevronRight className="size-5 shrink-0 text-muted-foreground" />}
          <span className="text-base font-semibold">{o.orden}</span>
          <span className="truncate text-sm text-muted-foreground">{o.cliente}</span>
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', o.activa ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')}>{o.activa ? 'Activa' : 'Cerrada'}</span>
        </button>
        <span className="text-sm tabular-nums">
          <b>{fmtEntero(o.unds)}</b> {o.unds === 1 ? 'etiqueta' : 'etiquetas'} · {kg(o.kg)}
          <span className="text-muted-foreground">
            {o.sinCanastilla ? ` · ${fmtEntero(o.sinCanastilla)} sueltas` : ''}
            {o.canastillasAbiertas ? ` · ${fmtEntero(o.canastillasAbiertas)} ${o.canastillasAbiertas === 1 ? 'canastilla abierta' : 'canastillas abiertas'}` : ''}
          </span>
        </span>
        <Link to={detalleRuta} className="text-xs font-medium text-primary underline-offset-2 hover:underline">
          Ver informe
        </Link>
        <Button type="button" variant="outline" size="sm" onClick={() => onEliminar({ titulo: `Eliminar las ${fmtEntero(o.unds)} etiquetas pendientes de la ${o.orden}`, descripcion: `${o.cliente}: ${fmtEntero(o.unds)} paquetes (${kg(o.kg)}) que no quedaron en canastilla cerrada. Quedan marcados como eliminados y la orden se podrá cerrar.`, ids })} className="h-8 border-red-200 text-red-700 hover:bg-red-50">
          <Trash2 /> Eliminar todas
        </Button>
      </div>
      {abierta && (
        <div className="scrollbar-app overflow-x-auto border-t border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th className="w-10">
                  <input
                    type="checkbox"
                    aria-label={`Marcar todas las etiquetas de la ${o.orden}`}
                    checked={todasMarcadas}
                    ref={(el) => {
                      if (el) el.indeterminate = algunaMarcada && !todasMarcadas;
                    }}
                    onChange={(e) => onMarcar(ids, e.target.checked)}
                    className="size-4 accent-primary"
                  />
                </th>
                <th>Código</th>
                <th>Pieza</th>
                <th>Producto</th>
                <th>Tienda</th>
                <th>Empaque</th>
                <th className="text-right">Neto</th>
                <th>Canastilla</th>
                <th>Estación</th>
                <th>Impresa</th>
                <th>Operario</th>
                <th>Fecha</th>
                <th className="w-12" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {o.etiquetas.map((e) => (
                <FilaEtiqueta key={e.id} e={e} marcada={marcadas.has(e.id)} onMarcar={(v) => onMarcar([e.id], v)} onEliminar={() => onEliminar({ titulo: `Eliminar la etiqueta ${e.codigo ?? formatPieza(e.pieza)}`, descripcion: `${e.productoCodigo} - ${e.productoNombre} · pieza ${formatPieza(e.pieza)} · ${kg(e.netoKg)} de la ${o.orden}. Queda marcada como eliminada.`, ids: [e.id] })} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function FilaEtiqueta({ e, marcada, onMarcar, onEliminar }: { e: EtiquetaPendiente; marcada: boolean; onMarcar: (v: boolean) => void; onEliminar: () => void }) {
  return (
    <tr className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', marcada && 'bg-red-50/60')}>
      <td>
        <input type="checkbox" aria-label={`Marcar etiqueta ${e.codigo ?? formatPieza(e.pieza)}`} checked={marcada} onChange={(ev) => onMarcar(ev.target.checked)} className="size-4 accent-primary" />
      </td>
      <td className="font-mono font-semibold">
        {e.codigo ? (
          <Link to={`/embalaje/consultar-etiqueta?codigo=${encodeURIComponent(e.codigo)}`} className="text-primary underline-offset-2 hover:underline" title="Ver la hoja de vida">
            {e.codigo}
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1 text-amber-700" title="Se reservó la pieza pero no quedó código de barras">
            <AlertTriangle className="size-3.5" /> sin barcode
          </span>
        )}
      </td>
      <td>{formatPieza(e.pieza)}</td>
      <td className="max-w-72 truncate" title={`${e.productoCodigo} - ${e.productoNombre}`}>
        <span className="font-semibold">{e.productoCodigo}</span> {e.productoNombre}
      </td>
      <td className="max-w-56 truncate text-muted-foreground" title={e.tienda}>
        {e.tienda}
      </td>
      <td>{e.empaque}</td>
      <td className="text-right font-semibold">{kg(e.netoKg)}</td>
      <td>{e.canastilla != null ? <span className="text-amber-700">N.º {e.canastilla} abierta</span> : <span className="text-muted-foreground">suelta</span>}</td>
      <td className="text-muted-foreground">{e.estacion ?? '—'}</td>
      <td>{e.impresa ? 'Sí' : <span className="text-amber-700">No</span>}</td>
      <td className="max-w-48 truncate text-muted-foreground" title={e.usuario}>
        {e.usuario}
      </td>
      <td className="text-muted-foreground">{fechaHora(e.fecha)}</td>
      <td>
        <button type="button" title="Eliminar esta etiqueta" aria-label={`Eliminar etiqueta ${e.codigo ?? formatPieza(e.pieza)}`} onClick={onEliminar} className={cn(botonIcono, 'size-8 hover:text-red-700')}>
          <Trash2 className="size-4" />
        </button>
      </td>
    </tr>
  );
}
