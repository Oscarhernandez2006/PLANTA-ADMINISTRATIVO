import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, FileText, Filter, LoaderCircle, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { plantToday } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { obtenerConsolidadoCanales, TIPOS_DC, useListaDC, type FiltroDC, type TipoCanalDC } from './api';
import { BarraConsolidado } from './BarraConsolidado';
import { generarConsolidadoCanalesExcel } from './consolidado-export';

/* 08A Despacho → 01.7 Informes → Canal caliente / Canal fría: la "Lista de órdenes de despacho"
 * de FrigoAPP (DC No., cliente, destino, tipo, fecha de proceso, estado) por rango de fecha y
 * cliente; cada DC abre su detalle con los reportes. En canal fría también salen las órdenes de
 * traslado de canales a proceso (OD → sala de desposte), con el mismo detalle y reporte. */

const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ESTADO: Record<string, { label: string; clase: string }> = {
  activo: { label: 'Abierta', clase: 'bg-amber-100 text-amber-900' },
  inactivo: { label: 'Inactiva', clase: 'bg-muted text-muted-foreground' },
  facturado: { label: 'Cerrada', clase: 'bg-emerald-100 text-emerald-800' },
};
const inicioMes = () => `${plantToday().slice(0, 7)}-01`;

export const InformeCanalCalientePage = () => <InformeCanalesBase tipo="caliente" />;
export const InformeCanalFriaPage = () => <InformeCanalesBase tipo="frio" />;

function InformeCanalesBase({ tipo }: { tipo: TipoCanalDC }) {
  const c = TIPOS_DC[tipo];
  const [borrador, setBorrador] = useState<FiltroDC>({ desde: inicioMes(), hasta: plantToday(), cliente: '' });
  const [filtro, setFiltro] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useListaDC(tipo, filtro);
  const filas = data?.filas ?? [];
  const rangoInvalido = borrador.desde > borrador.hasta;
  const puedeFiltrar = /^\d{4}-\d{2}-\d{2}$/.test(borrador.desde) && /^\d{4}-\d{2}-\d{2}$/.test(borrador.hasta) && !rangoInvalido;
  const totalPiezas = filas.reduce((s, f) => s + f.piezas, 0);
  const totalKg = filas.reduce((s, f) => s + f.calienteKg, 0);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <FileText className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">Despacho · Informes</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Órdenes de despacho · {c.nombre}</h1>
          </div>
        </div>
        <BarraConsolidado
          titulo={tipo === 'frio' ? 'Control mermas y frío' : 'Despacho de canal caliente'}
          filtro={filtro}
          habilitado={totalPiezas > 0}
          generar={async (f, operario, modo) => generarConsolidadoCanalesExcel(await obtenerConsolidadoCanales(tipo, f), operario, modo)}
        />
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
            <label htmlFor={`filtro-cliente-dc-${tipo}`} className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id={`filtro-cliente-dc-${tipo}`} value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((x) => ({ value: x, label: x }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80" />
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
            Sin órdenes de {tipo === 'frio' ? 'canal fría ni traslados a proceso' : `despacho de ${c.nombre.toLowerCase()}`} entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
            {filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>Orden</th>
                  <th>Cliente</th>
                  <th>Destino</th>
                  <th>Tipo</th>
                  <th>Fec. de proceso</th>
                  <th className="text-right">Piezas</th>
                  <th className="text-right">Caliente (kg)</th>
                  <th className="text-right">Frío (kg)</th>
                  <th>Guía</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => {
                  const e = ESTADO[f.estado] ?? { label: f.estado, clase: 'bg-muted' };
                  return (
                    <tr key={f.id} className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                      <td className="font-semibold">
                        <Link to={`${c.ruta}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {f.orden}
                        </Link>
                      </td>
                      <td className="max-w-64 truncate" title={f.cliente}>
                        {f.clienteNit ? `${f.clienteNit} - ` : ''}
                        {f.cliente}
                      </td>
                      <td className="max-w-64 truncate" title={f.destino ?? undefined}>
                        {f.destino ?? <span className="text-muted-foreground">Al cliente</span>}
                      </td>
                      <td>{f.clase === 'od' ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">A proceso</span> : c.nombre}</td>
                      <td>{fmtFecha(f.fecha)}</td>
                      <td className="text-right">{fmtEntero(f.piezas)}</td>
                      <td className="text-right">{kg1.format(f.calienteKg)}</td>
                      <td className="text-right">{f.frioKg ? kg1.format(f.frioKg) : '—'}</td>
                      <td>{f.guia ?? '—'}</td>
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
                  <td className="text-right tabular-nums">{fmtEntero(totalPiezas)}</td>
                  <td className="text-right tabular-nums">{kg1.format(totalKg)}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
