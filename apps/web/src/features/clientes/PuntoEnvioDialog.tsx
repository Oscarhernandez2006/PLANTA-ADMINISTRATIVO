import { useEffect, useState } from 'react';
import { LoaderCircle, Plus, SquarePen, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo } from '@/features/ordenes-beneficio/campos';
import { nombreCliente, useClientes, useGuardarPuntoEnvio, type PuntoDeCliente, type PuntoEnvio, type PuntoEnvioDatos } from './api';

/* Puntos de envío → Registrar / Editar: cliente, razón social, NIT, teléfono, dirección,
 * municipio, departamento y, al editar, el estado. La guía de transporte sale con estos datos. */

const CAMPOS = ['nit', 'telefono', 'direccion', 'municipio', 'departamento'] as const;
type CampoTexto = (typeof CAMPOS)[number];
const MAYUS: ReadonlySet<CampoTexto> = new Set(['direccion', 'municipio', 'departamento']);
const limpiar = (s: string) => s.trim().replace(/\s+/g, ' ');

export type PuntoEditable = PuntoDeCliente & { cliente: { id: string; nit: string | null; concepto: string } };

export function PuntoEnvioDialog({ abierto, punto, clienteFijo, onCerrar, onHecho }: { abierto: boolean; punto?: PuntoEditable | null; clienteFijo?: { id: string; nit: string | null; concepto: string } | null; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const guardar = useGuardarPuntoEnvio();
  const clientes = useClientes();
  const [clienteId, setClienteId] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [campos, setCampos] = useState<Record<CampoTexto, string>>({ nit: '', telefono: '', direccion: '', municipio: '', departamento: '' });
  const [activo, setActivo] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setClienteId(punto?.cliente.id ?? clienteFijo?.id ?? '');
    setRazonSocial(punto?.razonSocial ?? '');
    setCampos(Object.fromEntries(CAMPOS.map((k) => [k, punto?.[k] ?? ''])) as Record<CampoTexto, string>);
    setActivo(punto?.active ?? true);
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto) return null;
  const editando = !!punto;
  const cliente = punto?.cliente ?? clienteFijo ?? null;
  const razonLimpia = limpiar(razonSocial).toUpperCase();
  const valor = (k: CampoTexto) => {
    const v = limpiar(campos[k]);
    return v ? (MAYUS.has(k) ? v.toUpperCase() : v) : null;
  };
  const cambios: PuntoEnvioDatos = {};
  if (!editando) cambios.clienteId = clienteId;
  if (!editando || razonLimpia !== punto.razonSocial) cambios.razonSocial = razonLimpia;
  for (const k of CAMPOS) if (!editando || valor(k) !== (punto[k] ?? null)) cambios[k] = valor(k);
  if (editando && activo !== punto.active) cambios.active = activo;
  const hayCambios = Object.keys(cambios).length > (editando ? 0 : 1);
  const puedeGuardar = !!clienteId && razonLimpia.length >= 3 && hayCambios && !guardar.isPending;
  const poner = (k: CampoTexto) => (e: React.ChangeEvent<HTMLInputElement>) => setCampos((c) => ({ ...c, [k]: MAYUS.has(k) ? e.target.value.toUpperCase() : e.target.value }));

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r: PuntoEnvio = await guardar.mutateAsync(editando ? { id: punto.id, ...cambios } : cambios);
      onHecho(editando ? `Punto de envío ${r.razonSocial} actualizado.` : `Punto de envío ${r.razonSocial} registrado para ${r.cliente.concepto}.`);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, editando ? 'No se pudo actualizar el punto de envío.' : 'No se pudo registrar el punto de envío.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="punto-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">{editando ? <SquarePen className="size-5" /> : <Plus className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <h2 id="punto-dialog-titulo" className="text-base font-semibold">
              {editando ? 'Editar punto de envío' : 'Registrar punto de envío'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">A dónde se envía el despacho del cliente. La guía de transporte sale con la razón social, el NIT y la dirección del punto.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={guardar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-6">
          <Campo etiqueta="Cliente" htmlFor="pe-cliente" className="sm:col-span-6">
            {editando || clienteFijo ? <Input id="pe-cliente" readOnly tabIndex={-1} value={cliente ? nombreCliente(cliente) : ''} className={bloqueado} title="El punto de envío no cambia de cliente" /> : <Combobox id="pe-cliente" value={clienteId} onChange={(v) => setClienteId(v)} options={(clientes.data ?? []).filter((c) => c.active || c.id === clienteId).map((c) => ({ value: c.id, label: nombreCliente(c) }))} placeholder="Escribe para buscar el cliente" emptyText="Ningún cliente coincide" />}
          </Campo>
          <Campo etiqueta="Razón social" htmlFor="pe-razon" className="sm:col-span-4">
            <Input id="pe-razon" value={razonSocial} onChange={(e) => setRazonSocial(e.target.value.toUpperCase())} placeholder="A QUIÉN SE LE ENVÍA" autoComplete="off" autoFocus={!!(editando || clienteFijo)} maxLength={160} />
          </Campo>
          <Campo etiqueta="NIT" htmlFor="pe-nit" className="sm:col-span-2">
            <Input id="pe-nit" inputMode="numeric" value={campos.nit} onChange={(e) => setCampos((c) => ({ ...c, nit: e.target.value.replace(/[^\d.-]/g, '').slice(0, 20) }))} placeholder="900123456-7" autoComplete="off" />
          </Campo>
          <Campo etiqueta="Dirección" htmlFor="pe-direccion" className="sm:col-span-4">
            <Input id="pe-direccion" value={campos.direccion} onChange={poner('direccion')} autoComplete="off" maxLength={200} />
          </Campo>
          <Campo etiqueta="Teléfono" htmlFor="pe-telefono" className="sm:col-span-2">
            <Input id="pe-telefono" inputMode="tel" value={campos.telefono} onChange={poner('telefono')} autoComplete="off" maxLength={40} />
          </Campo>
          <Campo etiqueta="Municipio" htmlFor="pe-municipio" className="sm:col-span-3">
            <Input id="pe-municipio" value={campos.municipio} onChange={poner('municipio')} autoComplete="off" maxLength={100} />
          </Campo>
          <Campo etiqueta="Departamento" htmlFor="pe-departamento" className="sm:col-span-3">
            <Input id="pe-departamento" value={campos.departamento} onChange={poner('departamento')} autoComplete="off" maxLength={100} />
          </Campo>
          {editando && (
            <Campo etiqueta="Estado" htmlFor="pe-estado" className="sm:col-span-6">
              <Select id="pe-estado" value={activo ? 'activo' : 'inactivo'} onChange={(e) => setActivo(e.target.value === 'activo')}>
                <option value="activo">Activo · se puede elegir en los despachos</option>
                <option value="inactivo">Inactivo · no aparece para elegirlo</option>
              </Select>
            </Campo>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-6">
              {error}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={guardar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {guardar.isPending && <LoaderCircle className="animate-spin" />}
            {editando ? 'Guardar cambios' : 'Registrar punto'}
          </Button>
        </div>
      </form>
    </div>
  );
}
