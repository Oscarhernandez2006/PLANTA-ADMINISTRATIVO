import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Equal, Layers, LoaderCircle, Minus, MousePointerClick, Plus, Save, Shapes, Split, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { mensajeError, useAnimalesGuia, useRepartirOB, type AnimalLibre, type OrdenBeneficioCreada, type OrdenBeneficioStatus } from './api';

/* Guardar en Registrar OB: pregunta si la guía va en una sola orden o se divide. Al dividir se
 * escoge cuántas órdenes y se reparten los animales arrastrándolos (uno o varios marcados) a la
 * orden que se quiera. Todas se crean en una sola transacción; los que queden sin orden siguen
 * libres en la guía. */

const kg = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const kg1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const SIN = -1;

function resumen(animales: AnimalLibre[]) {
  const pesados = animales.filter((a) => a.pesoKg != null);
  const total = pesados.reduce((s, a) => s + a.pesoKg!, 0);
  const tipos = new Map<string, number>();
  for (const a of animales) tipos.set(a.tipo ?? 'SIN TIPO', (tipos.get(a.tipo ?? 'SIN TIPO') ?? 0) + 1);
  return { n: animales.length, kg: total, prom: pesados.length ? total / pesados.length : null, tipos: [...tipos.entries()] };
}

type Paso = 'elegir' | 'cuantas' | 'repartir';

export function GuardarOrdenDialog({
  cliente,
  guia,
  estado,
  disponibles,
  cantidad,
  siguienteOB,
  guardandoUna,
  onUna,
  onCreadas,
  onCerrar,
}: {
  cliente: string;
  guia: string;
  estado: OrdenBeneficioStatus;
  disponibles: number;
  /** Animales escritos en "Animales en la orden" (para la opción de una sola orden). */
  cantidad: number;
  siguienteOB: number | null;
  guardandoUna: boolean;
  onUna: () => void;
  onCreadas: (c: OrdenBeneficioCreada[]) => void;
  onCerrar: () => void;
}) {
  const [paso, setPaso] = useState<Paso>('elegir');
  const [nOrdenes, setNOrdenes] = useState(Math.min(3, disponibles));
  const ocupado = guardandoUna;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !ocupado && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ocupado, onCerrar]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !ocupado && paso !== 'repartir' && onCerrar()}>
      <div role="dialog" aria-modal aria-label="Guardar orden" className={cn('flex max-h-full w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl', paso === 'repartir' ? 'h-full max-w-[96rem]' : 'max-w-lg')}>
        {paso === 'elegir' && (
          <div className="p-5">
            <h2 className="text-lg font-semibold">¿Cómo quieres crear la orden?</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Guía <b className="text-foreground">{guia}</b> · {cliente} · {disponibles} animales disponibles
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <button type="button" onClick={onUna} disabled={ocupado} className="flex flex-col items-start gap-2 rounded-xl border-2 border-border p-4 text-left transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60">
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">{ocupado ? <LoaderCircle className="size-5 animate-spin" /> : <Square className="size-5" />}</span>
                <span className="font-semibold">Una orden</span>
                <span className="text-xs text-muted-foreground">
                  {cantidad} {cantidad === 1 ? 'animal' : 'animales'} en {siguienteOB != null ? `la OB${siguienteOB}` : 'una sola orden'}
                  {cantidad < disponibles ? ` (quedan ${disponibles - cantidad} libres)` : ''}.
                </span>
              </button>
              <button type="button" onClick={() => setPaso('cuantas')} disabled={ocupado || disponibles < 2} className="flex flex-col items-start gap-2 rounded-xl border-2 border-border p-4 text-left transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60">
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Split className="size-5" />
                </span>
                <span className="font-semibold">Dividir la orden</span>
                <span className="text-xs text-muted-foreground">Varias órdenes de esta guía; tú escoges qué animales van en cada una.</span>
              </button>
            </div>
            <div className="mt-4 flex justify-end">
              <Button type="button" variant="outline" onClick={onCerrar} disabled={ocupado}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        {paso === 'cuantas' && (
          <div className="p-5">
            <h2 className="text-lg font-semibold">¿Cuántas órdenes vas a crear?</h2>
            <p className="mt-1 text-sm text-muted-foreground">Con los {disponibles} animales de la guía {guia}. Luego los repartes arrastrándolos a cada orden.</p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <Button type="button" variant="outline" size="icon" className="size-12" onClick={() => setNOrdenes((n) => Math.max(2, n - 1))} disabled={nOrdenes <= 2} aria-label="Una orden menos">
                <Minus />
              </Button>
              <span className="w-20 text-center text-5xl font-bold tabular-nums">{nOrdenes}</span>
              <Button type="button" variant="outline" size="icon" className="size-12" onClick={() => setNOrdenes((n) => Math.min(Math.min(30, disponibles), n + 1))} disabled={nOrdenes >= Math.min(30, disponibles)} aria-label="Una orden más">
                <Plus />
              </Button>
            </div>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              {siguienteOB != null ? `OB${siguienteOB} – OB${siguienteOB + nOrdenes - 1}` : `${nOrdenes} órdenes`} · ≈ {Math.floor(disponibles / nOrdenes)}
              {disponibles % nOrdenes ? `–${Math.ceil(disponibles / nOrdenes)}` : ''} animales c/u
            </p>
            <div className="mt-5 flex justify-between gap-2">
              <Button type="button" variant="outline" onClick={() => setPaso('elegir')}>
                <ArrowLeft /> Atrás
              </Button>
              <Button type="button" onClick={() => setPaso('repartir')}>
                <Layers /> Repartir animales
              </Button>
            </div>
          </div>
        )}

        {paso === 'repartir' && (
          <Repartir
            cliente={cliente}
            guia={guia}
            estado={estado}
            nInicial={nOrdenes}
            siguienteOB={siguienteOB}
            onAtras={() => setPaso('cuantas')}
            onCerrar={onCerrar}
            onCreadas={onCreadas}
          />
        )}
      </div>
    </div>
  );
}

function Repartir({
  cliente,
  guia,
  estado,
  nInicial,
  siguienteOB,
  onAtras,
  onCerrar,
  onCreadas,
}: {
  cliente: string;
  guia: string;
  estado: OrdenBeneficioStatus;
  nInicial: number;
  siguienteOB: number | null;
  onAtras: () => void;
  onCerrar: () => void;
  onCreadas: (c: OrdenBeneficioCreada[]) => void;
}) {
  const animalesQ = useAnimalesGuia(guia);
  const repartir = useRepartirOB();
  const animales = useMemo(() => animalesQ.data?.animales ?? [], [animalesQ.data]);
  const [nOrdenes, setNOrdenes] = useState(nInicial);
  // Animal → índice de su orden (0, 1, 2…); sin entrada = sin orden.
  const [asignacion, setAsignacion] = useState<Map<string, number>>(new Map());
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [arrastrando, setArrastrando] = useState<string[] | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ultimoClic = useRef<{ id: string; col: number } | null>(null);

  const columna = (id: string) => asignacion.get(id) ?? SIN;
  const deColumna = (c: number) => animales.filter((a) => columna(a.pieId) === c);
  const sinOrden = deColumna(SIN);
  const ordenes = Array.from({ length: nOrdenes }, (_, i) => deColumna(i));
  const vacias = ordenes.filter((o) => !o.length).length;

  // Código semanal que tendrá cada animal: las órdenes nuevas van después de las de la semana y,
  // dentro de cada una, por orden de pesaje. Sin orden: provisional, a continuación de los asignados.
  const prefijo = animalesQ.data?.prefijo ?? '';
  const base = animalesQ.data?.base ?? 0;
  const codigos = (() => {
    const m = new Map<string, { codigo: string; definitivo: boolean }>();
    const fmt = (n: number) => `${prefijo}${String(n).padStart(4, '0')}`;
    let acc = base;
    for (const o of ordenes) {
      o.forEach((a, j) => m.set(a.pieId, { codigo: fmt(acc + j + 1), definitivo: true }));
      acc += o.length;
    }
    // Los que siguen sin orden van después de los asignados (como si quedaran en una orden más), sin repetir códigos.
    animales.filter((a) => !m.has(a.pieId)).forEach((a, j) => m.set(a.pieId, { codigo: fmt(acc + j + 1), definitivo: false }));
    return m;
  })();

  const mover = (ids: string[], c: number) => {
    setAsignacion((prev) => {
      const m = new Map(prev);
      for (const id of ids) {
        if (c === SIN) m.delete(id);
        else m.set(id, c);
      }
      return m;
    });
    setMarcados(new Set());
    ultimoClic.current = null;
    setError(null);
  };

  /** Clic: marca o desmarca; Shift + clic marca el rango dentro de la misma columna. */
  const clic = (a: AnimalLibre, e: React.MouseEvent) => {
    const col = columna(a.pieId);
    const lista = deColumna(col);
    const previo = ultimoClic.current;
    if (e.shiftKey && previo && previo.col === col) {
      const i = lista.findIndex((x) => x.pieId === previo.id);
      const j = lista.findIndex((x) => x.pieId === a.pieId);
      const [d, h] = i < j ? [i, j] : [j, i];
      setMarcados((s) => new Set([...s, ...lista.slice(d, h + 1).map((x) => x.pieId)]));
    } else {
      setMarcados((s) => {
        const n = new Set(s);
        if (n.has(a.pieId)) n.delete(a.pieId);
        else n.add(a.pieId);
        return n;
      });
    }
    ultimoClic.current = { id: a.pieId, col };
  };

  const marcarColumna = (c: number) => {
    const ids = deColumna(c).map((a) => a.pieId);
    const todos = ids.length > 0 && ids.every((id) => marcados.has(id));
    setMarcados((s) => {
      const n = new Set(s);
      for (const id of ids) {
        if (todos) n.delete(id);
        else n.add(id);
      }
      return n;
    });
  };

  const cambiarN = (n: number) => {
    const nuevo = Math.max(2, Math.min(30, animales.length || 30, n));
    setNOrdenes(nuevo);
    setAsignacion((prev) => new Map([...prev].filter(([, i]) => i < nuevo)));
  };

  const partesIguales = () => {
    const base = Math.floor(animales.length / nOrdenes);
    let extra = animales.length % nOrdenes;
    const m = new Map<string, number>();
    let k = 0;
    for (let i = 0; i < nOrdenes; i++) {
      const tam = base + (extra-- > 0 ? 1 : 0);
      for (let j = 0; j < tam; j++) m.set(animales[k++].pieId, i);
    }
    setAsignacion(m);
    setMarcados(new Set());
    setError(null);
  };

  const porTipo = () => {
    const tipos = [...new Set(animales.map((a) => a.tipo ?? 'SIN TIPO'))];
    if (tipos.length < 2) return setError('Todos los animales son del mismo tipo: no hay nada que separar.');
    setNOrdenes(tipos.length);
    setAsignacion(new Map(animales.map((a) => [a.pieId, tipos.indexOf(a.tipo ?? 'SIN TIPO')])));
    setMarcados(new Set());
    setError(null);
  };

  // Arrastrar: si el animal está marcado se llevan todos los marcados; si no, solo él.
  const inicioArrastre = (a: AnimalLibre, e: React.DragEvent) => {
    const ids = marcados.has(a.pieId) ? [...marcados] : [a.pieId];
    setArrastrando(ids);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ids.join(','));
  };
  const finArrastre = () => {
    setArrastrando(null);
    setSobre(null);
  };
  const zona = (c: number) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!arrastrando) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (sobre !== c) setSobre(c);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre((s) => (s === c ? null : s));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const ids = arrastrando ?? e.dataTransfer.getData('text/plain').split(',').filter(Boolean);
      if (ids.length) mover(ids, c);
      finArrastre();
    },
  });

  const guardar = async () => {
    if (vacias) return setError(`${vacias === 1 ? 'Una orden está vacía' : `${vacias} órdenes están vacías`}: arrástrale animales o quita órdenes con el botón –.`);
    setError(null);
    try {
      const r = await repartir.mutateAsync({ cliente, guia, status: estado, ordenes: ordenes.map((o) => ({ pieIds: o.map((a) => a.pieId) })) });
      onCreadas(r.creadas);
    } catch (e) {
      setError(mensajeError(e, 'No se pudieron crear las órdenes.'));
      void animalesQ.refetch();
    }
  };

  const tarjeta = (a: AnimalLibre) => {
    const sel = marcados.has(a.pieId);
    const enArrastre = arrastrando?.includes(a.pieId);
    const cod = codigos.get(a.pieId);
    return (
      <div
        key={a.pieId}
        draggable
        onDragStart={(e) => inicioArrastre(a, e)}
        onDragEnd={finArrastre}
        onClick={(e) => clic(a, e)}
        title={`${cod?.definitivo ? 'Código del animal en esta orden' : 'Código provisional: el definitivo se fija según la orden donde lo sueltes'} · pesaje #${a.pesaje} · clic para marcar, Shift + clic para un rango, arrástralo a una orden`}
        className={cn(
          'flex cursor-grab select-none items-center gap-1.5 rounded-lg border bg-card px-2 py-1.5 text-sm shadow-sm transition active:cursor-grabbing',
          sel ? 'border-foreground ring-2 ring-foreground/30' : 'border-border hover:border-foreground/40',
          enArrastre && 'opacity-40',
        )}
      >
        <span className={cn('shrink-0 font-bold tabular-nums', !cod?.definitivo && 'text-muted-foreground')}>{cod?.codigo ?? '—'}</span>
        <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[0.65rem] font-bold uppercase text-foreground/80">{a.tipo ?? 'SIN TIPO'}</span>
        <span className="flex-1" />
        {a.pesoKg != null && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{kg1.format(a.pesoKg)} kg</span>}
      </div>
    );
  };

  const columnaUi = (c: number, titulo: React.ReactNode, lista: AnimalLibre[], clases: string) => {
    const r = resumen(lista);
    const todos = lista.length > 0 && lista.every((a) => marcados.has(a.pieId));
    return (
      <div key={c} {...zona(c)} className={cn('flex min-h-0 w-[19rem] shrink-0 flex-col rounded-xl border-2 transition-colors', clases, sobre === c && 'border-foreground ring-4 ring-foreground/15', !lista.length && 'border-dashed')}>
        <div className="border-b border-border/60 px-3 py-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-bold">{titulo}</span>
            <span className="text-xl font-bold tabular-nums">{r.n}</span>
          </div>
          <p className="text-xs tabular-nums opacity-80">{r.n ? `${kg.format(r.kg)} kg · prom. ${r.prom == null ? '—' : kg1.format(r.prom)} kg` : 'Arrastra animales aquí'}</p>
          {r.n > 0 && <p className="truncate text-xs opacity-80">{r.tipos.map(([t, n]) => `${n} ${t.toLowerCase()}`).join(' · ')}</p>}
          <div className="mt-1 flex gap-2 text-xs">
            {lista.length > 0 && (
              <button type="button" onClick={() => marcarColumna(c)} className="font-medium underline-offset-2 hover:underline">
                {todos ? 'Desmarcar' : 'Marcar todos'}
              </button>
            )}
            {marcados.size > 0 && !todos && (
              <button type="button" onClick={() => mover([...marcados], c)} className="ml-auto font-semibold underline-offset-2 hover:underline">
                Pasar {marcados.size} aquí
              </button>
            )}
          </div>
        </div>
        <div className="scrollbar-app flex min-h-24 flex-1 flex-col gap-1.5 overflow-y-auto p-2">
          {lista.map(tarjeta)}
          {sobre === c && arrastrando && <div className="rounded-lg border-2 border-dashed border-foreground/50 py-2 text-center text-xs font-semibold text-foreground">Soltar {arrastrando.length} aquí</div>}
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <Button type="button" variant="ghost" size="icon" className="size-9" onClick={onAtras} title="Atrás" aria-label="Atrás">
          <ArrowLeft />
        </Button>
        <div className="mr-2">
          <h2 className="font-semibold leading-tight">Dividir la orden</h2>
          <p className="text-xs text-muted-foreground">
            Guía {guia} · {cliente}
          </p>
        </div>
        <div className="flex items-center rounded-lg border border-border">
          <Button type="button" variant="ghost" size="icon" className="size-8" onClick={() => cambiarN(nOrdenes - 1)} disabled={nOrdenes <= 2} title="Una orden menos" aria-label="Una orden menos">
            <Minus className="size-4" />
          </Button>
          <span className="w-8 text-center font-bold tabular-nums">{nOrdenes}</span>
          <Button type="button" variant="ghost" size="icon" className="size-8" onClick={() => cambiarN(nOrdenes + 1)} disabled={nOrdenes >= Math.min(30, animales.length)} title="Una orden más" aria-label="Una orden más">
            <Plus className="size-4" />
          </Button>
        </div>
        <span className="text-sm">órdenes</span>
        <Button type="button" variant="outline" size="sm" onClick={partesIguales} disabled={!animales.length} title="Reparte en partes iguales en el orden de pesaje">
          <Equal className="size-4" /> Partes iguales
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={porTipo} disabled={!animales.length} title="Una orden por cada tipo de animal">
          <Shapes className="size-4" /> Por tipo
        </Button>
        <span className="ml-auto hidden items-center gap-1 text-xs text-muted-foreground md:flex">
          <MousePointerClick className="size-3.5" /> Clic marca · Shift + clic marca un rango · arrastra uno o varios marcados
        </span>
        <Button type="button" variant="ghost" size="icon" className="size-9" onClick={onCerrar} title="Cerrar" aria-label="Cerrar">
          <X />
        </Button>
      </div>

      {animalesQ.isLoading ? (
        <div className="flex flex-1 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      ) : (
        <div className="scrollbar-app flex min-h-0 flex-1 gap-3 overflow-x-auto p-4">
          {columnaUi(SIN, <span>Sin orden</span>, sinOrden, 'border-border bg-muted/30')}
          {ordenes.map((o, i) =>
            columnaUi(
              i,
              <span>
                Orden {i + 1}
                {siguienteOB != null && <span className="ml-1 text-sm font-normal opacity-70">OB{siguienteOB + i}</span>}
              </span>,
              o,
              'border-border bg-card text-foreground',
            ),
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3">
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{sinOrden.length > 0 ? `Los ${sinOrden.length} animales sin orden quedan libres en la guía.` : 'Todos los animales tienen orden.'}</p>
        )}
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={repartir.isPending}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void guardar()} disabled={repartir.isPending || !ordenes.some((o) => o.length)}>
            {repartir.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
            Crear {nOrdenes} órdenes
          </Button>
        </div>
      </div>
    </>
  );
}
