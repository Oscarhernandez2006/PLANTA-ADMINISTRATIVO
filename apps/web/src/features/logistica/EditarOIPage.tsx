import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, LoaderCircle, Save, SquarePen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { nombreBodega, RUTA_OI, useEditarOI, useOIParaEditar, type OIParaEditar, type VarianteOI } from './api';
import { opcionBodega } from './RegistrarOIPage';
import { opcionLote } from './RegistrarPunteoLotePage';

/* 07B Logística → Editar información de una OI (la pantalla de FrigoAPP): estado siempre (activo
 * = se muestra en la terminal, inactivo = no); la bodega solo mientras no haya ninguna canastilla
 * punteada — al cambiarla la OI vuelve a tomar la existencia de la bodega nueva. La fecha de
 * proceso es la del día en que se creó y no se modifica. Una OI cerrada desde la terminal se
 * puede volver a activar. 08B Inventario → Punteo por lote: igual, pero lo que se cambia es la OP. */

const ESTADOS = [
  { value: 'activo', label: 'Activo', descripcion: 'abierta, se muestra en la terminal' },
  { value: 'inactivo', label: 'Inactivo', descripcion: 'no se muestra en la terminal' },
] as const;

export const EditarOIPage = () => <EditarOI variante="bodega" />;
export const EditarPunteoLotePage = () => <EditarOI variante="op" />;

function EditarOI({ variante }: { variante: VarianteOI }) {
  const { id } = useParams();
  const { data, isLoading, isError } = useOIParaEditar(id, variante);
  const lista = `${RUTA_OI[variante].menu}/editar`;
  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <SquarePen className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            <Link to={lista} className="hover:underline">
              Editar información
            </Link>
          </p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Editar orden de {variante === 'op' ? 'punteo por lote' : 'inventario'} {data ? `OI${data.oi}` : ''}
          </h1>
        </div>
        <Link to={lista} title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>
      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}
      {data && <Formulario key={`${data.id}-${data.bodega?.id ?? data.op?.id ?? ''}`} o={data} variante={variante} />}
    </div>
  );
}

function Formulario({ o, variante }: { o: OIParaEditar; variante: VarianteOI }) {
  const editar = useEditarOI(o.id, variante);
  const estadoInicial = o.estado === 'activo' ? 'activo' : 'inactivo';
  const [estado, setEstado] = useState<'activo' | 'inactivo'>(estadoInicial);
  const [clienteId, setClienteId] = useState(o.cliente?.id ?? '');
  const [bodegaId, setBodegaId] = useState(o.bodega?.id ?? '');
  const [opId, setOpId] = useState(o.op?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const clientes = useMemo(() => {
    const m = new Map<string, { id: string; cliente: string; nit: string | null }>();
    for (const b of o.bodegas) if (!m.has(b.clienteId)) m.set(b.clienteId, { id: b.clienteId, cliente: b.cliente, nit: b.nit });
    return [...m.values()];
  }, [o.bodegas]);
  const bodegasCliente = o.bodegas.filter((b) => b.clienteId === clienteId);
  const bodegaSel = o.bodegas.find((b) => b.id === bodegaId) ?? null;
  const cambiaBodega = !!o.bodega && bodegaId !== o.bodega.id;
  const bodegaInvalida = cambiaBodega && (!bodegaSel || !bodegaSel.canastillas || !!bodegaSel.oiAbierta);
  // Punteo por lote: la OP actual puede no estar entre las candidatas (ya no le queda inventario); se agrega para mostrarla.
  const opsOpciones = useMemo(() => (o.op && !o.ops.some((x) => x.id === o.op!.id) ? [{ id: o.op.id, numero: o.op.numero, fecha: o.op.fecha, od: null, clienteId: o.cliente?.id ?? '', cliente: o.cliente?.concepto ?? '', nit: o.cliente?.nit ?? null, canastillas: o.totales.canastillas, kg: o.totales.existenciaKg, oiAbierta: null }, ...o.ops] : o.ops), [o]);
  const opSel = opsOpciones.find((x) => x.id === opId) ?? null;
  const cambiaOP = !!o.op && opId !== o.op.id;
  const opInvalida = cambiaOP && (!opSel || !opSel.canastillas || !!opSel.oiAbierta);

  const cambios = {
    ...(estado !== estadoInicial ? { status: estado } : {}),
    ...(cambiaBodega && bodegaSel ? { bodegaId: bodegaSel.id } : {}),
    ...(cambiaOP && opSel ? { productionOrderId: opSel.id } : {}),
  };
  const hayCambios = Object.keys(cambios).length > 0;
  const puedeGuardar = hayCambios && !bodegaInvalida && !opInvalida && !editar.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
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
      <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
        <Campo etiqueta="OI No." htmlFor="ed-oi">
          <Input id="ed-oi" readOnly tabIndex={-1} value={`OI${o.oi}`} className={cn(bloqueado, 'font-semibold text-primary')} />
        </Campo>
        <Campo etiqueta="Fec. de proceso" htmlFor="ed-fecha">
          <Input id="ed-fecha" readOnly tabIndex={-1} value={fmtFecha(o.fecha)} className={bloqueado} title="Es el día en que se creó la orden" />
        </Campo>

        {o.bodega ? (
          o.puedeCambiarBodega ? (
            <>
              <Campo etiqueta="Cliente" htmlFor="ed-cliente" className="sm:col-span-2">
                <Combobox
                  id="ed-cliente"
                  value={clienteId}
                  onChange={(v) => {
                    setClienteId(v);
                    const bs = o.bodegas.filter((b) => b.clienteId === v);
                    setBodegaId(v === o.cliente?.id ? (o.bodega?.id ?? '') : bs.length === 1 ? bs[0].id : '');
                  }}
                  options={clientes.map((c) => ({ value: c.id, label: `${c.nit ?? 'SIN NIT'} - ${c.cliente}` }))}
                  placeholder="Escribe para buscar el cliente"
                  emptyText="Ningún cliente coincide"
                />
              </Campo>
              <Campo etiqueta="Bodega" htmlFor="ed-bodega">
                <Select id="ed-bodega" value={bodegaId} onChange={(e) => setBodegaId(e.target.value)} disabled={!clienteId}>
                  {bodegasCliente.length !== 1 && <option value="">Seleccione</option>}
                  {bodegasCliente.map((b) => (
                    <option key={b.id} value={b.id}>
                      {opcionBodega(b)}
                    </option>
                  ))}
                </Select>
              </Campo>
            </>
          ) : (
            <>
              <Campo etiqueta="Cliente" htmlFor="ed-cliente-b" className="sm:col-span-2">
                <Input id="ed-cliente-b" readOnly tabIndex={-1} value={o.cliente ? `${o.cliente.nit ? `${o.cliente.nit} - ` : ''}${o.cliente.concepto}` : ''} className={bloqueado} />
              </Campo>
              <Campo etiqueta="Bodega" htmlFor="ed-bodega-b">
                <Input id="ed-bodega-b" readOnly tabIndex={-1} value={nombreBodega(o.bodega)} className={bloqueado} title="Ya hay canastillas punteadas" />
              </Campo>
            </>
          )
        ) : o.puedeCambiarOP ? (
          <Campo etiqueta="Lote (orden de producción)" htmlFor="ed-op" className="sm:col-span-2">
            <Combobox id="ed-op" value={opId} onChange={setOpId} options={opsOpciones.map((x) => ({ value: x.id, label: opcionLote(x) }))} placeholder="Escribe el número de la OP o el cliente" emptyText="Ningún lote coincide" />
          </Campo>
        ) : (
          <Campo etiqueta="Lote (orden de producción)" htmlFor="ed-op" className="sm:col-span-2">
            <Input id="ed-op" readOnly tabIndex={-1} value={o.op ? `OP${o.op.numero} · ${fmtFecha(o.op.fecha)} · ${o.cliente?.concepto ?? ''}` : ''} className={bloqueado} title="Ya hay canastillas punteadas" />
          </Campo>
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

        <div className="text-xs text-muted-foreground sm:col-span-2">
          <p>
            {o.totales.punteadas > 0
              ? `Ya hay ${fmtEntero(o.totales.punteadas)} de ${fmtEntero(o.totales.canastillas)} canastillas punteadas: ${o.bodega ? 'la bodega' : 'el lote'} ya no se cambia.`
              : o.bodega
                ? `Sin punteos todavía: se puede cambiar la bodega (la OI vuelve a tomar la existencia de la bodega nueva) y el estado.`
                : 'Sin punteos todavía: se puede cambiar el lote (la OI vuelve a tomar las canastillas del lote nuevo) y el estado.'}
            {o.estado === 'facturado' && ' La OI está cerrada desde la terminal; al ponerla activa se vuelve a abrir.'}
          </p>
          {cambiaBodega && bodegaSel && !bodegaInvalida && (
            <p className="mt-1 text-amber-800">
              Al guardar, la OI{o.oi} pasa a la bodega {nombreBodega(bodegaSel)} con sus {fmtEntero(bodegaSel.canastillas)} canastillas actuales.
            </p>
          )}
          {cambiaBodega && bodegaSel && bodegaInvalida && (
            <p className="mt-1 text-destructive">{bodegaSel.oiAbierta ? `La bodega ${nombreBodega(bodegaSel)} ya tiene la OI${bodegaSel.oiAbierta} abierta.` : `La bodega ${nombreBodega(bodegaSel)} no tiene canastillas en inventario.`}</p>
          )}
          {cambiaOP && opSel && !opInvalida && (
            <p className="mt-1 text-amber-800">
              Al guardar, la OI{o.oi} pasa al lote OP{opSel.numero} con sus {fmtEntero(opSel.canastillas)} canastillas en inventario.
            </p>
          )}
          {cambiaOP && opSel && opInvalida && (
            <p className="mt-1 text-destructive">{opSel.oiAbierta ? `La OP${opSel.numero} ya tiene la OI${opSel.oiAbierta} abierta.` : `La OP${opSel.numero} no tiene canastillas en inventario.`}</p>
          )}
        </div>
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
