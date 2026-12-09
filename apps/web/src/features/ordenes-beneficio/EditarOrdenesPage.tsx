import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Filter, ListOrdered, LoaderCircle, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useOrdenesBeneficio } from './api';
import { ESTADOS_OB, fmtFecha } from './campos';

/* Lista de órdenes de ingreso de M.P. (OB) compartida por 02.2 Editar información y Mover animales:
 * al tocar una se abre la pantalla del módulo. Igual que el informe: al entrar se muestra el mes en
 * curso y el rango se ajusta arriba. */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

const ESTADO_CLASE: Record<string, string> = {
  activo: 'bg-primary/10 text-primary',
  inactivo: 'bg-muted text-muted-foreground',
  procesado: 'bg-slate-200 text-slate-700',
};

export function EditarOrdenesPage() {
  return <ListaOrdenesPage modulo="Editar información" titulo="Lista de órdenes de ingreso de M.P." icono={ListOrdered} ruta="/recibo-materia-prima/editar" para="editar" />;
}

export function ListaOrdenesPage({ modulo, titulo, icono: Icono, ruta, para }: { modulo: string; titulo: string; icono: LucideIcon; ruta: string; para: 'editar' | 'mover' | 'canal' }) {
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy });
  const [rango, setRango] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useOrdenesBeneficio(rango.desde, rango.hasta, para);
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;

  const filas = data?.filas ?? [];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Icono className="size-6" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">{modulo}</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{titulo}</h1>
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
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las órdenes. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Sin órdenes entre {fmtFecha(rango.desde)} y {fmtFecha(rango.hasta)}. Amplía el rango de fechas.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full min-w-[48rem] text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>OB No.</th>
                  <th>Servicio</th>
                  <th>Cliente</th>
                  <th>Guía</th>
                  <th className="text-right">Animales</th>
                  <th>Fec. de proceso</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => {
                  const estado = ESTADOS_OB.find((e) => e.value === f.status);
                  return (
                    <tr key={f.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                      <td className="font-semibold">
                        <Link to={`${ruta}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          OB{f.reference}
                        </Link>
                      </td>
                      <td>Sacrificio</td>
                      <td className="max-w-80 truncate" title={f.cliente}>
                        {f.cliente}
                      </td>
                      <td className="text-xs">{f.guias.join(', ') || '—'}</td>
                      <td className="text-right">{fmtEntero(f.animalCount)}</td>
                      <td>{fmtFecha(f.date)}</td>
                      <td>
                        <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', ESTADO_CLASE[f.status] ?? 'bg-muted text-muted-foreground')} title={estado?.descripcion}>
                          {estado?.label ?? (f.status === 'procesado' ? 'Procesada' : f.status)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2.5">
                  <td colSpan={4}>
                    {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, f) => s + f.animalCount, 0))}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
