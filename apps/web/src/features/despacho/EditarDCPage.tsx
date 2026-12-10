import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, LoaderCircle, Save, SquarePen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADOS_DC, TIPO_DESPACHO, useEditarOrdenDC, useOrdenDCParaEditar, type OrdenDCParaEditar, type TipoDespacho } from './ordenes-api';
import { opcionCliente, SelectorTipo } from './RegistrarDCPage';

/* 08A Despacho → 08.3 Editar información de una orden de despacho (la pantalla de FrigoAPP):
 * el cliente (y el tipo y la tienda) solo mientras la estación no haya registrado nada en la
 * orden; el estado activo/inactivo mientras no esté alistada. Alistada la pone la estación al
 * cerrar la orden (genera la remisión); desde aquí se puede volver a abrir (acción "reabrir")
 * mientras ninguna remisión tenga guía de transporte. Las fechas no se modifican. */

type EstadoEditable = 'activo' | 'inactivo' | 'facturado';

export function EditarDCPage() {
  const { id } = useParams();
  const { data, isLoading, isError } = useOrdenDCParaEditar(id);
  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <SquarePen className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            <Link to="/despacho/editar" className="hover:underline">
              Despacho · Editar información
            </Link>
          </p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Editar orden de despacho {data ? `DC${data.dc}` : ''}</h1>
        </div>
        <Link to="/despacho/editar" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>
      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}
      {data && <Formulario key={`${data.id}-${data.tipo}-${data.cliente.id}-${data.tienda?.id ?? ''}-${data.estado}`} o={data} />}
    </div>
  );
}

function Formulario({ o }: { o: OrdenDCParaEditar }) {
  const editar = useEditarOrdenDC(o.id);
  const estadoInicial: EstadoEditable = o.estado === 'activo' ? 'activo' : o.alistada ? 'facturado' : 'inactivo';
  const puede = usePuede('/despacho/editar');
  const [tipo, setTipo] = useState<TipoDespacho>(o.tipo);
  const [clienteId, setClienteId] = useState(o.cliente.id);
  const [tiendaId, setTiendaId] = useState(o.tienda?.id ?? '');
  const [estado, setEstado] = useState<EstadoEditable>(estadoInicial);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const cliente = o.clientes.find((c) => c.id === clienteId) ?? null;
  const tiendas = tipo === 'posta' ? (cliente?.tiendas ?? []) : [];
  const tiendaFinal = tipo === 'posta' ? tiendaId || null : null;
  const cambios = {
    ...(tipo !== o.tipo ? { tipo } : {}),
    ...(clienteId !== o.cliente.id ? { clienteId } : {}),
    ...(tiendaFinal !== (o.tienda?.id ?? null) ? { tiendaId: tiendaFinal } : {}),
    ...((o.puedeCambiarEstado || o.puedeReabrir) && estado !== estadoInicial && estado !== 'facturado' ? { status: estado } : {}),
  };
  const hayCambios = Object.keys(cambios).length > 0;
  // Alistada → activo = reabrir: vuelve a la estación. Requiere la acción "reabrir".
  const reabre = o.alistada && estado === 'activo';
  const puedeGuardar = hayCambios && !!cliente && !editar.isPending && (!reabre || puede('reabrir'));
  const e = ESTADOS_DC[o.estado];

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    setOk(null);
    try {
      await editar.mutateAsync(cambios);
      setOk('Cambios guardados.');
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron guardar los cambios.'));
    }
  };

  return (
    <form onSubmit={guardar} className="flex flex-col gap-5">
      <Card className="grid gap-4 p-4 sm:grid-cols-3 sm:p-5">
        <Campo etiqueta="DC No." htmlFor="ed-dc">
          <Input id="ed-dc" readOnly tabIndex={-1} value={`DC${o.dc}`} className={cn(bloqueado, 'font-semibold text-primary')} />
        </Campo>
        <Campo etiqueta="Fec. de registro" htmlFor="ed-fecha-registro">
          <Input id="ed-fecha-registro" readOnly tabIndex={-1} value={fmtFecha(o.fechaRegistro)} className={bloqueado} title="Es el día en que se creó la orden" />
        </Campo>
        <Campo etiqueta="Fec. de proceso" htmlFor="ed-fecha">
          <Input id="ed-fecha" readOnly tabIndex={-1} value={fmtFecha(o.fecha)} className={bloqueado} title="Es el día en que se creó la orden" />
        </Campo>

        <Campo etiqueta="Tipo de despacho" className="sm:col-span-3">
          <SelectorTipo
            valor={tipo}
            disabled={!o.puedeCambiarCliente}
            onChange={(t) => {
              setTipo(t);
              if (t !== 'posta') setTiendaId('');
            }}
          />
        </Campo>

        {o.puedeCambiarCliente ? (
          <>
            <Campo etiqueta="Cliente" htmlFor="ed-cliente" className={tipo === 'posta' ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <Combobox
                id="ed-cliente"
                value={clienteId}
                onChange={(v) => {
                  setClienteId(v);
                  setTiendaId(v === o.cliente.id ? (o.tienda?.id ?? '') : '');
                }}
                options={o.clientes.map((c) => ({ value: c.id, label: opcionCliente(c) }))}
                placeholder="Escribe para buscar el cliente"
                emptyText="Ningún cliente coincide"
              />
            </Campo>
            {tipo === 'posta' && (
              <Campo etiqueta="Tienda (opcional)" htmlFor="ed-tienda">
                <Select id="ed-tienda" value={tiendaId} onChange={(ev) => setTiendaId(ev.target.value)} disabled={!cliente || !tiendas.length}>
                  <option value="">{!cliente ? 'Primero elige el cliente' : tiendas.length ? 'Al cliente · las tiendas se eligen al alistar' : 'El cliente no tiene tiendas'}</option>
                  {tiendas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.codigo} - {t.nombre}
                    </option>
                  ))}
                </Select>
              </Campo>
            )}
          </>
        ) : (
          <>
            <Campo etiqueta="Cliente" htmlFor="ed-cliente-b" className={o.tienda ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <Input id="ed-cliente-b" readOnly tabIndex={-1} value={`${o.cliente.nit ? `${o.cliente.nit} - ` : ''}${o.cliente.concepto}`} className={bloqueado} title="La orden ya tiene registros en la estación" />
            </Campo>
            {o.tienda && (
              <Campo etiqueta="Tienda" htmlFor="ed-tienda-b">
                <Input id="ed-tienda-b" readOnly tabIndex={-1} value={`${o.tienda.codigo} - ${o.tienda.nombre}`} className={bloqueado} />
              </Campo>
            )}
          </>
        )}

        <Campo etiqueta="Estado" htmlFor="ed-estado" className="sm:col-span-3">
          {o.puedeCambiarEstado ? (
            <Select id="ed-estado" value={estado} onChange={(ev) => setEstado(ev.target.value as EstadoEditable)}>
              {(['activo', 'inactivo'] as const).map((v) => (
                <option key={v} value={v}>
                  {ESTADOS_DC[v].label} · {ESTADOS_DC[v].descripcion}
                </option>
              ))}
            </Select>
          ) : o.puedeReabrir && puede('reabrir') ? (
            <Select id="ed-estado" value={estado} onChange={(ev) => setEstado(ev.target.value as EstadoEditable)}>
              <option value="facturado">
                {ESTADOS_DC.facturado.label} · {ESTADOS_DC.facturado.descripcion}
              </option>
              <option value="activo">Activo · volver a abrir la orden en la estación</option>
            </Select>
          ) : (
            <Input id="ed-estado" readOnly tabIndex={-1} value={`${e.label} · ${e.descripcion}`} className={bloqueado} />
          )}
        </Campo>

        <div className="text-xs text-muted-foreground sm:col-span-3">
          <p>
            {o.alistada
              ? o.puedeReabrir
                ? `La DC${o.dc} está alistada: la estación la cerró y generó ${o.remisiones.length === 1 ? 'la remisión' : `${o.remisiones.length} remisiones`}. ${puede('reabrir') ? 'Se puede volver a abrir (estado Activo): regresa a la estación para agregar o quitar y se cierra de nuevo; las remisiones se renumeran al cerrarla.' : 'Tu usuario no tiene la acción de reabrir órdenes de despacho.'}`
                : `La DC${o.dc} está alistada y ${o.remisionesConGuia === 1 ? 'su remisión ya tiene' : `${o.remisionesConGuia} remisiones ya tienen`} guía de transporte: para reabrirla elimina primero la guía en Guías de transporte.`
              : o.puedeCambiarCliente
                ? 'La estación no ha registrado nada en esta orden: se puede cambiar el tipo, el cliente, la tienda y el estado.'
                : `La estación ya registró ${fmtEntero(o.registrado.empaques)} ${o.tipo === 'posta' ? 'empaques' : 'canales'}${o.registrado.preordenes ? ` y ${fmtEntero(o.registrado.preordenes)} pre-órdenes` : ''} en la DC${o.dc}: el tipo, el cliente y la tienda ya no se cambian; solo el estado (inactiva = deja de mostrarse en la estación).`}
          </p>
          {reabre && <p className="mt-1 text-amber-800">Al guardar, la DC{o.dc} vuelve a quedar abierta en la estación y deja de contar como despachada hasta que se cierre otra vez.</p>}
          {!o.alistada && tipo !== o.tipo && <p className="mt-1 text-amber-800">Al guardar, la DC{o.dc} pasa a {TIPO_DESPACHO[tipo].label.toLowerCase()} y se trabaja en esa estación.</p>}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive sm:col-span-3">
            {error}
          </p>
        )}
        {ok && !hayCambios && (
          <p role="status" className="text-sm text-primary sm:col-span-3">
            {ok}
          </p>
        )}
      </Card>

      {(!o.alistada || (o.puedeReabrir && puede('reabrir'))) && (
        <div className="flex justify-center">
          <Button type="submit" size="lg" disabled={!puedeGuardar} title="Guardar cambios" className="h-14 w-14 p-0 [&_svg]:size-7">
            {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
            <span className="sr-only">Guardar cambios</span>
          </Button>
        </div>
      )}
    </form>
  );
}
