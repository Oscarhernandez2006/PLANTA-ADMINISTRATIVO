import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, LoaderCircle, MapPinned, Plus, SquarePen, Star, Store, Trash2, Warehouse } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmarDialog } from '@/components/ui/confirmar-dialog';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { RUTA_BODEGAS } from '@/features/inventario/BodegasPage';
import { fmtFechaCorta, RUTA_CLIENTES, useBodegaPredeterminada, useClienteFicha, useEliminarCliente, useEliminarPuntoEnvio, useEliminarTienda, type PuntoDeCliente, type TiendaDeCliente } from './api';
import { ClienteDialog } from './ClienteDialog';
import { Aviso, CabeceraClientes, CELDA_VACIA, Dato, Estado } from './comunes';
import { PuntoEnvioDialog } from './PuntoEnvioDialog';
import { TiendaDialog } from './TiendaDialog';

/* Ficha del cliente (lo que FrigoAPP muestra al elegir uno en Listar): datos de contacto y
 * estado, más sus tiendas, puntos de envío y bodegas con alta/edición en el mismo lugar, y el
 * resumen de registros que decide si se puede borrar o solo inactivar. */

export function ClienteDetallePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: c, isLoading, isError } = useClienteFicha(id);
  const eliminar = useEliminarCliente();
  const eliminarTienda = useEliminarTienda();
  const eliminarPunto = useEliminarPuntoEnvio();
  const predeterminar = useBodegaPredeterminada(id ?? '');
  const [errorBodega, setErrorBodega] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [tiendaNueva, setTiendaNueva] = useState(false);
  const [tiendaEdit, setTiendaEdit] = useState<TiendaDeCliente | null>(null);
  const [tiendaBorrar, setTiendaBorrar] = useState<TiendaDeCliente | null>(null);
  const [puntoNuevo, setPuntoNuevo] = useState(false);
  const [puntoEdit, setPuntoEdit] = useState<PuntoDeCliente | null>(null);
  const [puntoBorrar, setPuntoBorrar] = useState<PuntoDeCliente | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="flex h-60 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    );
  }
  if (isError || !c) {
    return (
      <div className="flex flex-col gap-4">
        <CabeceraClientes titulo="Cliente" sinVistas />
        <Card className="p-5 text-sm text-destructive">
          No se encontró el cliente.{' '}
          <Link to={RUTA_CLIENTES} className="font-semibold text-primary underline-offset-2 hover:underline">
            Volver a la lista
          </Link>
        </Card>
      </div>
    );
  }

  const clienteRef = { id: c.id, nit: c.nit, concepto: c.concepto };
  const mov = c.movimientos;

  return (
    <div className="flex flex-col gap-5">
      <ClienteDialog abierto={editando} cliente={c} onCerrar={() => setEditando(false)} onHecho={setAviso} />
      <TiendaDialog abierto={tiendaNueva} clienteFijo={clienteRef} onCerrar={() => setTiendaNueva(false)} onHecho={setAviso} />
      <TiendaDialog abierto={!!tiendaEdit} tienda={tiendaEdit ? { ...tiendaEdit, cliente: clienteRef } : null} onCerrar={() => setTiendaEdit(null)} onHecho={setAviso} />
      <PuntoEnvioDialog abierto={puntoNuevo} clienteFijo={clienteRef} onCerrar={() => setPuntoNuevo(false)} onHecho={setAviso} />
      <PuntoEnvioDialog abierto={!!puntoEdit} punto={puntoEdit ? { ...puntoEdit, cliente: clienteRef } : null} onCerrar={() => setPuntoEdit(null)} onHecho={setAviso} />
      <ConfirmarDialog
        abierto={eliminando}
        titulo={c.eliminable ? `Eliminar a ${c.concepto}` : `Inactivar a ${c.concepto}`}
        destructiva
        accion={c.eliminable ? 'Eliminar' : 'Inactivar'}
        descripcion={c.eliminable ? 'El cliente no tiene órdenes, pesajes, inventario ni productos: se borra definitivamente junto con sus tiendas, puntos de envío y bodegas vacías.' : <>Tiene {fmtEntero(mov.total)} registros asociados, así que no se borra: queda <b>inactivo</b> y deja de aparecer para elegirlo en órdenes y despachos.</>}
        onCerrar={() => setEliminando(false)}
        onConfirmar={async () => {
          try {
            const r = await eliminar.mutateAsync(c.id);
            if (r.accion === 'eliminado') navigate(RUTA_CLIENTES, { replace: true });
            else setAviso(`${r.concepto} quedó inactivo.`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar el cliente.');
          }
        }}
      />
      <ConfirmarDialog
        abierto={!!tiendaBorrar}
        titulo={`Eliminar la tienda ${tiendaBorrar?.nombre ?? ''}`}
        destructiva
        accion="Eliminar"
        descripcion="Si la tienda no tiene etiquetas, canastillas, órdenes ni despachos se borra; si los tiene, queda inactiva."
        onCerrar={() => setTiendaBorrar(null)}
        onConfirmar={async () => {
          if (!tiendaBorrar) return null;
          try {
            const r = await eliminarTienda.mutateAsync(tiendaBorrar.id);
            setAviso(r.accion === 'eliminada' ? `Tienda ${r.nombre} eliminada.` : `Tienda ${r.nombre} inactivada (tiene ${fmtEntero(r.uso)} registros).`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar la tienda.');
          }
        }}
      />
      <ConfirmarDialog
        abierto={!!puntoBorrar}
        titulo={`Eliminar el punto de envío ${puntoBorrar?.razonSocial ?? ''}`}
        destructiva
        accion="Eliminar"
        descripcion="Si no tiene despachos se borra; si ya tiene, queda inactivo."
        onCerrar={() => setPuntoBorrar(null)}
        onConfirmar={async () => {
          if (!puntoBorrar) return null;
          try {
            const r = await eliminarPunto.mutateAsync(puntoBorrar.id);
            setAviso(r.accion === 'eliminado' ? `Punto de envío ${r.razonSocial} eliminado.` : `Punto de envío ${r.razonSocial} inactivado (tiene ${fmtEntero(r.despachos)} despachos).`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo eliminar el punto de envío.');
          }
        }}
      />

      <CabeceraClientes
        titulo={c.concepto}
        icono={Building2}
        sinVistas
        acciones={
          <>
            <Button type="button" variant="outline" onClick={() => navigate(RUTA_CLIENTES)} className="h-9">
              <ArrowLeft /> Clientes
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditando(true)} className="h-9">
              <SquarePen /> Editar información
            </Button>
            <Button type="button" variant="outline" onClick={() => setEliminando(true)} className="h-9 text-red-700 hover:bg-red-50 hover:text-red-800" disabled={!c.active && !c.eliminable} title={!c.active && !c.eliminable ? 'Ya está inactivo y tiene registros' : undefined}>
              <Trash2 /> {c.eliminable ? 'Eliminar' : 'Inactivar'}
            </Button>
          </>
        }
      />

      <Aviso texto={aviso} onCerrar={() => setAviso(null)} />

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-sm font-semibold">{String(c.code).padStart(3, '0')}</span>
          <Estado activo={c.active} />
          <span className="text-xs text-muted-foreground">
            Registrado el {fmtFechaCorta(c.creadaAt)} · actualizado el {fmtFechaCorta(c.actualizadaAt)}
          </span>
        </div>
        <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Dato etiqueta="NIT / CC">{c.nit}</Dato>
          <Dato etiqueta="Razón social / Cliente" className="sm:col-span-1 lg:col-span-3">
            {c.concepto}
          </Dato>
          <Dato etiqueta="Dirección" className="lg:col-span-2">
            {c.direccion}
          </Dato>
          <Dato etiqueta="Ciudad">{c.ciudad}</Dato>
          <Dato etiqueta="Teléfono">{c.telefono}</Dato>
          <Dato etiqueta="Contacto" className="lg:col-span-2">
            {c.contacto}
          </Dato>
          <Dato etiqueta="Correo">{c.correo}</Dato>
          <Dato etiqueta="Celular">{c.celular}</Dato>
        </dl>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3">
            <Store className="size-4 text-muted-foreground" />
            <h2 className="flex-1 text-sm font-semibold">
              Tiendas <span className="font-normal text-muted-foreground">· {fmtEntero(c.tiendas.length)}</span>
            </h2>
            <Button type="button" size="sm" variant="outline" onClick={() => setTiendaNueva(true)} className="h-8" disabled={!c.active}>
              <Plus /> Tienda
            </Button>
          </div>
          {c.tiendas.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground">Sin tiendas. Las tiendas son los puntos de entrega del cliente para las órdenes y despachos por tienda.</p>
          ) : (
            <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Código</th>
                  <th>Tienda</th>
                  <th>Ciudad</th>
                  <th>Estado</th>
                  <th className="w-20" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {c.tiendas.map((t) => (
                  <tr key={t.id} className={cn('hover:bg-accent/60 [&>td]:px-3 [&>td]:py-1.5', !t.active && 'text-muted-foreground')}>
                    <td className="whitespace-nowrap font-semibold tabular-nums">{`${c.nit ?? c.concepto}-${t.codigo}`}</td>
                    <td className="max-w-56 truncate font-medium" title={`${t.nombre}${t.direccion ? ` · ${t.direccion}` : ''}`}>
                      {t.nombre}
                    </td>
                    <td className="whitespace-nowrap">{t.ciudad ?? CELDA_VACIA}</td>
                    <td>
                      <Estado activo={t.active} f />
                    </td>
                    <td>
                      <div className="flex justify-end">
                        <button type="button" title="Editar tienda" aria-label={`Editar tienda ${t.nombre}`} onClick={() => setTiendaEdit(t)} className={cn(botonIcono, 'size-8')}>
                          <SquarePen className="size-4" />
                        </button>
                        <button type="button" title="Eliminar tienda" aria-label={`Eliminar tienda ${t.nombre}`} onClick={() => setTiendaBorrar(t)} className={cn(botonIcono, 'size-8 hover:text-red-700')}>
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3">
            <MapPinned className="size-4 text-muted-foreground" />
            <h2 className="flex-1 text-sm font-semibold">
              Puntos de envío <span className="font-normal text-muted-foreground">· {fmtEntero(c.puntosEnvio.length)}</span>
            </h2>
            <Button type="button" size="sm" variant="outline" onClick={() => setPuntoNuevo(true)} className="h-8" disabled={!c.active}>
              <Plus /> Punto
            </Button>
          </div>
          {c.puntosEnvio.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground">Sin puntos de envío. Son los clientes de este cliente a donde se envía el despacho; la guía de transporte sale con sus datos.</p>
          ) : (
            <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Razón social</th>
                  <th>NIT</th>
                  <th>Municipio</th>
                  <th>Estado</th>
                  <th className="w-20" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {c.puntosEnvio.map((p) => (
                  <tr key={p.id} className={cn('hover:bg-accent/60 [&>td]:px-3 [&>td]:py-1.5', !p.active && 'text-muted-foreground')}>
                    <td className="max-w-56 truncate font-medium" title={`${p.razonSocial}${p.direccion ? ` · ${p.direccion}` : ''}`}>
                      {p.razonSocial}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">{p.nit ?? CELDA_VACIA}</td>
                    <td className="whitespace-nowrap">{p.municipio ?? CELDA_VACIA}</td>
                    <td>
                      <Estado activo={p.active} />
                    </td>
                    <td>
                      <div className="flex justify-end">
                        <button type="button" title="Editar punto de envío" aria-label={`Editar ${p.razonSocial}`} onClick={() => setPuntoEdit(p)} className={cn(botonIcono, 'size-8')}>
                          <SquarePen className="size-4" />
                        </button>
                        <button type="button" title="Eliminar punto de envío" aria-label={`Eliminar ${p.razonSocial}`} onClick={() => setPuntoBorrar(p)} className={cn(botonIcono, 'size-8 hover:text-red-700')}>
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3">
            <Warehouse className="size-4 text-muted-foreground" />
            <h2 className="flex-1 text-sm font-semibold">
              Bodegas <span className="font-normal text-muted-foreground">· {fmtEntero(c.bodegas.length)}</span>
            </h2>
            <Link to={RUTA_BODEGAS} className="text-xs font-semibold text-primary underline-offset-2 hover:underline">
              Administrar bodegas
            </Link>
          </div>
          {c.bodegas.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground">Sin bodegas. Se crean en Inventario → Bodegas.</p>
          ) : (
            <>
              <p className="px-4 pb-2 text-xs text-muted-foreground">
                Toca la <Star className="inline size-3.5 -translate-y-px" /> para marcar la bodega <b>predeterminada</b>: sale escogida en Canal caliente y en el etiquetado de desposte y acondicionamiento.
              </p>
              <ul className="divide-y divide-border text-sm">
                {c.bodegas.map((b) => (
                  <li key={b.id} className={cn('flex items-center gap-3 px-4 py-1.5', !b.active && 'text-muted-foreground', b.predeterminada && 'bg-amber-50/70')}>
                    <button
                      type="button"
                      disabled={!b.active || predeterminar.isPending}
                      onClick={() => {
                        setErrorBodega(null);
                        predeterminar.mutate({ bodegaId: b.id, predeterminada: !b.predeterminada }, { onError: (err) => setErrorBodega(mensajeError(err, 'No se pudo cambiar la bodega predeterminada.')) });
                      }}
                      title={!b.active ? 'Una bodega inactiva no puede ser la predeterminada' : b.predeterminada ? 'Quitar como predeterminada' : 'Marcar como predeterminada'}
                      aria-label={b.predeterminada ? `Quitar ${b.nombre} como predeterminada` : `Marcar ${b.nombre} como predeterminada`}
                      aria-pressed={!!b.predeterminada}
                      className={cn(botonIcono, 'size-7 disabled:opacity-40', b.predeterminada ? 'text-amber-500' : 'text-muted-foreground')}
                    >
                      <Star className={cn('size-4', b.predeterminada && 'fill-amber-400')} />
                    </button>
                    <span className="font-semibold tabular-nums">{String(b.code).padStart(3, '0')}</span>
                    <span className="flex-1 truncate font-medium">{b.nombre}</span>
                    {b.predeterminada && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Predeterminada</span>}
                    <Estado activo={b.active} f />
                  </li>
                ))}
              </ul>
              {errorBodega && (
                <p role="alert" className="px-4 py-2 text-sm text-destructive">
                  {errorBodega}
                </p>
              )}
            </>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold">Registros asociados</h2>
          <p className="mt-1 text-xs text-muted-foreground">{c.eliminable ? 'No tiene registros: el cliente se puede borrar.' : 'Con registros el cliente no se borra: Eliminar lo deja inactivo.'}</p>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            <Dato etiqueta="Órdenes">{fmtEntero(mov.ordenes)}</Dato>
            <Dato etiqueta="Beneficio">{fmtEntero(mov.beneficio)}</Dato>
            <Dato etiqueta="Inventario">{fmtEntero(mov.inventario)}</Dato>
            <Dato etiqueta="Productos y tarifas">{fmtEntero(mov.configuracion)}</Dato>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Órdenes: desposte, acondicionamiento, traslado, despacho, recibos y traslados de bodega. Beneficio: pesajes, órdenes de beneficio y canales. Inventario: etiquetas en sus bodegas.</p>
        </Card>
      </div>
    </div>
  );
}
