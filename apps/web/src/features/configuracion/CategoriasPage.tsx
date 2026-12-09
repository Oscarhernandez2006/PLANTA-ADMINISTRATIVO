import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Plus, RefreshCw, Search, SquarePen, Tags, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmarDialog } from '@/components/ui/confirmar-dialog';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono, Campo } from '@/features/ordenes-beneficio/campos';
import { Aviso, CELDA_VACIA, Estado } from '@/features/clientes/comunes';

/* Configuración → 12. Categorías: la "Lista de categorías" de FrigoAPP (No., código, categoría)
 * con buscador, cuántos productos tiene cada una, y Registrar / Editar en modal (código, categoría
 * y, al editar, el estado). Los productos guardan el nombre de la categoría: renombrarla lo
 * actualiza en todos. Eliminar borra si no tiene productos; si tiene, la inactiva. */

export const RUTA_CATEGORIAS = '/configuracion/categorias';
const BASE = '/configuracion/categorias';
const KEY = ['configuracion', 'categorias'] as const;

interface Categoria {
  id: string;
  codigo: string;
  nombre: string;
  active: boolean;
  creadaAt: string;
  actualizadaAt: string;
  productos: number;
}

interface Lista {
  categorias: Categoria[];
  sinCategoria: number;
  huerfanas: { nombre: string; productos: number }[];
}

const useCategorias = () => useQuery({ queryKey: KEY, queryFn: async () => (await api.get<Lista>(BASE)).data, staleTime: 15_000 });

function useGuardarCategoria() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id?: string; codigo?: string; nombre?: string; active?: boolean }) => (id ? (await api.patch<Categoria & { renombrados: number }>(`${BASE}/${id}`, body)).data : (await api.post<Categoria>(BASE, body)).data),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['configuracion'] }),
  });
}

function useEliminarCategoria() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (id: string) => (await api.delete<{ accion: 'eliminada' | 'inactivada'; nombre: string; productos: number }>(`${BASE}/${id}`)).data, onSuccess: () => void qc.invalidateQueries({ queryKey: ['configuracion'] }) });
}

export function CategoriasPage() {
  const { data, isLoading, isFetching, isError, refetch } = useCategorias();
  const eliminar = useEliminarCategoria();
  const [busqueda, setBusqueda] = useState('');
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<Categoria | null>(null);
  const [eliminando, setEliminando] = useState<Categoria | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const q = busqueda.trim().toLowerCase();
  const filtradas = useMemo(() => (data?.categorias ?? []).filter((c) => !q || c.nombre.toLowerCase().includes(q) || c.codigo.toLowerCase().includes(q)), [data, q]);

  return (
    <div className="flex flex-col gap-5">
      <CategoriaDialog abierto={creando} onCerrar={() => setCreando(false)} onHecho={setAviso} />
      <CategoriaDialog abierto={!!editando} categoria={editando} onCerrar={() => setEditando(null)} onHecho={setAviso} />
      <ConfirmarDialog
        abierto={!!eliminando}
        titulo={`Eliminar la categoría ${eliminando?.nombre ?? ''}`}
        destructiva
        accion="Eliminar"
        descripcion={eliminando?.productos ? <>Tiene {fmtEntero(eliminando.productos)} {eliminando.productos === 1 ? 'producto' : 'productos'}, así que no se borra: queda <b>inactiva</b> y deja de aparecer para elegirla. Los productos conservan la categoría.</> : 'No tiene productos: se borra definitivamente.'}
        onCerrar={() => setEliminando(null)}
        onConfirmar={async () => {
          if (!eliminando) return null;
          try {
            const r = await eliminar.mutateAsync(eliminando.id);
            setAviso(r.accion === 'eliminada' ? `Categoría ${r.nombre} eliminada.` : `Categoría ${r.nombre} inactivada (tiene ${fmtEntero(r.productos)} productos).`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar la categoría.');
          }
        }}
      />
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Tags className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Configuración · 12</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Categorías de producto</h1>
        </div>
        <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
        </button>
        <Button type="button" onClick={() => setCreando(true)} className="h-9 w-full sm:w-auto">
          <Plus /> Registrar categoría
        </Button>
      </header>

      <Card className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
        <label className="relative block w-full sm:w-[26rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por código o categoría…" aria-label="Buscar categoría" className="pl-8" />
          {busqueda && (
            <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent">
              <X className="size-4" />
            </button>
          )}
        </label>
        {data && (data.sinCategoria > 0 || data.huerfanas.length > 0) && (
          <p className="ml-auto text-xs text-amber-800">
            {data.sinCategoria > 0 && `${fmtEntero(data.sinCategoria)} productos sin categoría`}
            {data.sinCategoria > 0 && data.huerfanas.length > 0 && ' · '}
            {data.huerfanas.length > 0 && `${data.huerfanas.length} ${data.huerfanas.length === 1 ? 'categoría usada por productos que no está registrada' : 'categorías usadas por productos que no están registradas'}: ${data.huerfanas.map((h) => `${h.nombre} (${h.productos})`).join(', ')}`}
          </p>
        )}
      </Card>

      <Aviso texto={aviso} onCerrar={() => setAviso(null)} />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la lista de categorías. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filtradas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">{q ? 'Ninguna categoría coincide con la búsqueda.' : 'No hay categorías registradas.'}</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th className="w-12">No.</th>
                  <th>Código</th>
                  <th>Categoría</th>
                  <th className="text-right">Productos</th>
                  <th>Estado</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtradas.map((c, k) => (
                  <tr key={c.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !c.active && 'text-muted-foreground')}>
                    <td className="text-muted-foreground">{String(k + 1).padStart(2, '0')}</td>
                    <td className="font-semibold">{c.codigo}</td>
                    <td className="font-medium">{c.nombre}</td>
                    <td className="text-right">{c.productos ? fmtEntero(c.productos) : CELDA_VACIA}</td>
                    <td>
                      <Estado activo={c.active} f />
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <button type="button" title="Editar información" aria-label={`Editar categoría ${c.nombre}`} onClick={() => setEditando(c)} className={cn(botonIcono, 'size-9')}>
                          <SquarePen className="size-5" />
                        </button>
                        <button type="button" title={c.productos ? 'Inactivar' : 'Eliminar'} aria-label={`Eliminar categoría ${c.nombre}`} onClick={() => setEliminando(c)} className={cn(botonIcono, 'size-9 hover:text-red-700')}>
                          <Trash2 className="size-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={3}>
                    {fmtEntero(filtradas.length)} {filtradas.length === 1 ? 'categoría' : 'categorías'}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filtradas.reduce((s, c) => s + c.productos, 0))}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function CategoriaDialog({ abierto, categoria, onCerrar, onHecho }: { abierto: boolean; categoria?: Categoria | null; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const guardar = useGuardarCategoria();
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [activa, setActiva] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setCodigo(categoria?.codigo ?? '');
    setNombre(categoria?.nombre ?? '');
    setActiva(categoria?.active ?? true);
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto) return null;
  const editando = !!categoria;
  const codigoLimpio = codigo.trim().toUpperCase();
  const nombreLimpio = nombre.trim().replace(/\s+/g, ' ').toUpperCase();
  const cambios: { codigo?: string; nombre?: string; active?: boolean } = { ...(!editando || codigoLimpio !== categoria.codigo ? { codigo: codigoLimpio } : {}), ...(!editando || nombreLimpio !== categoria.nombre ? { nombre: nombreLimpio } : {}), ...(editando && activa !== categoria.active ? { active: activa } : {}) };
  const puedeGuardar = /^[A-Z0-9-]{1,10}$/.test(codigoLimpio) && nombreLimpio.length >= 3 && Object.keys(cambios).length > 0 && !guardar.isPending;
  const renombra = editando && 'nombre' in cambios && categoria.productos > 0;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      if (editando) {
        const r = (await guardar.mutateAsync({ id: categoria.id, ...cambios })) as Categoria & { renombrados?: number };
        onHecho(`Categoría ${r.codigo} - ${r.nombre} actualizada${r.renombrados ? ` · ${fmtEntero(r.renombrados)} productos pasaron al nombre nuevo` : ''}.`);
      } else {
        const r = await guardar.mutateAsync(cambios);
        onHecho(`Categoría ${r.codigo} - ${r.nombre} registrada${r.productos ? ` · ya tenía ${fmtEntero(r.productos)} productos con ese nombre` : ''}.`);
      }
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, editando ? 'No se pudo actualizar la categoría.' : 'No se pudo registrar la categoría.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="categoria-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">{editando ? <SquarePen className="size-5" /> : <Plus className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <h2 id="categoria-dialog-titulo" className="text-base font-semibold">
              {editando ? `Editar categoría ${categoria.codigo}` : 'Registrar categoría'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{editando ? 'Si cambias el nombre, todos sus productos pasan al nombre nuevo.' : 'El código suele ser el prefijo de los códigos de producto (11 → 11000, 11001…).'}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={guardar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <Campo etiqueta="Código" htmlFor="cat-codigo">
            <Input id="cat-codigo" value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 10))} placeholder="19" autoComplete="off" autoFocus={!editando} className="font-semibold" />
          </Campo>
          <Campo etiqueta="Categoría" htmlFor="cat-nombre" className="sm:col-span-3">
            <Input id="cat-nombre" value={nombre} onChange={(e) => setNombre(e.target.value.toUpperCase())} placeholder="P. EJ. RES CORTES ESPECIALES" autoComplete="off" autoFocus={editando} maxLength={80} />
          </Campo>
          {editando && (
            <Campo etiqueta="Estado" htmlFor="cat-estado" className="sm:col-span-4">
              <Select id="cat-estado" value={activa ? 'activa' : 'inactiva'} onChange={(e) => setActiva(e.target.value === 'activa')}>
                <option value="activa">Activa · se puede elegir al registrar productos</option>
                <option value="inactiva">Inactiva · no aparece para elegirla</option>
              </Select>
            </Campo>
          )}
          {renombra && <p className="text-xs text-amber-800 sm:col-span-4">Los {fmtEntero(categoria.productos)} productos de {categoria.nombre} quedarán en {nombreLimpio || '…'}.</p>}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-4">
              {error}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={guardar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {guardar.isPending && <LoaderCircle className="animate-spin" />}
            {editando ? 'Guardar cambios' : 'Registrar categoría'}
          </Button>
        </div>
      </form>
    </div>
  );
}
