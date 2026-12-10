import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Filter, ListOrdered, LoaderCircle, SquarePen, Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADOS_OI, RUTA_OI, useOrdenesInventario, type EstadoOI, type FiltroOI, type VarianteOI } from './api';

/* 07B Logística → Listar: "Lista de órdenes de inventario (logística)" de FrigoAPP: OI No.,
 * fecha de proceso, bodega y estado, más el avance del punteo. Al tocar una se abre el inventario
 * logística de la orden (por producto) o, desde Editar información, su edición.
 * 08B Inventario → Punteo por lote: la misma lista, pero las OI son por orden de producción. */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ESTADO_CLASE: Record<EstadoOI, string> = {
  activo: 'bg-primary/10 text-primary',
  inactivo: 'bg-muted text-muted-foreground',
  facturado: 'bg-slate-200 text-slate-700',
};

export const ListarOIPage = () => <ListaOI modulo="Listar" titulo="Lista de órdenes de inventario (logística)" icono={ListOrdered} ruta="/logistica/listar" para="listar" variante="bodega" />;
export const EditarOIsPage = () => <ListaOI modulo="Editar información" titulo="Lista de órdenes de inventario (logística)" icono={SquarePen} ruta="/logistica/editar" para="editar" variante="bodega" />;
export const ListarPunteoLotePage = () => <ListaOI modulo="Listar" titulo="Órdenes de punteo por lote (desposte)" icono={ListOrdered} ruta={`${RUTA_OI.op.menu}/listar`} para="listar" variante="op" />;
export const EditarPunteoLotesPage = () => <ListaOI modulo="Editar información" titulo="Órdenes de punteo por lote (desposte)" icono={SquarePen} ruta={`${RUTA_OI.op.menu}/editar`} para="editar" variante="op" />;

function ListaOI({ modulo, titulo, icono: Icono, ruta, para, variante }: { modulo: string; titulo: string; icono: LucideIcon; ruta: string; para: 'listar' | 'editar'; variante: VarianteOI }) {
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState<FiltroOI>({ desde: `${hoy.slice(0, 7)}-01`, hasta: hoy, cliente: '' });
  const [filtro, setFiltro] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useOrdenesInventario(filtro, para, variante);
  const porLote = variante === 'op';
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
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor="filtro-cliente-oi" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente-oi" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((c) => ({ value: c, label: c }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80" />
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
            Sin órdenes de {porLote ? 'punteo por lote' : 'inventario'} entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}. Amplía el rango de fechas.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>OI No.</th>
                  <th>Fec. de proceso</th>
                  <th>{porLote ? 'Lote (OP)' : 'Bodega'}</th>
                  <th>Cliente</th>
                  <th className="text-right">Canastillas</th>
                  <th>Punteo</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => {
                  const pct = f.canastillas ? Math.round((f.punteadas / f.canastillas) * 100) : 0;
                  return (
                    <tr key={f.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                      <td className="font-semibold">
                        <Link to={`${ruta}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          OI{f.oi}
                        </Link>
                      </td>
                      <td>{fmtFecha(f.fecha)}</td>
                      <td className="max-w-72 truncate" title={f.bodega ?? undefined}>
                        {f.op != null ? (
                          <>
                            OP{f.op}
                            {f.opFecha && <span className="ml-1 text-xs text-muted-foreground">· {fmtFecha(f.opFecha)}</span>}
                          </>
                        ) : f.bodega ? (
                          `${f.bodegaCode} - ${f.bodega}`
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="max-w-64 truncate" title={f.cliente ?? undefined}>
                        {f.cliente ?? '—'}
                      </td>
                      <td className="text-right">{fmtEntero(f.canastillas)}</td>
                      <td>
                        <span className="inline-flex items-center gap-2">
                          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                            <span className={cn('block h-full rounded-full', pct >= 100 ? 'bg-primary' : 'bg-primary/60')} style={{ width: `${Math.min(100, pct)}%` }} />
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {fmtEntero(f.punteadas)}/{fmtEntero(f.canastillas)} · {pct}%
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', ESTADO_CLASE[f.estado])} title={ESTADOS_OI[f.estado].descripcion}>
                          {ESTADOS_OI[f.estado].label}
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
                    <span className="font-normal text-muted-foreground"> · {fmtEntero(filas.filter((f) => f.estado === 'activo').length)} activas</span>
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(filas.reduce((s, f) => s + f.canastillas, 0))}</td>
                  <td colSpan={2} className="tabular-nums text-muted-foreground">
                    {fmtEntero(filas.reduce((s, f) => s + f.punteadas, 0))} punteadas
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
