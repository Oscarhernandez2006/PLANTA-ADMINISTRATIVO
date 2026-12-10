import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, LoaderCircle, Save, SquarePen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { mensajeError, useEditarOB, useOrdenBeneficio, type OrdenBeneficioStatus } from './api';
import { bloqueado, botonIcono, Campo, ESTADOS_OB } from './campos';

/* 02.2 Editar información → una orden: se puede cambiar el cliente, el estado (activo = guía
 * abierta, inactivo = cerrada) y la guía de movilización. Al cambiar la guía, los animales de la
 * anterior vuelven a quedar disponibles y se amarran los de la nueva. Si la orden ya tiene animales
 * sacrificados, solo se puede cambiar el estado. */

export function EditarOrdenPage() {
  const { id } = useParams();
  const { data, isLoading, isError } = useOrdenBeneficio(id);
  const editar = useEditarOB(id);

  const [cliente, setCliente] = useState('');
  const [guia, setGuia] = useState('');
  const [estado, setEstado] = useState<OrdenBeneficioStatus>('activo');
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Carga los valores actuales de la orden cuando llega (o se recarga tras guardar).
  useEffect(() => {
    if (!data) return;
    setCliente(data.cliente);
    setGuia(data.guia ?? '');
    setEstado(data.status);
  }, [data]);

  const clienteSel = useMemo(() => data?.opciones.find((c) => c.cliente === cliente) ?? null, [data, cliente]);
  // El cliente actual siempre se puede conservar, aunque ya no tenga animales libres.
  const opcionesCliente = useMemo(() => {
    const lista = (data?.opciones ?? []).map((c) => ({ value: c.cliente, label: `${c.cliente} · ${c.totalDisponibles} ${c.totalDisponibles === 1 ? 'animal' : 'animales'} disponibles` }));
    if (data && !lista.some((o) => o.value === data.cliente)) lista.unshift({ value: data.cliente, label: data.cliente });
    return lista;
  }, [data]);
  const guiaSel = clienteSel?.guias.find((g) => g.guia === guia) ?? null;

  // Al cambiar de cliente se toma su primera guía con animales disponibles.
  const cambiarCliente = (v: string) => {
    setCliente(v);
    const c = data?.opciones.find((x) => x.cliente === v);
    setGuia(v === data?.cliente ? (data?.guia ?? '') : (c?.guias[0]?.guia ?? ''));
  };

  const cambiaGuia = !!data && (cliente !== data.cliente || guia !== (data.guia ?? ''));
  const cambiaEstado = !!data && estado !== data.status;
  const guiaValida = !cambiaGuia || !!guiaSel;
  const puedeGuardar = !!data && (cambiaGuia || cambiaEstado) && guiaValida && (!cambiaGuia || data.editableGuia) && !editar.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar || !data) return;
    setError(null);
    setMensaje(null);
    try {
      const r = await editar.mutateAsync({ cliente, guia: guia || undefined, status: estado });
      setMensaje(
        r.guiaCambiada
          ? `OB${r.reference} actualizada: ahora es de ${r.cliente} con la guía ${r.guia} (${r.animalCount} ${r.animalCount === 1 ? 'animal' : 'animales'}). Los animales de la guía anterior quedaron disponibles.`
          : `OB${r.reference} actualizada.`,
      );
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la orden.'));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <SquarePen className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            <Link to="/recibo-materia-prima/editar" className="hover:underline">
              Editar información
            </Link>
          </p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{data ? `OB${data.reference}` : 'Orden'}</h1>
        </div>
        <Link to="/recibo-materia-prima/editar" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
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
        <form onSubmit={guardar} className="flex flex-col gap-5">
          <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
            <Campo etiqueta="OB No." htmlFor="ob-numero">
              <Input id="ob-numero" readOnly tabIndex={-1} value={`OB${data.reference}`} className={cn(bloqueado, 'font-semibold text-primary')} />
            </Campo>
            <Campo etiqueta="Servicio" htmlFor="ob-servicio">
              <Input id="ob-servicio" readOnly tabIndex={-1} value="Sacrificio" className={bloqueado} />
            </Campo>
            <Campo etiqueta="Fec. de sacrificio" htmlFor="ob-fecha-sacrificio">
              <Input id="ob-fecha-sacrificio" type="date" readOnly tabIndex={-1} value={data.date} className={bloqueado} />
            </Campo>
            <Campo etiqueta="Fec. de proceso" htmlFor="ob-fecha-proceso">
              <Input id="ob-fecha-proceso" type="date" readOnly tabIndex={-1} value={data.date} className={bloqueado} />
            </Campo>
            <Campo etiqueta="Cliente" htmlFor="ob-cliente">
              {data.editableGuia ? (
                <Combobox id="ob-cliente" value={cliente} onChange={cambiarCliente} options={opcionesCliente} placeholder="Escribe para buscar el cliente" emptyText="Ningún cliente coincide" />
              ) : (
                <Input id="ob-cliente" readOnly tabIndex={-1} value={data.cliente} className={bloqueado} />
              )}
            </Campo>
            <Campo etiqueta="Estado" htmlFor="ob-estado">
              <Select id="ob-estado" value={estado} onChange={(e) => setEstado(e.target.value as OrdenBeneficioStatus)}>
                {data.status === 'procesado' ? (
                  <>
                    <option value="procesado">Procesada · cerrada en Box</option>
                    <option value="activo">Activo · volver a abrir en Box</option>
                  </>
                ) : (
                  ESTADOS_OB.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label} · {o.descripcion}
                    </option>
                  ))
                )}
              </Select>
            </Campo>
            <Campo etiqueta="Guía de movilización" htmlFor="ob-guia">
              {data.editableGuia ? (
                <Select id="ob-guia" value={guia} onChange={(e) => setGuia(e.target.value)} disabled={!clienteSel}>
                  {!clienteSel && <option value={guia}>{guia || 'Sin guía'}</option>}
                  {clienteSel?.guias.map((g) => (
                    <option key={g.guia} value={g.guia}>
                      {g.guia} · {g.disponibles} {g.disponibles === 1 ? 'animal' : 'animales'}
                      {g.guia === data.guia && cliente === data.cliente ? ' · actual' : ''}
                      {g.corrales.length ? ` · corral ${g.corrales.join(', ')}` : ''}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input id="ob-guia" readOnly tabIndex={-1} value={data.guia ?? '—'} className={bloqueado} />
              )}
            </Campo>
            <Campo etiqueta="Animales en la orden" htmlFor="ob-animales">
              <Input id="ob-animales" readOnly tabIndex={-1} value={cambiaGuia && guiaSel ? guiaSel.disponibles : data.animalCount} className={bloqueado} />
            </Campo>

            {!data.editableGuia && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {data.status === 'procesado'
                  ? 'La orden ya está procesada: solo se puede volver a abrir (estado Activo) para que Box la retome; la guía y el cliente no se cambian.'
                  : `La orden ya tiene ${data.insensibilizados} ${data.insensibilizados === 1 ? 'animal sacrificado' : 'animales sacrificados'}; solo se puede cambiar el estado.`}
              </p>
            )}
            {data.editableGuia && cambiaGuia && guiaSel && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Al guardar, los {data.animalCount} animales de la guía {data.guia} quedan libres y la orden toma los {guiaSel.disponibles} de la guía {guiaSel.guia}.
              </p>
            )}
            {data.editableGuia && cambiaGuia && !guiaSel && <p className="text-xs text-destructive sm:col-span-2">Elige una guía del cliente con animales disponibles.</p>}
            {error && (
              <p role="alert" className="text-sm text-destructive sm:col-span-2">
                {error}
              </p>
            )}
            {mensaje && (
              <p role="status" className="text-sm font-medium text-primary sm:col-span-2">
                {mensaje}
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
      )}
    </div>
  );
}
