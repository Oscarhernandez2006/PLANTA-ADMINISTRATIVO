import { useMemo, useState } from 'react';
import { LoaderCircle, Paperclip, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { useAsignarTienda, usePreparacionOP, useQuitarTienda } from './api';

/* Preparación de la OP (el clip de FrigoAPP): repartir las canales que entraron a sala entre las
 * tiendas del cliente para que Rotulado sepa cuántas piezas de cada producto le tocan a cada una.
 * Igual que en PLANTA: medias izq+der del mismo animal cuentan como una canal y la suma no puede
 * pasarse del total; una tienda con etiquetas impresas ya no se puede quitar. */

export function PreparacionTiendas({ opId, abierto, onCerrar }: { opId: string; abierto: boolean; onCerrar: () => void }) {
  const { data, isLoading, isError } = usePreparacionOP(opId, abierto);
  const asignar = useAsignarTienda(opId);
  const quitar = useQuitarTienda(opId);
  const [tienda, setTienda] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [error, setError] = useState<string | null>(null);

  const opciones = useMemo(() => (data?.tiendasCliente ?? []).map((t) => ({ value: t.id, label: `${t.codigo} · ${t.nombre}${t.ciudad ? ` · ${t.ciudad}` : ''}` })), [data]);
  const yaAsignada = data?.tiendas.find((t) => t.tiendaId === tienda);
  const n = Number(cantidad);
  const maximo = data ? data.disponibles + (yaAsignada?.cantidad ?? 0) : 0;
  const puede = !!data && !data.cerrada && !!tienda && Number.isInteger(n) && n >= 1 && n <= maximo && !asignar.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puede) return;
    setError(null);
    try {
      await asignar.mutateAsync({ tiendaId: tienda, cantidad: n });
      setTienda('');
      setCantidad('');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo asignar la tienda.'));
    }
  };
  const borrar = async (filaId: string) => {
    setError(null);
    try {
      await quitar.mutateAsync(filaId);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo quitar la tienda.'));
    }
  };

  if (!abierto) return null;
  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-3 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-foreground/80">
          <Paperclip className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Preparación: canales por tienda</h2>
          <p className="text-xs text-muted-foreground">Reparte las canales de la OD entre las tiendas del cliente; Rotulado usa este reparto para saber cuántas piezas de cada producto van a cada tienda.</p>
        </div>
        <button type="button" onClick={onCerrar} aria-label="Cerrar preparación" className="flex size-8 items-center justify-center rounded-md text-foreground/70 hover:bg-accent">
          <X className="size-4" />
        </button>
      </div>

      {isLoading && (
        <div className="flex h-24 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-5 animate-spin" />
        </div>
      )}
      {isError && <p className="text-sm text-destructive">No se pudo cargar la preparación de la orden.</p>}

      {data && (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-3 gap-2">
            {[
              ['Canales en la OD', data.totalCanales],
              ['Asignadas', data.asignadas],
              ['Por repartir', data.disponibles],
            ].map(([et, v]) => (
              <div key={et} className="rounded-lg bg-muted/50 px-3 py-2 text-center">
                <dt className="text-xs text-muted-foreground">{et}</dt>
                <dd className={cn('text-lg font-semibold tabular-nums', et === 'Por repartir' && Number(v) > 0 && 'text-primary')}>{fmtEntero(Number(v))}</dd>
              </div>
            ))}
          </dl>

          {data.tiendas.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Ninguna tienda tiene canales asignadas todavía.</p>
          ) : (
            <table className="tabla-acciones w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="[&>th]:px-2 [&>th]:py-1.5 [&>th]:font-semibold">
                  <th>Código</th>
                  <th>Tienda</th>
                  <th className="text-right">Canales</th>
                  <th className="text-right">Etiquetas</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.tiendas.map((t) => (
                  <tr key={t.id} className="tabular-nums [&>td]:px-2 [&>td]:py-1.5">
                    <td>{t.codigo}</td>
                    <td>
                      {t.nombre}
                      {t.ciudad && <span className="ml-1 text-xs text-muted-foreground">· {t.ciudad}</span>}
                    </td>
                    <td className="text-right font-semibold">{fmtEntero(t.cantidad)}</td>
                    <td className="text-right text-muted-foreground">{fmtEntero(t.etiquetas)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={() => void borrar(t.id)}
                        disabled={data.cerrada || t.etiquetas > 0 || quitar.isPending}
                        title={t.etiquetas > 0 ? 'Ya tiene etiquetas impresas; no se puede quitar' : 'Quitar tienda'}
                        aria-label={`Quitar ${t.nombre}`}
                        className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {data.cerrada ? (
            <p className="text-xs text-muted-foreground">La orden está cerrada; la preparación ya no se modifica.</p>
          ) : (
            <form onSubmit={guardar} className="flex flex-wrap items-end gap-3">
              <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-xs font-medium text-muted-foreground">
                <label htmlFor="prep-tienda">Tienda</label>
                <Combobox id="prep-tienda" value={tienda} onChange={(v) => { setTienda(v); const ya = data.tiendas.find((t) => t.tiendaId === v); setCantidad(ya ? String(ya.cantidad) : ''); }} options={opciones} placeholder={opciones.length ? 'Escribe el código o nombre de la tienda' : 'El cliente no tiene tiendas activas'} emptyText="Ninguna tienda coincide" />
              </div>
              <label className="flex w-32 flex-col gap-1 text-xs font-medium text-muted-foreground">
                <span>Canales</span>
                <Input type="number" inputMode="numeric" min={1} max={maximo || undefined} value={cantidad} onChange={(e) => setCantidad(e.target.value)} disabled={!tienda} placeholder={tienda ? `máx. ${maximo}` : ''} />
              </label>
              <Button type="submit" disabled={!puede} className="h-9">
                {asignar.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}
                {yaAsignada ? 'Actualizar' : 'Asignar'}
              </Button>
              {yaAsignada && <p className="basis-full text-xs text-muted-foreground">La tienda ya tiene {yaAsignada.cantidad} canales; el valor nuevo las reemplaza.</p>}
            </form>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
