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
import { RUTA_OI, useCandidatosPunteoLote, useCrearOI, type OICreada, type OPCandidata } from './api';

/* 08B Inventario → Punteo por lote → Registrar: abre la orden de punteo de un lote (OP de
 * desposte cerrada). La OI congela las canastillas de esa orden que siguen en inventario, en la
 * bodega que estén, y la terminal puntea todo lo que salió del lote. */

const kg0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const ESTADOS = [
  { value: 'activo', label: 'Activo', descripcion: 'abierta, se muestra en la terminal' },
  { value: 'inactivo', label: 'Inactivo', descripcion: 'no se muestra en la terminal' },
] as const;
const MENU = RUTA_OI.op.menu;

export const opcionLote = (op: OPCandidata) =>
  `OP${op.numero} · ${fmtFecha(op.fecha)} · ${op.cliente} · ${fmtEntero(op.canastillas)} canastillas · ${kg0.format(op.kg)} kg${op.oiAbierta ? ` · ya tiene la OI${op.oiAbierta} abierta` : ''}`;

export function RegistrarPunteoLotePage() {
  const candidatos = useCandidatosPunteoLote();
  const crear = useCrearOI('op');
  const [opId, setOpId] = useState('');
  const [estado, setEstado] = useState<'activo' | 'inactivo'>('activo');
  const [creada, setCreada] = useState<OICreada | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hoy = candidatos.data?.fecha ?? '';
  const ops = candidatos.data?.ops ?? [];
  const op = ops.find((o) => o.id === opId) ?? null;
  const puedeGuardar = !!op && op.canastillas > 0 && !op.oiAbierta && !crear.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r = await crear.mutateAsync({ productionOrderId: opId, status: estado });
      setCreada(r);
      setOpId('');
      setEstado('activo');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar la orden de punteo.'));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Pencil className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Registrar</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Registrar orden de punteo por lote</h1>
        </div>
        <Link to={`${MENU}/listar`} title="Cerrar" aria-label="Cerrar" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      <form onSubmit={guardar} className="flex flex-col gap-5">
        <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
          <Campo etiqueta="OI No." htmlFor="pl-numero">
            <Input id="pl-numero" readOnly tabIndex={-1} value={candidatos.data ? `OI${candidatos.data.siguiente}` : ''} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Fec. de proceso" htmlFor="pl-fecha">
            <Input id="pl-fecha" readOnly tabIndex={-1} value={hoy ? fmtFecha(hoy) : ''} className={bloqueado} title="Siempre es el día de hoy" />
          </Campo>
          <Campo etiqueta="Lote (orden de producción)" htmlFor="pl-op" className="sm:col-span-2">
            <Combobox
              id="pl-op"
              value={opId}
              onChange={setOpId}
              options={ops.map((o) => ({ value: o.id, label: opcionLote(o) }))}
              placeholder={candidatos.isLoading ? 'Cargando lotes…' : ops.length ? 'Escribe el número de la OP o el cliente' : 'Ningún lote cerrado tiene canastillas en inventario'}
              emptyText="Ningún lote coincide"
            />
          </Campo>
          <Campo etiqueta="Estado" htmlFor="pl-estado">
            <Select id="pl-estado" value={estado} onChange={(e) => setEstado(e.target.value as 'activo' | 'inactivo')}>
              {ESTADOS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} · {o.descripcion}
                </option>
              ))}
            </Select>
          </Campo>
          {op && (
            <p className={cn('text-xs sm:col-span-2', op.oiAbierta || !op.canastillas ? 'text-destructive' : 'text-muted-foreground')}>
              {op.oiAbierta
                ? `La OP${op.numero} ya tiene la OI${op.oiAbierta} abierta: ciérrala o edítala antes de abrir otra.`
                : !op.canastillas
                  ? `La OP${op.numero} no tiene canastillas en inventario.`
                  : `Se van a puntear las ${fmtEntero(op.canastillas)} canastillas (${kg0.format(op.kg)} kg) que salieron de la OP${op.numero}${op.od ? ` (OD${op.od})` : ''} de ${op.cliente} y siguen en inventario, en la bodega que estén. En la terminal se pistolea la canastilla madre o cualquiera de sus empaques.`}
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
            Orden <strong>OI{creada.oi}</strong> {creada.estado === 'activo' ? 'abierta' : 'registrada inactiva'} para el lote OP{creada.op} ({creada.cliente}) con {fmtEntero(creada.canastillas)} canastillas.
            {creada.estado === 'activo' && ' Ya aparece en la terminal para puntear.'}
          </p>
          <Link to={`${MENU}/listar/${creada.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
            Ver punteo
          </Link>
        </Card>
      )}
    </div>
  );
}
