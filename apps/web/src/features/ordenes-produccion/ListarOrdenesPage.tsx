import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Filter, ListOrdered, LoaderCircle, Lock, LockOpen, SquarePen, Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useOrdenesProduccion, type FiltroOrdenesProduccion, type ServicioOP } from './api';

/* 04.1 Listar órdenes de producción: como FrigoAPP, una sola lista con las OP (desposte) y las
 * OC (acondicionamiento): número, servicio, cliente, M.P. que entró, fecha de proceso y estado.
 * Al tocar una se abre su ficha. */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

export const SERVICIOS: Record<ServicioOP, { label: string; prefijo: string; traslado: string; mp: string; informe: string }> = {
  desposte: { label: 'Desposte', prefijo: 'OP', traslado: 'OD', mp: 'canales', informe: '/orden-produccion/informe-desposte' },
  acondicionamiento: { label: 'Acondicionamiento', prefijo: 'OC', traslado: 'OT', mp: 'postas', informe: '/orden-produccion/informe-acondicionamiento' },
};
export const nombreOrden = (servicio: ServicioOP, numero: number) => `${SERVICIOS[servicio].prefijo}${numero}`;

export const ListarOrdenesProduccionPage = () => <ListaOrdenesProduccion modulo="Listar" titulo="Lista de órdenes de producción" icono={ListOrdered} ruta="/orden-produccion/listar" para="listar" />;
/** 04.5 Editar información: la misma lista; al tocar una orden se abre su edición. */
export const EditarOrdenesProduccionPage = () => <ListaOrdenesProduccion modulo="Editar información" titulo="Lista de órdenes de producción" icono={SquarePen} ruta="/orden-produccion/editar" para="editar" />;

function ListaOrdenesProduccion({ modulo, titulo, icono: Icono, ruta, para }: { modulo: string; titulo: string; icono: LucideIcon; ruta: string; para: 'listar' | 'editar' }) {
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState<FiltroOrdenesProduccion>({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy, servicio: '', cliente: '' });
  const [filtro, setFiltro] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useOrdenesProduccion(filtro, para);
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;
  const filas = data?.filas ?? [];
  const activas = filas.filter((f) => !f.cerrada).length;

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
            if (puedeFiltrar) setFiltro({ ...borrador });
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
          <div className="flex min-w-0 flex-1 basis-44 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor="filtro-servicio">Servicio</label>
            <Combobox id="filtro-servicio" value={borrador.servicio} onChange={(v) => setBorrador({ ...borrador, servicio: v as FiltroOrdenesProduccion['servicio'] })} options={Object.entries(SERVICIOS).map(([v, s]) => ({ value: v, label: s.label }))} placeholder="Todos" emptyText="Sin coincidencias" className="w-full sm:w-48" />
          </div>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor="filtro-cliente-listar" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente-listar" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((c) => ({ value: c, label: c }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80" />
          </div>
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
            Sin órdenes de producción entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}. Amplía el rango de fechas.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>Orden No.</th>
                  <th>Servicio</th>
                  <th>Cliente</th>
                  <th>Traslado M.P.</th>
                  <th className="text-right">Piezas M.P.</th>
                  <th className="text-right">Etiquetas</th>
                  <th>Fec. de proceso</th>
                  <th className="text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => {
                  const s = SERVICIOS[f.servicio];
                  return (
                    <tr key={`${f.servicio}-${f.id}`} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                      <td className="font-semibold">
                        <Link to={`${ruta}/${f.servicio}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {nombreOrden(f.servicio, f.numero)}
                        </Link>
                      </td>
                      <td>
                        {s.label}
                        {f.proceso && <span className="text-xs text-muted-foreground"> · {f.proceso}</span>}
                      </td>
                      <td className="max-w-80 truncate" title={f.cliente}>
                        {f.cliente}
                      </td>
                      <td>
                        {s.traslado}
                        {f.traslado} <span className="text-xs text-muted-foreground">({s.mp})</span>
                        {f.trasladoAbierto && (
                          <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800" title="La OT sigue recibiendo postas; la OC sale en Operativo cuando se cierre">
                            OT abierta
                          </span>
                        )}
                        {f.servicio === 'acondicionamiento' && f.trasladoEstado === 'inactivo' && (
                          <span className="ml-1.5 rounded-full bg-muted px-1.5 py-px text-[10px] font-semibold text-muted-foreground" title="La OT está inactiva: no sale en la estación ni su OC en Rotulado">
                            OT inactiva
                          </span>
                        )}
                      </td>
                      <td className="text-right">{fmtEntero(f.piezas)}</td>
                      <td className="text-right">{fmtEntero(f.etiquetas)}</td>
                      <td>{fmtFecha(f.fecha)}</td>
                      <td className="text-center">
                        <span title={f.cerrada ? 'Cerrada' : 'Activa'} className={cn('inline-flex size-7 items-center justify-center rounded-full', f.cerrada ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
                          {f.cerrada ? <Lock className="size-4" aria-label="Cerrada" /> : <LockOpen className="size-4" aria-label="Activa" />}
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
                    <span className="font-normal text-muted-foreground">
                      {' '}
                      · {fmtEntero(activas)} {activas === 1 ? 'activa' : 'activas'}
                    </span>
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, f) => s + f.piezas, 0))}</td>
                  <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, f) => s + f.etiquetas, 0))}</td>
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
