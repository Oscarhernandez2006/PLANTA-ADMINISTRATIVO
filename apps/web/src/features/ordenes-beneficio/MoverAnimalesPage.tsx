import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeftRight, CircleX, LoaderCircle, Save, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { mensajeError, useMoverAnimales, useOpcionesMover } from './api';
import { ListaOrdenesPage } from './EditarOrdenesPage';
import { bloqueado, botonIcono, Campo, fmtFecha } from './campos';

/* Mover animales: lista de OB y, al entrar a una, OB No. bloqueado, los animales a mover (se marcan
 * varios: todos, por guía, por rango con Shift o uno a uno) y la OB destino. Los marcados se mueven
 * en una sola transacción. Solo se mueven animales que aún no han pasado por Sacrificio. */

const kg = (n: number | null) => (n == null ? '' : `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} kg`);

export function MoverAnimalesListaPage() {
  return <ListaOrdenesPage modulo="Mover animales" titulo="Lista de órdenes de beneficio" icono={ArrowLeftRight} ruta="/recibo-materia-prima/mover-animales" para="mover" />;
}

export function MoverAnimalesPage() {
  const { id } = useParams();
  const { data, isLoading, isError } = useOpcionesMover(id);
  const mover = useMoverAnimales(id);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [busqueda, setBusqueda] = useState('');
  const [destino, setDestino] = useState('');
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Último animal marcado con clic: Shift + clic marca (o desmarca) todo el rango hasta él.
  const ultimoClic = useRef<string | null>(null);

  const movibles = useMemo(() => data?.animales.filter((a) => a.movible) ?? [], [data]);
  const q = busqueda.trim().toUpperCase();
  const visibles = useMemo(
    () => (q ? movibles.filter((a) => [a.codigo ?? '', `animal ${a.sequence}`, a.tipo ?? '', a.corral ? `corral ${a.corral}` : '', a.guia ?? ''].join(' ').toUpperCase().includes(q)) : movibles),
    [movibles, q],
  );
  const guias = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of movibles) {
      const g = a.guia?.trim() || 'Sin guía';
      m.set(g, [...(m.get(g) ?? []), a.pieId]);
    }
    return [...m.entries()];
  }, [movibles]);
  const opcionesDestino = useMemo(() => (data?.destinos ?? []).map((d) => ({ value: d.id, label: `OB${d.reference} · ${d.cliente} · ${fmtFecha(d.date)} · ${d.animalCount} ${d.animalCount === 1 ? 'animal' : 'animales'}` })), [data]);
  const destinoSel = data?.destinos.find((d) => d.id === destino);
  const elegidos = movibles.filter((a) => marcados.has(a.pieId));
  const todosVisibles = visibles.length > 0 && visibles.every((a) => marcados.has(a.pieId));
  const algunoVisible = visibles.some((a) => marcados.has(a.pieId));
  const puedeGuardar = !!data && elegidos.length > 0 && !!destino && !mover.isPending;

  const marcar = (ids: string[], si: boolean) =>
    setMarcados((prev) => {
      const s = new Set(prev);
      for (const x of ids) {
        if (si) s.add(x);
        else s.delete(x);
      }
      return s;
    });

  const clicAnimal = (pieId: string, si: boolean, shift: boolean) => {
    const desde = ultimoClic.current ? visibles.findIndex((a) => a.pieId === ultimoClic.current) : -1;
    const hasta = visibles.findIndex((a) => a.pieId === pieId);
    if (shift && desde >= 0 && hasta >= 0) {
      const [i, j] = desde < hasta ? [desde, hasta] : [hasta, desde];
      marcar(visibles.slice(i, j + 1).map((a) => a.pieId), si);
    } else marcar([pieId], si);
    ultimoClic.current = pieId;
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    setMensaje(null);
    try {
      const todos = elegidos.length === movibles.length;
      const r = await mover.mutateAsync(todos ? { destinoId: destino, todos: true } : { destinoId: destino, pieIds: elegidos.map((a) => a.pieId) });
      setMensaje(`${r.movidos === 1 ? 'Se movió 1 animal' : `Se movieron ${r.movidos} animales`} de la OB${r.origen.reference} a la OB${r.destino.reference}. Ahora la OB${r.origen.reference} tiene ${r.origen.animalCount} y la OB${r.destino.reference} ${r.destino.animalCount}.`);
      setMarcados(new Set());
      ultimoClic.current = null;
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron mover los animales.'));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <ArrowLeftRight className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            <Link to="/recibo-materia-prima/mover-animales" className="hover:underline">
              Mover animales
            </Link>
          </p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{data ? `OB${data.orden.reference}` : 'Orden'}</h1>
        </div>
        <Link to="/recibo-materia-prima/mover-animales" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}

      {data && (
        <form onSubmit={guardar} className="flex flex-col gap-5">
          <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
            <Campo etiqueta="OB No." htmlFor="ob-numero" className="sm:col-span-2">
              <Input id="ob-numero" readOnly tabIndex={-1} value={`OB${data.orden.reference} · ${data.orden.cliente} · ${fmtFecha(data.orden.date)} · ${data.orden.animalCount} ${data.orden.animalCount === 1 ? 'animal' : 'animales'}${data.orden.sacrificados ? ` · ${data.orden.sacrificados} ya sacrificados` : ''}`} className={cn(bloqueado, 'font-semibold text-primary')} />
            </Campo>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium">Animales</span>
                <span className="text-xs text-muted-foreground">
                  <b className="tabular-nums text-foreground">{elegidos.length}</b> de {movibles.length} marcados
                </span>
              </div>
              {movibles.length > 0 && (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar código, animal, corral, tipo o guía" className="pl-9" aria-label="Buscar animales" />
                  </div>
                  {guias.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {guias.map(([g, ids]) => {
                        const todas = ids.every((x) => marcados.has(x));
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() => marcar(ids, !todas)}
                            title={todas ? `Desmarcar los ${ids.length} animales de la guía ${g}` : `Marcar los ${ids.length} animales de la guía ${g}`}
                            className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums transition-colors', todas ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted')}
                          >
                            Guía {g.length > 8 ? `…${g.slice(-4)}` : g} · {ids.length}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="overflow-hidden rounded-lg border border-border">
                    <label className="flex cursor-pointer items-center gap-3 border-b border-border bg-muted/50 px-3 py-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={todosVisibles}
                        ref={(el) => {
                          if (el) el.indeterminate = algunoVisible && !todosVisibles;
                        }}
                        onChange={(e) => marcar(visibles.map((a) => a.pieId), e.target.checked)}
                        disabled={!visibles.length}
                      />
                      {q ? `Marcar los ${visibles.length} que coinciden` : `Marcar todos (${movibles.length} sin sacrificar)`}
                    </label>
                    <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                      {visibles.map((a) => {
                        const sel = marcados.has(a.pieId);
                        return (
                          <li key={a.pieId}>
                            <label className={cn('flex cursor-pointer select-none items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40', sel && 'bg-primary/5')}>
                              <input
                                type="checkbox"
                                className="size-4 accent-primary"
                                checked={sel}
                                onChange={(e) => clicAnimal(a.pieId, e.target.checked, (e.nativeEvent as MouseEvent).shiftKey === true)}
                                aria-label={`Marcar el animal ${a.codigo ?? a.sequence}`}
                              />
                              <span className="w-24 shrink-0 font-semibold tabular-nums">{a.codigo ?? '—'}</span>
                              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                                animal {a.sequence}
                                {a.tipo ? ` · ${a.tipo}` : ''}
                                {a.corral ? ` · corral ${a.corral}` : ''}
                                {a.guia && guias.length > 1 ? ` · guía …${a.guia.slice(-4)}` : ''}
                              </span>
                              {a.pesoKg != null && <span className="shrink-0 tabular-nums text-muted-foreground">{kg(a.pesoKg)}</span>}
                            </label>
                          </li>
                        );
                      })}
                      {!visibles.length && <li className="px-3 py-4 text-center text-sm text-muted-foreground">Ningún animal coincide</li>}
                    </ul>
                  </div>
                  <p className="text-xs text-muted-foreground">Shift + clic marca todos los animales entre el último marcado y este.</p>
                </>
              )}
            </div>
            <div className="flex flex-col gap-3">
            <Campo etiqueta="OB destino" htmlFor="ob-destino">
              <Combobox id="ob-destino" value={destino} onChange={setDestino} options={opcionesDestino} placeholder={opcionesDestino.length ? 'Escribe el número de OB o el cliente' : 'No hay órdenes abiertas en estas fechas'} emptyText="Ninguna orden coincide" />
            </Campo>
            <div className="flex flex-col gap-3">
              {movibles.length === 0 && <p className="text-xs text-muted-foreground">Todos los animales de esta orden ya pasaron por Sacrificio; no se pueden mover.</p>}
              {movibles.length > 0 && movibles.length < data.animales.length && (
                <p className="text-xs text-muted-foreground">
                  Solo se pueden mover los {movibles.length} animales que aún no se han sacrificado; los otros {data.animales.length - movibles.length} ya tienen turno y canal.
                </p>
              )}
              {elegidos.length > 0 && destinoSel && (
                <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
                  {elegidos.length === 1 ? `El animal ${elegidos[0].codigo ?? ''} pasará` : `Los ${elegidos.length} animales marcados pasarán, en un solo movimiento,`} al final de la <b>OB{destinoSel.reference}</b> ({destinoSel.cliente})
                  {destinoSel.cliente !== data.orden.cliente ? ', que es de otro cliente' : ''}; sus guías se agregan a esa orden y la OB{data.orden.reference} se renumera.
                </p>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              {mensaje && (
                <p role="status" className="text-sm font-medium text-primary">
                  {mensaje}
                </p>
              )}
            </div>
            </div>
          </Card>

          <div className="flex justify-center">
            <Button type="submit" size="lg" disabled={!puedeGuardar} title={elegidos.length ? `Mover ${elegidos.length} ${elegidos.length === 1 ? 'animal' : 'animales'}` : 'Marca los animales a mover'} className="h-14 w-14 p-0 [&_svg]:size-7">
              {mover.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
              <span className="sr-only">Mover</span>
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
