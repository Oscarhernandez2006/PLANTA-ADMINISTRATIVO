import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, LoaderCircle, Plus, Puzzle, RefreshCw, Search, Snowflake, SquarePen, Trash2, TriangleAlert, X } from 'lucide-react';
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
import { nombreCliente } from '@/features/clientes/api';
import { Aviso, CELDA_VACIA } from '@/features/clientes/comunes';

/* Configuración → 16. Piezas desposte y 16. Conservación (FrigoAPP): dos vistas de la misma
 * asignación cliente ↔ producto. Nivel 1: clientes (con cuántos productos tienen); nivel 2: los
 * productos del cliente con el "+" para asignar, el lápiz para editar y quitar. Piezas desposte
 * muestra/edita piezas por canal y unds por caja; Conservación REF/PLU/SKU, caducidad y
 * temperatura en refrigerado y congelado. El tipo sale de la categoría del producto. */

export const RUTA_PIEZAS_DESPOSTE = '/configuracion/piezas-desposte';
export const RUTA_CONSERVACION = '/configuracion/conservacion';
const BASE = '/configuracion/cliente-producto';
const KEY = ['configuracion', 'cliente-producto'] as const;
const TIPOS = ['MATERIA PRIMA', 'EN PROCESO', 'TERMINADO', 'SUBPRODUCTO'] as const;
type Tipo = (typeof TIPOS)[number];
type Vista = 'piezas' | 'conservacion';

const VISTAS: Record<Vista, { ruta: string; titulo: string; icono: typeof Puzzle; descripcion: string }> = {
  piezas: { ruta: RUTA_PIEZAS_DESPOSTE, titulo: 'Piezas desposte', icono: Puzzle, descripcion: 'Qué productos se le despostan a cada cliente, cuántas piezas salen por canal y cuántas unidades van por caja.' },
  conservacion: { ruta: RUTA_CONSERVACION, titulo: 'Conservación', icono: Snowflake, descripcion: 'Caducidad y temperatura de cada producto por cliente (refrigerado y congelado) y su REF/PLU/SKU: con esto se imprime la etiqueta.' },
};

interface ClienteFila {
  id: string;
  concepto: string;
  nit: string | null;
  productos: number;
  alertas: number;
}

interface Asignacion {
  productId: string;
  codigo: string;
  nombre: string;
  categoria: string | null;
  active: boolean;
  tipo: string;
  refPluSku: string | null;
  /** PLU propio del cliente (se edita en Configuración → Productos); null = código global. */
  plu: string | null;
  refrigeradoDias: number;
  refrigeradoTemp: string;
  congeladoDias: number;
  congeladoTemp: string;
  piezasPorCanal: number;
  undsPorCaja: number;
  asignadoAt: string;
  alerta: boolean;
}

interface Disponible {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string | null;
  tipoSugerido: Tipo;
}

interface Detalle {
  cliente: { id: string; concepto: string; nit: string | null; active: boolean };
  productos: Asignacion[];
  disponibles: Disponible[];
}

interface Datos {
  tipo?: Tipo;
  refPluSku?: string | null;
  refrigeradoDias?: number;
  refrigeradoTemp?: string;
  congeladoDias?: number;
  congeladoTemp?: string;
  piezasPorCanal?: number;
  undsPorCaja?: number;
}

const useClientesCP = () => useQuery({ queryKey: [...KEY, 'clientes'], queryFn: async () => (await api.get<ClienteFila[]>(`${BASE}/clientes`)).data, staleTime: 15_000 });
const useDetalleCP = (clienteId: string | undefined) => useQuery({ queryKey: [...KEY, 'cliente', clienteId], queryFn: async () => (await api.get<Detalle>(`${BASE}/clientes/${clienteId}/productos`)).data, enabled: !!clienteId, staleTime: 15_000 });

function useGuardarCP(clienteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ productId, nuevo, ...body }: { productId: string; nuevo: boolean } & Datos) => (nuevo ? (await api.post<Asignacion>(`${BASE}/clientes/${clienteId}/productos`, { productId, ...body })).data : (await api.patch<Asignacion>(`${BASE}/clientes/${clienteId}/productos/${productId}`, body)).data),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

function useQuitarCP(clienteId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (productId: string) => (await api.delete(`${BASE}/clientes/${clienteId}/productos/${productId}`)).data, onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
}

/* ── Nivel 1: clientes ── */

function ClientesCPPage({ vista }: { vista: Vista }) {
  const v = VISTAS[vista];
  const { data, isLoading, isFetching, isError, refetch } = useClientesCP();
  const [busqueda, setBusqueda] = useState('');
  const [soloConProductos, setSoloConProductos] = useState(false);
  const q = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => (data ?? []).filter((c) => (!soloConProductos || c.productos > 0) && (!q || c.concepto.toLowerCase().includes(q) || (c.nit ?? '').includes(q))), [data, q, soloConProductos]);
  const conProductos = (data ?? []).filter((c) => c.productos > 0).length;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <v.icono className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Configuración · 16</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{v.titulo}</h1>
        </div>
        <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
        </button>
      </header>
      <p className="-mt-2 text-sm text-muted-foreground">{v.descripcion} Elige el cliente para ver y editar sus productos.</p>

      <Card className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
        <label className="relative block w-full sm:w-[26rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por NIT o cliente…" aria-label="Buscar cliente" className="pl-8" />
          {busqueda && (
            <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent">
              <X className="size-4" />
            </button>
          )}
        </label>
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={soloConProductos} onChange={(e) => setSoloConProductos(e.target.checked)} className="size-4 accent-primary" />
          Solo con productos asignados
        </label>
        {data && (
          <p className="ml-auto text-xs text-muted-foreground">
            {fmtEntero(conProductos)} de {fmtEntero(data.length)} clientes con productos
          </p>
        )}
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la lista de clientes. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filtrados.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">Ningún cliente coincide con el filtro.</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th className="w-12">No.</th>
                  <th>Cliente</th>
                  <th className="text-right">Productos</th>
                  {vista === 'conservacion' && <th className="text-right">Con alerta</th>}
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtrados.map((c, k) => (
                  <tr key={c.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                    <td className="text-muted-foreground">{String(k + 1).padStart(2, '0')}</td>
                    <td className="max-w-[32rem] truncate font-medium">
                      <Link to={`${v.ruta}/${c.id}`} className="hover:underline">
                        {nombreCliente(c)}
                      </Link>
                    </td>
                    <td className="text-right">{c.productos ? fmtEntero(c.productos) : CELDA_VACIA}</td>
                    {vista === 'conservacion' && <td className={cn('text-right', c.alertas && 'font-semibold text-amber-700')}>{c.alertas ? fmtEntero(c.alertas) : CELDA_VACIA}</td>}
                    <td>
                      <Link to={`${v.ruta}/${c.id}`} title={`Productos de ${c.concepto}`} aria-label={`Abrir ${c.concepto}`} className={cn(botonIcono, 'inline-flex size-9')}>
                        <ChevronRight className="size-5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={2}>
                    {fmtEntero(filtrados.length)} {filtrados.length === 1 ? 'cliente' : 'clientes'}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filtrados.reduce((s, c) => s + c.productos, 0))}</td>
                  {vista === 'conservacion' && <td className="text-right tabular-nums">{fmtEntero(filtrados.reduce((s, c) => s + c.alertas, 0))}</td>}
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

/* ── Nivel 2: productos del cliente ── */

function ProductosCPPage({ vista }: { vista: Vista }) {
  const v = VISTAS[vista];
  const { clienteId = '' } = useParams<{ clienteId: string }>();
  const navigate = useNavigate();
  const { data, isLoading, isFetching, isError, refetch } = useDetalleCP(clienteId);
  const quitar = useQuitarCP(clienteId);
  const [busqueda, setBusqueda] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [editando, setEditando] = useState<Asignacion | null>(null);
  const [quitando, setQuitando] = useState<Asignacion | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const q = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => (data?.productos ?? []).filter((p) => !q || p.nombre.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q) || (p.refPluSku ?? '').toLowerCase().includes(q)), [data, q]);
  const otraVista = vista === 'piezas' ? VISTAS.conservacion : VISTAS.piezas;

  return (
    <div className="flex flex-col gap-5">
      {data && <AsignacionDialog abierto={agregando} vista={vista} clienteId={clienteId} cliente={data.cliente} disponibles={data.disponibles} onCerrar={() => setAgregando(false)} onHecho={setAviso} />}
      {data && <AsignacionDialog abierto={!!editando} vista={vista} clienteId={clienteId} cliente={data.cliente} asignacion={editando} disponibles={[]} onCerrar={() => setEditando(null)} onHecho={setAviso} />}
      <ConfirmarDialog
        abierto={!!quitando}
        titulo={`Quitar ${quitando?.codigo ?? ''} - ${quitando?.nombre ?? ''}`}
        destructiva
        accion="Quitar"
        descripcion={<>El producto deja de estar asignado a {data?.cliente.concepto}: se pierden sus piezas por canal, unidades por caja, REF/PLU y caducidades para este cliente. Las etiquetas ya impresas no cambian.</>}
        onCerrar={() => setQuitando(null)}
        onConfirmar={async () => {
          if (!quitando) return null;
          try {
            await quitar.mutateAsync(quitando.productId);
            setAviso(`Producto ${quitando.codigo} - ${quitando.nombre} quitado de ${data?.cliente.concepto}.`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo quitar el producto.');
          }
        }}
      />
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <v.icono className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Configuración · 16 · {v.titulo}</p>
          <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{data ? nombreCliente(data.cliente) : '…'}</h1>
        </div>
        <Button type="button" variant="outline" onClick={() => navigate(v.ruta)} className="h-9">
          <ArrowLeft /> Clientes
        </Button>
        <Button type="button" variant="outline" onClick={() => navigate(`${otraVista.ruta}/${clienteId}`)} className="h-9" title={`Ver ${otraVista.titulo.toLowerCase()} de este cliente`}>
          <otraVista.icono /> {otraVista.titulo}
        </Button>
        <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
        </button>
        <Button type="button" onClick={() => setAgregando(true)} className="h-9 w-full sm:w-auto" disabled={!data}>
          <Plus /> Agregar producto
        </Button>
      </header>

      <Card className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
        <label className="relative block w-full sm:w-[26rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder={vista === 'conservacion' ? 'Buscar por código, producto o REF/PLU…' : 'Buscar por código o producto…'} aria-label="Buscar producto" className="pl-8" />
          {busqueda && (
            <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent">
              <X className="size-4" />
            </button>
          )}
        </label>
        {data && vista === 'conservacion' && data.productos.some((p) => p.alerta) && (
          <p className="ml-auto inline-flex items-center gap-1.5 text-xs text-amber-800">
            <TriangleAlert className="size-4" /> {fmtEntero(data.productos.filter((p) => p.alerta).length)} con caducidad refrigerada en 0 o congelada menor que la refrigerada
          </p>
        )}
      </Card>

      <Aviso texto={aviso} onCerrar={() => setAviso(null)} />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError || !data ? (
          <p className="px-5 py-6 text-sm text-destructive">No se encontró el cliente o no se pudo cargar.</p>
        ) : filtrados.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {q ? 'Ningún producto coincide con la búsqueda.' : 'Este cliente no tiene productos asignados.'}{' '}
            {!q && (
              <button type="button" onClick={() => setAgregando(true)} className="font-semibold text-primary underline-offset-2 hover:underline">
                Agregar el primero
              </button>
            )}
          </p>
        ) : vista === 'piezas' ? (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th className="w-12">No.</th>
                  <th>Tipo</th>
                  <th>Código</th>
                  <th>Producto</th>
                  <th className="text-right">Piezas x canal</th>
                  <th className="text-right">Unds x caja</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtrados.map((p, k) => (
                  <tr key={p.productId} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !p.active && 'text-muted-foreground')}>
                    <td className="text-muted-foreground">{String(k + 1).padStart(2, '0')}</td>
                    <td>{p.tipo}</td>
                    <td className="font-semibold">{p.codigo}</td>
                    <td className="max-w-[28rem] truncate font-medium" title={`${p.nombre}${p.active ? '' : ' (producto inactivo)'}`}>
                      {p.nombre}
                      {!p.active && <span className="ml-2 text-xs">(inactivo)</span>}
                    </td>
                    <td className="text-right">{fmtEntero(p.piezasPorCanal)}</td>
                    <td className="text-right">{fmtEntero(p.undsPorCaja)}</td>
                    <td>
                      <Acciones p={p} onEditar={() => setEditando(p)} onQuitar={() => setQuitando(p)} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={7}>
                    {fmtEntero(filtrados.length)} {filtrados.length === 1 ? 'producto' : 'productos'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-1.5 [&>th]:font-semibold">
                  <th rowSpan={2} className="w-12">
                    No.
                  </th>
                  <th rowSpan={2}>Tipo</th>
                  <th rowSpan={2}>Código</th>
                  <th rowSpan={2}>Producto</th>
                  <th rowSpan={2}>PLU</th>
                  <th rowSpan={2}>Nombre para el cliente</th>
                  <th colSpan={2} className="border-l border-border text-center">
                    Refrigerado
                  </th>
                  <th colSpan={2} className="border-l border-border text-center">
                    Congelado
                  </th>
                  <th rowSpan={2} className="w-24" />
                </tr>
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-1.5 [&>th]:font-semibold">
                  <th className="border-l border-border text-right">Caducidad (días)</th>
                  <th>Temperatura</th>
                  <th className="border-l border-border text-right">Caducidad (días)</th>
                  <th>Temperatura</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtrados.map((p, k) => (
                  <tr key={p.productId} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !p.active && 'text-muted-foreground')}>
                    <td className="text-muted-foreground">{String(k + 1).padStart(2, '0')}</td>
                    <td>{p.tipo}</td>
                    <td className="font-semibold">{p.codigo}</td>
                    <td className="max-w-[22rem] truncate font-medium" title={p.nombre}>
                      {p.alerta && <TriangleAlert className="mr-1.5 inline size-4 text-amber-600" aria-label="Revisar caducidad" />}
                      {p.nombre}
                      {!p.active && <span className="ml-2 text-xs">(inactivo)</span>}
                    </td>
                    <td className="font-semibold" title="Se edita en Configuración → Productos">{p.plu ?? <span className="font-normal text-muted-foreground">{p.codigo}</span>}</td>
                    <td>{p.refPluSku ?? CELDA_VACIA}</td>
                    <td className={cn('border-l border-border text-right', p.refrigeradoDias === 0 && 'font-semibold text-amber-700')}>{fmtEntero(p.refrigeradoDias)}</td>
                    <td>{p.refrigeradoTemp}</td>
                    <td className={cn('border-l border-border text-right', p.congeladoDias > 0 && p.congeladoDias < p.refrigeradoDias && 'font-semibold text-amber-700')}>{fmtEntero(p.congeladoDias)}</td>
                    <td>{p.congeladoTemp}</td>
                    <td>
                      <Acciones p={p} onEditar={() => setEditando(p)} onQuitar={() => setQuitando(p)} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={11}>
                    {fmtEntero(filtrados.length)} {filtrados.length === 1 ? 'producto' : 'productos'}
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

function Acciones({ p, onEditar, onQuitar }: { p: Asignacion; onEditar: () => void; onQuitar: () => void }) {
  return (
    <div className="flex justify-end gap-1">
      <button type="button" title="Editar" aria-label={`Editar ${p.codigo}`} onClick={onEditar} className={cn(botonIcono, 'size-9')}>
        <SquarePen className="size-5" />
      </button>
      <button type="button" title="Quitar del cliente" aria-label={`Quitar ${p.codigo}`} onClick={onQuitar} className={cn(botonIcono, 'size-9 hover:text-red-700')}>
        <Trash2 className="size-5" />
      </button>
    </div>
  );
}

/* ── Agregar / Editar ── */

function AsignacionDialog({ abierto, vista, clienteId, cliente, asignacion, disponibles, onCerrar, onHecho }: { abierto: boolean; vista: Vista; clienteId: string; cliente: Detalle['cliente']; asignacion?: Asignacion | null; disponibles: Disponible[]; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const guardar = useGuardarCP(clienteId);
  const [productId, setProductId] = useState('');
  const [tipo, setTipo] = useState<Tipo>('MATERIA PRIMA');
  const [tipoTocado, setTipoTocado] = useState(false);
  const [piezas, setPiezas] = useState('1');
  const [unds, setUnds] = useState('1');
  const [ref, setRef] = useState('');
  const [refDias, setRefDias] = useState('0');
  const [refTemp, setRefTemp] = useState('0°C A 4°C');
  const [conDias, setConDias] = useState('0');
  const [conTemp, setConTemp] = useState('-18°C A -25°C');
  const [error, setError] = useState<string | null>(null);
  const editando = !!asignacion;

  useEffect(() => {
    if (!abierto) return;
    setProductId(asignacion?.productId ?? '');
    setTipo((asignacion?.tipo as Tipo) ?? 'MATERIA PRIMA');
    setTipoTocado(false);
    setPiezas(String(asignacion?.piezasPorCanal ?? 1));
    setUnds(String(asignacion?.undsPorCaja ?? 1));
    setRef(asignacion?.refPluSku ?? '');
    setRefDias(String(asignacion?.refrigeradoDias ?? 0));
    setRefTemp(asignacion?.refrigeradoTemp ?? '0°C A 4°C');
    setConDias(String(asignacion?.congeladoDias ?? 0));
    setConTemp(asignacion?.congeladoTemp ?? '-18°C A -25°C');
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  const elegido = disponibles.find((d) => d.id === productId) ?? null;
  // El tipo se sugiere por la categoría del producto mientras el usuario no lo cambie.
  useEffect(() => {
    if (!editando && elegido && !tipoTocado) setTipo(elegido.tipoSugerido);
  }, [elegido, editando, tipoTocado]);

  if (!abierto) return null;
  const n = (s: string) => (s.trim() === '' ? NaN : Number(s));
  const piezasN = n(piezas);
  const undsN = n(unds);
  const refDiasN = n(refDias);
  const conDiasN = n(conDias);
  const refLimpio = ref.trim() || null;
  const refTempLimpio = refTemp.trim();
  const conTempLimpio = conTemp.trim();
  const validos = Number.isInteger(piezasN) && piezasN >= 1 && Number.isInteger(undsN) && undsN >= 1 && Number.isInteger(refDiasN) && refDiasN >= 0 && Number.isInteger(conDiasN) && conDiasN >= 0 && !!refTempLimpio && !!conTempLimpio;
  const cambios: Datos = editando
    ? {
        ...(tipo !== asignacion.tipo ? { tipo } : {}),
        ...(piezasN !== asignacion.piezasPorCanal ? { piezasPorCanal: piezasN } : {}),
        ...(undsN !== asignacion.undsPorCaja ? { undsPorCaja: undsN } : {}),
        ...(refLimpio !== asignacion.refPluSku ? { refPluSku: refLimpio } : {}),
        ...(refDiasN !== asignacion.refrigeradoDias ? { refrigeradoDias: refDiasN } : {}),
        ...(refTempLimpio !== asignacion.refrigeradoTemp ? { refrigeradoTemp: refTempLimpio } : {}),
        ...(conDiasN !== asignacion.congeladoDias ? { congeladoDias: conDiasN } : {}),
        ...(conTempLimpio !== asignacion.congeladoTemp ? { congeladoTemp: conTempLimpio } : {}),
      }
    : { tipo, piezasPorCanal: piezasN, undsPorCaja: undsN, refPluSku: refLimpio, refrigeradoDias: refDiasN, refrigeradoTemp: refTempLimpio, congeladoDias: conDiasN, congeladoTemp: conTempLimpio };
  const puedeGuardar = validos && (editando ? Object.keys(cambios).length > 0 : !!productId) && !guardar.isPending;
  const alertaCad = refDiasN === 0 || (conDiasN > 0 && conDiasN < refDiasN);
  const producto = editando ? { codigo: asignacion.codigo, nombre: asignacion.nombre } : elegido;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r = await guardar.mutateAsync({ productId: editando ? asignacion.productId : productId, nuevo: !editando, ...cambios });
      onHecho(editando ? `Producto ${r.codigo} - ${r.nombre} actualizado para ${cliente.concepto}.` : `Producto ${r.codigo} - ${r.nombre} agregado a ${cliente.concepto}.`);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, editando ? 'No se pudo actualizar.' : 'No se pudo agregar el producto.'));
    }
  };

  const campoNum = (id: string, etiqueta: string, valor: string, poner: (v: string) => void, min: number, className?: string) => (
    <Campo etiqueta={etiqueta} htmlFor={id} className={className}>
      <Input id={id} inputMode="numeric" value={valor} onChange={(e) => poner(e.target.value.replace(/\D/g, '').slice(0, 5))} className="font-semibold tabular-nums" aria-invalid={!(Number.isInteger(n(valor)) && n(valor) >= min)} />
    </Campo>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="cp-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">{editando ? <SquarePen className="size-5" /> : <Plus className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <h2 id="cp-dialog-titulo" className="text-base font-semibold">
              {editando ? (vista === 'piezas' ? 'Editar piezas por canal' : 'Editar conservación') : vista === 'piezas' ? 'Agregar pieza de desposte' : 'Agregar conservación'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{vista === 'piezas' ? 'Piezas que salen por canal y unidades que van por caja o canastilla. La conservación del producto se edita en Conservación.' : 'Con la caducidad y la temperatura se imprime la fecha de vencimiento en la etiqueta. Las piezas por canal se editan en Piezas desposte.'}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={guardar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <Campo etiqueta="Cliente" htmlFor="cp-cliente" className="sm:col-span-4">
            <Input id="cp-cliente" readOnly tabIndex={-1} value={nombreCliente(cliente)} className={bloqueado} />
          </Campo>
          <Campo etiqueta="Producto" htmlFor="cp-producto" className="sm:col-span-3">
            {editando ? <Input id="cp-producto" readOnly tabIndex={-1} value={`${asignacion.codigo} - ${asignacion.nombre}`} className={bloqueado} title="El producto no se cambia; quita la fila y agrega otra" /> : <Combobox id="cp-producto" value={productId} onChange={setProductId} options={disponibles.map((d) => ({ value: d.id, label: `${d.codigo} - ${d.nombre}` }))} placeholder={disponibles.length ? 'Escribe el código o el nombre' : 'Todos los productos ya están asignados'} emptyText="Ningún producto coincide" />}
          </Campo>
          <Campo etiqueta="Tipo" htmlFor="cp-tipo">
            <Select
              id="cp-tipo"
              value={tipo}
              onChange={(e) => {
                setTipoTocado(true);
                setTipo(e.target.value as Tipo);
              }}
            >
              {TIPOS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Campo>
          {vista === 'piezas' ? (
            <>
              {campoNum('cp-piezas', 'Piezas x canal', piezas, setPiezas, 1, 'sm:col-span-2')}
              {campoNum('cp-unds', 'Unds x caja', unds, setUnds, 1, 'sm:col-span-2')}
            </>
          ) : (
            <>
              <Campo etiqueta="Nombre para el cliente (etiqueta)" htmlFor="cp-ref" className="sm:col-span-4">
                <Input id="cp-ref" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Referencia del producto en el sistema del cliente (opcional)" autoComplete="off" maxLength={60} />
              </Campo>
              {campoNum('cp-ref-dias', 'Refrigerado: caducidad (días)', refDias, setRefDias, 0, 'sm:col-span-2')}
              <Campo etiqueta="Refrigerado: temperatura (°C)" htmlFor="cp-ref-temp" className="sm:col-span-2">
                <Input id="cp-ref-temp" value={refTemp} onChange={(e) => setRefTemp(e.target.value.toUpperCase())} autoComplete="off" maxLength={40} />
              </Campo>
              {campoNum('cp-con-dias', 'Congelado: caducidad (días)', conDias, setConDias, 0, 'sm:col-span-2')}
              <Campo etiqueta="Congelado: temperatura (°C)" htmlFor="cp-con-temp" className="sm:col-span-2">
                <Input id="cp-con-temp" value={conTemp} onChange={(e) => setConTemp(e.target.value.toUpperCase())} autoComplete="off" maxLength={40} />
              </Campo>
              {alertaCad && (
                <p className="inline-flex items-start gap-1.5 text-xs text-amber-800 sm:col-span-4">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                  {refDiasN === 0 ? 'Con caducidad refrigerada en 0 la etiqueta vence el mismo día del empaque.' : 'La caducidad congelada es menor que la refrigerada; revisa los días.'}
                </p>
              )}
            </>
          )}
          {!editando && vista === 'piezas' && producto && <p className="text-xs text-muted-foreground sm:col-span-4">La conservación queda en 0 días hasta que la configures en Conservación.</p>}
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
            {editando ? 'Guardar cambios' : 'Agregar'}
          </Button>
        </div>
      </form>
    </div>
  );
}

export const PiezasDesposteClientesPage = () => <ClientesCPPage vista="piezas" />;
export const PiezasDesposteProductosPage = () => <ProductosCPPage vista="piezas" />;
export const ConservacionClientesPage = () => <ClientesCPPage vista="conservacion" />;
export const ConservacionProductosPage = () => <ProductosCPPage vista="conservacion" />;
