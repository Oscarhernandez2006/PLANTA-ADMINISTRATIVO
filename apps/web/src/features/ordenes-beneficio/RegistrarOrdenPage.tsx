import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleX, LoaderCircle, Pencil, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { mensajeError, useCandidatosOB, useCrearOB, useSiguienteOB, type OrdenBeneficioCreada, type OrdenBeneficioStatus } from './api';
import { bloqueado, botonIcono, Campo, ESTADOS_OB } from './campos';

/* 02.1 Registrar: abre una orden de beneficio (OB) con la misma pantalla de FrigoAPP. El OB y las
 * fechas los pone el sistema (consecutivo de planta y día de planta) y van bloqueados; se elige el
 * cliente, la guía con animales disponibles y cuántos entran en la orden. */

export function RegistrarOrdenPage() {
  const candidatos = useCandidatosOB();
  const siguiente = useSiguienteOB();
  const crear = useCrearOB();

  const [cliente, setCliente] = useState('');
  const [guia, setGuia] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [estado, setEstado] = useState<OrdenBeneficioStatus>('activo');
  const [creada, setCreada] = useState<OrdenBeneficioCreada | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clienteSel = useMemo(() => candidatos.data?.find((c) => c.cliente === cliente) ?? null, [candidatos.data, cliente]);
  const guiaSel = clienteSel?.guias.find((g) => g.guia === guia) ?? null;

  // Al cambiar de cliente se toma su única guía (o la primera) y todos sus animales disponibles.
  useEffect(() => {
    const primera = clienteSel?.guias[0];
    setGuia(primera?.guia ?? '');
    setCantidad(primera ? String(primera.disponibles) : '');
  }, [clienteSel]);
  useEffect(() => {
    if (guiaSel) setCantidad(String(guiaSel.disponibles));
  }, [guiaSel]);

  const n = Number(cantidad);
  const cantidadValida = guiaSel != null && Number.isInteger(n) && n >= 1 && n <= guiaSel.disponibles;
  const puedeGuardar = !!clienteSel && !!guiaSel && cantidadValida && !crear.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar || !guiaSel) return;
    setError(null);
    try {
      const r = await crear.mutateAsync({ cliente, guia: guiaSel.guia, animalCount: n, status: estado });
      setCreada(r);
      setCliente('');
      setEstado('activo');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar la orden.'));
    }
  };

  const fecha = siguiente.data?.fecha ?? '';
  const sinCandidatos = candidatos.isSuccess && candidatos.data.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Pencil className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Registrar</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Registrar orden de ingreso de M.P.</h1>
        </div>
        <Link to="/" title="Cerrar" aria-label="Cerrar" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      <form onSubmit={guardar} className="flex flex-col gap-5">
        <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
          <Campo etiqueta="OB No." htmlFor="ob-numero">
            <Input id="ob-numero" readOnly tabIndex={-1} value={siguiente.data ? `OB${siguiente.data.siguiente}` : ''} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Proceso" htmlFor="ob-proceso">
            <Input id="ob-proceso" readOnly tabIndex={-1} value="Sacrificio" className={bloqueado} />
          </Campo>
          <Campo etiqueta="Fec. de sacrificio" htmlFor="ob-fecha-sacrificio">
            <Input id="ob-fecha-sacrificio" type="date" readOnly tabIndex={-1} value={fecha} className={bloqueado} />
          </Campo>
          <Campo etiqueta="Fec. de proceso" htmlFor="ob-fecha-proceso">
            <Input id="ob-fecha-proceso" type="date" readOnly tabIndex={-1} value={fecha} className={bloqueado} />
          </Campo>
          <Campo etiqueta="Cliente" htmlFor="ob-cliente">
            <Combobox
              id="ob-cliente"
              value={cliente}
              onChange={setCliente}
              options={(candidatos.data ?? []).map((c) => ({ value: c.cliente, label: `${c.cliente} · ${c.totalDisponibles} ${c.totalDisponibles === 1 ? 'animal' : 'animales'} por asignar` }))}
              placeholder={candidatos.isLoading ? 'Cargando clientes…' : sinCandidatos ? 'Ningún cliente tiene animales pesados sin orden' : 'Escribe para buscar el cliente'}
              emptyText="Ningún cliente coincide"
            />
          </Campo>
          <Campo etiqueta="Estado" htmlFor="ob-estado">
            <Select id="ob-estado" value={estado} onChange={(e) => setEstado(e.target.value as OrdenBeneficioStatus)}>
              {ESTADOS_OB.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} · {o.descripcion}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="Guía de movilización" htmlFor="ob-guia">
            <Select id="ob-guia" value={guia} onChange={(e) => setGuia(e.target.value)} disabled={!clienteSel}>
              {!clienteSel && <option value="">Primero elige el cliente</option>}
              {clienteSel?.guias.map((g) => (
                <option key={g.guia} value={g.guia}>
                  {g.guia} · {g.disponibles} de {g.animalesEnPie} disponibles{g.corrales.length ? ` · corral ${g.corrales.join(', ')}` : ''}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="Animales en la orden" htmlFor="ob-cantidad">
            <Input id="ob-cantidad" type="number" inputMode="numeric" min={1} max={guiaSel?.disponibles ?? undefined} value={cantidad} onChange={(e) => setCantidad(e.target.value)} disabled={!guiaSel} aria-invalid={!!guiaSel && !cantidadValida} />
          </Campo>
          {guiaSel && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              {n >= 1 && n < guiaSel.disponibles
                ? `Quedarán ${guiaSel.disponibles - n} animales de la guía ${guiaSel.guia} para otra orden.`
                : `La guía ${guiaSel.guia} tiene ${guiaSel.disponibles} ${guiaSel.disponibles === 1 ? 'animal' : 'animales'} pesados sin orden; entran en orden de pesaje.`}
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
            Orden <strong>OB{creada.reference}</strong> abierta para {creada.cliente} con {creada.animalCount} {creada.animalCount === 1 ? 'animal' : 'animales'} de la guía {creada.guias[0]}.
            {creada.disponiblesRestantes > 0 && ` Quedan ${creada.disponiblesRestantes} por asignar en esa guía.`}
          </p>
          <Link to={`/recibo-materia-prima/informe-sacrificio/${creada.reference}`} className="font-semibold text-primary underline-offset-2 hover:underline">
            Ver informe
          </Link>
        </Card>
      )}

    </div>
  );
}
