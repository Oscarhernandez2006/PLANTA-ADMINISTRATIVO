import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LoaderCircle, Plus, RefreshCw, Search, SquarePen, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmarDialog } from '@/components/ui/confirmar-dialog';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { RUTA_CLIENTES, useClientes, useEliminarCliente, type ClienteLista } from './api';
import { ClienteDialog } from './ClienteDialog';
import { Aviso, CabeceraClientes, CELDA_VACIA, Estado } from './comunes';

/* 10.1 Listar / 10.2 Registrar / 10.3 Editar información: la "Lista de clientes" de FrigoAPP
 * (código, NIT/CC, cliente) con buscador y filtro de estado; la fila abre la ficha, el lápiz edita
 * y la caneca elimina (si el cliente tiene registros o movimientos solo se inactiva). */

export function ClientesPage() {
  const navigate = useNavigate();
  const { data, isLoading, isFetching, isError, refetch } = useClientes();
  const eliminar = useEliminarCliente();
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState<'todos' | 'activos' | 'inactivos'>('todos');
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<ClienteLista | null>(null);
  const [eliminando, setEliminando] = useState<ClienteLista | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const q = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => (data ?? []).filter((c) => (estado === 'todos' || (estado === 'activos') === c.active) && (!q || c.concepto.toLowerCase().includes(q) || (c.nit ?? '').includes(q) || String(c.code).includes(q) || (c.ciudad ?? '').toLowerCase().includes(q))), [data, q, estado]);
  const activos = (data ?? []).filter((c) => c.active).length;

  return (
    <div className="flex flex-col gap-5">
      <ClienteDialog abierto={creando} onCerrar={() => setCreando(false)} onHecho={setAviso} />
      <ClienteDialog abierto={!!editando} cliente={editando} onCerrar={() => setEditando(null)} onHecho={setAviso} />
      <ConfirmarDialog
        abierto={!!eliminando}
        titulo={`Eliminar a ${eliminando?.concepto ?? ''}`}
        destructiva
        accion="Eliminar"
        descripcion={
          <>
            Si el cliente no tiene órdenes, pesajes, inventario ni productos, se borra junto con sus tiendas, puntos de envío y bodegas vacías. Si tiene registros, queda <b>inactivo</b> y deja de aparecer para elegirlo.
          </>
        }
        onCerrar={() => setEliminando(null)}
        onConfirmar={async () => {
          if (!eliminando) return null;
          try {
            const r = await eliminar.mutateAsync(eliminando.id);
            setAviso(r.accion === 'eliminado' ? `Cliente ${r.concepto} eliminado.` : `${r.concepto} tiene ${fmtEntero(r.movimientos.total)} registros asociados: quedó inactivo.`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar el cliente.');
          }
        }}
      />
      <CabeceraClientes
        titulo="Proveedores / Clientes"
        acciones={
          <>
            <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
              <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
            </button>
            <Button type="button" onClick={() => setCreando(true)} className="h-9 w-full sm:w-auto">
              <Plus /> Registrar cliente
            </Button>
          </>
        }
      />

      <Card className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
        <label className="relative block w-full sm:w-[26rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por NIT, nombre, código o ciudad…" aria-label="Buscar cliente" className="pl-8" />
          {busqueda && (
            <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent">
              <X className="size-4" />
            </button>
          )}
        </label>
        <Select value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)} aria-label="Estado" className="w-40">
          <option value="todos">Todos</option>
          <option value="activos">Activos</option>
          <option value="inactivos">Inactivos</option>
        </Select>
        {data && (
          <p className="ml-auto text-xs text-muted-foreground">
            {fmtEntero(activos)} activos · {fmtEntero(data.length - activos)} inactivos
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
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la lista de clientes. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filtrados.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">{q || estado !== 'todos' ? 'Ningún cliente coincide con el filtro.' : 'No hay clientes registrados.'}</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>Código</th>
                  <th>NIT / CC</th>
                  <th>Cliente</th>
                  <th>Ciudad</th>
                  <th>Teléfono</th>
                  <th className="text-right">Tiendas</th>
                  <th className="text-right">Puntos de envío</th>
                  <th className="text-right">Bodegas</th>
                  <th>Estado</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtrados.map((c) => (
                  <tr key={c.id} onClick={() => navigate(`${RUTA_CLIENTES}/${c.id}`)} className={cn('cursor-pointer tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !c.active && 'text-muted-foreground')} title="Ver la ficha del cliente">
                    <td className="font-semibold">{String(c.code).padStart(3, '0')}</td>
                    <td>{c.nit ?? CELDA_VACIA}</td>
                    <td className="max-w-80 truncate font-medium" title={c.concepto}>
                      {c.concepto}
                    </td>
                    <td>{c.ciudad ?? CELDA_VACIA}</td>
                    <td>{c.telefono ?? c.celular ?? CELDA_VACIA}</td>
                    <td className="text-right">{c.tiendas ? fmtEntero(c.tiendas) : CELDA_VACIA}</td>
                    <td className="text-right">{c.puntosEnvio ? fmtEntero(c.puntosEnvio) : CELDA_VACIA}</td>
                    <td className="text-right">{c.bodegas ? fmtEntero(c.bodegas) : CELDA_VACIA}</td>
                    <td>
                      <Estado activo={c.active} />
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1">
                        <button type="button" title="Editar información" aria-label={`Editar ${c.concepto}`} onClick={() => setEditando(c)} className={cn(botonIcono, 'size-9')}>
                          <SquarePen className="size-5" />
                        </button>
                        <button type="button" title={c.active ? 'Eliminar o inactivar' : 'Eliminar'} aria-label={`Eliminar ${c.concepto}`} onClick={() => setEliminando(c)} className={cn(botonIcono, 'size-9 hover:text-red-700')}>
                          <Trash2 className="size-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={5}>
                    {fmtEntero(filtrados.length)} {filtrados.length === 1 ? 'cliente' : 'clientes'}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filtrados.reduce((s, c) => s + c.tiendas, 0))}</td>
                  <td className="text-right tabular-nums">{fmtEntero(filtrados.reduce((s, c) => s + c.puntosEnvio, 0))}</td>
                  <td className="text-right tabular-nums">{fmtEntero(filtrados.reduce((s, c) => s + c.bodegas, 0))}</td>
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
