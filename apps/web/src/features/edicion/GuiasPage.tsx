import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarDays, CircleX, Filter, FileSignature, LoaderCircle, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useEditarGuia, useGuia, useGuias, type EstadoGuia } from './api';

/* Editar guía (absorbe "Editar nota guía"): lista de guías de movilización de Peso en Camión y,
 * al abrir una, la pantalla de FrigoAPP: el número de guía va bloqueado; se editan cliente,
 * procedencia, proveedor, estado (activo = guía abierta, inactivo = cerrada) y observaciones. */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ESTADOS: { value: EstadoGuia; label: string }[] = [
  { value: 'activo', label: 'Activo · guía abierta' },
  { value: 'inactivo', label: 'Inactivo · guía cerrada' },
];

export function GuiasPage() {
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy });
  const [rango, setRango] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useGuias(rango.desde, rango.hasta);
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;
  const filas = data?.filas ?? [];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <FileSignature className="size-6" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">Editar guía</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Guías de movilización</h1>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (puedeFiltrar) setRango({ ...borrador });
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3.5" /> Desde
            </span>
            <Input type="date" value={borrador.desde} onChange={(e) => setBorrador({ ...borrador, desde: e.target.value })} className="w-full sm:w-40" />
          </label>
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span>Hasta</span>
            <Input type="date" value={borrador.hasta} onChange={(e) => setBorrador({ ...borrador, hasta: e.target.value })} className="w-full sm:w-40" />
          </label>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
        </form>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las guías. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Sin guías entre {fmtFecha(rango.desde)} y {fmtFecha(rango.hasta)}. Amplía el rango de fechas.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>Guía No.</th>
                  <th>Fecha</th>
                  <th>Cliente</th>
                  <th>Procedencia</th>
                  <th>Proveedor</th>
                  <th>Placa</th>
                  <th className="text-right">Animales</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((g) => (
                  <tr key={g.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                    <td className="font-semibold">
                      <Link to={`/recibo-materia-prima/editar-guia/${g.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {g.guia ?? `BC${g.reference}`}
                      </Link>
                    </td>
                    <td>{fmtFecha(g.date)}</td>
                    <td className="max-w-64 truncate" title={g.cliente ?? undefined}>
                      {g.cliente ?? '—'}
                    </td>
                    <td className="max-w-48 truncate" title={g.procedencia ?? undefined}>
                      {g.procedencia ?? '—'}
                    </td>
                    <td className="max-w-48 truncate" title={g.proveedor ?? undefined}>
                      {g.proveedor ?? '—'}
                    </td>
                    <td>{g.placa ?? '—'}</td>
                    <td className="text-right">{g.cantidad != null ? fmtEntero(g.cantidad) : '—'}</td>
                    <td>
                      <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', g.estado === 'activo' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>{g.estado === 'activo' ? 'Activa' : 'Inactiva'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2.5">
                  <td colSpan={6}>
                    {fmtEntero(filas.length)} {filas.length === 1 ? 'guía' : 'guías'}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, g) => s + (g.cantidad ?? 0), 0))}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function EditarGuiaPage() {
  const { id } = useParams();
  const { data, isLoading, isError } = useGuia(id);
  const editar = useEditarGuia(id);
  const [cliente, setCliente] = useState('');
  const [procedencia, setProcedencia] = useState('');
  const [proveedor, setProveedor] = useState('');
  const [estado, setEstado] = useState<EstadoGuia>('activo');
  const [observaciones, setObservaciones] = useState('');
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setCliente(data.cliente ?? '');
    setProcedencia(data.procedencia ?? '');
    setProveedor(data.proveedor ?? '');
    setEstado(data.estado);
    setObservaciones(data.observaciones ?? '');
  }, [data]);

  const conActual = (lista: { valor: string; etiqueta: string }[], actual: string | null) => (actual && !lista.some((o) => o.valor === actual) ? [{ valor: actual, etiqueta: actual }, ...lista] : lista);
  const cambios = !!data && (cliente !== (data.cliente ?? '') || procedencia !== (data.procedencia ?? '') || proveedor !== (data.proveedor ?? '') || estado !== data.estado || observaciones !== (data.observaciones ?? ''));
  const puedeGuardar = cambios && !!cliente && !editar.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar || !data) return;
    setError(null);
    setMensaje(null);
    try {
      const r = await editar.mutateAsync({
        ...(cliente !== (data.cliente ?? '') ? { cliente } : {}),
        ...(procedencia !== (data.procedencia ?? '') ? { procedencia } : {}),
        ...(proveedor !== (data.proveedor ?? '') ? { proveedor } : {}),
        ...(estado !== data.estado ? { estado } : {}),
        ...(observaciones !== (data.observaciones ?? '') ? { observaciones } : {}),
      });
      setMensaje(`Guía ${r.guia ?? ''} actualizada${r.animalesActualizados ? ` (${r.animalesActualizados} ${r.animalesActualizados === 1 ? 'animal' : 'animales'} de Peso en Pie actualizados)` : ''}.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la guía.'));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <FileSignature className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            <Link to="/recibo-materia-prima/editar-guia" className="hover:underline">
              Editar guía
            </Link>
          </p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{data ? `Editar información guía No. ${data.guia ?? `BC${data.reference}`}` : 'Guía'}</h1>
        </div>
        <Link to="/recibo-materia-prima/editar-guia" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la guía o no se pudo cargar.</Card>}

      {data && (
        <form onSubmit={guardar} className="flex flex-col gap-5">
          <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
            <Campo etiqueta="Guía No." htmlFor="g-guia">
              <Input id="g-guia" readOnly tabIndex={-1} value={data.guia ?? `BC${data.reference}`} className={cn(bloqueado, 'font-semibold text-primary')} />
            </Campo>
            <Campo etiqueta="Cliente" htmlFor="g-cliente">
              <Combobox id="g-cliente" value={cliente} onChange={setCliente} options={conActual(data.opciones.clientes, data.cliente).map((o) => ({ value: o.valor, label: o.etiqueta }))} placeholder="Escribe para buscar el cliente" emptyText="Ningún cliente coincide" />
            </Campo>
            <Campo etiqueta="Procedencia" htmlFor="g-procedencia">
              <Combobox id="g-procedencia" value={procedencia} onChange={setProcedencia} options={conActual(data.opciones.procedencias, data.procedencia).map((o) => ({ value: o.valor, label: o.etiqueta }))} placeholder="Escribe para buscar la procedencia" emptyText="Ninguna procedencia coincide" />
            </Campo>
            <Campo etiqueta="Estado" htmlFor="g-estado">
              <Select id="g-estado" value={estado} onChange={(e) => setEstado(e.target.value as EstadoGuia)}>
                {ESTADOS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo etiqueta="Proveedor" htmlFor="g-proveedor">
              <Combobox id="g-proveedor" value={proveedor} onChange={setProveedor} options={conActual(data.opciones.proveedores, data.proveedor).map((o) => ({ value: o.valor, label: o.etiqueta }))} placeholder="Escribe para buscar el proveedor" emptyText="Ningún proveedor coincide" />
            </Campo>
            <Campo etiqueta="Fecha · placa · conductor" htmlFor="g-camion">
              <Input id="g-camion" readOnly tabIndex={-1} value={[fmtFecha(data.date), data.placa, data.conductor].filter(Boolean).join(' · ')} className={bloqueado} />
            </Campo>
            <Campo etiqueta="Observaciones (nota de la guía)" htmlFor="g-obs" className="sm:col-span-2">
              <textarea id="g-obs" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} rows={3} className="flex w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="Nota de la guía (opcional)" />
            </Campo>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              {data.animalesEnPie} {data.animalesEnPie === 1 ? 'animal pesado' : 'animales pesados'} en Peso en Pie con esta guía
              {data.ordenes.length ? ` · en ${data.ordenes.map((o) => `OB${o.reference}`).join(', ')}` : ' · sin orden de beneficio'}. Al cambiar cliente, procedencia o proveedor se actualizan también en esos animales; el cliente de la OB se cambia en Editar información.
            </p>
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
