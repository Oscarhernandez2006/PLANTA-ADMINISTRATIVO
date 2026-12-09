import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleX, LoaderCircle, Pencil, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADOS_DC, TIPO_DESPACHO, useCandidatosDC, useCrearOrdenDC, type ClienteCandidato, type OrdenDCCreada, type TipoDespacho } from './ordenes-api';

/* 08A Despacho → 08.2 Registrar O.D.: abre la orden de despacho. Como FrigoAPP (OD No., fechas,
 * cliente, estado) más el tipo de despacho (caliente, frío o posta) y, en posta, la tienda a la
 * que va si se despacha directo a una tienda. Las fechas de registro y de proceso son las de hoy
 * y no se cambian. Si queda activa, aparece de inmediato en la estación de ese despacho. */

export const TIPOS: TipoDespacho[] = ['caliente', 'frio', 'posta'];
export const opcionCliente = (c: ClienteCandidato) => `${c.nit ?? 'SIN NIT'} - ${c.concepto}${c.tiendas.length ? ` · ${c.tiendas.length} ${c.tiendas.length === 1 ? 'tienda' : 'tiendas'}` : ''}`;

/** Tipo de despacho como botones (los tres se ven de una vez). */
export function SelectorTipo({ valor, onChange, disabled }: { valor: TipoDespacho | ''; onChange: (t: TipoDespacho) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Tipo de despacho" className="grid gap-2 sm:grid-cols-3">
      {TIPOS.map((t) => {
        const activo = valor === t;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={activo}
            disabled={disabled}
            onClick={() => onChange(t)}
            className={cn(
              'flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-70',
              activo ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card hover:bg-accent/60',
            )}
          >
            <span className={cn('text-sm font-semibold', activo && 'text-primary')}>{TIPO_DESPACHO[t].label}</span>
            <span className="text-xs text-muted-foreground">{TIPO_DESPACHO[t].descripcion}</span>
          </button>
        );
      })}
    </div>
  );
}

export function RegistrarDCPage() {
  const candidatos = useCandidatosDC();
  const crear = useCrearOrdenDC();
  const [tipo, setTipo] = useState<TipoDespacho | ''>('');
  const [clienteId, setClienteId] = useState('');
  const [tiendaId, setTiendaId] = useState('');
  const [estado, setEstado] = useState<'activo' | 'inactivo'>('activo');
  const [creada, setCreada] = useState<OrdenDCCreada | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hoy = candidatos.data?.fecha ?? '';
  const clientes = candidatos.data?.clientes ?? [];
  const cliente = clientes.find((c) => c.id === clienteId) ?? null;
  const tiendas = tipo === 'posta' ? (cliente?.tiendas ?? []) : [];
  const puedeGuardar = !!tipo && !!cliente && !crear.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar || !tipo) return;
    setError(null);
    try {
      const r = await crear.mutateAsync({ tipo, clienteId, tiendaId: tipo === 'posta' && tiendaId ? tiendaId : null, status: estado });
      setCreada(r);
      setClienteId('');
      setTiendaId('');
      setEstado('activo');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar la orden de despacho.'));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Pencil className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Despacho · Registrar</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Registrar orden de despacho</h1>
        </div>
        <Link to="/despacho/listar" title="Cerrar" aria-label="Cerrar" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      <form onSubmit={guardar} className="flex flex-col gap-5">
        <Card className="grid gap-4 p-4 sm:grid-cols-3 sm:p-5">
          <Campo etiqueta="DC No." htmlFor="dc-numero">
            <Input id="dc-numero" readOnly tabIndex={-1} value={candidatos.data ? `DC${candidatos.data.siguiente}` : ''} className={cn(bloqueado, 'font-semibold text-primary')} title="Se asigna al guardar; caliente, frío y posta comparten la numeración" />
          </Campo>
          <Campo etiqueta="Fec. de registro" htmlFor="dc-fecha-registro">
            <Input id="dc-fecha-registro" readOnly tabIndex={-1} value={hoy ? fmtFecha(hoy) : ''} className={bloqueado} title="Siempre es el día de hoy" />
          </Campo>
          <Campo etiqueta="Fec. de proceso" htmlFor="dc-fecha">
            <Input id="dc-fecha" readOnly tabIndex={-1} value={hoy ? fmtFecha(hoy) : ''} className={bloqueado} title="Siempre es el día de hoy" />
          </Campo>
          <Campo etiqueta="Tipo de despacho" className="sm:col-span-3">
            <SelectorTipo
              valor={tipo}
              onChange={(t) => {
                setTipo(t);
                if (t !== 'posta') setTiendaId('');
              }}
            />
          </Campo>
          <Campo etiqueta="Cliente" htmlFor="dc-cliente" className={tipo === 'posta' ? 'sm:col-span-2' : 'sm:col-span-3'}>
            <Combobox
              id="dc-cliente"
              value={clienteId}
              onChange={(v) => {
                setClienteId(v);
                setTiendaId('');
              }}
              options={clientes.map((c) => ({ value: c.id, label: opcionCliente(c) }))}
              placeholder={candidatos.isLoading ? 'Cargando clientes…' : 'Escribe para buscar el cliente'}
              emptyText="Ningún cliente coincide"
            />
          </Campo>
          {tipo === 'posta' && (
            <Campo etiqueta="Tienda (opcional)" htmlFor="dc-tienda">
              <Select id="dc-tienda" value={tiendaId} onChange={(e) => setTiendaId(e.target.value)} disabled={!cliente || !tiendas.length}>
                <option value="">{!cliente ? 'Primero elige el cliente' : tiendas.length ? 'Al cliente · las tiendas se eligen al alistar' : 'El cliente no tiene tiendas'}</option>
                {tiendas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.codigo} - {t.nombre}
                  </option>
                ))}
              </Select>
            </Campo>
          )}
          <Campo etiqueta="Estado" htmlFor="dc-estado" className="sm:col-span-3">
            <Select id="dc-estado" value={estado} onChange={(e) => setEstado(e.target.value as 'activo' | 'inactivo')}>
              {(['activo', 'inactivo'] as const).map((v) => (
                <option key={v} value={v}>
                  {ESTADOS_DC[v].label} · {ESTADOS_DC[v].descripcion}
                </option>
              ))}
            </Select>
          </Campo>
          <p className="text-xs text-muted-foreground sm:col-span-3">
            {tipo === 'posta'
              ? tiendaId
                ? 'Despacho directo a la tienda: toda la orden sale a esa tienda en una sola remisión.'
                : 'Despacho posta al cliente: la estación alista por pre-órdenes (tiendas) y al cerrar sale una remisión por tienda, cada una en la guía de su camión.'
              : tipo
                ? `La estación de ${TIPO_DESPACHO[tipo].label.toLowerCase()} pistolea las canales en esta orden y, al cerrarla, queda alistada con su remisión y su guía de transporte.`
                : 'Elige el tipo de despacho: define en qué estación se trabaja la orden.'}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-3">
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
            Orden <strong>DC{creada.dc}</strong> de {TIPO_DESPACHO[creada.tipo].label.toLowerCase()} {creada.estado === 'activo' ? 'abierta' : 'registrada inactiva'} para {creada.cliente}
            {creada.tienda ? ` · ${creada.tienda}` : ''}.{creada.estado === 'activo' && ' Ya aparece en la estación.'}
          </p>
          <Link to={`/despacho/listar/${creada.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
            Ver orden
          </Link>
        </Card>
      )}
    </div>
  );
}
