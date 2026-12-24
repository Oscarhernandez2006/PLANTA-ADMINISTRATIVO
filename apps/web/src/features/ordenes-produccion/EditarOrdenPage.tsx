import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Ban, Check, CircleX, FileText, History, LoaderCircle, Lock, LockOpen, Save, SquarePen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADO_REAL_OP, fechaHora } from '@/features/informes/InformeDespostePage';
import { useAnularOP, useEditarOP, useOrdenParaEditar, type EditarOrdenInput, type EstadoTraslado, type OrdenParaEditar, type ServicioOP, type TrasladoCandidato } from './api';
import { SERVICIOS, nombreOrden } from './ListarOrdenesPage';

/* 04.5 Editar información de una orden de producción · 2.0
 *  - Servicio, OD (desposte) o cliente (acondicionamiento): solo sin movimientos. Cambiar el servicio
 *    anula la orden y abre la del otro servicio con los mismos datos.
 *  - Estado: cerrar con las reglas de la estación (etiquetas, canastillas abiertas) y permiso `cerrar`;
 *    reabrir con permiso `reabrir`, motivo y confirmación si ya salieron canastillas.
 *  - Fecha de proceso (con etiquetas permiso `editar` + motivo) y fecha de
 *    sacrificio manual junto a la calculada.
 *  - Acondicionamiento: tipo de la OC y su OT, estado de la OT, alinear la OT al tipo de la OC, OT
 *    propia si la OT es compartida.
 *  - Anular (permiso `anular`, motivo): solo sin etiquetas.
 *  - Panel con estado real, movimientos, avisos y bitácora; resumen de "qué va a pasar" antes de guardar. */

const kg0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const kg1 = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`);
type Estado = 'activo' | 'facturado';
const ESTADOS: { value: Estado; label: string; descripcion: string }[] = [
  { value: 'activo', label: 'Abierta', descripcion: 'activa en la estación' },
  { value: 'facturado', label: 'Cerrada', descripcion: 'como el cierre del supervisor' },
];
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
  const estado = data?.estadoReal ? ESTADO_REAL_OP[data.estadoReal] : null;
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
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
            Editar orden de producción {data ? nombreOrden(data.servicio, data.numero) : ''}
            {estado && <span className={cn('rounded px-2 py-0.5 text-xs font-semibold', estado.clase)}>{estado.texto}</span>}
            {data && data.diasAbierta >= 2 && data.estadoReal !== 'cerrada' && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">lleva {data.diasAbierta} días abierta</span>}
          </h1>
        </div>
        {data && (
          <>
            <Link to={`/orden-produccion/listar/${data.servicio}/${data.id}`} title="Ficha" className={botonIcono}>
              <FileText className="size-5" />
            </Link>
            <Link to={`${SERVICIOS[data.servicio].informe}/${data.id}`} title="Informe de producción" className={botonIcono}>
              <History className="size-5" />
            </Link>
          </>
        )}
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
  const location = useLocation();
  const editar = useEditarOP(o.servicio, o.id);
  const anular = useAnularOP(o.servicio, o.id);
  const estadoActual: Estado = o.estado === 'activo' ? 'activo' : 'facturado';
  const [servicio, setServicio] = useState<ServicioOP>(o.servicio);
  const [trasladoId, setTrasladoId] = useState('');
  const [clienteId, setClienteId] = useState('');
  const [estado, setEstado] = useState<Estado>(estadoActual);
  const [proceso, setProceso] = useState<'porcionado' | 'inyectado'>(o.proceso === 'inyectado' ? 'inyectado' : 'porcionado');
  const [otAbierta, setOtAbierta] = useState(o.trasladoAbierto);
  const [otEstado, setOtEstado] = useState<EstadoTraslado>(o.trasladoEstado);
  const [fechaSacrificio, setFechaSacrificio] = useState(o.fechaSacrificio ?? '');
  const [fechaProceso, setFechaProceso] = useState(o.fecha);
  const [alinearOT, setAlinearOT] = useState(false);
  const [otPropia, setOtPropia] = useState(false);
  const [cerrarCanastillas, setCerrarCanastillas] = useState(false);
  // Motivo del cambio: queda en la bitácora de la orden (ficha e informe).
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>((location.state as { aviso?: string } | null)?.aviso ?? null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [anulando, setAnulando] = useState(false);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');

  const cambiaServicio = servicio !== o.servicio;
  const esDesposte = servicio === 'desposte';
  const bloqueadoOrigen = !o.puedeCambiarOrigen;
  const m = o.movimientos;
  const P = o.permisos;
  // Al cambiar de servicio los números se reasignan: aquí solo se avisa cuál sería.
  const numero = cambiaServicio ? `${nombreOrden(servicio, o.siguientes[servicio])} (nuevo)` : nombreOrden(o.servicio, o.numero);

  useEffect(() => {
    setTrasladoId('');
    setClienteId('');
    setError(null);
    setConfirmar(null);
  }, [servicio]);

  const od = o.desposte.find((t) => t.id === trasladoId) ?? null;
  const clienteSel = o.clientes.find((c) => c.id === clienteId) ?? null;
  const clienteTexto = od ? `${od.nit ? `${od.nit} - ` : ''}${od.cliente}` : clienteSel ? `${clienteSel.nit ? `${clienteSel.nit} - ` : ''}${clienteSel.cliente}` : o.clienteNit ? `${o.clienteNit} - ${o.cliente}` : o.cliente;

  const quiereCerrar = estado === 'facturado' && estadoActual === 'activo';
  const quiereReabrir = estado === 'activo' && estadoActual === 'facturado';
  const cambiaFechaProceso = fechaProceso !== o.fecha;
  const cambiaSacrificio = (fechaSacrificio || null) !== o.fechaSacrificio;
  const cambiaTipo = !esDesposte && !cambiaServicio && proceso !== o.proceso;
  const cambiaOT = !cambiaServicio && !esDesposte && otEstado !== o.trasladoEstado && !otPropia;
  const cambiaOD = !cambiaServicio && esDesposte && otAbierta !== o.trasladoAbierto;

  const cambios: EditarOrdenInput = {
    ...(cambiaServicio ? { servicio } : {}),
    ...(estado !== estadoActual ? { status: estado } : {}),
    ...(trasladoId ? { trasladoId } : {}),
    ...(clienteId ? { clienteId } : {}),
    ...(!esDesposte && (cambiaServicio || cambiaTipo) ? { proceso } : {}),
    ...(cambiaOD ? { otStatus: otAbierta ? 'activo' : 'facturado' } : {}),
    ...(cambiaOT ? { otStatus: otEstado } : {}),
    ...(cambiaSacrificio ? { fechaSacrificio: fechaSacrificio || null } : {}),
    ...(cambiaFechaProceso && !cambiaServicio ? { processDate: fechaProceso } : {}),
    ...(alinearOT && !cambiaServicio ? { alinearOT: true } : {}),
    ...(otPropia && !cambiaServicio ? { otPropia: true } : {}),
    ...(quiereCerrar && cerrarCanastillas ? { cerrarCanastillas: true } : {}),
  };
  const hayCambios = Object.keys(cambios).length > 0;
  if (hayCambios && motivo.trim()) cambios.motivo = motivo.trim();

  // Motivo obligatorio en lo delicado; permisos por acción.
  const motivoObligatorio = quiereReabrir || cambiaServicio || otPropia || (cambiaFechaProceso && m.etiquetas > 0);
  const faltaMotivo = motivoObligatorio && !motivo.trim();
  const faltaOD = cambiaServicio && esDesposte && !trasladoId;
  const sinPermiso = (quiereCerrar && !P.cerrar) || (quiereReabrir && !P.reabrir) || (cambiaFechaProceso && m.etiquetas > 0 && !P.editar);
  const faltanCanastillas = quiereCerrar && o.canastillasAbiertas.length > 0 && !cerrarCanastillas;
  const puedeGuardar = hayCambios && !faltaOD && !faltaMotivo && !sinPermiso && !faltanCanastillas && !editar.isPending;

  // Qué va a pasar al guardar (y si pide confirmación por ser delicado).
  const previsto: { texto: string; grave?: boolean }[] = [];
  if (cambiaServicio) previsto.push({ texto: `${nombreOrden(o.servicio, o.numero)} se anula y se abre ${nombreOrden(servicio, o.siguientes[servicio])}${servicio === 'acondicionamiento' ? ` con su OT${o.siguientes.traslado}` : ''} con la misma fecha y estado.`, grave: true });
  if (trasladoId && od) previsto.push({ texto: `La OP pasa a la OD${od.numero} (${od.cliente}).` });
  if (clienteId && clienteSel) previsto.push({ texto: `La OC y su OT pasan al cliente ${clienteSel.cliente}.` });
  if (quiereCerrar) previsto.push({ texto: `Se cierra la orden como lo haría el supervisor en la estación (${fmtEntero(m.etiquetas)} etiquetas · ${kg1(o.kgEtiquetado)})${o.canastillasAbiertas.length ? ` y se cierran ${o.canastillasAbiertas.length} ${o.canastillasAbiertas.length === 1 ? 'canastilla abierta' : 'canastillas abiertas'}` : ''}.` });
  if (quiereReabrir) previsto.push({ texto: `Se reabre la orden: vuelve a Rotulado para etiquetar más.${m.despachadas + m.trasladadas ? ` Las ${m.despachadas + m.trasladadas} canastillas que ya salieron no cambian.` : ''}`, grave: true });
  if (cambiaFechaProceso && !cambiaServicio) previsto.push({ texto: `Fecha de proceso ${fmtFecha(o.fecha)} → ${fmtFecha(fechaProceso)}${m.etiquetas ? ` (la orden ya tiene ${fmtEntero(m.etiquetas)} etiquetas).` : '.'}`, grave: m.etiquetas > 0 });
  if (cambiaSacrificio) previsto.push({ texto: fechaSacrificio ? `Fecha de sacrificio fija ${fmtFecha(fechaSacrificio)}${m.etiquetas ? ` (aplica a las etiquetas nuevas; las ${fmtEntero(m.etiquetas)} ya impresas conservan la suya).` : '.'}` : 'La fecha de sacrificio vuelve a calcularse de las canales / postas.' });
  if (cambiaTipo) previsto.push({ texto: `La OC${o.numero}${otPropia ? '' : ` y la OT${o.numeroTraslado}`} pasan a ${proceso}: la OT sale en ${moduloTraslado(proceso)}.` });
  if (alinearOT && !cambiaTipo && !otPropia) previsto.push({ texto: `La OT${o.numeroTraslado} pasa a ${proceso} (el tipo de la OC): sale en ${moduloTraslado(proceso)}.` });
  if (otPropia) previsto.push({ texto: `La OC${o.numero} sale de la OT${o.numeroTraslado} (compartida) y se le abre la OT${o.siguientes.traslado} propia, vacía y activa, en ${moduloTraslado(proceso)}.`, grave: true });
  if (cambiaOT) previsto.push({ texto: otEstado === 'activo' ? `Se activa la OT${o.numeroTraslado}: vuelve a salir en ${moduloTraslado(proceso)} para agregar o quitar productos; la OC deja de verse en Rotulado hasta que se cierre.` : otEstado === 'facturado' ? `Se cierra la OT${o.numeroTraslado}: la OC aparece en Rotulado Acondicionamiento.` : `Se inactiva la OT${o.numeroTraslado}: no sale en ${moduloTraslado(proceso)} ni su OC en Rotulado.` });
  if (cambiaOD) previsto.push({ texto: otAbierta ? `Se reabre la OD${o.numeroTraslado}: Canal Fría puede volver a pistolear o quitar canales.` : `Se cierra la OD${o.numeroTraslado}: sus canales quedan fijas.` });
  const requiereConfirmacion = previsto.some((p) => p.grave);
  const [confirmadoLocal, setConfirmadoLocal] = useState(false);
  useEffect(() => setConfirmadoLocal(false), [servicio, estado, fechaProceso, otPropia]);

  const guardar = async (e?: React.FormEvent, confirmado = false) => {
    e?.preventDefault();
    if (!puedeGuardar) return;
    if (requiereConfirmacion && !confirmadoLocal && !confirmado) {
      setConfirmadoLocal(true);
      return;
    }
    setError(null);
    setOk(null);
    setConfirmar(null);
    try {
      const r = await editar.mutateAsync(confirmado ? { ...cambios, confirmado: true } : cambios);
      if (r.servicio !== o.servicio || r.id !== o.id) {
        navigate(`/orden-produccion/editar/${r.servicio}/${r.id}`, { replace: true, state: { aviso: `La orden pasó a ${nombreOrden(r.servicio, r.numero)}.` } });
        return;
      }
      setOk('Cambios guardados.');
      setTrasladoId('');
      setClienteId('');
      setMotivo('');
      setAlinearOT(false);
      setOtPropia(false);
      setCerrarCanastillas(false);
      setConfirmadoLocal(false);
    } catch (err) {
      const data = (err as { response?: { data?: { confirmar?: boolean; canastillasAbiertas?: unknown } } })?.response?.data;
      if (data?.confirmar) setConfirmar(mensajeError(err, 'Confirma para continuar.'));
      else setError(mensajeError(err, 'No se pudieron guardar los cambios.'));
    }
  };

  const anularOrden = async () => {
    if (motivoAnulacion.trim().length < 5) return;
    setError(null);
    try {
      const r = await anular.mutateAsync(motivoAnulacion.trim());
      navigate('/orden-produccion/editar', { state: { aviso: `${nombreOrden(r.servicio, r.numero)} anulada. ${SERVICIOS[r.servicio].traslado}${r.traslado} ${r.trasladoAnulado ? 'anulada también.' : 'queda libre.'}` } });
    } catch (err) {
      setError(mensajeError(err, 'No se pudo anular la orden.'));
      setAnulando(false);
    }
  };

  const resumenMov = m.total
    ? [m.etiquetas ? `${fmtEntero(m.etiquetas)} etiquetas` : '', m.canastillas ? `${fmtEntero(m.canastillas)} canastillas` : '', m.itemsOT ? `${fmtEntero(m.itemsOT)} productos en la OT` : ''].filter(Boolean).join(', ')
    : null;
  const sacrificioCalc = o.fechaSacrificioCalculada;

  return (
    <form onSubmit={guardar} className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex flex-col gap-5">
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

          <Campo etiqueta="Fec. de proceso" htmlFor="ed-fecha-proceso">
            <Input id="ed-fecha-proceso" type="date" value={fechaProceso} min={o.fechaProcesoMin} max={o.fechaProcesoMax ?? undefined} disabled={cambiaServicio} onChange={(e) => setFechaProceso(e.target.value || o.fecha)} title={o.fechaProcesoMax ? `Entre ${fmtFecha(o.fechaProcesoMin)} y ${fmtFecha(o.fechaProcesoMax)}` : `Desde ${fmtFecha(o.fechaProcesoMin)}, incluidas fechas futuras`} />
            <p className="mt-1 text-xs text-muted-foreground">
              Registrada el {fmtFecha(o.fechaRegistro)} · {o.fechaProcesoMax ? 'se puede mover un día (turno nocturno).' : 'se puede programar para una fecha posterior.'}{cambiaFechaProceso && m.etiquetas > 0 && (P.editar ? ' Con etiquetas: requiere motivo.' : ' Con etiquetas requiere el permiso "editar".')}
            </p>
          </Campo>
          <Campo etiqueta="Fec. de sacrificio" htmlFor="ed-fecha-sac">
            <div className="flex gap-1">
              <Input id="ed-fecha-sac" type="date" value={fechaSacrificio} max={o.fecha} onChange={(e) => setFechaSacrificio(e.target.value)} title="Opcional: si la dejas vacía, la estación la toma de las canales o postas al etiquetar" />
              {sacrificioCalc && sacrificioCalc !== fechaSacrificio && (
                <Button type="button" variant="outline" size="sm" className="shrink-0" title={`Usar la calculada de las ${esDesposte ? 'canales' : 'postas'}: ${fmtFecha(sacrificioCalc)}`} onClick={() => setFechaSacrificio(sacrificioCalc)}>
                  Usar {fmtFecha(sacrificioCalc)}
                </Button>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {sacrificioCalc ? `Calculada de las ${esDesposte ? 'canales' : 'postas'}: ${o.fechasSacrificioCalculadas.map(fmtFecha).join(', ')}.` : `Sin ${esDesposte ? 'canales' : 'postas'} aún: no hay fecha calculada.`}
              {fechaSacrificio ? (m.etiquetas ? ` La manual aplica a las etiquetas que se impriman desde ahora (las ${fmtEntero(m.etiquetas)} ya impresas conservan la suya).` : ' Las etiquetas saldrán con la manual.') : ' Vacía = la estación usa la calculada.'}
            </p>
          </Campo>

          {esDesposte ? (
            <>
              <Campo etiqueta={cambiaServicio ? 'Orden de despacho de Canal Fría (obligatoria para pasar a desposte)' : 'Orden de despacho de Canal Fría (traslado de canales a sala)'} htmlFor="ed-od" className="sm:col-span-2">
                {bloqueadoOrigen && !cambiaServicio ? (
                  <div className="flex items-center gap-2">
                    <Input id="ed-od" readOnly tabIndex={-1} value={`OD${o.numeroTraslado} · ${fmtFecha(o.fechaTraslado)} · ${fmtEntero(o.totalesTraslado.piezas)} piezas · ${kg1(o.totalesTraslado.kg)}`} className={cn(bloqueado, 'min-w-0 flex-1')} />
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
                {cambiaServicio || otPropia ? (
                  <Input id="ed-ot" readOnly tabIndex={-1} value={`OT${o.siguientes.traslado} · se abre al guardar`} className={bloqueado} />
                ) : (
                  <div className="flex items-center gap-2">
                    <Input id="ed-ot" readOnly tabIndex={-1} value={`OT${o.numeroTraslado} · ${fmtFecha(o.fechaTraslado)}${o.otItems ? ` · ${fmtEntero(o.otItems)} productos` : ''}${o.trasladoProceso ? ` · ${o.trasladoProceso}` : ''}`} className={cn(bloqueado, 'min-w-0 flex-1')} />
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
            <Select id="ed-estado" value={estado} onChange={(e) => setEstado(e.target.value as Estado)}>
              {ESTADOS.map((x) => (
                <option key={x.value} value={x.value} disabled={(x.value === 'facturado' && estadoActual === 'activo' && !P.cerrar) || (x.value === 'activo' && estadoActual === 'facturado' && !P.reabrir)}>
                  {x.label} · {x.descripcion}
                  {x.value === 'facturado' && estadoActual === 'activo' && !P.cerrar ? ' (sin permiso)' : ''}
                  {x.value === 'activo' && estadoActual === 'facturado' && !P.reabrir ? ' (sin permiso)' : ''}
                </option>
              ))}
            </Select>
            {estadoActual === 'facturado' && (o.cerradaAt || o.cerradaPor) && <p className="mt-1 text-xs text-muted-foreground">Cerrada {o.cerradaAt ? fechaHora(o.cerradaAt) : ''} {o.cerradaPor ? `por ${o.cerradaPor}` : ''}</p>}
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
                Aplica a la OC y a su OT{cambiaServicio || otPropia ? '' : o.numeroTraslado}: la OT se registra en la estación en <strong>{moduloTraslado(proceso)}</strong>.
              </p>
            </Campo>
          )}

          {quiereCerrar && m.etiquetas === 0 && (
            <p className="rounded-md bg-red-50 p-2 text-xs text-red-800 sm:col-span-2">
              <AlertTriangle className="mr-1 inline size-3.5" />
              La orden no tiene etiquetas: la estación no la dejaría cerrar. Si no se va a procesar, <strong>anúlala</strong> (botón abajo).
            </p>
          )}
          {quiereCerrar && o.canastillasAbiertas.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 sm:col-span-2">
              <p className="font-semibold">
                {o.canastillasAbiertas.length === 1 ? 'Hay una canastilla abierta con producto' : `Hay ${o.canastillasAbiertas.length} canastillas abiertas con producto`} (la estación exige cerrarlas antes de cerrar la orden):
              </p>
              <ul className="mt-1 columns-2 gap-4">
                {o.canastillasAbiertas.map((c) => (
                  <li key={c.id}>
                    N.º {c.numero} · {c.codigo} · {c.piezas} {c.piezas === 1 ? 'pieza' : 'piezas'}
                  </li>
                ))}
              </ul>
              <label className="mt-2 flex items-center gap-2 font-medium">
                <input type="checkbox" checked={cerrarCanastillas} onChange={(e) => setCerrarCanastillas(e.target.checked)} />
                Cerrar estas canastillas al cerrar la orden (con la tara de sus piezas, como en la estación)
              </label>
            </div>
          )}

          {!esDesposte && !cambiaServicio && (o.coherencia.otProcesoDistinto || o.coherencia.otCompartida || o.coherencia.otInactiva) && (
            <div className="flex flex-col gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900 sm:col-span-2">
              {o.coherencia.otProcesoDistinto && !cambiaTipo && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={alinearOT} disabled={otPropia} onChange={(e) => setAlinearOT(e.target.checked)} className="mt-0.5" />
                  <span>
                    <strong>La OC es {o.proceso} pero su OT{o.numeroTraslado} está en {moduloTraslado((o.trasladoProceso as 'porcionado' | 'inyectado') ?? 'porcionado')}</strong>: la estación recibe las postas por el módulo equivocado. Marcar para <strong>alinear la OT</strong> al tipo de la OC.
                  </span>
                </label>
              )}
              {o.coherencia.otCompartida && (
                <label className={cn('flex items-start gap-2', !o.coherencia.puedeOtPropia && 'opacity-80')}>
                  <input type="checkbox" checked={otPropia} disabled={!o.coherencia.puedeOtPropia} onChange={(e) => setOtPropia(e.target.checked)} className="mt-0.5" />
                  <span>
                    <strong>La OT{o.numeroTraslado} es compartida</strong> con {o.ot?.otrasOC.map((x) => `OC${x.oc}`).join(', ')}: la entrada se cuenta repetida en los informes.{' '}
                    {o.coherencia.puedeOtPropia ? (
                      <>
                        Marcar para <strong>abrir una OT propia</strong> (OT{o.siguientes.traslado}, vacía) para esta OC.
                      </>
                    ) : (
                      'Esta OC ya tiene etiquetas con esas postas: no se puede mover de OT.'
                    )}
                  </span>
                </label>
              )}
              {o.coherencia.otInactiva && !otPropia && (
                <p>
                  <strong>La OT{o.numeroTraslado} está inactiva</strong> y la OC sigue abierta: no sale en la estación ni en Rotulado. Cámbiale el estado a la OT (arriba) a <em>Cerrada</em> para que la OC salga en Rotulado, o a <em>Activa</em> para seguir trasladando postas.
                </p>
              )}
            </div>
          )}

          <div className="text-xs text-muted-foreground sm:col-span-2">
            {resumenMov ? (
              <p>
                La orden tiene movimientos ({resumenMov}): el servicio y {o.servicio === 'desposte' ? 'la orden de despacho' : 'el cliente'} ya no se cambian.
                {o.servicio === 'acondicionamiento' && o.otItems > 0 && ' La OT se puede reabrir para agregar o quitar productos; los que se quiten regresan al inventario.'}
              </p>
            ) : (
              <p>Sin movimientos: se puede cambiar el servicio{o.servicio === 'desposte' ? ', la orden de despacho' : ', el cliente'}, las fechas y el estado, o anular la orden.</p>
            )}
          </div>

          <Campo etiqueta={motivoObligatorio ? 'Motivo del cambio (obligatorio, queda en la bitácora)' : 'Motivo del cambio (opcional, queda en la bitácora)'} htmlFor="ed-motivo" className="sm:col-span-2">
            <Input id="ed-motivo" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder={quiereReabrir ? 'Ej.: faltó etiquetar una canastilla' : 'Ej.: el cliente pidió cambiar a inyectado'} className={cn(faltaMotivo && 'border-amber-400')} />
          </Campo>

          {previsto.length > 0 && (
            <div className="rounded-md bg-muted/60 p-3 text-xs sm:col-span-2">
              <p className="mb-1 font-semibold">Al guardar:</p>
              <ul className="flex flex-col gap-0.5">
                {previsto.map((p, i) => (
                  <li key={i} className={cn('flex items-start gap-1.5', p.grave && 'text-amber-900')}>
                    {p.grave ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> : <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />}
                    <span>{p.texto}</span>
                  </li>
                ))}
              </ul>
              {sinPermiso && <p className="mt-1 text-destructive">No tienes el permiso para esta acción (Configuración → Permisos).</p>}
              {faltaMotivo && <p className="mt-1 text-amber-800">Escribe el motivo para poder guardar.</p>}
              {faltanCanastillas && <p className="mt-1 text-amber-800">Marca "cerrar estas canastillas" o ciérralas en la estación.</p>}
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
          {confirmar && (
            <div role="alertdialog" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">
              <AlertTriangle className="size-5 shrink-0" />
              <p className="min-w-0 flex-1">{confirmar}</p>
              <Button type="button" size="sm" onClick={() => void guardar(undefined, true)} disabled={editar.isPending}>
                <Check className="size-4" /> Sí, continuar
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmar(null)}>
                Cancelar
              </Button>
            </div>
          )}
          {ok && !hayCambios && (
            <p role="status" className="text-sm text-primary sm:col-span-2">
              {ok}
            </p>
          )}
        </Card>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {requiereConfirmacion && confirmadoLocal && puedeGuardar ? (
            <div role="alertdialog" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle className="size-5 shrink-0" />
              <p>Este cambio es delicado. ¿Confirmas?</p>
              <Button type="button" size="sm" onClick={() => void guardar(undefined, true)} disabled={editar.isPending}>
                {editar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />} Confirmar y guardar
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmadoLocal(false)}>
                Cancelar
              </Button>
            </div>
          ) : (
            <Button type="submit" size="lg" disabled={!puedeGuardar} title="Guardar cambios" className="h-14 w-14 p-0 [&_svg]:size-7">
              {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
              <span className="sr-only">Guardar cambios</span>
            </Button>
          )}
          {o.puedeAnular && P.anular && !anulando && (
            <Button type="button" variant="outline" size="lg" className="h-14 border-destructive/40 text-destructive hover:bg-destructive/5" onClick={() => setAnulando(true)} title="Anular la orden (no tiene etiquetas)">
              <Ban className="size-5" /> Anular orden
            </Button>
          )}
        </div>

        {anulando && (
          <Card className="flex flex-col gap-2 border-destructive/40 bg-destructive/5 p-4 text-sm">
            <p className="font-semibold text-destructive">Anular {nombreOrden(o.servicio, o.numero)}</p>
            <p className="text-xs text-muted-foreground">
              {o.servicio === 'desposte'
                ? `La OP se anula. La OD${o.numeroTraslado} ${o.totalesTraslado.piezas ? `queda con sus ${fmtEntero(o.totalesTraslado.piezas)} canales libre para otra OP.` : 'se anula también si está vacía.'}`
                : `La OC se anula. La OT${o.numeroTraslado} ${o.otItems ? `tiene ${fmtEntero(o.otItems)} postas: hay que devolverlas en la estación antes.` : o.coherencia.otCompartida ? 'sigue con la otra OC.' : 'se anula también.'}`}
            </p>
            <Input value={motivoAnulacion} onChange={(e) => setMotivoAnulacion(e.target.value)} maxLength={300} placeholder="Motivo de la anulación (obligatorio)" autoFocus />
            <div className="flex gap-2">
              <Button type="button" variant="destructive" size="sm" disabled={motivoAnulacion.trim().length < 5 || anular.isPending} onClick={() => void anularOrden()}>
                {anular.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Ban className="size-4" />} Anular
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setAnulando(false)}>
                Cancelar
              </Button>
            </div>
          </Card>
        )}
      </div>

      <PanelOrden o={o} />
    </form>
  );
}

/** Estado real, movimientos, avisos y bitácora de la orden (para decidir con contexto). */
function PanelOrden({ o }: { o: OrdenParaEditar }) {
  const e = o.estadoReal ? ESTADO_REAL_OP[o.estadoReal] : null;
  const c = o.canastillas;
  const m = o.movimientos;
  const bit = (o.bitacora ?? []).slice(0, 10);
  return (
    <Card className="flex h-fit flex-col gap-4 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {e && <span className={cn('rounded px-2 py-0.5 text-xs font-semibold', e.clase)}>{e.texto}</span>}
        <span className={cn('rounded px-1.5 py-0.5 text-xs font-semibold', SERVICIOS[o.servicio].clase)}>{SERVICIOS[o.servicio].label}</span>
        {o.proceso && <span className="rounded bg-muted px-1.5 py-0.5 text-xs">{o.proceso}</span>}
        <span className="ml-auto text-xs text-muted-foreground">
          {o.cliente} · proceso {fmtFecha(o.fecha)}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Dato etiqueta={o.servicio === 'desposte' ? 'Entrada (canales)' : 'Entrada (postas)'} valor={kg1(o.kgEntrada)} detalle={`${fmtEntero(o.totalesTraslado.piezas)} piezas`} />
        <Dato etiqueta="Etiquetado" valor={kg1(o.kgEtiquetado)} detalle={`${fmtEntero(m.etiquetas)} etiquetas`} />
        <Dato etiqueta="Rendimiento" valor={o.rendimiento != null ? `${o.rendimiento} %` : '—'} detalle={o.kpi ? `${o.kpi.nombre}: ${o.kpi.valor} %` : o.rangoRnd ? `normal ${o.rangoRnd.min}–${o.rangoRnd.max} %` : ''} />
        <Dato etiqueta="Canastillas" valor={fmtEntero(c?.cerradas ?? 0)} detalle={`${c?.abiertas ?? 0} abiertas`} alerta={(c?.abiertas ?? 0) > 0} />
        <Dato etiqueta="Despachadas" valor={fmtEntero(m.despachadas)} detalle="canastillas en DC" />
        <Dato etiqueta="A proceso" valor={fmtEntero(m.trasladadas)} detalle="canastillas en OT" />
      </div>
      {o.avisos && o.avisos.length > 0 && (
        <ul className="flex flex-col gap-1">
          {o.avisos.map((a, i) => (
            <li key={i} className={cn('flex items-start gap-2 rounded-md px-2 py-1.5 text-xs', a.grave ? 'bg-red-50 text-red-800' : 'bg-muted/60 text-foreground/80')}>
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{a.texto}</span>
            </li>
          ))}
        </ul>
      )}
      {bit.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Bitácora</p>
          <ul className="flex flex-col gap-1 text-xs">
            {bit.map((b, i) => (
              <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 border-t pt-1 first:border-t-0 first:pt-0">
                <span className="whitespace-nowrap tabular-nums text-muted-foreground">{fechaHora(b.fecha)}</span>
                <span>
                  <span className="font-medium">{b.accion.replaceAll('_', ' ')}</span> · {b.detalle}
                  {b.usuario && b.usuario !== '—' ? <span className="text-muted-foreground"> · {b.usuario}</span> : null}
                </span>
              </li>
            ))}
          </ul>
          {(o.bitacora?.length ?? 0) > 10 && (
            <Link to={`${SERVICIOS[o.servicio].informe}/${o.id}`} className="mt-1 inline-block text-xs font-semibold text-primary underline-offset-2 hover:underline">
              Ver toda la bitácora en el informe
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}

function Dato({ etiqueta, valor, detalle, alerta }: { etiqueta: string; valor: string; detalle?: string; alerta?: boolean }) {
  return (
    <div className={cn('rounded-md px-3 py-2', alerta ? 'bg-amber-50' : 'bg-muted/50')}>
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{etiqueta}</p>
      <p className="font-semibold">{valor}</p>
      {detalle ? <p className={cn('text-xs', alerta ? 'text-amber-800' : 'text-muted-foreground')}>{detalle}</p> : null}
    </div>
  );
}

/** Candado de la orden de traslado (OD de canales): abierta = la estación aún la modifica. */
function BotonTraslado({ abierta, onToggle, sigla, abrir, cerrar }: { abierta: boolean; onToggle: () => void; sigla: 'OD' | 'OT'; abrir: string; cerrar: string }) {
  return (
    <button type="button" onClick={onToggle} title={abierta ? cerrar : abrir} aria-pressed={abierta} className={cn(botonIcono, 'shrink-0', abierta ? 'text-amber-700' : 'text-muted-foreground')}>
      {abierta ? <LockOpen className="size-5" /> : <Lock className="size-5" />}
      <span className="sr-only">
        {sigla} {abierta ? 'abierta' : 'cerrada'}
      </span>
    </button>
  );
}
