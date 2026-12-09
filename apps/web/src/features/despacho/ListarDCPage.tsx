import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Filter, ListOrdered, LoaderCircle, SquarePen, Truck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { cn, plantToday } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADOS_DC, filtroValido, TIPO_DESPACHO, useOrdenesDespacho, type FiltroOrdenes, type TipoDespacho } from './ordenes-api';

/* 08A Despacho → 08.1 Listar / 08.3 Editar información (lista): la "Lista de órdenes de
 * despacho" de FrigoAPP (OD No., cliente, fecha de proceso, estado) con el tipo de despacho,
 * el destino, lo registrado y la guía, por rango de fecha de proceso, cliente y tipo. En Listar
 * la DC abre su ficha; en Editar información abre el formulario de edición. */

const kg1 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const inicioMes = () => `${plantToday().slice(0, 7)}-01`;

export const ListarDCPage = () => <ListaBase para="listar" />;
export const EditarDCListaPage = () => <ListaBase para="editar" />;

function ListaBase({ para }: { para: 'listar' | 'editar' }) {
  const editar = para === 'editar';
  const ruta = editar ? '/despacho/editar' : '/despacho/listar';
  const [borrador, setBorrador] = useState<FiltroOrdenes>({ desde: inicioMes(), hasta: plantToday(), cliente: '', tipo: '' });
  const [filtro, setFiltro] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useOrdenesDespacho(filtro, para);
  const filas = data?.filas ?? [];
  const rangoInvalido = borrador.desde > borrador.hasta;
  const puedeFiltrar = filtroValido(borrador);
  const tot = filas.reduce((s, f) => ({ empaques: s.empaques + f.empaques, kg: s.kg + f.kg }), { empaques: 0, kg: 0 });

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          {editar ? <SquarePen className="size-6" /> : <ListOrdered className="size-6" />}
        </span>
        <div>
          <p className="text-sm text-muted-foreground">Despacho · {editar ? 'Editar información' : 'Listar'}</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{editar ? 'Elige la orden de despacho a editar' : 'Lista de órdenes de despacho'}</h1>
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
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Truck className="size-3.5" /> Tipo de despacho
            </span>
            <Select value={borrador.tipo} onChange={(e) => setBorrador({ ...borrador, tipo: e.target.value as FiltroOrdenes['tipo'] })} className="w-full sm:w-44">
              <option value="">Todos</option>
              {(Object.keys(TIPO_DESPACHO) as TipoDespacho[]).map((t) => (
                <option key={t} value={t}>
                  {TIPO_DESPACHO[t].label}
                </option>
              ))}
            </Select>
          </label>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor={`filtro-cliente-dc-${para}`} className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id={`filtro-cliente-dc-${para}`} value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((x) => ({ value: x, label: x }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80" />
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
            Sin órdenes de despacho entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
            {filtro.tipo ? ` de ${TIPO_DESPACHO[filtro.tipo].label.toLowerCase()}` : ''}
            {filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas o{' '}
            <Link to="/despacho/registrar" className="font-semibold text-primary underline-offset-2 hover:underline">
              registra una orden
            </Link>
            .
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full min-w-[64rem] text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>DC No.</th>
                  <th>Tipo</th>
                  <th>Cliente</th>
                  <th>Destino</th>
                  <th>Fec. de proceso</th>
                  <th className="text-right">Empaques</th>
                  <th className="text-right">Cant. (kg)</th>
                  <th>Guía</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => {
                  const e = ESTADOS_DC[f.estado] ?? { label: f.estado, clase: 'bg-muted' };
                  return (
                    <tr key={f.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                      <td className="font-semibold">
                        <Link to={`${ruta}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          DC{f.dc}
                        </Link>
                      </td>
                      <td>{TIPO_DESPACHO[f.tipo].corto}</td>
                      <td className="max-w-64 truncate" title={f.cliente}>
                        {f.clienteNit ? `${f.clienteNit} - ` : ''}
                        {f.cliente}
                      </td>
                      <td className="max-w-64 truncate" title={f.destino ?? undefined}>
                        {f.destino ?? <span className="text-muted-foreground">Al cliente</span>}
                      </td>
                      <td>{fmtFecha(f.fecha)}</td>
                      <td className="text-right">{fmtEntero(f.empaques)}</td>
                      <td className="text-right">{kg1.format(f.kg)}</td>
                      <td>
                        {f.guia ?? (f.sinGuia > 0 ? (
                          <Link to="/despacho/guias-transporte" className="text-xs font-medium text-amber-800 underline-offset-2 hover:underline" title="Alistada sin guía de transporte: agrégala en Guías de transporte">
                            Sin guía
                          </Link>
                        ) : (
                          '—'
                        ))}
                      </td>
                      <td>
                        <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>{e.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={5}>
                    {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                  </td>
                  <td className="text-right tabular-nums">{fmtEntero(tot.empaques)}</td>
                  <td className="text-right tabular-nums">{kg1.format(tot.kg)}</td>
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
