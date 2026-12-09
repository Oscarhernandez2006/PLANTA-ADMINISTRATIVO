import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Package, Plus, RefreshCw, Search, SquarePen, Tags, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarDialog } from '@/components/ui/confirmar-dialog';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo } from '@/features/ordenes-beneficio/campos';
import { Aviso, CELDA_VACIA, Estado } from '@/features/clientes/comunes';

/* Configuración → 13. Productos: la "Lista de productos" de FrigoAPP (No., categoría, código,
 * producto) con filtro por categoría y buscador; Registrar (categoría, código propuesto como el
 * siguiente de la categoría, producto) y Editar (categoría, producto, estado; el código no se
 * cambia porque va en los códigos de barras, precios y reglas). Eliminar borra si no tiene
 * registros; si tiene, inactiva. */

export const RUTA_PRODUCTOS = '/configuracion/productos';
const BASE = '/configuracion/productos';
const KEY = ['configuracion', 'productos'] as const;

interface CategoriaOpcion {
  id: string;
  codigo: string;
  nombre: string;
  active: boolean;
}

interface Producto {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string | null;
  active: boolean;
  creadoAt: string;
  etiquetas: number;
  uso: number;
}

interface Lista {
  categorias: CategoriaOpcion[];
  productos: Producto[];
}

const useProductos = () => useQuery({ queryKey: KEY, queryFn: async () => (await api.get<Lista>(BASE)).data, staleTime: 15_000 });
const useSiguienteCodigo = (categoriaId: string) => useQuery({ queryKey: [...KEY, 'siguiente', categoriaId], queryFn: async () => (await api.get<{ siguiente: string }>(`${BASE}/siguiente-codigo`, { params: { categoria: categoriaId } })).data, enabled: !!categoriaId, staleTime: 0 });

function useGuardarProducto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id?: string; categoria?: string; codigo?: string; nombre?: string; active?: boolean }) => (id ? (await api.patch<Producto>(`${BASE}/${id}`, body)).data : (await api.post<Producto>(BASE, body)).data),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['configuracion'] }),
  });
}

function useEliminarProducto() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (id: string) => (await api.delete<{ accion: 'eliminado' | 'inactivado'; codigo: string; nombre: string; uso: number }>(`${BASE}/${id}`)).data, onSuccess: () => void qc.invalidateQueries({ queryKey: ['configuracion'] }) });
}

const etiquetaCategoria = (c: CategoriaOpcion) => `${c.codigo.padStart(2, '0')} - ${c.nombre}`;

export function ProductosPage() {
  const { data, isLoading, isFetching, isError, refetch } = useProductos();
  const eliminar = useEliminarProducto();
  const [categoria, setCategoria] = useState('');
  const [estado, setEstado] = useState<'todos' | 'activos' | 'inactivos'>('todos');
  const [busqueda, setBusqueda] = useState('');
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<Producto | null>(null);
  const [eliminando, setEliminando] = useState<Producto | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const categorias = data?.categorias ?? [];
  const q = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => (data?.productos ?? []).filter((p) => (!categoria || p.categoria === categoria) && (estado === 'todos' || (estado === 'activos') === p.active) && (!q || p.nombre.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q))), [data, categoria, estado, q]);
  const conteoCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of data?.productos ?? []) m.set(p.categoria ?? '', (m.get(p.categoria ?? '') ?? 0) + 1);
    return m;
  }, [data]);
  const activos = (data?.productos ?? []).filter((p) => p.active).length;

  return (
    <div className="flex flex-col gap-5">
      <ProductoDialog abierto={creando} categorias={categorias} categoriaInicial={categoria} onCerrar={() => setCreando(false)} onHecho={setAviso} />
      <ProductoDialog abierto={!!editando} producto={editando} categorias={categorias} categoriaInicial="" onCerrar={() => setEditando(null)} onHecho={setAviso} />
      <ConfirmarDialog
        abierto={!!eliminando}
        titulo={`Eliminar ${eliminando?.codigo ?? ''} - ${eliminando?.nombre ?? ''}`}
        destructiva
        accion="Eliminar"
        descripcion={eliminando?.uso ? <>Tiene {fmtEntero(eliminando.uso)} registros (etiquetas, órdenes, precios o clientes), así que no se borra: queda <b>inactivo</b> y deja de aparecer para elegirlo.</> : 'No tiene registros asociados: se borra definitivamente.'}
        onCerrar={() => setEliminando(null)}
        onConfirmar={async () => {
          if (!eliminando) return null;
          try {
            const r = await eliminar.mutateAsync(eliminando.id);
            setAviso(r.accion === 'eliminado' ? `Producto ${r.codigo} - ${r.nombre} eliminado.` : `Producto ${r.codigo} - ${r.nombre} inactivado (tiene ${fmtEntero(r.uso)} registros).`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar el producto.');
          }
        }}
      />
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Package className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Configuración · 13</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Productos</h1>
        </div>
        <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
        </button>
        <Button type="button" onClick={() => setCreando(true)} className="h-9 w-full sm:w-auto">
          <Plus /> Registrar producto
        </Button>
      </header>

      <Card className="flex flex-wrap items-end gap-3 p-3 sm:p-4">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
          <label htmlFor="filtro-categoria" className="inline-flex items-center gap-1">
            <Tags className="size-3.5" /> Categoría
          </label>
          <Combobox id="filtro-categoria" value={categoria} onChange={setCategoria} options={categorias.map((c) => ({ value: c.nombre, label: `${etiquetaCategoria(c)}${conteoCat.get(c.nombre) ? ` · ${conteoCat.get(c.nombre)}` : ''}` }))} placeholder="Todas las categorías" emptyText="Ninguna categoría coincide" className="w-full sm:w-[24rem]" />
        </div>
        <label className="relative block w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por código o producto…" aria-label="Buscar producto" className="pl-8" />
          {busqueda && (
            <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent">
              <X className="size-4" />
            </button>
          )}
        </label>
        <Select value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)} aria-label="Estado" className="w-36">
          <option value="todos">Todos</option>
          <option value="activos">Activos</option>
          <option value="inactivos">Inactivos</option>
        </Select>
        {(categoria || busqueda || estado !== 'todos') && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCategoria('');
              setBusqueda('');
              setEstado('todos');
            }}
            className="h-9"
          >
            <X /> Quitar filtros
          </Button>
        )}
        {data && (
          <p className="ml-auto text-xs text-muted-foreground">
            {fmtEntero(activos)} activos · {fmtEntero(data.productos.length - activos)} inactivos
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
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la lista de productos. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filtrados.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">{q || categoria || estado !== 'todos' ? 'Ningún producto coincide con el filtro.' : 'No hay productos registrados.'}</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th className="w-12">No.</th>
                  <th>Categoría</th>
                  <th>Código</th>
                  <th>Producto</th>
                  <th className="text-right">Etiquetas</th>
                  <th>Estado</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtrados.map((p, k) => (
                  <tr key={p.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !p.active && 'text-muted-foreground')}>
                    <td className="text-muted-foreground">{String(k + 1).padStart(3, '0')}</td>
                    <td className="max-w-72 truncate" title={p.categoria ?? ''}>
                      {p.categoria ?? <span className="text-amber-800">Sin categoría</span>}
                    </td>
                    <td className="font-semibold">{p.codigo}</td>
                    <td className="max-w-96 truncate font-medium" title={p.nombre}>
                      {p.nombre}
                    </td>
                    <td className="text-right">{p.etiquetas ? fmtEntero(p.etiquetas) : CELDA_VACIA}</td>
                    <td>
                      <Estado activo={p.active} />
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <button type="button" title="Editar información" aria-label={`Editar producto ${p.codigo}`} onClick={() => setEditando(p)} className={cn(botonIcono, 'size-9')}>
                          <SquarePen className="size-5" />
                        </button>
                        <button type="button" title={p.uso ? 'Inactivar' : 'Eliminar'} aria-label={`Eliminar producto ${p.codigo}`} onClick={() => setEliminando(p)} className={cn(botonIcono, 'size-9 hover:text-red-700')}>
                          <Trash2 className="size-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={4}>
                    {fmtEntero(filtrados.length)} {filtrados.length === 1 ? 'producto' : 'productos'}
                    {!categoria && ` · ${fmtEntero(new Set(filtrados.map((p) => p.categoria)).size)} categorías`}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filtrados.reduce((s, p) => s + p.etiquetas, 0))}</td>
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

function ProductoDialog({ abierto, producto, categorias, categoriaInicial, onCerrar, onHecho }: { abierto: boolean; producto?: Producto | null; categorias: CategoriaOpcion[]; categoriaInicial: string; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const guardar = useGuardarProducto();
  const [categoriaId, setCategoriaId] = useState('');
  const [codigo, setCodigo] = useState('');
  const [codigoTocado, setCodigoTocado] = useState(false);
  const [nombre, setNombre] = useState('');
  const [activo, setActivo] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const editando = !!producto;
  const siguiente = useSiguienteCodigo(abierto && !editando ? categoriaId : '');

  useEffect(() => {
    if (!abierto) return;
    const nombreCat = producto ? producto.categoria : categoriaInicial;
    setCategoriaId(categorias.find((c) => c.nombre === nombreCat)?.id ?? '');
    setCodigo(producto?.codigo ?? '');
    setCodigoTocado(false);
    setNombre(producto?.nombre ?? '');
    setActivo(producto?.active ?? true);
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  useEffect(() => {
    if (!editando && !codigoTocado && siguiente.data) setCodigo(siguiente.data.siguiente);
  }, [siguiente.data, editando, codigoTocado]);

  if (!abierto) return null;
  const cat = categorias.find((c) => c.id === categoriaId) ?? null;
  const codigoLimpio = codigo.trim().toUpperCase();
  const nombreLimpio = nombre.trim().replace(/\s+/g, ' ').toUpperCase();
  const cambios: { categoria?: string; codigo?: string; nombre?: string; active?: boolean } = {
    ...(cat && (!editando || cat.nombre !== producto.categoria) ? { categoria: cat.nombre } : {}),
    ...(!editando ? { codigo: codigoLimpio } : {}),
    ...(!editando || nombreLimpio !== producto.nombre ? { nombre: nombreLimpio } : {}),
    ...(editando && activo !== producto.active ? { active: activo } : {}),
  };
  const hayCambios = editando ? Object.keys(cambios).length > 0 : true;
  const puedeGuardar = !!cat && (editando || /^[A-Z0-9-]{1,20}$/.test(codigoLimpio)) && nombreLimpio.length >= 2 && hayCambios && !guardar.isPending;
  const opciones = categorias.filter((c) => c.active || c.id === categoriaId).map((c) => ({ value: c.id, label: `${etiquetaCategoria(c)}${!c.active ? ' (inactiva)' : ''}` }));

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r = await guardar.mutateAsync(editando ? { id: producto.id, ...cambios } : cambios);
      onHecho(editando ? `Producto ${r.codigo} - ${r.nombre} actualizado.` : `Producto ${r.codigo} - ${r.nombre} registrado en ${r.categoria}.`);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, editando ? 'No se pudo actualizar el producto.' : 'No se pudo registrar el producto.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="producto-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">{editando ? <SquarePen className="size-5" /> : <Plus className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <h2 id="producto-dialog-titulo" className="text-base font-semibold">
              {editando ? `Editar producto ${producto.codigo}` : 'Registrar producto'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{editando ? 'El código no se cambia: va en los códigos de barras de las etiquetas, los precios y las reglas de corte.' : 'Se propone el siguiente código de la categoría elegida; puedes escribir otro. Después de guardar, el código no se cambia.'}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={guardar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <Campo etiqueta="Categoría" htmlFor="pr-categoria" className="sm:col-span-4">
            <Combobox id="pr-categoria" value={categoriaId} onChange={setCategoriaId} options={opciones} placeholder="Escribe para buscar la categoría" emptyText="Ninguna categoría coincide" />
          </Campo>
          <Campo etiqueta="Código" htmlFor="pr-codigo">
            <Input
              id="pr-codigo"
              value={codigo}
              readOnly={editando}
              tabIndex={editando ? -1 : undefined}
              onChange={(e) => {
                setCodigoTocado(true);
                setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20));
              }}
              placeholder={siguiente.isFetching ? '…' : cat ? 'Escribe el código' : ''}
              autoComplete="off"
              className={cn('font-semibold', editando && bloqueado)}
              title={editando ? 'El código no se cambia' : 'Propuesto: el siguiente de la categoría; puedes escribir otro'}
            />
          </Campo>
          <Campo etiqueta="Producto" htmlFor="pr-nombre" className="sm:col-span-3">
            <Input id="pr-nombre" value={nombre} onChange={(e) => setNombre(e.target.value.toUpperCase())} placeholder="P. EJ. LOMO FINO SIN CORDON" autoComplete="off" autoFocus={editando} maxLength={160} />
          </Campo>
          {editando && (
            <Campo etiqueta="Estado" htmlFor="pr-estado" className="sm:col-span-4">
              <Select id="pr-estado" value={activo ? 'activo' : 'inactivo'} onChange={(e) => setActivo(e.target.value === 'activo')}>
                <option value="activo">Activo · se puede elegir en órdenes, etiquetado y despachos</option>
                <option value="inactivo">Inactivo · no aparece para elegirlo</option>
              </Select>
            </Campo>
          )}
          {editando && cat && cat.nombre !== producto.categoria && producto.etiquetas > 0 && <p className="text-xs text-amber-800 sm:col-span-4">El producto tiene {fmtEntero(producto.etiquetas)} etiquetas: el cambio de categoría aplica a los informes desde ahora.</p>}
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
            {editando ? 'Guardar cambios' : 'Registrar producto'}
          </Button>
        </div>
      </form>
    </div>
  );
}
