import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Ban, CircleX, History, Lock, LoaderCircle, PackageCheck, Save, SquarePen, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarPinDialog } from '@/components/ui/confirmar-pin-dialog';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { tieneModulo, usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { Ficha } from './DetalleDCPage';
import { AgregarGuiaDialog } from './GuiasTransportePage';
import { ESTADOS_DC, sinPesoFrioDe, TIPO_DESPACHO, useAnularOrdenDC, useCerrarOrdenDC, useEditarOrdenDC, useOrdenDCParaEditar, type OrdenDCParaEditar, type TipoDespacho } from './ordenes-api';
import { opcionCliente, SelectorTipo } from './RegistrarDCPage';

/* 08A Despacho → 08.3 Editar información de una orden de despacho 2.0: la ficha (estado real,
 * avisos, contenido) encima del formulario; cada campo dice por qué está bloqueado. Tipo y cliente
 * solo sin registros; tienda (posta) mientras no haya pre-órdenes; fecha de proceso ayer / hoy /
 * mañana (permiso `programar`) y punto de envío (canales) mientras no esté alistada; estado
 * activo / inactivo. Acciones: **reabrir** una alistada (permiso `reabrir`, motivo), **cerrar /
 * alistar** desde aquí con las reglas de la estación (permiso `cerrar`, PIN), **anular** una vacía
 * (permiso `anular`, PIN + motivo) y **crear la guía** de una alistada sin guía. Todo queda en la
 * bitácora de la orden (línea de tiempo). */

type EstadoEditable = 'activo' | 'inactivo' | 'facturado';
const MODULO = '/despacho/editar';
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const ACCION: Record<string, { texto: string; clase: string }> = {
  creada: { texto: 'Registrada', clase: 'bg-muted text-muted-foreground' },
  pistoleo: { texto: 'Lectura', clase: 'bg-sky-100 text-sky-800' },
  arrume: { texto: 'Arrume', clase: 'bg-violet-100 text-violet-800' },
  cerrada: { texto: 'Alistada', clase: 'bg-emerald-100 text-emerald-800' },
  guia: { texto: 'Guía', clase: 'bg-amber-100 text-amber-900' },
  guia_eliminada: { texto: 'Guía eliminada', clase: 'bg-red-100 text-red-800' },
  guia_desasociada: { texto: 'Guía quitada', clase: 'bg-red-100 text-red-800' },
  editada: { texto: 'Editada', clase: 'bg-amber-100 text-amber-900' },
  reabierta: { texto: 'Reabierta', clase: 'bg-orange-100 text-orange-800' },
  anulada: { texto: 'Anulada', clase: 'bg-red-100 text-red-800' },
};

export function EditarDCPage() {
  const { id } = useParams();
  const { data, isLoading, isError, refetch } = useOrdenDCParaEditar(id);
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
        {data && (
          <Link to={`/despacho/listar/${data.id}`} title="Ver la ficha completa" className={botonIcono}>
            <Truck className="size-6" />
          </Link>
        )}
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
      {data && (
        <>
          <Ficha o={data} imprimir={() => undefined} generando={false} compacta />
          <Formulario key={`${data.id}-${data.tipo}-${data.cliente.id}-${data.tienda?.id ?? ''}-${data.estado}-${data.fecha}-${data.puntoEnvioId ?? ''}`} o={data} recargar={() => void refetch()} />
          <Bitacora o={data} />
        </>
      )}
    </div>
  );
}

function Bloqueo({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return (
    <span className="mt-1 inline-flex items-start gap-1 text-[11px] text-muted-foreground">
      <Lock className="mt-0.5 size-3 shrink-0" /> {texto}
    </span>
  );
}

function Formulario({ o, recargar }: { o: OrdenDCParaEditar; recargar: () => void }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const editar = useEditarOrdenDC(o.id);
  const anular = useAnularOrdenDC(o.id);
  const cerrar = useCerrarOrdenDC(o.id);
  const estadoInicial: EstadoEditable = o.estado === 'activo' ? 'activo' : o.alistada ? 'facturado' : 'inactivo';
  const puede = usePuede(MODULO);
  const puedeGuias = tieneModulo(user, '/despacho/guias-transporte');
  const [tipo, setTipo] = useState<TipoDespacho>(o.tipo);
  const [clienteId, setClienteId] = useState(o.cliente.id);
  const [tiendaId, setTiendaId] = useState(o.tienda?.id ?? '');
  const [puntoId, setPuntoId] = useState(o.puntoEnvioId ?? '');
  const [fecha, setFecha] = useState(o.fecha);
  const [estado, setEstado] = useState<EstadoEditable>(estadoInicial);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [accion, setAccion] = useState<'anular' | 'cerrar' | null>(null);
  const [guia, setGuia] = useState(false);

  const cliente = o.clientes.find((c) => c.id === clienteId) ?? null;
  const tiendas = tipo === 'posta' ? (cliente?.tiendas ?? []) : [];
  const puntos = tipo !== 'posta' ? (cliente?.puntosEnvio ?? []) : [];
  const tiendaFinal = tipo === 'posta' ? tiendaId || null : null;
  const puntoFinal = tipo !== 'posta' ? puntoId || null : null;
  const cambios = {
    ...(tipo !== o.tipo ? { tipo } : {}),
    ...(clienteId !== o.cliente.id ? { clienteId } : {}),
    ...(tiendaFinal !== (o.tienda?.id ?? null) ? { tiendaId: tiendaFinal } : {}),
    ...(puntoFinal !== (o.puntoEnvioId ?? null) ? { puntoEnvioId: puntoFinal } : {}),
    ...(fecha !== o.fecha ? { processDate: fecha } : {}),
    ...((o.puedeCambiarEstado || o.puedeReabrir) && estado !== estadoInicial && estado !== 'facturado' ? { status: estado } : {}),
  };
  const hayCambios = Object.keys(cambios).length > 0;
  // Alistada → activo = reabrir: vuelve a la estación. Requiere la acción "reabrir" y motivo.
  const reabre = o.alistada && estado === 'activo';
  // Alistada sin guía: cambiar la tienda redirige el despacho (la remisión sale a la nueva). Motivo obligatorio.
  const cambiaTiendaAlistada = o.alistada && tiendaFinal !== (o.tienda?.id ?? null);
  const cambiaFecha = fecha !== o.fecha;
  const puedeGuardar = hayCambios && !!cliente && !editar.isPending && (!reabre || (puede('reabrir') && motivo.trim().length >= 3)) && (!cambiaFecha || puede('programar')) && (!cambiaTiendaAlistada || (!!tiendaFinal && !reabre && motivo.trim().length >= 3));
  const e = ESTADOS_DC[o.estado];
  const sinGuia = o.alistada && o.remisiones.some((m) => !m.guia);

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    setOk(null);
    try {
      await editar.mutateAsync({ ...cambios, motivo: motivo.trim() || undefined });
      setMotivo('');
      setOk(reabre ? `La DC${o.dc} volvió a quedar abierta en la estación.` : cambiaTiendaAlistada ? `La DC${o.dc} ahora se despacha a ${tiendas.find((t) => t.id === tiendaFinal)?.nombre ?? 'la nueva tienda'}; su remisión sale con esa tienda.` : 'Cambios guardados.');
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron guardar los cambios.'));
    }
  };

  return (
    <>
      <ConfirmarPinDialog
        abierto={accion === 'anular'}
        titulo={`Anular la DC${o.dc}`}
        descripcion={`${TIPO_DESPACHO[o.tipo].label} · ${o.cliente.concepto}${o.destino ? ` · ${o.destino}` : ''} · registrada ${fmtHora(o.creadaAt)}. No tiene registros: queda anulada (el número no se reutiliza) y aparece en "Anuladas" de Listar con el motivo.`}
        accion="Anular"
        destructiva
        motivo={{ placeholder: 'Ej.: se registró por error / duplicada de la DC n' }}
        onCerrar={() => setAccion(null)}
        onConfirmar={async (pin, m) => {
          try {
            const r = await anular.mutateAsync({ pin, motivo: m });
            navigate(`/despacho/editar?anulada=${r.dc}`);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudo anular la orden.');
          }
        }}
      />
      <ConfirmarPinDialog
        abierto={accion === 'cerrar'}
        titulo={`Cerrar (alistar) la DC${o.dc}`}
        descripcion={
          <div className="space-y-1">
            <p>
              {fmtEntero(o.registrado.empaques)} {o.tipo === 'posta' ? 'empaques' : 'canales'} · {o.registrado.kg} kg · {o.cliente.concepto}
              {o.destino ? ` · ${o.destino}` : ''}. Queda alistada como si la hubiera cerrado la estación: sale de inventario, se genera la remisión y ya no se le agregan ni quitan registros (para eso habría que reabrirla).
            </p>
            {o.preordenesIncompletas > 0 && <p className="text-amber-800">{o.preordenesIncompletas} pre-orden(es) incompleta(s): el PIN autoriza cerrarlas así.</p>}
            {o.sinPesoFrio > 0 && <p className="text-amber-800">{o.sinPesoFrio} canal(es) sin peso en frío: la remisión saldrá con el peso caliente.</p>}
            {o.tipo !== 'posta' && !o.tienda && <p className="text-muted-foreground">Destino: {puntoId ? (puntos.find((p) => p.id === puntoId)?.razonSocial ?? 'punto de envío') : 'al cliente'} (cámbialo arriba antes de cerrar si hace falta).</p>}
          </div>
        }
        accion="Cerrar orden"
        motivo={{ etiqueta: 'Motivo (opcional)', placeholder: 'Ej.: la estación no la cerró al terminar el turno' }}
        onCerrar={() => setAccion(null)}
        onConfirmar={async (pin, m) => {
          try {
            const r = await cerrar.mutateAsync({ pin, motivo: m || undefined, puntoEnvioId: o.tipo !== 'posta' ? puntoId || null : undefined, confirmarSinPesoFrio: true });
            setOk(`DC${r.dc} alistada${r.remisiones > 1 ? ` con ${r.remisiones} remisiones` : ''}. Ahora puedes crearle la guía de transporte.`);
            recargar();
            return null;
          } catch (err) {
            const n = sinPesoFrioDe(err);
            return n != null ? `${n} canales sin peso en frío.` : mensajeError(err, 'No se pudo cerrar la orden.');
          }
        }}
      />
      {guia && <AgregarGuiaDialog abierto={guia} ordenInicial={o.id} onCerrar={() => setGuia(false)} onCreada={(g) => { setOk(`Guía ${g.codigo} agregada a la DC${o.dc}.`); recargar(); }} />}

      <form onSubmit={guardar} className="flex flex-col gap-5">
        <Card className="grid gap-4 p-4 sm:grid-cols-3 sm:p-5">
          <Campo etiqueta="DC No." htmlFor="ed-dc">
            <Input id="ed-dc" readOnly tabIndex={-1} value={`DC${o.dc}`} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Fec. de registro" htmlFor="ed-fecha-registro">
            <Input id="ed-fecha-registro" readOnly tabIndex={-1} value={fmtFecha(o.fechaRegistro)} className={bloqueado} title="Es el día en que se creó la orden" />
            {o.registroDesfasado && <Bloqueo texto="La estación la creó pasada la medianoche y guardó la fecha del día anterior." />}
          </Campo>
          <Campo etiqueta="Fec. de proceso" htmlFor="ed-fecha">
            {o.puedeCambiarFecha && puede('programar') ? (
              <div className="flex gap-1">
                {o.fechasPermitidas.map((f, k) => (
                  <button key={f} type="button" id={k === 1 ? 'ed-fecha' : undefined} onClick={() => setFecha(f)} className={cn('h-9 flex-1 rounded-md border px-1 text-xs font-medium', fecha === f ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card hover:bg-accent/60')} title={fmtFecha(f)}>
                    {k === 0 ? 'Ayer' : k === 1 ? 'Hoy' : 'Mañana'} · {fmtFecha(f).slice(0, 5)}
                  </button>
                ))}
                {!o.fechasPermitidas.includes(o.fecha) && <span className="self-center text-[11px] text-muted-foreground">actual {fmtFecha(o.fecha)}</span>}
              </div>
            ) : (
              <>
                <Input id="ed-fecha" readOnly tabIndex={-1} value={fmtFecha(o.fecha)} className={bloqueado} />
                <Bloqueo texto={o.porque.fecha ?? (!puede('programar') ? 'Sin permiso para cambiar la fecha de proceso (Configuración → Permisos).' : null)} />
              </>
            )}
          </Campo>

          <Campo etiqueta="Tipo de despacho" className="sm:col-span-3">
            <SelectorTipo
              valor={tipo}
              disabled={!o.puedeCambiarCliente}
              onChange={(t) => {
                setTipo(t);
                if (t !== 'posta') setTiendaId('');
                else setPuntoId('');
              }}
            />
            <Bloqueo texto={o.porque.cliente} />
          </Campo>

          {o.puedeCambiarCliente ? (
            <Campo etiqueta="Cliente" htmlFor="ed-cliente" className="sm:col-span-3">
              <Combobox
                id="ed-cliente"
                value={clienteId}
                onChange={(v) => {
                  setClienteId(v);
                  setTiendaId(v === o.cliente.id ? (o.tienda?.id ?? '') : '');
                  setPuntoId(v === o.cliente.id ? (o.puntoEnvioId ?? '') : '');
                }}
                options={o.clientes.map((c) => ({ value: c.id, label: opcionCliente(c) }))}
                placeholder="Escribe para buscar el cliente"
                emptyText="Ningún cliente coincide"
              />
            </Campo>
          ) : (
            <Campo etiqueta="Cliente" htmlFor="ed-cliente-b" className="sm:col-span-3">
              <Input id="ed-cliente-b" readOnly tabIndex={-1} value={`${o.cliente.nit ? `${o.cliente.nit} - ` : ''}${o.cliente.concepto}`} className={bloqueado} />
            </Campo>
          )}

          {tipo === 'posta' && (
            <Campo etiqueta="Tienda (opcional)" htmlFor="ed-tienda" className="sm:col-span-3">
              {o.puedeCambiarTienda || o.puedeCambiarCliente ? (
                <Select id="ed-tienda" value={tiendaId} onChange={(ev) => setTiendaId(ev.target.value)} disabled={!cliente || !tiendas.length}>
                  <option value="" disabled={o.alistada}>{!cliente ? 'Primero elige el cliente' : tiendas.length ? (o.alistada ? 'Elige la nueva tienda' : 'Al cliente · las tiendas se eligen al alistar') : 'El cliente no tiene tiendas'}</option>
                  {[...tiendas].sort((a, b) => (b.ultima ?? '').localeCompare(a.ultima ?? '') || a.codigo.localeCompare(b.codigo, undefined, { numeric: true })).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.codigo} - {t.nombre}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input id="ed-tienda" readOnly tabIndex={-1} value={o.tienda ? `${o.tienda.codigo} - ${o.tienda.nombre}` : 'Al cliente'} className={bloqueado} />
              )}
              <Bloqueo
                texto={
                  o.puedeCambiarTienda || o.puedeCambiarCliente
                    ? o.alistada
                      ? 'Ya está alistada y sin guía de transporte: puedes redirigirla a otra tienda del cliente; la remisión sale con la nueva tienda (las etiquetas impresas conservan la tienda original). Escribe el motivo abajo.'
                      : o.registrado.empaques && !o.tienda
                        ? 'Ojo: ya hay registros; fijar una tienda hace que toda la orden salga a esa tienda.'
                        : null
                    : o.porque.tienda
                }
              />
            </Campo>
          )}

          {tipo !== 'posta' && (
            <Campo etiqueta="Punto de envío (opcional)" htmlFor="ed-punto" className="sm:col-span-3">
              {o.puedeCambiarPunto || o.puedeCambiarCliente ? (
                <Select id="ed-punto" value={puntoId} onChange={(ev) => setPuntoId(ev.target.value)} disabled={!cliente || !puntos.length}>
                  <option value="">{!cliente ? 'Primero elige el cliente' : puntos.length ? 'Al cliente · la estación lo propone al cerrar' : 'El cliente no tiene puntos de envío'}</option>
                  {puntos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.razonSocial}
                      {p.municipio ? ` · ${p.municipio}` : ''}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input id="ed-punto" readOnly tabIndex={-1} value={o.destino ?? 'Al cliente'} className={bloqueado} />
              )}
              <Bloqueo texto={o.puedeCambiarPunto || o.puedeCambiarCliente ? null : o.porque.punto} />
            </Campo>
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
              <>
                <Input id="ed-estado" readOnly tabIndex={-1} value={`${e.label} · ${e.descripcion}`} className={bloqueado} />
                <Bloqueo texto={o.porque.estado ?? (o.puedeReabrir && !puede('reabrir') ? 'Sin permiso para reabrir órdenes alistadas (Configuración → Permisos).' : null)} />
              </>
            )}
          </Campo>

          {(reabre || hayCambios) && (
            <Campo etiqueta={reabre ? 'Motivo (obligatorio para reabrir)' : cambiaTiendaAlistada ? 'Motivo (obligatorio para cambiar la tienda)' : 'Motivo (opcional, queda en la bitácora)'} htmlFor="ed-motivo" className="sm:col-span-3">
              <Input id="ed-motivo" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} maxLength={300} placeholder={reabre ? 'Ej.: faltó pistolear 3 canastillas / se cerró por error' : cambiaTiendaAlistada ? 'Ej.: el cliente pidió el despacho para otra tienda' : 'Ej.: cambio de camión / el cliente pidió otra fecha'} />
            </Campo>
          )}

          <div className="text-xs text-muted-foreground sm:col-span-3">
            {reabre && <p className="text-amber-800">Al guardar, la DC{o.dc} vuelve a quedar abierta en la estación, deja de contar como despachada hasta que se cierre otra vez y sus remisiones se renumeran al cerrarla.</p>}
            {cambiaTiendaAlistada && tiendaFinal && <p className="text-amber-800">Al guardar, la DC{o.dc} sigue alistada pero se despacha a {tiendas.find((t) => t.id === tiendaFinal)?.codigo} - {tiendas.find((t) => t.id === tiendaFinal)?.nombre}: la remisión y la guía de transporte salen con esa tienda.</p>}
            {!o.alistada && tipo !== o.tipo && <p className="text-amber-800">Al guardar, la DC{o.dc} pasa a {TIPO_DESPACHO[tipo].label.toLowerCase()} y se trabaja en esa estación.</p>}
            {cambiaFecha && <p className="text-amber-800">La estación verá la orden con fecha de proceso {fmtFecha(fecha)}.</p>}
            {!hayCambios && !o.alistada && <p>Cambia lo que haga falta y guarda; o usa las acciones de abajo para cerrarla o anularla.</p>}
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

        <div className="flex flex-wrap items-center justify-center gap-3">
          {o.puedeCerrar && puede('cerrar') && (
            <Button type="button" variant="outline" onClick={() => setAccion('cerrar')} className="h-10 border-emerald-300 text-emerald-800 hover:bg-emerald-50" title={o.porque.cerrar ?? 'Alistar la orden como lo haría la estación (PIN)'}>
              <PackageCheck /> Cerrar (alistar) desde aquí
            </Button>
          )}
          {!o.puedeCerrar && o.arrumesAbiertos > 0 && <span className="text-xs text-amber-800">{o.porque.cerrar}</span>}
          {o.puedeAnular && puede('anular') && (
            <Button type="button" variant="outline" onClick={() => setAccion('anular')} className="h-10 border-red-200 text-red-700 hover:bg-red-50" title="Anular la orden (PIN + motivo)">
              <Ban /> Anular
            </Button>
          )}
          {sinGuia && puedeGuias && (
            <Button type="button" variant="outline" onClick={() => setGuia(true)} className="h-10" title="Crear la guía de transporte con esta orden ya elegida">
              <Truck /> Crear guía de transporte
            </Button>
          )}
          {(!o.alistada || (o.puedeReabrir && puede('reabrir'))) && (
            <Button type="submit" size="lg" disabled={!puedeGuardar} title={reabre && motivo.trim().length < 3 ? 'Escribe el motivo para reabrir' : 'Guardar cambios'} className="h-14 w-14 p-0 [&_svg]:size-7">
              {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
              <span className="sr-only">Guardar cambios</span>
            </Button>
          )}
        </div>
      </form>
    </>
  );
}

/** Línea de tiempo de la orden, incluida la bitácora del administrativo (ediciones, reapertura, cierre, anulación). */
function Bitacora({ o }: { o: OrdenDCParaEditar }) {
  if (!o.linea.length) return null;
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm font-semibold">
        <History className="size-4 text-muted-foreground" /> Bitácora de la orden
      </div>
      <ul className="divide-y divide-border">
        {o.linea.map((b, i) => {
          const a = ACCION[b.accion] ?? { texto: b.accion, clase: 'bg-muted text-muted-foreground' };
          return (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 py-2 text-sm">
              <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">{fmtHora(b.fecha)}</span>
              <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', a.clase)}>{a.texto}</span>
              <span className="min-w-0 flex-1">{b.detalle}</span>
              <span className="text-xs text-muted-foreground">{b.usuario}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
