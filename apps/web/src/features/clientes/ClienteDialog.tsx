import { useEffect, useState } from 'react';
import { LoaderCircle, Plus, SquarePen, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono, Campo } from '@/features/ordenes-beneficio/campos';
import { useGuardarCliente, type ClienteBase, type ClienteDatos } from './api';

/* Registrar / Editar información del cliente (10.2 y 10.3 de FrigoAPP). Mismos campos: NIT/CC,
 * razón social, dirección, teléfono, ciudad, contacto, correo, celular; el estado solo al editar.
 * El código lo asigna el sistema. Al registrar, el cliente nace con una bodega con su nombre. */

const CAMPOS_TEXTO = ['nit', 'direccion', 'telefono', 'ciudad', 'contacto', 'correo', 'celular'] as const;
type CampoTexto = (typeof CAMPOS_TEXTO)[number];
const MAYUS: ReadonlySet<CampoTexto> = new Set(['direccion', 'ciudad', 'contacto']);

const limpiar = (s: string) => s.trim().replace(/\s+/g, ' ');

export function ClienteDialog({ abierto, cliente, onCerrar, onHecho }: { abierto: boolean; cliente?: ClienteBase | null; onCerrar: () => void; onHecho: (mensaje: string) => void }) {
  const guardar = useGuardarCliente();
  const [concepto, setConcepto] = useState('');
  const [campos, setCampos] = useState<Record<CampoTexto, string>>({ nit: '', direccion: '', telefono: '', ciudad: '', contacto: '', correo: '', celular: '' });
  const [activo, setActivo] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setConcepto(cliente?.concepto ?? '');
    setCampos(Object.fromEntries(CAMPOS_TEXTO.map((k) => [k, cliente?.[k] ?? ''])) as Record<CampoTexto, string>);
    setActivo(cliente?.active ?? true);
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto) return null;
  const editando = !!cliente;
  const conceptoLimpio = limpiar(concepto).toUpperCase();
  const valor = (k: CampoTexto) => {
    const v = limpiar(campos[k]);
    return v ? (MAYUS.has(k) ? v.toUpperCase() : v) : null;
  };
  const cambios: ClienteDatos = {};
  if (!editando || conceptoLimpio !== cliente.concepto) cambios.concepto = conceptoLimpio;
  for (const k of CAMPOS_TEXTO) if (!editando || valor(k) !== (cliente[k] ?? null)) cambios[k] = valor(k);
  if (editando && activo !== cliente.active) cambios.active = activo;
  const hayCambios = Object.keys(cambios).length > 0;
  const puedeGuardar = conceptoLimpio.length >= 3 && hayCambios && !guardar.isPending;

  const poner = (k: CampoTexto) => (e: React.ChangeEvent<HTMLInputElement>) => setCampos((c) => ({ ...c, [k]: MAYUS.has(k) ? e.target.value.toUpperCase() : e.target.value }));

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      if (editando) {
        const r = await guardar.mutateAsync({ id: cliente.id, ...cambios });
        onHecho(`Cliente ${r.concepto} actualizado${'renombrado' in r && r.renombrado ? ' · el nombre nuevo quedó en sus órdenes, pesajes, bodega y canales' : ''}.`);
      } else {
        const r = await guardar.mutateAsync(cambios);
        const bodega = 'bodegas' in r ? r.bodegas[0] : undefined;
        onHecho(`Cliente ${String(r.code).padStart(3, '0')} - ${r.concepto} registrado${bodega ? ` con su bodega ${String(bodega.code).padStart(3, '0')} - ${bodega.nombre}` : ''}.`);
      }
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, editando ? 'No se pudo actualizar el cliente.' : 'No se pudo registrar el cliente.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="cliente-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">{editando ? <SquarePen className="size-5" /> : <Plus className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <h2 id="cliente-dialog-titulo" className="text-base font-semibold">
              {editando ? `Editar cliente ${String(cliente.code).padStart(3, '0')}` : 'Registrar cliente'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{editando ? 'Si cambias la razón social, el nombre nuevo queda en sus órdenes, pesajes, bodega y canales.' : 'El código lo asigna el sistema. El cliente nace con una bodega con su nombre para recibir su producto.'}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={guardar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-6">
          <Campo etiqueta="NIT / CC" htmlFor="cl-nit" className="sm:col-span-2">
            <Input id="cl-nit" inputMode="numeric" value={campos.nit} onChange={(e) => setCampos((c) => ({ ...c, nit: e.target.value.replace(/[^\d.-]/g, '').slice(0, 20) }))} placeholder="900123456-7" autoComplete="off" />
          </Campo>
          <Campo etiqueta="Razón social / Cliente" htmlFor="cl-concepto" className="sm:col-span-4">
            <Input id="cl-concepto" value={concepto} onChange={(e) => setConcepto(e.target.value.toUpperCase())} placeholder="NOMBRE DEL CLIENTE" autoComplete="off" autoFocus={!editando} maxLength={160} />
          </Campo>
          <Campo etiqueta="Dirección" htmlFor="cl-direccion" className="sm:col-span-4">
            <Input id="cl-direccion" value={campos.direccion} onChange={poner('direccion')} placeholder="CALLE 1 # 2-3" autoComplete="off" maxLength={200} />
          </Campo>
          <Campo etiqueta="Ciudad" htmlFor="cl-ciudad" className="sm:col-span-2">
            <Input id="cl-ciudad" value={campos.ciudad} onChange={poner('ciudad')} placeholder="MONTERÍA" autoComplete="off" maxLength={100} />
          </Campo>
          <Campo etiqueta="Teléfono" htmlFor="cl-telefono" className="sm:col-span-2">
            <Input id="cl-telefono" inputMode="tel" value={campos.telefono} onChange={poner('telefono')} autoComplete="off" maxLength={40} />
          </Campo>
          <Campo etiqueta="Celular" htmlFor="cl-celular" className="sm:col-span-2">
            <Input id="cl-celular" inputMode="tel" value={campos.celular} onChange={poner('celular')} autoComplete="off" maxLength={40} />
          </Campo>
          <Campo etiqueta="Contacto" htmlFor="cl-contacto" className="sm:col-span-2">
            <Input id="cl-contacto" value={campos.contacto} onChange={poner('contacto')} placeholder="QUIÉN ATIENDE" autoComplete="off" maxLength={120} />
          </Campo>
          <Campo etiqueta="Correo" htmlFor="cl-correo" className={editando ? 'sm:col-span-3' : 'sm:col-span-6'}>
            <Input id="cl-correo" type="email" value={campos.correo} onChange={poner('correo')} placeholder="correo@empresa.com" autoComplete="off" maxLength={120} />
          </Campo>
          {editando && (
            <Campo etiqueta="Estado" htmlFor="cl-estado" className="sm:col-span-3">
              <Select id="cl-estado" value={activo ? 'activo' : 'inactivo'} onChange={(e) => setActivo(e.target.value === 'activo')}>
                <option value="activo">Activo · se puede elegir en órdenes y despachos</option>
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
            {editando ? 'Guardar cambios' : 'Registrar cliente'}
          </Button>
        </div>
      </form>
    </div>
  );
}
