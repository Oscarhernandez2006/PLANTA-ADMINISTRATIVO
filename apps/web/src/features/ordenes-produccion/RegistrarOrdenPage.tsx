import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleX, LoaderCircle, Pencil, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useCandidatosOP, useCrearOP, type OrdenProduccionCreada, type ServicioOP, type TrasladoCandidato } from './api';
import { SERVICIOS, nombreOrden } from './ListarOrdenesPage';

/* 04.2 Registrar O.P.: la pantalla de FrigoAPP (número, proceso, fechas, cliente, producto
 * terminado y estado) con lo que SIGPRO necesita por debajo:
 *  - Desposte: se escoge la OD que armó Canal Fría (de ahí salen cliente y fecha de sacrificio).
 *  - Acondicionamiento: se escoge el cliente; al guardar se abre la OT (traslado de postas a
 *    sala) de ese cliente y, enseguida, la OC ligada a ella. La OC sale en Operativo solo cuando
 *    la OT se cierre (en la estación o desde el administrativo).
 * Como todo queda en la misma base de datos, no hay botón de "enviar" al operativo. */

const kg0 = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const ESTADOS = [
  { value: 'activo', label: 'Activo', descripcion: 'orden abierta' },
  { value: 'inactivo', label: 'Inactivo', descripcion: 'orden cerrada' },
] as const;
const PROCESOS_OC = [
  { value: 'porcionado', label: 'Porcionado' },
  { value: 'inyectado', label: 'Inyectado' },
] as const;

const opcionOD = (t: TrasladoCandidato) =>
  `OD${t.numero} · ${t.cliente} · ${fmtEntero(t.piezas)} canales · ${kg0.format(t.kg)} kg · ${fmtFecha(t.fecha)}${t.estado === 'activo' ? ' · abierta' : ''}${t.ordenes ? ` · ya tiene ${t.ordenes} ${t.ordenes === 1 ? 'orden' : 'órdenes'}` : ''}`;

export function RegistrarOrdenProduccionPage() {
  const candidatos = useCandidatosOP();
  const crear = useCrearOP();

  const [servicio, setServicio] = useState<ServicioOP>('desposte');
  const [trasladoId, setTrasladoId] = useState('');
  const [clienteId, setClienteId] = useState('');
  const [estado, setEstado] = useState<'activo' | 'inactivo'>('activo');
  const [proceso, setProceso] = useState<'porcionado' | 'inyectado'>('porcionado');
  // Fecha de sacrificio fijada a mano (YYYY-MM-DD); vacía = la estación la calcula al etiquetar.
  const [fechaSacrificio, setFechaSacrificio] = useState('');
  const [creada, setCreada] = useState<OrdenProduccionCreada | null>(null);
  const [error, setError] = useState<string | null>(null);

  const esDesposte = servicio === 'desposte';
  // La fecha de proceso siempre es la de hoy (calendario); solo se muestra.
  const hoy = candidatos.data?.fecha ?? '';

  const ods = candidatos.data?.desposte ?? [];
  const clientes = candidatos.data?.clientes ?? [];
  const od = ods.find((t) => t.id === trasladoId) ?? null;
  const cliente = clientes.find((c) => c.id === clienteId) ?? null;
  const origenListo = esDesposte ? !!od : !!cliente;
  const puedeGuardar = origenListo && !crear.isPending;

  const cambiarServicio = (v: ServicioOP) => {
    setServicio(v);
    setTrasladoId('');
    setClienteId('');
    setFechaSacrificio('');
    setError(null);
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r = await crear.mutateAsync(esDesposte ? { servicio, trasladoId, status: estado, fechaSacrificio: fechaSacrificio || null } : { servicio, clienteId, status: estado, proceso, fechaSacrificio: fechaSacrificio || null });
      setCreada(r);
      setTrasladoId('');
      setClienteId('');
      setFechaSacrificio('');
      setEstado('activo');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar la orden de producción.'));
    }
  };

  const clienteTexto = esDesposte ? (od ? `${od.nit ? `${od.nit} - ` : ''}${od.cliente}` : '') : '';

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Pencil className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Registrar</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Registrar orden de producción</h1>
        </div>
        <Link to="/orden-produccion/listar" title="Cerrar" aria-label="Cerrar" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      <form onSubmit={guardar} className="flex flex-col gap-5">
        <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
          <Campo etiqueta="Orden No." htmlFor="op-numero">
            <Input id="op-numero" readOnly tabIndex={-1} value={candidatos.data ? nombreOrden(servicio, candidatos.data.siguiente[servicio]) : ''} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Proceso" htmlFor="op-servicio">
            <Select id="op-servicio" value={servicio} onChange={(e) => cambiarServicio(e.target.value as ServicioOP)}>
              {Object.entries(SERVICIOS).map(([v, x]) => (
                <option key={v} value={v}>
                  {x.label}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="Fec. de sacrificio" htmlFor="op-fecha-sacrificio">
            <Input id="op-fecha-sacrificio" type="date" value={fechaSacrificio} max={hoy || undefined} onChange={(e) => setFechaSacrificio(e.target.value)} title="Opcional: si la dejas vacía, la estación la toma de las canales o postas al etiquetar" />
            <p className="mt-1 text-xs text-muted-foreground">{fechaSacrificio ? 'Las etiquetas saldrán con esta fecha.' : esDesposte ? (od?.fechaSacrificio ? `Vacía = la de las canales de la OD (${fmtFecha(od.fechaSacrificio)}).` : 'Vacía = la de las canales de la OD.') : 'Vacía = la de las postas que entren al traslado.'}</p>
          </Campo>
          <Campo etiqueta="Fec. de proceso" htmlFor="op-fecha-proceso">
            <Input id="op-fecha-proceso" readOnly tabIndex={-1} value={hoy ? fmtFecha(hoy) : ''} className={bloqueado} title="Siempre es el día de hoy" />
          </Campo>

          {esDesposte ? (
            <>
              <Campo etiqueta="Orden de despacho de Canal Fría (traslado de canales a sala)" htmlFor="op-traslado" className="sm:col-span-2">
                <Combobox
                  id="op-traslado"
                  value={trasladoId}
                  onChange={setTrasladoId}
                  options={ods.map((t) => ({ value: t.id, label: opcionOD(t) }))}
                  placeholder={candidatos.isLoading ? 'Cargando órdenes…' : ods.length === 0 ? 'No hay órdenes de despacho de Canal Fría disponibles' : 'Escribe el número de OD o el cliente'}
                  emptyText="Ninguna orden coincide"
                />
              </Campo>
              <Campo etiqueta="Cliente" htmlFor="op-cliente">
                <Input id="op-cliente" readOnly tabIndex={-1} value={clienteTexto} placeholder="Lo define la orden de despacho" className={bloqueado} />
              </Campo>
            </>
          ) : (
            <>
              <Campo etiqueta="Cliente" htmlFor="op-cliente-oc" className="sm:col-span-2">
                <Combobox
                  id="op-cliente-oc"
                  value={clienteId}
                  onChange={setClienteId}
                  options={clientes.map((c) => ({ value: c.id, label: `${c.nit ?? 'SIN NIT'} - ${c.cliente}` }))}
                  placeholder={candidatos.isLoading ? 'Cargando clientes…' : 'Escribe para buscar el cliente'}
                  emptyText="Ningún cliente coincide"
                />
              </Campo>
              <Campo etiqueta="Orden de traslado de M.P. (postas) a sala" htmlFor="op-ot">
                <Input id="op-ot" readOnly tabIndex={-1} value={candidatos.data ? `OT${candidatos.data.siguiente.traslado} · se abre al guardar` : ''} className={bloqueado} />
              </Campo>
            </>
          )}

          <Campo etiqueta="Estado" htmlFor="op-estado">
            <Select id="op-estado" value={estado} onChange={(e) => setEstado(e.target.value as 'activo' | 'inactivo')}>
              {ESTADOS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} · {o.descripcion}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="Producto terminado" htmlFor="op-producto">
            <Input id="op-producto" readOnly tabIndex={-1} value="Postas de res" className={bloqueado} />
          </Campo>
          {!esDesposte && (
            <Campo etiqueta="Tipo de acondicionamiento" htmlFor="op-proceso">
              <Select id="op-proceso" value={proceso} onChange={(e) => setProceso(e.target.value as 'porcionado' | 'inyectado')}>
                {PROCESOS_OC.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Campo>
          )}

          {esDesposte && od && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              OD{od.numero}: {fmtEntero(od.piezas)} canales ({kg0.format(od.kg)} kg) de {od.cliente}
              {od.estado === 'activo' ? '; sigue abierta en Canal Fría y puede recibir más canales.' : '.'}
              {od.ordenes > 0 && ` Ya tiene ${od.ordenes} ${od.ordenes === 1 ? 'orden de producción' : 'órdenes de producción'}.`}
            </p>
          )}
          {!esDesposte && cliente && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Al guardar se abre la orden de traslado OT{candidatos.data?.siguiente.traslado} para {cliente.cliente} y la {nombreOrden('acondicionamiento', candidatos.data?.siguiente.acondicionamiento ?? 0)} ligada a ella. En la estación se trasladan las postas a esa OT; cuando la cierren, la OC
              aparece en Rotulado Acondicionamiento.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
        </Card>

        <div className="flex justify-center">
          <Button type="submit" size="lg" disabled={!puedeGuardar} title="Guardar orden" className="h-14 w-14 p-0 [&_svg]:size-7">
            {crear.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
            <span className="sr-only">Guardar orden</span>
          </Button>
        </div>
      </form>

      {creada && (
        <Card className="flex flex-wrap items-center gap-x-4 gap-y-1 border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <p>
            {creada.servicio === 'desposte' ? (
              <>
                Orden <strong>OP{creada.numero}</strong> {creada.estado === 'activo' ? 'abierta' : 'registrada cerrada'} para {creada.cliente} desde la OD{creada.traslado}.{creada.estado === 'activo' && ' Ya aparece en Rotulado.'}
              </>
            ) : (
              <>
                Orden de traslado <strong>OT{creada.traslado}</strong> abierta para {creada.cliente} y orden <strong>OC{creada.numero}</strong> ({creada.proceso}) ligada a ella. La OC aparecerá en Rotulado Acondicionamiento cuando se cierre la OT.
              </>
            )}
          </p>
          <Link to={`/orden-produccion/listar/${creada.servicio}/${creada.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
            Ver ficha
          </Link>
        </Card>
      )}
    </div>
  );
}
