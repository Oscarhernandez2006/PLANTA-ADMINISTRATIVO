import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeftRight, CircleX, LoaderCircle, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { mensajeError, useMoverAnimales, useOpcionesMover } from './api';
import { ListaOrdenesPage } from './EditarOrdenesPage';
import { bloqueado, botonIcono, Campo, fmtFecha } from './campos';

/* Mover animales: lista de OB y, al entrar a una, la pantalla de FrigoAPP con OB No. bloqueado,
 * el animal a mover (o todos) y la OB destino; los dos campos filtran al escribir. Solo se mueven
 * animales que aún no han pasado por Sacrificio. */

const TODOS = '__todos__';
const kg = (n: number | null) => (n == null ? '' : `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} kg`);

export function MoverAnimalesListaPage() {
  return <ListaOrdenesPage modulo="Mover animales" titulo="Lista de órdenes de beneficio" icono={ArrowLeftRight} ruta="/recibo-materia-prima/mover-animales" para="mover" />;
}

export function MoverAnimalesPage() {
  const { id } = useParams();
  const { data, isLoading, isError } = useOpcionesMover(id);
  const mover = useMoverAnimales(id);
  const [animal, setAnimal] = useState('');
  const [destino, setDestino] = useState('');
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const movibles = useMemo(() => data?.animales.filter((a) => a.movible) ?? [], [data]);
  const opcionesAnimal = useMemo(
    () => [
      ...movibles.map((a) => ({ value: a.pieId, label: `${a.codigo ?? '—'} · animal ${a.sequence}${a.tipo ? ` · ${a.tipo}` : ''}${a.corral ? ` · corral ${a.corral}` : ''}${a.pesoKg != null ? ` · ${kg(a.pesoKg)}` : ''}` })),
      ...(movibles.length > 1 ? [{ value: TODOS, label: `Mover todos (${movibles.length} animales sin sacrificar)` }] : []),
    ],
    [movibles],
  );
  const opcionesDestino = useMemo(() => (data?.destinos ?? []).map((d) => ({ value: d.id, label: `OB${d.reference} · ${d.cliente} · ${fmtFecha(d.date)} · ${d.animalCount} ${d.animalCount === 1 ? 'animal' : 'animales'}` })), [data]);
  const destinoSel = data?.destinos.find((d) => d.id === destino);
  const animalSel = movibles.find((a) => a.pieId === animal);
  const puedeGuardar = !!data && !!animal && !!destino && !mover.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    setMensaje(null);
    try {
      const r = await mover.mutateAsync(animal === TODOS ? { destinoId: destino, todos: true } : { destinoId: destino, pieIds: [animal] });
      setMensaje(`${r.movidos === 1 ? 'Se movió 1 animal' : `Se movieron ${r.movidos} animales`} de la OB${r.origen.reference} a la OB${r.destino.reference}. Ahora la OB${r.origen.reference} tiene ${r.origen.animalCount} y la OB${r.destino.reference} ${r.destino.animalCount}.`);
      setAnimal('');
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
            <Campo etiqueta="Animales" htmlFor="ob-animal">
              <Combobox id="ob-animal" value={animal} onChange={setAnimal} options={opcionesAnimal} placeholder={movibles.length ? 'Escribe el código del animal' : 'Ningún animal se puede mover'} emptyText="Ningún animal coincide" />
            </Campo>
            <Campo etiqueta="OB destino" htmlFor="ob-destino">
              <Combobox id="ob-destino" value={destino} onChange={setDestino} options={opcionesDestino} placeholder={opcionesDestino.length ? 'Escribe el número de OB o el cliente' : 'No hay órdenes abiertas en estas fechas'} emptyText="Ninguna orden coincide" />
            </Campo>
            {movibles.length === 0 && <p className="text-xs text-muted-foreground sm:col-span-2">Todos los animales de esta orden ya pasaron por Sacrificio; no se pueden mover.</p>}
            {movibles.length > 0 && movibles.length < data.animales.length && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Solo se pueden mover los {movibles.length} animales que aún no se han sacrificado; los otros {data.animales.length - movibles.length} ya tienen turno y canal.
              </p>
            )}
            {animal && destinoSel && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {animal === TODOS ? `Los ${movibles.length} animales` : `El animal ${animalSel?.codigo ?? ''}`} pasarán al final de la OB{destinoSel.reference} ({destinoSel.cliente})
                {destinoSel.cliente !== data.orden.cliente ? ', que es de otro cliente' : ''}; su guía se agrega a esa orden y la OB{data.orden.reference} se renumera.
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive sm:col-span-2">
                {error}
              </p>
            )}
            {mensaje && (
              <p role="status" className="text-sm font-medium text-primary sm:col-span-2">
                {mensaje}
              </p>
            )}
          </Card>

          <div className="flex justify-center">
            <Button type="submit" size="lg" disabled={!puedeGuardar} title="Mover" className="h-14 w-14 p-0 [&_svg]:size-7">
              {mover.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
              <span className="sr-only">Mover</span>
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
