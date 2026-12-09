import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { LoaderCircle, Plus, RefreshCw, SquarePen, Users, Warehouse, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo } from '@/features/ordenes-beneficio/campos';
import { RUTA_GENERAL_BODEGAS } from './api';
import { RUTA_GENERAL_CANALES } from './canales-api';

/* 08B Inventario → 01.8 Bodegas: la "Lista de bodegas" de FrigoAPP (código, bodega) organizada
 * por cliente: filtro por cliente, el cliente dueño en cada fila, lo que tiene en existencia, el
 * "+" para crear la bodega de un cliente y el lápiz para editarla (nombre y estado). La bodega no
 * cambia de cliente: lo que hay adentro es de él. */

export const RUTA_BODEGAS = '/inventario/bodegas';
const BASE = '/inventario/bodegas';

interface Bodega {
  id: string;
  code: number;
  nombre: string;
  active: boolean;
  creadaAt: string;
  actualizadaAt: string;
  cliente: { id: string; nit: string | null; concepto: string; active: boolean };
  uso: { etiquetas: number; canales: number } | null;
}

interface Lista {
  siguienteCodigo: number;
  clientes: { id: string; nit: string | null; concepto: string; bodegas: number }[];
  bodegas: Bodega[];
}

const useBodegas = (clienteId: string) =>
  useQuery({ queryKey: ['inventario', 'bodegas', clienteId], queryFn: async () => (await api.get<Lista>(BASE, { params: { cliente: clienteId || undefined } })).data, staleTime: 15_000 });

function useGuardarBodega() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id?: string; clienteId?: string; nombre?: string; code?: number; active?: boolean }): Promise<Bodega & { canalesRenombradas?: number }> => {
      const { id, ...body } = input;
      return id ? (await api.patch<Bodega & { canalesRenombradas?: number }>(`${BASE}/${id}`, body)).data : (await api.post<Bodega>(BASE, body)).data;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['inventario'] }),
  });
}

const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Bogota' }).format(new Date(iso));

export function BodegasPage() {
  const [clienteId, setClienteId] = useState('');
  const { data, isLoading, isFetching, isError, refetch } = useBodegas(clienteId);
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<Bodega | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const cerrarCrear = useCallback(() => setCreando(false), []);
  const cerrarEditar = useCallback(() => setEditando(null), []);
  const bodegas = data?.bodegas ?? [];
  const clientes = data?.clientes ?? [];

  return (
    <div className="flex flex-col gap-5">
      <BodegaDialog abierto={creando} clientes={clientes} clienteInicial={clienteId} siguienteCodigo={data?.siguienteCodigo ?? null} onCerrar={cerrarCrear} onHecho={(m) => setAviso(m)} />
      <BodegaDialog abierto={!!editando} bodega={editando} clientes={clientes} clienteInicial="" siguienteCodigo={null} onCerrar={cerrarEditar} onHecho={(m) => setAviso(m)} />
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Warehouse className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Inventario</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Bodegas por cliente</h1>
        </div>
        <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
        </button>
        <Button type="button" onClick={() => setCreando(true)} className="h-9 w-full sm:w-auto">
          <Plus /> Nueva bodega
        </Button>
      </header>

      <Card className="p-3 sm:p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor="filtro-cliente-bodegas" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente-bodegas" value={clienteId} onChange={setClienteId} options={clientes.map((c) => ({ value: c.id, label: `${c.nit ?? 'SIN NIT'} - ${c.concepto}${c.bodegas ? ` · ${c.bodegas} ${c.bodegas === 1 ? 'bodega' : 'bodegas'}` : ''}` }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-[28rem]" />
          </div>
          {clienteId && (
            <Button type="button" variant="outline" onClick={() => setClienteId('')} className="h-9">
              <X /> Quitar filtro
            </Button>
          )}
        </div>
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
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las bodegas. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : bodegas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {clienteId ? 'Este cliente no tiene bodegas todavía.' : 'No hay bodegas registradas.'}{' '}
            <button type="button" onClick={() => setCreando(true)} className="font-semibold text-primary underline-offset-2 hover:underline">
              Crear la primera
            </button>
            .
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th className="w-12" />
                  <th>Código</th>
                  <th>Bodega</th>
                  <th>Cliente</th>
                  <th className="text-right">Empaques</th>
                  <th className="text-right">Canales</th>
                  <th>Estado</th>
                  <th>Creada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bodegas.map((b) => (
                  <tr key={b.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !b.active && 'text-muted-foreground')}>
                    <td>
                      <button type="button" title="Editar bodega" aria-label={`Editar bodega ${b.nombre}`} onClick={() => setEditando(b)} className={cn(botonIcono, 'size-9')}>
                        <SquarePen className="size-5" />
                      </button>
                    </td>
                    <td className="font-semibold">{String(b.code).padStart(3, '0')}</td>
                    <td className="font-medium">{b.nombre}</td>
                    <td className="max-w-72 truncate" title={b.cliente.concepto}>
                      {b.cliente.nit ? `${b.cliente.nit} - ` : ''}
                      {b.cliente.concepto}
                      {!b.cliente.active && <span className="ml-2 text-xs">(cliente inactivo)</span>}
                    </td>
                    <td className="text-right">
                      {b.uso?.etiquetas ? (
                        <Link to={`${RUTA_GENERAL_BODEGAS}/${b.id}`} className="text-primary underline-offset-2 hover:underline" title="Ver existencia de productos en la bodega">
                          {fmtEntero(b.uso.etiquetas)}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="text-right">
                      {b.uso?.canales ? (
                        <Link to={`${RUTA_GENERAL_CANALES}/bodega/${b.id}`} className="text-primary underline-offset-2 hover:underline" title="Ver existencia de canales en la bodega">
                          {fmtEntero(b.uso.canales)}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', b.active ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')}>{b.active ? 'Activa' : 'Inactiva'}</span>
                    </td>
                    <td className="text-xs text-muted-foreground">{fmtHora(b.creadaAt)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={4}>
                    {fmtEntero(bodegas.length)} {bodegas.length === 1 ? 'bodega' : 'bodegas'} · {fmtEntero(new Set(bodegas.map((b) => b.cliente.id)).size)} {clienteId ? 'cliente' : 'clientes'}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(bodegas.reduce((s, b) => s + (b.uso?.etiquetas ?? 0), 0))}</td>
                  <td className="text-right tabular-nums">{fmtEntero(bodegas.reduce((s, b) => s + (b.uso?.canales ?? 0), 0))}</td>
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

/** Crear (sin `bodega`) o editar (con `bodega`) una bodega. */
function BodegaDialog({ abierto, bodega, clientes, clienteInicial, siguienteCodigo, onCerrar, onHecho }: { abierto: boolean; bodega?: Bodega | null; clientes: Lista['clientes']; clienteInicial: string; siguienteCodigo: number | null; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const guardar = useGuardarBodega();
  const [clienteId, setClienteId] = useState('');
  const [nombre, setNombre] = useState('');
  const [code, setCode] = useState('');
  const [activa, setActiva] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setClienteId(bodega?.cliente.id ?? clienteInicial);
    setNombre(bodega?.nombre ?? '');
    setCode(bodega ? String(bodega.code) : siguienteCodigo ? String(siguienteCodigo) : '');
    setActiva(bodega?.active ?? true);
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto) return null;
  const editando = !!bodega;
  const nombreLimpio = nombre.trim().replace(/\s+/g, ' ').toUpperCase();
  const cambia = !editando || nombreLimpio !== bodega.nombre || activa !== bodega.active;
  const puedeGuardar = nombreLimpio.length >= 2 && (editando || (!!clienteId && /^\d+$/.test(code))) && cambia && !guardar.isPending;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      if (editando) {
        const r = await guardar.mutateAsync({ id: bodega.id, ...(nombreLimpio !== bodega.nombre ? { nombre: nombreLimpio } : {}), ...(activa !== bodega.active ? { active: activa } : {}) });
        onHecho(`Bodega ${String(r.code).padStart(3, '0')} - ${r.nombre} actualizada${r.canalesRenombradas ? ` · ${r.canalesRenombradas} canal(es) siguen en ella con el nombre nuevo` : ''}.`);
      } else {
        const r = await guardar.mutateAsync({ clienteId, nombre: nombreLimpio, code: Number(code) });
        onHecho(`Bodega ${String(r.code).padStart(3, '0')} - ${r.nombre} creada para ${r.cliente.concepto}.`);
      }
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, editando ? 'No se pudo actualizar la bodega.' : 'No se pudo crear la bodega.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="bodega-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            {editando ? <SquarePen className="size-5" /> : <Plus className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="bodega-dialog-titulo" className="text-base font-semibold">
              {editando ? `Editar bodega ${String(bodega.code).padStart(3, '0')}` : 'Nueva bodega'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{editando ? 'Cambia el nombre o el estado. Lo que hay en la bodega sigue en ella y sigue siendo del mismo cliente.' : 'La bodega es de un cliente: lo que entre en ella es de él. El código es único en la planta.'}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={guardar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Campo etiqueta="Cliente" htmlFor="bd-cliente" className="sm:col-span-3">
            {editando ? <Input id="bd-cliente" readOnly tabIndex={-1} value={`${bodega.cliente.nit ? `${bodega.cliente.nit} - ` : ''}${bodega.cliente.concepto}`} className={bloqueado} title="La bodega no cambia de cliente" /> : <Combobox id="bd-cliente" value={clienteId} onChange={setClienteId} options={clientes.map((c) => ({ value: c.id, label: `${c.nit ?? 'SIN NIT'} - ${c.concepto}` }))} placeholder="Escribe para buscar el cliente" emptyText="Ningún cliente coincide" />}
          </Campo>
          <Campo etiqueta="Código" htmlFor="bd-code">
            <Input id="bd-code" inputMode="numeric" readOnly={editando} tabIndex={editando ? -1 : undefined} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={cn('font-semibold', editando && bloqueado)} title={editando ? 'El código no se cambia' : 'Propuesto: el siguiente libre; puedes escribir otro'} />
          </Campo>
          <Campo etiqueta="Nombre de la bodega" htmlFor="bd-nombre" className="sm:col-span-2">
            <Input id="bd-nombre" value={nombre} onChange={(e) => setNombre(e.target.value.toUpperCase())} placeholder="P. EJ. CAVA 3 · DESPACHO TAT" autoComplete="off" autoFocus />
          </Campo>
          {editando && (
            <Campo etiqueta="Estado" htmlFor="bd-estado" className="sm:col-span-3">
              <Select id="bd-estado" value={activa ? 'activa' : 'inactiva'} onChange={(e) => setActiva(e.target.value === 'activa')}>
                <option value="activa">Activa · se puede usar en recibos, traslados e inventarios</option>
                <option value="inactiva">Inactiva · no aparece para elegirla</option>
              </Select>
            </Campo>
          )}
          {editando && nombreLimpio !== bodega.nombre && (bodega.uso?.canales ?? 0) > 0 && <p className="text-xs text-amber-800 sm:col-span-3">Las {fmtEntero(bodega.uso!.canales)} canales que están en la bodega pasan al nombre nuevo (la estación las ubica por el nombre).</p>}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-3">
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
            {editando ? 'Guardar cambios' : 'Crear bodega'}
          </Button>
        </div>
      </form>
    </div>
  );
}
