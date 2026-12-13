import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CircleX, LoaderCircle, Lock, LockOpen, Save, SquarePen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useEditarOP, useOrdenParaEditar, type EditarOrdenInput, type EstadoTraslado, type OrdenParaEditar, type ServicioOP, type TrasladoCandidato } from './api';
import { SERVICIOS, nombreOrden } from './ListarOrdenesPage';

/* 04.5 Editar información de una orden de producción (la pantalla de FrigoAPP, sin "animales"):
 *  - Servicio, OD (desposte) o cliente (acondicionamiento): solo mientras la orden no tenga
 *    movimientos (etiquetas/canastillas; en acondicionamiento también productos en la OT).
 *    Cambiar el servicio anula la orden y abre la del otro servicio con los mismos datos.
 *  - Fecha de proceso, estado (activo = abierta, inactivo = cerrada) y tipo: siempre.
 *  - Acondicionamiento: tipo (porcionado/inyectado) de la OC y de su OT, que define en qué
 *    módulo de la estación sale la OT (Traslado Porcionado o Traslado Inyectado), y estado de la
 *    OT: activa (se registra en la estación), cerrada (la OC sale en Rotulado Acondicionamiento)
 *    o inactiva (no sale en ningún lado). Reabrirla solo sirve para agregar productos (la
 *    estación no deja quitar los que ya se usaron). */

const kg0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const ESTADOS = [
  { value: 'activo', label: 'Activo', descripcion: 'orden abierta' },
  { value: 'inactivo', label: 'Inactivo', descripcion: 'orden cerrada' },
] as const;
/** Estados de la OT (acondicionamiento) y lo que significan en la estación. */
const ESTADOS_OT: { value: EstadoTraslado; label: string }[] = [
  { value: 'activo', label: 'Activa · se registra en la estación' },
  { value: 'facturado', label: 'Cerrada · la OC sale en Rotulado' },
  { value: 'inactivo', label: 'Inactiva · no sale en la estación' },
];
const moduloTraslado = (p: 'porcionado' | 'inyectado') => (p === 'inyectado' ? 'Traslado Inyectado' : 'Traslado Porcionado');
const opcionOD = (t: TrasladoCandidato) =>
  `OD${t.numero} · ${t.cliente} · ${fmtEntero(t.piezas)} canales · ${kg0.format(t.kg)} kg · ${fmtFecha(t.fecha)}${t.estado === 'activo' ? ' · abierta' : ''}${t.ordenes ? ` · ya tiene ${t.ordenes} ${t.ordenes === 1 ? 'orden' : 'órdenes'}` : ''}`;

export function EditarOrdenProduccionPage() {
  const { servicio, id } = useParams();
  const { data, isLoading, isError } = useOrdenParaEditar(servicio, id);
  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <SquarePen className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            <Link to="/orden-produccion/editar" className="hover:underline">
              Editar información
            </Link>
          </p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Editar orden de producción {data ? nombreOrden(data.servicio, data.numero) : ''}</h1>
        </div>
        <Link to="/orden-produccion/editar" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>
      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}
      {data && <Formulario key={`${data.servicio}-${data.id}`} o={data} />}
    </div>
  );
}

function Formulario({ o }: { o: OrdenParaEditar }) {
  const navigate = useNavigate();
  const editar = useEditarOP(o.servicio, o.id);
  const [servicio, setServicio] = useState<ServicioOP>(o.servicio);
  const [trasladoId, setTrasladoId] = useState('');
  const [clienteId, setClienteId] = useState('');
  const [estado, setEstado] = useState<'activo' | 'inactivo'>(o.estado === 'activo' ? 'activo' : 'inactivo');
  const [proceso, setProceso] = useState<'porcionado' | 'inyectado'>(o.proceso === 'inyectado' ? 'inyectado' : 'porcionado');
  const [otAbierta, setOtAbierta] = useState(o.trasladoAbierto);
  const [otEstado, setOtEstado] = useState<EstadoTraslado>(o.trasladoEstado);
  const [fechaSacrificio, setFechaSacrificio] = useState(o.fechaSacrificio ?? '');
  // Motivo del cambio: queda en la bitácora de la orden (ficha e informe).
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const cambiaServicio = servicio !== o.servicio;
  const esDesposte = servicio === 'desposte';
  const bloqueadoOrigen = !o.puedeCambiarOrigen;
  // Al cambiar de servicio los números se reasignan: aquí solo se avisa cuál sería.
  const numero = cambiaServicio ? `${nombreOrden(servicio, o.siguientes[servicio])} (nuevo)` : nombreOrden(o.servicio, o.numero);

  useEffect(() => {
    setTrasladoId('');
    setClienteId('');
    setError(null);
  }, [servicio]);

  const od = o.desposte.find((t) => t.id === trasladoId) ?? null;
  const clienteSel = o.clientes.find((c) => c.id === clienteId) ?? null;
  const clienteTexto = od ? `${od.nit ? `${od.nit} - ` : ''}${od.cliente}` : clienteSel ? `${clienteSel.nit ? `${clienteSel.nit} - ` : ''}${clienteSel.cliente}` : o.clienteNit ? `${o.clienteNit} - ${o.cliente}` : o.cliente;

  const cambios: EditarOrdenInput = {
    ...(cambiaServicio ? { servicio } : {}),
    ...(estado !== (o.estado === 'activo' ? 'activo' : 'inactivo') ? { status: estado } : {}),
    ...(trasladoId ? { trasladoId } : {}),
    ...(clienteId ? { clienteId } : {}),
    ...(!esDesposte && (cambiaServicio || proceso !== o.proceso) ? { proceso } : {}),
    ...(!cambiaServicio && esDesposte && otAbierta !== o.trasladoAbierto ? { otStatus: otAbierta ? 'activo' : 'facturado' } : {}),
    ...(!cambiaServicio && !esDesposte && otEstado !== o.trasladoEstado ? { otStatus: otEstado } : {}),
    ...((fechaSacrificio || null) !== o.fechaSacrificio ? { fechaSacrificio: fechaSacrificio || null } : {}),
  };
  const hayCambios = Object.keys(cambios).length > 0;
  if (hayCambios && motivo.trim()) cambios.motivo = motivo.trim();
  const faltaOD = cambiaServicio && esDesposte && !trasladoId;
  const puedeGuardar = hayCambios && !faltaOD && !editar.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    setOk(null);
    try {
      const r = await editar.mutateAsync(cambios);
      if (r.servicio !== o.servicio || r.id !== o.id) {
        navigate(`/orden-produccion/editar/${r.servicio}/${r.id}`, { replace: true, state: { aviso: `La orden pasó a ${nombreOrden(r.servicio, r.numero)}.` } });
        return;
      }
      setOk('Cambios guardados.');
      setTrasladoId('');
      setClienteId('');
      setMotivo('');
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron guardar los cambios.'));
    }
  };

  const m = o.movimientos;
  const resumenMov = m.total
    ? [m.etiquetas ? `${fmtEntero(m.etiquetas)} etiquetas` : '', m.canastillas ? `${fmtEntero(m.canastillas)} canastillas` : '', m.itemsOT ? `${fmtEntero(m.itemsOT)} productos en la OT` : ''].filter(Boolean).join(', ')
    : null;

  return (
    <form onSubmit={guardar} className="flex flex-col gap-5">
      <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
        <Campo etiqueta="Orden No." htmlFor="ed-numero">
          <Input id="ed-numero" readOnly tabIndex={-1} value={numero} className={cn(bloqueado, 'font-semibold text-primary')} />
        </Campo>
        <Campo etiqueta="Servicio" htmlFor="ed-servicio">
          <Select id="ed-servicio" value={servicio} onChange={(e) => setServicio(e.target.value as ServicioOP)} disabled={bloqueadoOrigen} title={bloqueadoOrigen ? 'La orden ya tiene movimientos' : undefined}>
            {Object.entries(SERVICIOS).map(([v, x]) => (
              <option key={v} value={v}>
                {x.label}
              </option>
            ))}
          </Select>
        </Campo>
        <Campo etiqueta="Fec. de sacrificio" htmlFor="ed-fecha-sac">
          <Input id="ed-fecha-sac" type="date" value={fechaSacrificio} max={o.fecha} onChange={(e) => setFechaSacrificio(e.target.value)} title="Opcional: si la dejas vacía, la estación la toma de las canales o postas al etiquetar" />
          <p className="mt-1 text-xs text-muted-foreground">{fechaSacrificio ? (m.etiquetas ? `Aplica a las etiquetas que se impriman desde ahora (las ${fmtEntero(m.etiquetas)} ya impresas conservan su fecha).` : 'Las etiquetas saldrán con esta fecha.') : 'Vacía = la estación la calcula (canales de la OD o postas del traslado).'}</p>
        </Campo>
        <Campo etiqueta="Fec. de proceso" htmlFor="ed-fecha-proceso">
          <Input id="ed-fecha-proceso" readOnly tabIndex={-1} value={fmtFecha(o.fecha)} className={bloqueado} title="Es el día en que se creó la orden" />
        </Campo>

        {esDesposte ? (
          <>
            <Campo etiqueta={cambiaServicio ? 'Orden de despacho de Canal Fría (obligatoria para pasar a desposte)' : 'Orden de despacho de Canal Fría (traslado de canales a sala)'} htmlFor="ed-od" className="sm:col-span-2">
              {bloqueadoOrigen && !cambiaServicio ? (
                <div className="flex items-center gap-2">
                  <Input id="ed-od" readOnly tabIndex={-1} value={`OD${o.numeroTraslado} · ${fmtFecha(o.fechaTraslado)}`} className={cn(bloqueado, 'min-w-0 flex-1')} />
                  <BotonTraslado abierta={otAbierta} onToggle={() => setOtAbierta((v) => !v)} sigla="OD" abrir="Reabrir la OD: Canal Fría puede volver a pistolear o quitar canales" cerrar="Cerrar la OD: Canal Fría ya no modifica sus canales" />
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Combobox
                    id="ed-od"
                    value={trasladoId}
                    onChange={setTrasladoId}
                    options={o.desposte.map((t) => ({ value: t.id, label: opcionOD(t) }))}
                    placeholder={cambiaServicio ? 'Escribe el número de OD o el cliente' : `OD${o.numeroTraslado} · ${fmtFecha(o.fechaTraslado)} (escribe para cambiarla)`}
                    emptyText="Ninguna orden de despacho disponible"
                    className="min-w-0 flex-1"
                  />
                  {!cambiaServicio && !trasladoId && <BotonTraslado abierta={otAbierta} onToggle={() => setOtAbierta((v) => !v)} sigla="OD" abrir="Reabrir la OD: Canal Fría puede volver a pistolear o quitar canales" cerrar="Cerrar la OD: Canal Fría ya no modifica sus canales" />}
                </div>
              )}
            </Campo>
            <Campo etiqueta="Cliente" htmlFor="ed-cliente">
              <Input id="ed-cliente" readOnly tabIndex={-1} value={clienteTexto} className={bloqueado} title="En desposte el cliente es el de la orden de despacho" />
            </Campo>
          </>
        ) : (
          <>
            <Campo etiqueta="Cliente" htmlFor="ed-cliente-oc" className="sm:col-span-2">
              {bloqueadoOrigen ? (
                <Input id="ed-cliente-oc" readOnly tabIndex={-1} value={clienteTexto} className={bloqueado} title="La orden ya tiene movimientos" />
              ) : (
                <Combobox id="ed-cliente-oc" value={clienteId} onChange={setClienteId} options={o.clientes.map((c) => ({ value: c.id, label: `${c.nit ?? 'SIN NIT'} - ${c.cliente}` }))} placeholder={`${clienteTexto} (escribe para cambiarlo)`} emptyText="Ningún cliente coincide" />
              )}
            </Campo>
            <Campo etiqueta="Orden de traslado de M.P. (postas) a sala" htmlFor="ed-ot">
              {cambiaServicio ? (
                <Input id="ed-ot" readOnly tabIndex={-1} value={`OT${o.siguientes.traslado} · se abre al guardar`} className={bloqueado} />
              ) : (
                <div className="flex items-center gap-2">
                  <Input id="ed-ot" readOnly tabIndex={-1} value={`OT${o.numeroTraslado} · ${fmtFecha(o.fechaTraslado)}${o.otItems ? ` · ${fmtEntero(o.otItems)} productos` : ''}`} className={cn(bloqueado, 'min-w-0 flex-1')} />
                  <Select aria-label={`Estado de la OT${o.numeroTraslado}`} value={otEstado} onChange={(e) => setOtEstado(e.target.value as EstadoTraslado)} className="w-auto shrink-0" title="Activa: la estación la registra en Traslado Porcionado o Inyectado · Cerrada: la OC sale en Rotulado Acondicionamiento · Inactiva: no sale en la estación">
                    {ESTADOS_OT.map((x) => (
                      <option key={x.value} value={x.value}>
                        {x.label}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </Campo>
          </>
        )}

        <Campo etiqueta="Estado" htmlFor="ed-estado">
          <Select id="ed-estado" value={estado} onChange={(e) => setEstado(e.target.value as 'activo' | 'inactivo')}>
            {ESTADOS.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label} · {x.descripcion}
              </option>
            ))}
          </Select>
        </Campo>
        <Campo etiqueta="Producto terminado" htmlFor="ed-producto">
          <Input id="ed-producto" readOnly tabIndex={-1} value="Postas de res" className={bloqueado} />
        </Campo>
        {!esDesposte && (
          <Campo etiqueta="Tipo de acondicionamiento" htmlFor="ed-proceso">
            <Select id="ed-proceso" value={proceso} onChange={(e) => setProceso(e.target.value as 'porcionado' | 'inyectado')}>
              <option value="porcionado">Porcionado</option>
              <option value="inyectado">Inyectado</option>
            </Select>
            <p className="mt-1 text-xs text-muted-foreground">
              Aplica a la OC y a su OT{cambiaServicio ? '' : o.numeroTraslado}: la OT se registra en la estación en <strong>{moduloTraslado(proceso)}</strong>.
            </p>
          </Campo>
        )}

        <div className="text-xs text-muted-foreground sm:col-span-2">
          {resumenMov ? (
            <p>
              La orden tiene movimientos ({resumenMov}): el servicio y {o.servicio === 'desposte' ? 'la orden de despacho' : 'el cliente'} ya no se cambian.
              {o.servicio === 'acondicionamiento' && o.otItems > 0 && ' La OT se puede reabrir solo para agregar productos; los ya trasladados no se pueden quitar.'}
            </p>
          ) : (
            <p>Sin movimientos: se puede cambiar el servicio{o.servicio === 'desposte' ? ', la orden de despacho' : ', el cliente'} y el estado.</p>
          )}
          {cambiaServicio && (
            <p className="mt-1 text-amber-800">
              Al guardar, {nombreOrden(o.servicio, o.numero)} se anula y se abre {nombreOrden(servicio, o.siguientes[servicio])}
              {servicio === 'acondicionamiento' ? ` con su OT${o.siguientes.traslado}` : ''} con la misma fecha y estado.
            </p>
          )}
          {!cambiaServicio && !esDesposte && otEstado !== o.trasladoEstado && (
            <p className="mt-1 text-amber-800">
              {otEstado === 'activo'
                ? `Al guardar se activa la OT${o.numeroTraslado}: vuelve a salir en ${moduloTraslado(proceso)} de la estación para agregar productos; la OC deja de verse en Rotulado hasta que se cierre.`
                : otEstado === 'facturado'
                  ? `Al guardar se cierra la OT${o.numeroTraslado}: la OC aparece en Rotulado Acondicionamiento.`
                  : `Al guardar se inactiva la OT${o.numeroTraslado}: no sale en ${moduloTraslado(proceso)} ni su OC en Rotulado hasta que se vuelva a activar o cerrar.`}
            </p>
          )}
          {!cambiaServicio && !esDesposte && proceso !== o.proceso && (
            <p className="mt-1 text-amber-800">
              Al guardar, la OC{o.numero} y la OT{o.numeroTraslado} pasan a {proceso}: la OT sale en {moduloTraslado(proceso)} de la estación.
            </p>
          )}
          {!cambiaServicio && esDesposte && otAbierta !== o.trasladoAbierto && <p className="mt-1 text-amber-800">{otAbierta ? `Al guardar se reabre la OD${o.numeroTraslado}: Canal Fría puede volver a pistolear o quitar canales de la orden.` : `Al guardar se cierra la OD${o.numeroTraslado}: sus canales quedan fijas.`}</p>}
        </div>
        <Campo etiqueta="Motivo del cambio (opcional, queda en la bitácora)" htmlFor="ed-motivo" className="sm:col-span-2">
          <Input id="ed-motivo" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: el cliente pidió cambiar a inyectado" />
        </Campo>
        {error && (
          <p role="alert" className="text-sm text-destructive sm:col-span-2">
            {error}
          </p>
        )}
        {ok && !hayCambios && (
          <p role="status" className="text-sm text-primary sm:col-span-2">
            {ok}
          </p>
        )}
      </Card>

      <div className="flex justify-center">
        <Button type="submit" size="lg" disabled={!puedeGuardar} title="Guardar cambios" className="h-14 w-14 p-0 [&_svg]:size-7">
          {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
          <span className="sr-only">Guardar cambios</span>
        </Button>
      </div>
    </form>
  );
}

/** Candado de la orden de traslado (OD de canales u OT de postas): abierta = la estación aún la modifica. */
function BotonTraslado({ abierta, onToggle, sigla, abrir, cerrar }: { abierta: boolean; onToggle: () => void; sigla: 'OD' | 'OT'; abrir: string; cerrar: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={!abierta}
      title={abierta ? cerrar : abrir}
      className={cn('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', abierta ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100' : 'border-border bg-muted text-muted-foreground hover:bg-accent')}
    >
      {abierta ? <LockOpen className="size-3.5" /> : <Lock className="size-3.5" />}
      {abierta ? `${sigla} abierta` : `${sigla} cerrada`}
    </button>
  );
}