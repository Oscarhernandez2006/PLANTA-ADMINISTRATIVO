import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Filter, LoaderCircle, Recycle, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { formatPieza } from '@/components/etiqueta-desposte-geometria';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useEtiquetasPorVencer, type FilaPorVencer } from './api';

/* 07 Embalaje → 07.4 Etiquetas por vencer: las etiquetas que siguen en inventario (sin despachar
 * ni trasladar a proceso) y ya vencieron (fila roja) o vencen dentro de los próximos días (fila
 * amarilla). Se filtra por días y cliente; cada código abre la hoja de vida de la etiqueta. */

const kg = (n: number, dec = 2) => `${n.toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`;
const textoDias = (d: number) => (d < 0 ? `Vencida hace ${-d} día${-d === 1 ? '' : 's'}` : d === 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : `Faltan ${d} días`);

export function EtiquetasPorVencerPage() {
  const [borrador, setBorrador] = useState({ dias: '3', cliente: '' });
  const [filtro, setFiltro] = useState(borrador);
  const { data, isLoading, isFetching, isError } = useEtiquetasPorVencer(filtro.dias, filtro.cliente);
  const filas = data?.filas ?? [];
  const t = data?.totales;
  const diasValidos = /^\d{1,3}$/.test(borrador.dias);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Recycle className="size-6" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">Embalaje</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Etiquetas por vencer</h1>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (diasValidos) setFiltro({ ...borrador });
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span>Vencen dentro de (días)</span>
            <Input inputMode="numeric" value={borrador.dias} onChange={(e) => setBorrador({ ...borrador, dias: e.target.value.replace(/\D/g, '').slice(0, 3) })} className="w-full sm:w-40" />
          </label>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor="filtro-cliente-vencer" className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id="filtro-cliente-vencer" value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((c) => ({ value: c, label: c }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-80" />
          </div>
          <Button type="submit" disabled={!diasValidos || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          <p className="basis-full text-xs text-muted-foreground">
            Solo etiquetas en inventario (sin despachar ni trasladar a proceso). <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-900">Rojo</span> = vencida, <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">amarillo</span> = vence en los próximos {filtro.dias || '3'} días.
          </p>
        </form>
      </Card>

      {t && (
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: 'Etiquetas', valor: fmtEntero(t.etiquetas), detalle: kg(t.kg) },
            { label: 'Vencidas', valor: fmtEntero(t.vencidas), detalle: kg(t.kgVencidos), clase: t.vencidas ? 'border-red-200 bg-red-50' : '' },
            { label: 'Por vencer', valor: fmtEntero(t.porVencer), detalle: `en ${data.dias} día${data.dias === 1 ? '' : 's'}`, clase: t.porVencer ? 'border-amber-200 bg-amber-50' : '' },
            { label: 'Hoy', valor: fmtFecha(data.hoy), detalle: data.cliente ?? 'Todos los clientes' },
          ].map((k) => (
            <Card key={k.label} className={cn('px-4 py-3', k.clase)}>
              <dt className="text-xs text-muted-foreground">{k.label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{k.valor}</dd>
              <dd className="text-xs text-muted-foreground">{k.detalle}</dd>
            </Card>
          ))}
        </dl>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las etiquetas. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : filas.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">Ninguna etiqueta en inventario vencida ni por vencer en los próximos {filtro.dias || '3'} días{filtro.cliente ? ` para ${filtro.cliente}` : ''}.</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full min-w-[64rem] text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>Código</th>
                  <th>Producto</th>
                  <th>Lote</th>
                  <th>Cliente</th>
                  <th>Tienda</th>
                  <th>Bodega</th>
                  <th>Pieza</th>
                  <th className="text-right">Neto</th>
                  <th>F. empaque</th>
                  <th>F. vencimiento</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => (
                  <Fila key={f.id} f={f} />
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={7}>
                    {fmtEntero(filas.length)} etiquetas · {fmtEntero(t?.vencidas ?? 0)} vencidas · {fmtEntero(t?.porVencer ?? 0)} por vencer
                  </td>
                  <td className="text-right tabular-nums">{kg(t?.kg ?? 0)}</td>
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

function Fila({ f }: { f: FilaPorVencer }) {
  const vencida = f.estado === 'vencida';
  return (
    <tr className={cn('tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2', vencida ? 'bg-red-50 text-red-950 hover:bg-red-100/80' : 'bg-amber-50 text-amber-950 hover:bg-amber-100/80')}>
      <td className="font-mono font-semibold">
        <Link to={`/embalaje/consultar-etiqueta?codigo=${f.codigo ?? ''}&id=${f.id}`} className="rounded underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title="Ver la hoja de vida de la etiqueta">
          {f.codigo ?? '—'}
        </Link>
      </td>
      <td className="max-w-72 truncate" title={`${f.productoCodigo} - ${f.productoNombre}`}>
        {f.productoCodigo} - {f.productoNombre}
        <span className="ml-1 text-xs opacity-70">{f.empaque}</span>
      </td>
      <td>{f.lote}</td>
      <td className="max-w-56 truncate" title={f.cliente}>
        {f.cliente}
      </td>
      <td className="max-w-56 truncate" title={f.tienda}>
        {f.tienda}
      </td>
      <td className="max-w-56 truncate" title={f.bodega ?? undefined}>
        {f.bodega ?? '—'}
      </td>
      <td>
        {formatPieza(f.pieza)}
        {f.canastilla != null && <span className="ml-1 text-xs opacity-70">· can. {f.canastilla}</span>}
      </td>
      <td className="text-right">{kg(f.netoKg)}</td>
      <td>{fmtFecha(f.fechaEmpaque)}</td>
      <td className="font-semibold">{fmtFecha(f.fechaVencimiento)}</td>
      <td>
        <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', vencida ? 'bg-red-600 text-white' : 'bg-amber-400 text-amber-950')}>{textoDias(f.dias)}</span>
      </td>
    </tr>
  );
}
