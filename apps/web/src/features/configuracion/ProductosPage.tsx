import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, LoaderCircle, Package, PackagePlus, Plus, RefreshCw, Search, SquarePen, Tags, Trash2, Unlink, Users, X } from 'lucide-react';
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
 * registros; si tiene, inactiva.
 *
 * Con un cliente elegido la lista pasa a ser SUS productos: los que puede etiquetar la estación,
 * con el PLU y el nombre con que él los conoce. Ese PLU (y nombre) es lo que imprimen las
 * etiquetas ZPL de desposte y acondicionamiento y lo que muestran sus informes; si están vacíos
 * sale el código y nombre globales (Agropecuaria Santacruz: PLU = código). Desde aquí se agregan
 * productos del catálogo al cliente con su PLU, se registra un producto nuevo directo al cliente,
 * se edita el PLU/nombre y se quita del cliente. */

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
  clientes: number;
}

interface ProductoCliente {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string | null;
  active: boolean;
  creadoAt: string;
  plu: string | null;
  nombreCliente: string | null;
  tipo: string;
  asignadoAt: string;
  etiquetas: number;
}

interface ClienteOpcion {
  id: string;
  concepto: string;
  nit: string | null;
  productos: number;
  conPlu: number;
}

interface Lista {
  categorias: CategoriaOpcion[];
  productos: Producto[];
}

interface ListaCliente {
  cliente: { id: string; concepto: string; nit: string | null; active: boolean };
  categorias: CategoriaOpcion[];
  productos: ProductoCliente[];
  disponibles: { id: string; codigo: string; nombre: string; categoria: string | null }[];
}

type Fila = (Producto & { plu?: undefined; nombreCliente?: undefined }) | ProductoCliente;

const useProductos = (activo: boolean) => useQuery({ queryKey: KEY, queryFn: async () => (await api.get<Lista>(BASE)).data, staleTime: 15_000, enabled: activo });
const useClientes = () => useQuery({ queryKey: [...KEY, 'clientes'], queryFn: async () => (await api.get<ClienteOpcion[]>(`${BASE}/clientes`)).data, staleTime: 15_000 });
const useProductosCliente = (clienteId: string) => useQuery({ queryKey: [...KEY, 'cliente', clienteId], queryFn: async () => (await api.get<ListaCliente>(`${BASE}/clientes/${clienteId}`)).data, staleTime: 15_000, enabled: !!clienteId });
const useSiguienteCodigo = (categoriaId: string) => useQuery({ queryKey: [...KEY, 'siguiente', categoriaId], queryFn: async () => (await api.get<{ siguiente: string }>(`${BASE}/siguiente-codigo`, { params: { categoria: categoriaId } })).data, enabled: !!categoriaId, staleTime: 0 });

function useInvalidar() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ['configuracion'] });
}

function useGuardarProducto() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id?: string; categoria?: string; codigo?: string; nombre?: string; active?: boolean; clienteId?: string; plu?: string; nombreCliente?: string }) => (id ? (await api.patch<Producto>(`${BASE}/${id}`, body)).data : (await api.post<Producto>(BASE, body)).data),
    onSuccess: invalidar,
  });
}

function useEliminarProducto() {
  const invalidar = useInvalidar();
  return useMutation({ mutationFn: async (id: string) => (await api.delete<{ accion: 'eliminado' | 'inactivado'; codigo: string; nombre: string; uso: number }>(`${BASE}/${id}`)).data, onSuccess: invalidar });
}

function useAgregarACliente(clienteId: string) {
  const invalidar = useInvalidar();
  return useMutation({ mutationFn: async (items: { productId: string; plu?: string; nombreCliente?: string }[]) => (await api.post<{ agregados: number; omitidos: number }>(`${BASE}/clientes/${clienteId}`, { items })).data, onSuccess: invalidar });
}

function useEditarDeCliente(clienteId: string) {
  const invalidar = useInvalidar();
  return useMutation({ mutationFn: async ({ productId, ...body }: { productId: string; plu?: string; nombreCliente?: string }) => (await api.patch<{ plu: string | null; nombreCliente: string | null; codigo: string; nombre: string }>(`${BASE}/clientes/${clienteId}/${productId}`, body)).data, onSuccess: invalidar });
}

function useQuitarDeCliente(clienteId: string) {
  const invalidar = useInvalidar();
  return useMutation({ mutationFn: async (productId: string) => (await api.delete(`${BASE}/clientes/${clienteId}/${productId}`)).data, onSuccess: invalidar });
}

const etiquetaCategoria = (c: CategoriaOpcion) => `${c.codigo.padStart(2, '0')} - ${c.nombre}`;
const etiquetaCliente = (c: ClienteOpcion) => `${c.nit ?? 'SIN NIT'} - ${c.concepto} · ${fmtEntero(c.productos)} ${c.productos === 1 ? 'producto' : 'productos'}`;
const normaliza = (s: string) => s.toLowerCase();

export function ProductosPage() {
  const [params, setParams] = useSearchParams();
  const clienteId = params.get('cliente') ?? '';
  const setClienteId = (id: string) => setParams(id ? { cliente: id } : {}, { replace: true });
  const clientes = useClientes();
  const catalogo = useProductos(!clienteId);
  const delCliente = useProductosCliente(clienteId);
  const consulta = clienteId ? delCliente : catalogo;
  const { isLoading, isFetching, isError, refetch } = consulta;
  const eliminar = useEliminarProducto();
  const quitar = useQuitarDeCliente(clienteId);
  const [categoria, setCategoria] = useState('');
  const [estado, setEstado] = useState<'todos' | 'activos' | 'inactivos'>('todos');
  const [busqueda, setBusqueda] = useState('');
  const [creando, setCreando] = useState(false);
  const [agregando, setAgregando] = useState(false);
  const [editando, setEditando] = useState<Producto | null>(null);
  const [editandoCliente, setEditandoCliente] = useState<ProductoCliente | null>(null);
  const [eliminando, setEliminando] = useState<Producto | null>(null);
  const [quitando, setQuitando] = useState<ProductoCliente | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cliente = clienteId ? delCliente.data?.cliente ?? null : null;
  const clienteOpcion = (clientes.data ?? []).find((c) => c.id === clienteId) ?? null;
  const categorias = (clienteId ? delCliente.data?.categorias : catalogo.data?.categorias) ?? [];
  const filas: Fila[] = (clienteId ? delCliente.data?.productos : catalogo.data?.productos) ?? [];
  const q = normaliza(busqueda.trim());
  const filtrados = useMemo(() => filas.filter((p) => (!categoria || p.categoria === categoria) && (estado === 'todos' || (estado === 'activos') === p.active) && (!q || normaliza(p.nombre).includes(q) || normaliza(p.codigo).includes(q) || normaliza(p.plu ?? '').includes(q) || normaliza(p.nombreCliente ?? '').includes(q))), [filas, categoria, estado, q]);
  const conteoCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of filas) m.set(p.categoria ?? '', (m.get(p.categoria ?? '') ?? 0) + 1);
    return m;
  }, [filas]);
  const activos = filas.filter((p) => p.active).length;
  const conPlu = clienteId ? (filas as ProductoCliente[]).filter((p) => p.plu).length : 0;
  const hayFiltro = !!(categoria || busqueda || estado !== 'todos');

  return (
    <div className="flex flex-col gap-5">
      <ProductoDialog abierto={creando} categorias={categorias} categoriaInicial={categoria} cliente={cliente} onCerrar={() => setCreando(false)} onHecho={setAviso} />
      <ProductoDialog abierto={!!editando} producto={editando} categorias={categorias} categoriaInicial="" cliente={null} onCerrar={() => setEditando(null)} onHecho={setAviso} />
      {cliente && delCliente.data && <AgregarDialog abierto={agregando} clienteId={cliente.id} clienteNombre={cliente.concepto} disponibles={delCliente.data.disponibles} onCerrar={() => setAgregando(false)} onHecho={setAviso} />}
      {cliente && <ProductoClienteDialog abierto={!!editandoCliente} clienteId={cliente.id} clienteNombre={cliente.concepto} producto={editandoCliente} onCerrar={() => setEditandoCliente(null)} onHecho={setAviso} />}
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
      <ConfirmarDialog
        abierto={!!quitando}
        titulo={`Quitar ${quitando?.codigo ?? ''} - ${quitando?.nombre ?? ''} de ${cliente?.concepto ?? ''}`}
        destructiva
        accion="Quitar del cliente"
        descripcion={
          <>
            El producto sigue en el catálogo, pero {cliente?.concepto} ya no lo tendrá para etiquetar y se pierden su PLU, nombre, caducidades y piezas por canal para este cliente.
            {quitando?.etiquetas ? <> Las {fmtEntero(quitando.etiquetas)} etiquetas ya impresas no cambian.</> : null}
          </>
        }
        onCerrar={() => setQuitando(null)}
        onConfirmar={async () => {
          if (!quitando) return null;
          try {
            await quitar.mutateAsync(quitando.id);
            setAviso(`Producto ${quitando.codigo} - ${quitando.nombre} quitado de ${cliente?.concepto}.`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo quitar el producto del cliente.');
          }
        }}
      />

      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Package className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Configuración · 13</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{cliente ? `Productos de ${cliente.concepto}` : 'Productos'}</h1>
        </div>
        <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
        </button>
        {cliente && (
          <Button type="button" variant="outline" onClick={() => setAgregando(true)} className="h-9 w-full sm:w-auto">
            <PackagePlus /> Agregar del catálogo
          </Button>
        )}
        <Button type="button" onClick={() => setCreando(true)} className="h-9 w-full sm:w-auto">
          <Plus /> Registrar producto
        </Button>
      </header>

      <Card className="flex flex-wrap items-end gap-3 p-3 sm:p-4">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
          <label htmlFor="filtro-cliente" className="inline-flex items-center gap-1">
            <Users className="size-3.5" /> Cliente
          </label>
          <Combobox
            id="filtro-cliente"
            value={clienteId}
            onChange={(id) => {
              setClienteId(id);
              setCategoria('');
            }}
            options={(clientes.data ?? []).map((c) => ({ value: c.id, label: etiquetaCliente(c) }))}
            placeholder={clientes.isLoading ? 'Cargando clientes…' : 'Catálogo general · escribe para elegir un cliente'}
            emptyText="Ningún cliente coincide"
            className="w-full sm:w-[26rem]"
          />
        </div>
        <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
          <label htmlFor="filtro-categoria" className="inline-flex items-center gap-1">
            <Tags className="size-3.5" /> Categoría
          </label>
          <Combobox id="filtro-categoria" value={categoria} onChange={setCategoria} options={categorias.map((c) => ({ value: c.nombre, label: `${etiquetaCategoria(c)}${conteoCat.get(c.nombre) ? ` · ${conteoCat.get(c.nombre)}` : ''}` }))} placeholder="Todas las categorías" emptyText="Ninguna categoría coincide" className="w-full sm:w-[22rem]" />
        </div>
        <label className="relative block w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder={cliente ? 'Código, PLU o nombre…' : 'Buscar por código o producto…'} aria-label="Buscar producto" className="pl-8" />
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
        {hayFiltro && (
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
        {consulta.data && (
          <p className="ml-auto text-xs text-muted-foreground">
            {fmtEntero(activos)} activos · {fmtEntero(filas.length - activos)} inactivos
            {cliente && <> · {fmtEntero(conPlu)} con PLU propio</>}
          </p>
        )}
      </Card>

      {cliente && (
        <p className="-mt-2 text-xs text-muted-foreground">
          Las etiquetas ZPL y los informes de {cliente.concepto} imprimen el <b>PLU</b> y el <b>nombre para el cliente</b>; si están vacíos sale el código y nombre del catálogo.
        </p>
      )}

      <Aviso texto={aviso} onCerrar={() => setAviso(null)} />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la lista de productos. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filtrados.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-muted-foreground">
            {hayFiltro ? 'Ningún producto coincide con el filtro.' : cliente ? <>{cliente.concepto} no tiene productos. Agrégalos del catálogo o registra uno nuevo.</> : 'No hay productos registrados.'}
          </div>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th className="w-12">No.</th>
                  <th>Categoría</th>
                  <th>Código</th>
                  <th>Producto</th>
                  {cliente ? (
                    <>
                      <th>PLU</th>
                      <th>Nombre para el cliente</th>
                    </>
                  ) : (
                    <th className="text-right">Clientes</th>
                  )}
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
                    {cliente ? (
                      <>
                        <td className="font-semibold">{p.plu || <span className="font-normal text-muted-foreground" title="Sin PLU propio: imprime el código">{p.codigo}</span>}</td>
                        <td className="max-w-96 truncate" title={p.nombreCliente ?? ''}>
                          {p.nombreCliente || CELDA_VACIA}
                        </td>
                      </>
                    ) : (
                      <td className="text-right">{(p as Producto).clientes ? fmtEntero((p as Producto).clientes) : CELDA_VACIA}</td>
                    )}
                    <td className="text-right">{p.etiquetas ? fmtEntero(p.etiquetas) : CELDA_VACIA}</td>
                    <td>
                      <Estado activo={p.active} />
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        {cliente ? (
                          <>
                            <button type="button" title="Editar PLU y nombre para el cliente" aria-label={`Editar PLU de ${p.codigo}`} onClick={() => setEditandoCliente(p as ProductoCliente)} className={cn(botonIcono, 'size-9')}>
                              <SquarePen className="size-5" />
                            </button>
                            <button type="button" title="Quitar del cliente" aria-label={`Quitar ${p.codigo} del cliente`} onClick={() => setQuitando(p as ProductoCliente)} className={cn(botonIcono, 'size-9 hover:text-red-700')}>
                              <Unlink className="size-5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button type="button" title="Editar información" aria-label={`Editar producto ${p.codigo}`} onClick={() => setEditando(p as Producto)} className={cn(botonIcono, 'size-9')}>
                              <SquarePen className="size-5" />
                            </button>
                            <button type="button" title={(p as Producto).uso ? 'Inactivar' : 'Eliminar'} aria-label={`Eliminar producto ${p.codigo}`} onClick={() => setEliminando(p as Producto)} className={cn(botonIcono, 'size-9 hover:text-red-700')}>
                              <Trash2 className="size-5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={cliente ? 6 : 5}>
                    {fmtEntero(filtrados.length)} {filtrados.length === 1 ? 'producto' : 'productos'}
                    {!categoria && ` · ${fmtEntero(new Set(filtrados.map((p) => p.categoria)).size)} categorías`}
                    {cliente && ` · ${fmtEntero((filtrados as ProductoCliente[]).filter((p) => p.plu).length)} con PLU propio`}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filtrados.reduce((s, p) => s + p.etiquetas, 0))}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
      {clienteOpcion && !clienteOpcion.productos && !isLoading && <p className="sr-only">Cliente sin productos</p>}
    </div>
  );
}

const PLU_RE = /^[A-Z0-9.-]{0,30}$/;
const limpiarPlu = (v: string) => v.toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 30);

function ProductoDialog({ abierto, producto, categorias, categoriaInicial, cliente, onCerrar, onHecho }: { abierto: boolean; producto?: Producto | null; categorias: CategoriaOpcion[]; categoriaInicial: string; cliente: { id: string; concepto: string } | null; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const guardar = useGuardarProducto();
  const [categoriaId, setCategoriaId] = useState('');
  const [codigo, setCodigo] = useState('');
  const [codigoTocado, setCodigoTocado] = useState(false);
  const [nombre, setNombre] = useState('');
  const [plu, setPlu] = useState('');
  const [nombreCliente, setNombreCliente] = useState('');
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
    setPlu('');
    setNombreCliente('');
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
  const nombreClienteLimpio = nombreCliente.trim().replace(/\s+/g, ' ').toUpperCase();
  const cambios: { categoria?: string; codigo?: string; nombre?: string; active?: boolean; clienteId?: string; plu?: string; nombreCliente?: string } = {
    ...(cat && (!editando || cat.nombre !== producto.categoria) ? { categoria: cat.nombre } : {}),
    ...(!editando ? { codigo: codigoLimpio } : {}),
    ...(!editando || nombreLimpio !== producto.nombre ? { nombre: nombreLimpio } : {}),
    ...(editando && activo !== producto.active ? { active: activo } : {}),
    ...(!editando && cliente ? { clienteId: cliente.id, plu: plu.trim(), nombreCliente: nombreClienteLimpio } : {}),
  };
  const hayCambios = editando ? Object.keys(cambios).length > 0 : true;
  const puedeGuardar = !!cat && (editando || /^[A-Z0-9-]{1,20}$/.test(codigoLimpio)) && nombreLimpio.length >= 2 && PLU_RE.test(plu) && hayCambios && !guardar.isPending;
  const opciones = categorias.filter((c) => c.active || c.id === categoriaId).map((c) => ({ value: c.id, label: `${etiquetaCategoria(c)}${!c.active ? ' (inactiva)' : ''}` }));

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r = await guardar.mutateAsync(editando ? { id: producto.id, ...cambios } : cambios);
      onHecho(editando ? `Producto ${r.codigo} - ${r.nombre} actualizado.` : cliente ? `Producto ${r.codigo} - ${r.nombre} registrado y agregado a ${cliente.concepto}${plu.trim() ? ` con PLU ${plu.trim()}` : ''}.` : `Producto ${r.codigo} - ${r.nombre} registrado en ${r.categoria}.`);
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
              {editando ? `Editar producto ${producto.codigo}` : cliente ? `Registrar producto para ${cliente.concepto}` : 'Registrar producto'}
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
          {!editando && cliente && (
            <>
              <Campo etiqueta={`PLU de ${cliente.concepto}`} htmlFor="pr-plu">
                <Input id="pr-plu" value={plu} onChange={(e) => setPlu(limpiarPlu(e.target.value))} placeholder="Opcional" autoComplete="off" className="font-semibold" title="Vacío: la etiqueta imprime el código" />
              </Campo>
              <Campo etiqueta="Nombre para el cliente" htmlFor="pr-nombre-cliente" className="sm:col-span-3">
                <Input id="pr-nombre-cliente" value={nombreCliente} onChange={(e) => setNombreCliente(e.target.value.toUpperCase())} placeholder="Opcional · vacío: el mismo nombre del producto" autoComplete="off" maxLength={60} />
              </Campo>
            </>
          )}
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

/** PLU y nombre con que el cliente ve un producto que ya tiene. */
function ProductoClienteDialog({ abierto, clienteId, clienteNombre, producto, onCerrar, onHecho }: { abierto: boolean; clienteId: string; clienteNombre: string; producto: ProductoCliente | null; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const editar = useEditarDeCliente(clienteId);
  const [plu, setPlu] = useState('');
  const [nombreCliente, setNombreCliente] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setPlu(producto?.plu ?? '');
    setNombreCliente(producto?.nombreCliente ?? '');
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !editar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto || !producto) return null;
  const pluLimpio = plu.trim();
  const nombreLimpio = nombreCliente.trim().replace(/\s+/g, ' ').toUpperCase();
  const cambios = { ...(pluLimpio !== (producto.plu ?? '') ? { plu: pluLimpio } : {}), ...(nombreLimpio !== (producto.nombreCliente ?? '') ? { nombreCliente: nombreLimpio } : {}) };
  const puedeGuardar = Object.keys(cambios).length > 0 && PLU_RE.test(pluLimpio) && !editar.isPending;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r = await editar.mutateAsync({ productId: producto.id, ...cambios });
      onHecho(`${r.codigo} - ${r.nombre}: ${clienteNombre} lo ve como ${r.plu ?? r.codigo} - ${r.nombreCliente ?? r.nombre}.`);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el PLU.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !editar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="plu-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <SquarePen className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="plu-dialog-titulo" className="text-base font-semibold">
              {producto.codigo} - {producto.nombre}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Cómo lo ve {clienteNombre} en sus etiquetas e informes. Vacío = el código y nombre del catálogo.{producto.etiquetas ? ` Las ${fmtEntero(producto.etiquetas)} etiquetas ya impresas no cambian.` : ''}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={editar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <Campo etiqueta="PLU" htmlFor="plu-plu">
            <Input id="plu-plu" value={plu} onChange={(e) => setPlu(limpiarPlu(e.target.value))} placeholder={producto.codigo} autoComplete="off" autoFocus className="font-semibold" />
          </Campo>
          <Campo etiqueta="Nombre para el cliente" htmlFor="plu-nombre" className="sm:col-span-3">
            <Input id="plu-nombre" value={nombreCliente} onChange={(e) => setNombreCliente(e.target.value.toUpperCase())} placeholder={producto.nombre} autoComplete="off" maxLength={60} />
          </Campo>
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-4">
              {error}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={editar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {editar.isPending && <LoaderCircle className="animate-spin" />}
            Guardar
          </Button>
        </div>
      </form>
    </div>
  );
}

const MAX_VISIBLES = 150;

/** Agregar al cliente productos del catálogo que aún no tiene, cada uno con su PLU y nombre. */
function AgregarDialog({ abierto, clienteId, clienteNombre, disponibles, onCerrar, onHecho }: { abierto: boolean; clienteId: string; clienteNombre: string; disponibles: ListaCliente['disponibles']; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const agregar = useAgregarACliente(clienteId);
  const [busqueda, setBusqueda] = useState('');
  const [seleccion, setSeleccion] = useState<Map<string, { plu: string; nombreCliente: string }>>(new Map());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setBusqueda('');
    setSeleccion(new Map());
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !agregar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  const q = normaliza(busqueda.trim());
  const filtrados = useMemo(() => disponibles.filter((p) => !q || normaliza(p.nombre).includes(q) || normaliza(p.codigo).includes(q)), [disponibles, q]);
  if (!abierto) return null;
  const visibles = filtrados.slice(0, MAX_VISIBLES);
  const pluInvalido = [...seleccion.values()].some((s) => !PLU_RE.test(s.plu.trim()));
  const puedeGuardar = seleccion.size > 0 && !pluInvalido && !agregar.isPending;

  const alternar = (id: string) =>
    setSeleccion((s) => {
      const n = new Map(s);
      if (n.has(id)) n.delete(id);
      else n.set(id, { plu: '', nombreCliente: '' });
      return n;
    });
  const cambiar = (id: string, campo: 'plu' | 'nombreCliente', valor: string) =>
    setSeleccion((s) => {
      const n = new Map(s);
      const actual = n.get(id) ?? { plu: '', nombreCliente: '' };
      n.set(id, { ...actual, [campo]: valor });
      return n;
    });

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r = await agregar.mutateAsync([...seleccion].map(([productId, s]) => ({ productId, plu: s.plu.trim(), nombreCliente: s.nombreCliente.trim().replace(/\s+/g, ' ').toUpperCase() })));
      onHecho(`${fmtEntero(r.agregados)} ${r.agregados === 1 ? 'producto agregado' : 'productos agregados'} a ${clienteNombre}${r.omitidos ? ` (${fmtEntero(r.omitidos)} ya los tenía)` : ''}.`);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron agregar los productos.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !agregar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="agregar-dialog-titulo" className="flex max-h-full w-full max-w-3xl flex-col rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-start gap-3 p-4 pb-0 sm:p-5 sm:pb-0">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <PackagePlus className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="agregar-dialog-titulo" className="text-base font-semibold">
              Agregar productos a {clienteNombre}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Marca los productos del catálogo y escribe el PLU y el nombre con que el cliente los conoce (opcionales: vacío imprime el código y nombre del catálogo).</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={agregar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="px-4 pt-3 sm:px-5">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por código o producto…" aria-label="Buscar en el catálogo" autoFocus className="pl-8" />
          </label>
        </div>
        <div className="scrollbar-app mx-4 mt-3 min-h-0 flex-1 overflow-y-auto rounded-md border border-border sm:mx-5">
          {disponibles.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">{clienteNombre} ya tiene todos los productos activos del catálogo.</p>
          ) : visibles.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Ningún producto del catálogo coincide. Si no existe, regístralo con "Registrar producto".</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {visibles.map((p) => {
                const sel = seleccion.get(p.id);
                return (
                  <li key={p.id} className={cn('flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center', sel && 'bg-primary/5')}>
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input type="checkbox" checked={!!sel} onChange={() => alternar(p.id)} className="size-4 accent-primary" />
                      <span className="w-16 shrink-0 font-semibold tabular-nums">{p.codigo}</span>
                      <span className="min-w-0 flex-1 truncate font-medium" title={p.nombre}>
                        {p.nombre}
                      </span>
                    </label>
                    {sel && (
                      <div className="grid grid-cols-[7rem_1fr] gap-2 sm:w-[26rem]">
                        <Input value={sel.plu} onChange={(e) => cambiar(p.id, 'plu', limpiarPlu(e.target.value))} placeholder="PLU" aria-label={`PLU de ${p.codigo}`} className="h-8 font-semibold" />
                        <Input value={sel.nombreCliente} onChange={(e) => cambiar(p.id, 'nombreCliente', e.target.value.toUpperCase())} placeholder="Nombre para el cliente" aria-label={`Nombre para el cliente de ${p.codigo}`} maxLength={60} className="h-8" />
                      </div>
                    )}
                  </li>
                );
              })}
              {filtrados.length > MAX_VISIBLES && <li className="px-3 py-2 text-xs text-muted-foreground">Mostrando {MAX_VISIBLES} de {fmtEntero(filtrados.length)}. Sigue escribiendo para filtrar.</li>}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 p-4 sm:p-5">
          <p className="mr-auto text-sm text-muted-foreground">
            {seleccion.size ? (
              <>
                <Check className="mr-1 inline size-4 text-primary" />
                {fmtEntero(seleccion.size)} {seleccion.size === 1 ? 'seleccionado' : 'seleccionados'}
              </>
            ) : (
              `${fmtEntero(disponibles.length)} disponibles`
            )}
          </p>
          {error && (
            <p role="alert" className="basis-full text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <Button type="button" variant="outline" onClick={onCerrar} disabled={agregar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {agregar.isPending && <LoaderCircle className="animate-spin" />}
            Agregar {seleccion.size > 1 ? `${fmtEntero(seleccion.size)} productos` : 'producto'}
          </Button>
        </div>
      </form>
    </div>
  );
}
