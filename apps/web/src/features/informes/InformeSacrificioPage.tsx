import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Filter, ListOrdered, LoaderCircle, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero, fmtPct } from '@/features/dashboard/formato';
import { useInformeSacrificio, type FilaSacrificio, type FiltroSacrificio } from './api';

/* 02.0 Informe sacrificio: lista de órdenes de beneficio (OB) con el mismo flujo de FrigoAPP:
 * rango de fechas + cliente → tabla de órdenes. Se consulta al tocar el botón de filtrar. */

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// Al entrar se muestra el mes en curso (del 1.° a hoy); el usuario ajusta el rango y filtra.
const inicioMesLocal = () => `${hoyLocal().slice(0, 7)}-01`;
const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

const kg = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const fmtKgs = (n: number) => (n ? `${kg.format(n)} kg` : '—');
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};

const ESTADO: Record<string, { texto: string; clase: string }> = {
  activo: { texto: 'Activa', clase: 'bg-amber-100 text-amber-800' },
  procesado: { texto: 'Procesada', clase: 'bg-primary/10 text-primary' },
  anulado: { texto: 'Anulada', clase: 'bg-destructive/10 text-destructive' },
};

export function InformeSacrificioPage() {
  const hoy = hoyLocal();
  const [borrador, setBorrador] = useState<FiltroSacrificio>({ desde: inicioMesLocal(), hasta: hoy, cliente: '' });
  const [filtro, setFiltro] = useState<FiltroSacrificio>(borrador);
  const { data, isLoading, isFetching, isError } = useInformeSacrificio(filtro);
  // Mientras se escribe, el campo de fecha puede quedar vacío o incompleto: no se consulta hasta tener ambas.
  const fechasCompletas = ES_FECHA.test(borrador.desde) && ES_FECHA.test(borrador.hasta);
  const rangoInvalido = fechasCompletas && borrador.desde > borrador.hasta;
  const puedeFiltrar = fechasCompletas && !rangoInvalido;

  const aplicar = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (puedeFiltrar) setFiltro({ ...borrador });
  };

  const filas = data?.filas ?? [];
  const total = filas.reduce(
    (a, f) => ({ animales: a.animales + f.animales, sacrificados: a.sacrificados + f.sacrificados, piezas: a.piezas + f.piezas, kgPie: a.kgPie + f.kgPie, kgCanal: a.kgCanal + f.kgCanal }),
    { animales: 0, sacrificados: 0, piezas: 0, kgPie: 0, kgCanal: 0 },
  );

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <ListOrdered className="size-6" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">Informe sacrificio</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Lista de órdenes de beneficio</h1>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form onSubmit={aplicar} className="flex flex-wrap items-end gap-3">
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
            <label htmlFor="filtro-cliente" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox
              id="filtro-cliente"
              value={borrador.cliente}
              onChange={(v) => setBorrador({ ...borrador, cliente: v })}
              options={(data?.clientes ?? []).map((c) => ({ value: c, label: c }))}
              placeholder="Todos los clientes · escribe para buscar"
              emptyText="Ningún cliente coincide"
              className="w-full sm:w-80 lg:w-96"
            />
          </div>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
          {!fechasCompletas && <p className="basis-full text-xs text-muted-foreground">Completa las dos fechas para filtrar.</p>}
        </form>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar el informe. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Sin órdenes de beneficio entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
            {filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas.
          </p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>OB No.</th>
                  <th>Fec. de proceso</th>
                  <th>Cliente</th>
                  <th>Proveedor</th>
                  <th>Procedencia</th>
                  <th>Guía</th>
                  <th className="text-right">N.º animales</th>
                  <th className="text-right">N.º sacrificados</th>
                  <th className="text-right">N.º canales</th>
                  <th className="text-right">Total peso pie</th>
                  <th className="text-right">Total peso canal</th>
                  <th className="text-right">Rend.</th>
                  <th className="text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => (
                  <FilaOS key={f.ob} f={f} />
                ))}
              </tbody>
              <tfoot className="border-t border-border bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2.5 tabular-nums">
                  <td colSpan={6}>
                    {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                  </td>
                  <td className="text-right">{fmtEntero(total.animales)}</td>
                  <td className="text-right">{fmtEntero(total.sacrificados)}</td>
                  <td className="text-right">{fmtEntero(total.piezas)}</td>
                  <td className="text-right">{fmtKgs(total.kgPie)}</td>
                  <td className="text-right">{fmtKgs(total.kgCanal)}</td>
                  <td className="text-right">{fmtPct(total.kgPie > 0 && total.kgCanal > 0 ? (total.kgCanal / total.kgPie) * 100 : null)}</td>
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

function FilaOS({ f }: { f: FilaSacrificio }) {
  const estado = ESTADO[f.estado] ?? { texto: f.estado, clase: 'bg-muted text-muted-foreground' };
  const incompleta = f.sacrificados < f.animales;
  return (
    <tr className="tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-2">
      <td className="font-semibold">
        <Link to={`/recibo-materia-prima/informe-sacrificio/${f.ob}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          OB{f.ob}
        </Link>
      </td>
      <td className="whitespace-nowrap">{fmtFecha(f.fecha)}</td>
      <td className="max-w-48 truncate" title={f.cliente}>
        {f.cliente}
      </td>
      <td className="max-w-40 truncate" title={f.proveedor ?? undefined}>
        {f.proveedor ?? '—'}
      </td>
      <td className="max-w-36 truncate" title={f.procedencia ?? undefined}>
        {f.procedencia ?? '—'}
      </td>
      <td className="max-w-36 truncate text-xs" title={f.guias.join(', ')}>
        {f.guias.length ? f.guias.join(', ') : '—'}
      </td>
      <td className="text-right">{fmtEntero(f.animales)}</td>
      <td className={cn('text-right', incompleta && 'text-[oklch(0.45_0.12_70)]')} title={incompleta ? `${f.animales - f.sacrificados} sin sacrificar` : undefined}>
        {fmtEntero(f.sacrificados)}
      </td>
      <td className="text-right">{fmtEntero(f.piezas)}</td>
      <td className="text-right">{fmtKgs(f.kgPie)}</td>
      <td className="text-right">{fmtKgs(f.kgCanal)}</td>
      <td className="text-right">{fmtPct(f.rendimiento)}</td>
      <td className="text-right">
        <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', estado.clase)}>{estado.texto}</span>
      </td>
    </tr>
  );
}
