import { useEffect, useState } from 'react';
import { LoaderCircle, Plus, SquarePen, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo } from '@/features/ordenes-beneficio/campos';
import { nombreCliente, useClientes, useGuardarTienda, useSiguienteCodigoTienda, type Tienda, type TiendaDatos, type TiendaDeCliente } from './api';

/* 15. Tiendas → Registrar / Editar: cliente, código (propuesto el siguiente consecutivo; el
 * código completo es NIT-código), nombre, dirección, ciudad y, al editar, el estado. La tienda no
 * cambia de cliente. Se usa en la vista Tiendas y dentro de la ficha del cliente. */

const limpiar = (s: string) => s.trim().replace(/\s+/g, ' ');

export type TiendaEditable = TiendaDeCliente & { cliente: { id: string; nit: string | null; concepto: string } };

export function TiendaDialog({ abierto, tienda, clienteFijo, onCerrar, onHecho }: { abierto: boolean; tienda?: TiendaEditable | null; clienteFijo?: { id: string; nit: string | null; concepto: string } | null; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const guardar = useGuardarTienda();
  const clientes = useClientes();
  const [clienteId, setClienteId] = useState('');
  const [codigo, setCodigo] = useState('');
  const [codigoTocado, setCodigoTocado] = useState(false);
  const [nombre, setNombre] = useState('');
  const [direccion, setDireccion] = useState('');
  const [ciudad, setCiudad] = useState('');
  const [activa, setActiva] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const editando = !!tienda;
  const siguiente = useSiguienteCodigoTienda(abierto && !editando ? clienteId : '');

  useEffect(() => {
    if (!abierto) return;
    setClienteId(tienda?.cliente.id ?? clienteFijo?.id ?? '');
    setCodigo(tienda?.codigo ?? '');
    setCodigoTocado(false);
    setNombre(tienda?.nombre ?? '');
    setDireccion(tienda?.direccion ?? '');
    setCiudad(tienda?.ciudad ?? '');
    setActiva(tienda?.active ?? true);
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  // Propone el siguiente código del cliente elegido mientras el usuario no haya escrito uno.
  useEffect(() => {
    if (!editando && !codigoTocado && siguiente.data) setCodigo(siguiente.data.siguiente);
  }, [siguiente.data, editando, codigoTocado]);

  if (!abierto) return null;
  const cliente = tienda?.cliente ?? clienteFijo ?? (clientes.data ?? []).find((c) => c.id === clienteId) ?? null;
  const codigoLimpio = limpiar(codigo).toUpperCase();
  const nombreLimpio = limpiar(nombre).toUpperCase();
  const direccionLimpia = limpiar(direccion).toUpperCase() || null;
  const ciudadLimpia = limpiar(ciudad).toUpperCase() || null;
  const cambios: TiendaDatos = {};
  if (!editando) cambios.clienteId = clienteId;
  if (!editando || codigoLimpio !== tienda.codigo) cambios.codigo = codigoLimpio;
  if (!editando || nombreLimpio !== tienda.nombre) cambios.nombre = nombreLimpio;
  if (!editando || direccionLimpia !== tienda.direccion) cambios.direccion = direccionLimpia;
  if (!editando || ciudadLimpia !== tienda.ciudad) cambios.ciudad = ciudadLimpia;
  if (editando && activa !== tienda.active) cambios.active = activa;
  const hayCambios = Object.keys(cambios).length > (editando ? 0 : 1);
  const puedeGuardar = !!clienteId && /^[A-Z0-9-]{1,20}$/.test(codigoLimpio) && nombreLimpio.length >= 2 && hayCambios && !guardar.isPending;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      const r: Tienda = await guardar.mutateAsync(editando ? { id: tienda.id, ...cambios } : cambios);
      onHecho(editando ? `Tienda ${r.codigoCompleto} - ${r.nombre} actualizada${cambios.codigo ? ' · las remisiones por tienda quedaron con el código nuevo' : ''}.` : `Tienda ${r.codigoCompleto} - ${r.nombre} registrada para ${r.cliente.concepto}.`);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, editando ? 'No se pudo actualizar la tienda.' : 'No se pudo registrar la tienda.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="tienda-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">{editando ? <SquarePen className="size-5" /> : <Plus className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <h2 id="tienda-dialog-titulo" className="text-base font-semibold">
              {editando ? `Editar tienda ${tienda.codigo}` : 'Registrar tienda'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{editando ? 'Si cambias el código, las remisiones por tienda ya registradas quedan con el código nuevo.' : 'El código completo de la tienda es NIT-código; se propone el siguiente consecutivo del cliente.'}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={guardar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <Campo etiqueta="Cliente" htmlFor="ti-cliente" className="sm:col-span-4">
            {editando || clienteFijo ? <Input id="ti-cliente" readOnly tabIndex={-1} value={cliente ? nombreCliente(cliente) : ''} className={bloqueado} title="La tienda no cambia de cliente" /> : <Combobox id="ti-cliente" value={clienteId} onChange={(v) => setClienteId(v)} options={(clientes.data ?? []).filter((c) => c.active || c.id === clienteId).map((c) => ({ value: c.id, label: nombreCliente(c) }))} placeholder="Escribe para buscar el cliente" emptyText="Ningún cliente coincide" />}
          </Campo>
          <Campo etiqueta="Código" htmlFor="ti-codigo">
            <Input
              id="ti-codigo"
              value={codigo}
              onChange={(e) => {
                setCodigoTocado(true);
                setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20));
              }}
              placeholder={siguiente.isFetching ? '…' : '01'}
              autoComplete="off"
              className="font-semibold"
              title={editando ? 'Código de la tienda dentro del cliente' : 'Propuesto: el siguiente consecutivo del cliente; puedes escribir otro'}
            />
          </Campo>
          <Campo etiqueta="Nombre de la tienda" htmlFor="ti-nombre" className="sm:col-span-3">
            <Input id="ti-nombre" value={nombre} onChange={(e) => setNombre(e.target.value.toUpperCase())} placeholder="P. EJ. TIENDA CENTRO" autoComplete="off" autoFocus={!!(editando || clienteFijo)} maxLength={120} />
          </Campo>
          <Campo etiqueta="Dirección" htmlFor="ti-direccion" className="sm:col-span-3">
            <Input id="ti-direccion" value={direccion} onChange={(e) => setDireccion(e.target.value.toUpperCase())} autoComplete="off" maxLength={200} />
          </Campo>
          <Campo etiqueta="Ciudad" htmlFor="ti-ciudad">
            <Input id="ti-ciudad" value={ciudad} onChange={(e) => setCiudad(e.target.value.toUpperCase())} autoComplete="off" maxLength={100} />
          </Campo>
          {cliente && codigoLimpio && (
            <p className="text-xs text-muted-foreground sm:col-span-4">
              Código completo: <b className="font-semibold text-foreground">{`${cliente.nit ?? cliente.concepto}-${codigoLimpio}`}</b>
            </p>
          )}
          {editando && (
            <Campo etiqueta="Estado" htmlFor="ti-estado" className="sm:col-span-4">
              <Select id="ti-estado" value={activa ? 'activa' : 'inactiva'} onChange={(e) => setActiva(e.target.value === 'activa')}>
                <option value="activa">Activa · se puede elegir en órdenes y despachos por tienda</option>
                <option value="inactiva">Inactiva · no aparece para elegirla</option>
              </Select>
            </Campo>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-4">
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
            {editando ? 'Guardar cambios' : 'Registrar tienda'}
          </Button>
        </div>
      </form>
    </div>
  );
}
