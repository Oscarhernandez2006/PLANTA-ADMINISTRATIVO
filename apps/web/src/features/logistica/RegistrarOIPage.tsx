import { useEffect, useMemo, useState } from 'react';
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
import { nombreBodega, useCandidatosOI, useCrearOI, type BodegaCandidata, type OICreada } from './api';

/* 07B Logística → Registrar O.I.: abre la orden de punteo de una bodega. Como FrigoAPP (OI No.,
 * fecha de proceso, bodega, estado) pero la bodega se escoge por cliente: primero el cliente y
 * luego una de sus bodegas. Al guardar, la OI congela la existencia de la bodega (sus canastillas
 * madre) y, si queda activa, aparece de inmediato en la terminal para puntearla. */

const kg0 = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const ESTADOS = [
  { value: 'activo', label: 'Activo', descripcion: 'abierta, se muestra en la terminal' },
  { value: 'inactivo', label: 'Inactivo', descripcion: 'no se muestra en la terminal' },
] as const;

export const opcionBodega = (b: BodegaCandidata) => `${nombreBodega(b)} · ${fmtEntero(b.canastillas)} canastillas · ${kg0.format(b.kg)} kg${b.oiAbierta ? ` · ya tiene la OI${b.oiAbierta} abierta` : ''}`;

export function RegistrarOIPage() {
  const candidatos = useCandidatosOI();
  const crear = useCrearOI();
  const [clienteId, setClienteId] = useState('');
  const [bodegaId, setBodegaId] = useState('');
  const [estado, setEstado] = useState<'activo' | 'inactivo'>('activo');
  const [creada, setCreada] = useState<OICreada | null>(null);
  const [error, setError] = useState<string | null>(null);

  // La fecha de proceso siempre es la de hoy (calendario); solo se muestra.
  const hoy = candidatos.data?.fecha ?? '';

  const bodegas = candidatos.data?.bodegas ?? [];
  const clientes = useMemo(() => {
    const m = new Map<string, { id: string; cliente: string; nit: string | null; bodegas: number; canastillas: number }>();
    for (const b of bodegas) {
      const c = m.get(b.clienteId) ?? { id: b.clienteId, cliente: b.cliente, nit: b.nit, bodegas: 0, canastillas: 0 };
      c.bodegas += 1;
      c.canastillas += b.canastillas;
      m.set(b.clienteId, c);
    }
    return [...m.values()];
  }, [bodegas]);
  const bodegasCliente = bodegas.filter((b) => b.clienteId === clienteId);
  const bodega = bodegas.find((b) => b.id === bodegaId) ?? null;

  // Al cambiar de cliente se toma su única bodega (si tiene una sola).
  useEffect(() => {
    setBodegaId(bodegasCliente.length === 1 ? bodegasCliente[0].id : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId]);

  const puedeGuardar = !!bodega && bodega.canastillas > 0 && !bodega.oiAbierta && !crear.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r = await crear.mutateAsync({ bodegaId, status: estado });
      setCreada(r);
      setClienteId('');
      setBodegaId('');
      setEstado('activo');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar la orden de inventario.'));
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
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Registrar orden de inventario (logística)</h1>
        </div>
        <Link to="/logistica/listar" title="Cerrar" aria-label="Cerrar" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      <form onSubmit={guardar} className="flex flex-col gap-5">
        <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
          <Campo etiqueta="OI No." htmlFor="oi-numero">
            <Input id="oi-numero" readOnly tabIndex={-1} value={candidatos.data ? `OI${candidatos.data.siguiente}` : ''} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Fec. de proceso" htmlFor="oi-fecha">
            <Input id="oi-fecha" readOnly tabIndex={-1} value={hoy ? fmtFecha(hoy) : ''} className={bloqueado} title="Siempre es el día de hoy" />
          </Campo>
          <Campo etiqueta="Cliente" htmlFor="oi-cliente" className="sm:col-span-2">
            <Combobox
              id="oi-cliente"
              value={clienteId}
              onChange={setClienteId}
              options={clientes.map((c) => ({ value: c.id, label: `${c.nit ?? 'SIN NIT'} - ${c.cliente} · ${c.bodegas} ${c.bodegas === 1 ? 'bodega' : 'bodegas'} · ${fmtEntero(c.canastillas)} canastillas` }))}
              placeholder={candidatos.isLoading ? 'Cargando clientes…' : 'Escribe para buscar el cliente'}
              emptyText="Ningún cliente coincide"
            />
          </Campo>
          <Campo etiqueta="Bodega" htmlFor="oi-bodega">
            <Select id="oi-bodega" value={bodegaId} onChange={(e) => setBodegaId(e.target.value)} disabled={!clienteId}>
              {!clienteId && <option value="">Primero elige el cliente</option>}
              {clienteId && bodegasCliente.length !== 1 && <option value="">Seleccione</option>}
              {bodegasCliente.map((b) => (
                <option key={b.id} value={b.id}>
                  {opcionBodega(b)}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="Estado" htmlFor="oi-estado">
            <Select id="oi-estado" value={estado} onChange={(e) => setEstado(e.target.value as 'activo' | 'inactivo')}>
              {ESTADOS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} · {o.descripcion}
                </option>
              ))}
            </Select>
          </Campo>
          {bodega && (
            <p className={cn('text-xs sm:col-span-2', bodega.oiAbierta || !bodega.canastillas ? 'text-destructive' : 'text-muted-foreground')}>
              {bodega.oiAbierta
                ? `La bodega ${nombreBodega(bodega)} ya tiene la OI${bodega.oiAbierta} abierta: ciérrala o edítala antes de abrir otra.`
                : !bodega.canastillas
                  ? `La bodega ${nombreBodega(bodega)} no tiene canastillas en inventario.`
                  : `Se van a puntear ${fmtEntero(bodega.canastillas)} canastillas (${kg0.format(bodega.kg)} kg) que hoy están en ${nombreBodega(bodega)}. En la terminal se pistolea la canastilla madre o cualquiera de sus empaques.`}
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
            Orden <strong>OI{creada.oi}</strong> {creada.estado === 'activo' ? 'abierta' : 'registrada inactiva'} para la bodega {creada.bodega} ({creada.cliente}) con {fmtEntero(creada.canastillas)} canastillas.
            {creada.estado === 'activo' && ' Ya aparece en la terminal para puntear.'}
          </p>
          <Link to={`/logistica/listar/${creada.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
            Ver inventario
          </Link>
        </Card>
      )}
    </div>
  );
}
