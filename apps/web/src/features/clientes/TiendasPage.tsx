import { useMemo, useState } from 'react';
import { LoaderCircle, Plus, RefreshCw, Search, SquarePen, Store, Trash2, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarDialog } from '@/components/ui/confirmar-dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { nombreCliente, useClientes, useEliminarTienda, useTiendas, type Tienda } from './api';
import { Aviso, CabeceraClientes, CELDA_VACIA, Estado } from './comunes';
import { TiendaDialog } from './TiendaDialog';

/* 15. Tiendas: la "Lista de tiendas" de FrigoAPP (cliente, tienda, código NIT-código, dirección,
 * ciudad) con filtro por cliente y buscador; registrar, editar y eliminar (si la tienda tiene
 * etiquetas, canastillas, órdenes o despachos solo se inactiva). */

export function TiendasPage() {
  const [clienteId, setClienteId] = useState('');
  const { data, isLoading, isFetching, isError, refetch } = useTiendas(clienteId || undefined);
  const clientes = useClientes();
  const eliminar = useEliminarTienda();
  const [busqueda, setBusqueda] = useState('');
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<Tienda | null>(null);
  const [eliminando, setEliminando] = useState<Tienda | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const q = busqueda.trim().toLowerCase();
  const filtradas = useMemo(() => (data ?? []).filter((t) => !q || t.nombre.toLowerCase().includes(q) || t.codigoCompleto.toLowerCase().includes(q) || t.cliente.concepto.toLowerCase().includes(q) || (t.ciudad ?? '').toLowerCase().includes(q)), [data, q]);
  const clienteFijo = clienteId ? ((clientes.data ?? []).find((c) => c.id === clienteId) ?? null) : null;

  return (
    <div className="flex flex-col gap-5">
      <TiendaDialog abierto={creando} clienteFijo={clienteFijo} onCerrar={() => setCreando(false)} onHecho={setAviso} />
      <TiendaDialog abierto={!!editando} tienda={editando} onCerrar={() => setEditando(null)} onHecho={setAviso} />
      <ConfirmarDialog
        abierto={!!eliminando}
        titulo={`Eliminar la tienda ${eliminando?.nombre ?? ''}`}
        destructiva
        accion="Eliminar"
        descripcion={eliminando?.uso ? <>La tienda tiene {fmtEntero(eliminando.uso)} registros (etiquetas, canastillas, órdenes o despachos), así que no se borra: queda <b>inactiva</b> y deja de aparecer para elegirla.</> : 'La tienda no tiene registros asociados: se borra definitivamente.'}
        onCerrar={() => setEliminando(null)}
        onConfirmar={async () => {
          if (!eliminando) return null;
          try {
            const r = await eliminar.mutateAsync(eliminando.id);
            setAviso(r.accion === 'eliminada' ? `Tienda ${r.nombre} eliminada.` : `Tienda ${r.nombre} inactivada (tiene ${fmtEntero(r.uso)} registros).`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar la tienda.');
          }
        }}
      />
      <CabeceraClientes
        titulo="Tiendas"
        icono={Store}
        acciones={
          <>
            <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
              <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
            </button>
            <Button type="button" onClick={() => setCreando(true)} className="h-9 w-full sm:w-auto">
              <Plus /> Registrar tienda
            </Button>
          </>
        }
      />

      <Card className="flex flex-wrap items-end gap-3 p-3 sm:p-4">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
          <label htmlFor="filtro-cliente-tiendas" className="inline-flex items-center gap-1">
            <Users className="size-3.5" /> Cliente
          </label>
          <Combobox id="filtro-cliente-tiendas" value={clienteId} onChange={setClienteId} options={(clientes.data ?? []).map((c) => ({ value: c.id, label: `${nombreCliente(c)}${c.tiendas ? ` · ${c.tiendas} ${c.tiendas === 1 ? 'tienda' : 'tiendas'}` : ''}` }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-[26rem]" />
        </div>
        <label className="relative block w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar tienda, código o ciudad…" aria-label="Buscar tienda" className="pl-8" />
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
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las tiendas. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filtradas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {q ? 'Ninguna tienda coincide con la búsqueda.' : clienteId ? 'Este cliente no tiene tiendas todavía.' : 'No hay tiendas registradas.'}{' '}
            {!q && (
              <button type="button" onClick={() => setCreando(true)} className="font-semibold text-primary underline-offset-2 hover:underline">
                Registrar la primera
              </button>
            )}
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>Cliente</th>
                  <th>Código</th>
                  <th>Tienda</th>
                  <th>Dirección</th>
                  <th>Ciudad</th>
                  <th className="text-right">Registros</th>
                  <th>Estado</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtradas.map((t) => (
                  <tr key={t.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !t.active && 'text-muted-foreground')}>
                    <td className="max-w-72 truncate" title={t.cliente.concepto}>
                      {t.cliente.concepto}
                    </td>
                    <td className="font-semibold">{t.codigoCompleto}</td>
                    <td className="max-w-72 truncate font-medium" title={t.nombre}>
                      {t.nombre}
                    </td>
                    <td className="max-w-72 truncate" title={t.direccion ?? ''}>
                      {t.direccion ?? CELDA_VACIA}
                    </td>
                    <td>{t.ciudad ?? CELDA_VACIA}</td>
                    <td className="text-right">{t.uso ? fmtEntero(t.uso) : CELDA_VACIA}</td>
                    <td>
                      <Estado activo={t.active} f />
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <button type="button" title="Editar tienda" aria-label={`Editar tienda ${t.nombre}`} onClick={() => setEditando(t)} className={cn(botonIcono, 'size-9')}>
                          <SquarePen className="size-5" />
                        </button>
                        <button type="button" title={t.uso ? 'Inactivar' : 'Eliminar'} aria-label={`Eliminar tienda ${t.nombre}`} onClick={() => setEliminando(t)} className={cn(botonIcono, 'size-9 hover:text-red-700')}>
                          <Trash2 className="size-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={8}>
                    {fmtEntero(filtradas.length)} {filtradas.length === 1 ? 'tienda' : 'tiendas'} · {fmtEntero(new Set(filtradas.map((t) => t.cliente.id)).size)} {new Set(filtradas.map((t) => t.cliente.id)).size === 1 ? 'cliente' : 'clientes'}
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
