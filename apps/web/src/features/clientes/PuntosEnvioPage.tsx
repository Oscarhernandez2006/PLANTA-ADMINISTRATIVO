import { useMemo, useState } from 'react';
import { LoaderCircle, MapPinned, Plus, RefreshCw, Search, SquarePen, Trash2, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarDialog } from '@/components/ui/confirmar-dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { nombreCliente, useClientes, useEliminarPuntoEnvio, usePuntosEnvio, type PuntoEnvio } from './api';
import { Aviso, CabeceraClientes, CELDA_VACIA, Estado } from './comunes';
import { PuntoEnvioDialog } from './PuntoEnvioDialog';

/* Puntos de envío (las "sedes" de FrigoAPP): a dónde se envían los despachos de cada cliente;
 * la guía de transporte sale con sus datos. Filtro por cliente, buscador, registrar, editar y
 * eliminar (si ya tiene despachos solo se inactiva). */

export function PuntosEnvioPage() {
  const [clienteId, setClienteId] = useState('');
  const { data, isLoading, isFetching, isError, refetch } = usePuntosEnvio(clienteId || undefined);
  const clientes = useClientes();
  const eliminar = useEliminarPuntoEnvio();
  const [busqueda, setBusqueda] = useState('');
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<PuntoEnvio | null>(null);
  const [eliminando, setEliminando] = useState<PuntoEnvio | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const q = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => (data ?? []).filter((p) => !q || p.razonSocial.toLowerCase().includes(q) || (p.nit ?? '').includes(q) || p.cliente.concepto.toLowerCase().includes(q) || (p.municipio ?? '').toLowerCase().includes(q)), [data, q]);
  const clienteFijo = clienteId ? ((clientes.data ?? []).find((c) => c.id === clienteId) ?? null) : null;

  return (
    <div className="flex flex-col gap-5">
      <PuntoEnvioDialog abierto={creando} clienteFijo={clienteFijo} onCerrar={() => setCreando(false)} onHecho={setAviso} />
      <PuntoEnvioDialog abierto={!!editando} punto={editando} onCerrar={() => setEditando(null)} onHecho={setAviso} />
      <ConfirmarDialog
        abierto={!!eliminando}
        titulo={`Eliminar el punto de envío ${eliminando?.razonSocial ?? ''}`}
        destructiva
        accion="Eliminar"
        descripcion={eliminando?.despachos ? <>Ya tiene {fmtEntero(eliminando.despachos)} {eliminando.despachos === 1 ? 'despacho' : 'despachos'}, así que no se borra: queda <b>inactivo</b> y deja de aparecer para elegirlo.</> : 'No tiene despachos asociados: se borra definitivamente.'}
        onCerrar={() => setEliminando(null)}
        onConfirmar={async () => {
          if (!eliminando) return null;
          try {
            const r = await eliminar.mutateAsync(eliminando.id);
            setAviso(r.accion === 'eliminado' ? `Punto de envío ${r.razonSocial} eliminado.` : `Punto de envío ${r.razonSocial} inactivado (tiene ${fmtEntero(r.despachos)} despachos).`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar el punto de envío.');
          }
        }}
      />
      <CabeceraClientes
        titulo="Puntos de envío"
        icono={MapPinned}
        acciones={
          <>
            <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
              <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
            </button>
            <Button type="button" onClick={() => setCreando(true)} className="h-9 w-full sm:w-auto">
              <Plus /> Registrar punto
            </Button>
          </>
        }
      />

      <Card className="flex flex-wrap items-end gap-3 p-3 sm:p-4">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
          <label htmlFor="filtro-cliente-puntos" className="inline-flex items-center gap-1">
            <Users className="size-3.5" /> Cliente
          </label>
          <Combobox id="filtro-cliente-puntos" value={clienteId} onChange={setClienteId} options={(clientes.data ?? []).map((c) => ({ value: c.id, label: `${nombreCliente(c)}${c.puntosEnvio ? ` · ${c.puntosEnvio} ${c.puntosEnvio === 1 ? 'punto' : 'puntos'}` : ''}` }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-[26rem]" />
        </div>
        <label className="relative block w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar razón social, NIT o municipio…" aria-label="Buscar punto de envío" className="pl-8" />
          {busqueda && (
            <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent">
              <X className="size-4" />
            </button>
          )}
        </label>
        {clienteId && (
          <Button type="button" variant="outline" onClick={() => setClienteId('')} className="h-9">
            <X /> Quitar filtro
          </Button>
        )}
      </Card>

      <Aviso texto={aviso} onCerrar={() => setAviso(null)} />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar los puntos de envío. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filtrados.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {q ? 'Ningún punto de envío coincide con la búsqueda.' : clienteId ? 'Este cliente no tiene puntos de envío todavía.' : 'No hay puntos de envío registrados.'}{' '}
            {!q && (
              <button type="button" onClick={() => setCreando(true)} className="font-semibold text-primary underline-offset-2 hover:underline">
                Registrar el primero
              </button>
            )}
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>Cliente</th>
                  <th>Razón social</th>
                  <th>NIT</th>
                  <th>Dirección</th>
                  <th>Municipio</th>
                  <th>Departamento</th>
                  <th>Teléfono</th>
                  <th className="text-right">Despachos</th>
                  <th>Estado</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtrados.map((p) => (
                  <tr key={p.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !p.active && 'text-muted-foreground')}>
                    <td className="max-w-64 truncate" title={p.cliente.concepto}>
                      {p.cliente.concepto}
                    </td>
                    <td className="max-w-72 truncate font-medium" title={p.razonSocial}>
                      {p.razonSocial}
                    </td>
                    <td>{p.nit ?? CELDA_VACIA}</td>
                    <td className="max-w-64 truncate" title={p.direccion ?? ''}>
                      {p.direccion ?? CELDA_VACIA}
                    </td>
                    <td>{p.municipio ?? CELDA_VACIA}</td>
                    <td>{p.departamento ?? CELDA_VACIA}</td>
                    <td>{p.telefono ?? CELDA_VACIA}</td>
                    <td className="text-right">{p.despachos ? fmtEntero(p.despachos) : CELDA_VACIA}</td>
                    <td>
                      <Estado activo={p.active} />
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <button type="button" title="Editar punto de envío" aria-label={`Editar ${p.razonSocial}`} onClick={() => setEditando(p)} className={cn(botonIcono, 'size-9')}>
                          <SquarePen className="size-5" />
                        </button>
                        <button type="button" title={p.despachos ? 'Inactivar' : 'Eliminar'} aria-label={`Eliminar ${p.razonSocial}`} onClick={() => setEliminando(p)} className={cn(botonIcono, 'size-9 hover:text-red-700')}>
                          <Trash2 className="size-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={10}>
                    {fmtEntero(filtrados.length)} {filtrados.length === 1 ? 'punto de envío' : 'puntos de envío'} · {fmtEntero(new Set(filtrados.map((p) => p.cliente.id)).size)} {new Set(filtrados.map((p) => p.cliente.id)).size === 1 ? 'cliente' : 'clientes'}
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
