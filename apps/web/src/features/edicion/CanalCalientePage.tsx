import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Beef, CircleX, LoaderCircle, RotateCcw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import type { CanalAnimalTipo } from '@/features/informes/api';
import { ListaOrdenesPage } from '@/features/ordenes-beneficio/EditarOrdenesPage';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useCanalCalienteEdicion, useEditarCanalCaliente, type AnimalCanalEdicion, type CambioAnimal, type CambioPieza, type PiezaCanalEdicion } from './api';

/* Editar información canal caliente (absorbe de FrigoAPP: cambiar PEP, piel, PEC, PEF, destino,
 * especies, bodega y observación): lista de OB y, al abrir una, todas sus canales en una tabla
 * editable. Se escribe directamente en la celda; las celdas cambiadas se resaltan y se guardan
 * juntas con el botón. Las correcciones quedan con rastro (quién, cuándo, antes/después). */

const ESPECIE: Record<CanalAnimalTipo, string> = { vaca: 'Vaca', novilla: 'Novilla', toro: 'Toro', novillo: 'Novillo', bufalo: 'Búfalo', bufala: 'Búfala' };
const PIEZA: Record<string, string> = { canal: 'Canal completa', cizq: 'Media izq. (con cola)', cder: 'Media der. (sin cola)' };

/** Valores editables de un animal, en texto tal como están en las celdas. */
interface FilaAnimal {
  pepKg: string;
  pielKg: string;
  especie: CanalAnimalTipo | '';
  piezas: Record<string, { pesoKg: string; pecfKg: string; destino: string; bodega: string; cava: string; observaciones: string }>;
}

const num = (n: number | null) => (n == null ? '' : String(n));
const filaDe = (a: AnimalCanalEdicion): FilaAnimal => ({
  pepKg: num(a.pepKg),
  pielKg: num(a.pielKg),
  especie: a.canalAnimalTipo ?? '',
  piezas: Object.fromEntries(a.piezas.map((p) => [p.id, { pesoKg: num(p.pesoKg), pecfKg: num(p.pecfKg), destino: p.destino ?? '', bodega: p.bodega ?? '', cava: p.cava ?? '', observaciones: p.observaciones ?? '' }])),
});
const aNumero = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return s.trim() === '' || !Number.isFinite(n) ? null : n;
};

/** Cambios de un animal frente a lo cargado; null si no cambió nada o hay un número inválido. */
function cambiosDe(a: AnimalCanalEdicion, f: FilaAnimal): { cambio: CambioAnimal | null; invalido: boolean } {
  const original = filaDe(a);
  const c: CambioAnimal = { eventoId: a.eventoId };
  let invalido = false;
  let hay = false;
  const numero = (texto: string, orig: string, min: number) => {
    if (texto === orig) return undefined;
    const n = aNumero(texto);
    if (n == null || n < min) {
      invalido = true;
      return undefined;
    }
    hay = true;
    return n;
  };
  const pep = numero(f.pepKg, original.pepKg, 0.01);
  if (pep != null) c.pepKg = pep;
  const piel = numero(f.pielKg, original.pielKg, 0);
  if (piel != null) c.pielKg = piel;
  if (f.especie && f.especie !== original.especie) {
    c.canalAnimalTipo = f.especie;
    hay = true;
  }
  const piezas: CambioPieza[] = [];
  for (const p of a.piezas) {
    const v = f.piezas[p.id];
    const o = original.piezas[p.id];
    const cp: CambioPieza = { id: p.id };
    const peso = numero(v.pesoKg, o.pesoKg, 0.01);
    if (peso != null) cp.pesoKg = peso;
    const pecf = numero(v.pecfKg, o.pecfKg, 0.01);
    if (pecf != null) cp.pecfKg = pecf;
    for (const k of ['destino', 'bodega', 'cava', 'observaciones'] as const) {
      if (v[k] !== o[k]) {
        cp[k] = v[k];
        hay = true;
      }
    }
    if (Object.keys(cp).length > 1) piezas.push(cp);
  }
  if (piezas.length) c.piezas = piezas;
  return { cambio: hay && !invalido ? c : null, invalido };
}

export function CanalCalienteListaPage() {
  return <ListaOrdenesPage modulo="Editar información canal caliente" titulo="Lista de órdenes de beneficio" icono={Beef} ruta="/recibo-materia-prima/editar-canal-caliente" para="canal" />;
}

export function EditarCanalCalientePage() {
  const { id } = useParams();
  const { data, isLoading, isError } = useCanalCalienteEdicion(id);
  const editar = useEditarCanalCaliente(id);
  const [filas, setFilas] = useState<Record<string, FilaAnimal>>({});
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data) setFilas(Object.fromEntries(data.animales.map((a) => [a.eventoId, filaDe(a)])));
  }, [data]);

  const resumen = useMemo(() => {
    if (!data) return { cambios: [] as CambioAnimal[], invalidos: 0, celdas: 0 };
    let invalidos = 0;
    const cambios: CambioAnimal[] = [];
    for (const a of data.animales) {
      const f = filas[a.eventoId];
      if (!f) continue;
      const r = cambiosDe(a, f);
      if (r.invalido) invalidos++;
      if (r.cambio) cambios.push(r.cambio);
    }
    const celdas = cambios.reduce((s, c) => s + (c.pepKg != null ? 1 : 0) + (c.pielKg != null ? 1 : 0) + (c.canalAnimalTipo ? 1 : 0) + (c.piezas ?? []).reduce((t, p) => t + Object.keys(p).length - 1, 0), 0);
    return { cambios, invalidos, celdas };
  }, [data, filas]);

  const setAnimal = (eventoId: string, parche: Partial<FilaAnimal>) => setFilas((f) => ({ ...f, [eventoId]: { ...f[eventoId], ...parche } }));
  const setPieza = (eventoId: string, piezaId: string, parche: Partial<FilaAnimal['piezas'][string]>) =>
    setFilas((f) => ({ ...f, [eventoId]: { ...f[eventoId], piezas: { ...f[eventoId].piezas, [piezaId]: { ...f[eventoId].piezas[piezaId], ...parche } } } }));
  const deshacer = () => data && setFilas(Object.fromEntries(data.animales.map((a) => [a.eventoId, filaDe(a)])));

  const guardar = async () => {
    if (!resumen.cambios.length || resumen.invalidos) return;
    setError(null);
    setMensaje(null);
    try {
      const r = await editar.mutateAsync(resumen.cambios);
      setMensaje(`OB${r.reference}: ${r.cambios === 1 ? '1 cambio guardado' : `${r.cambios} cambios guardados`}.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron guardar los cambios.'));
    }
  };

  const celda = 'h-8 w-full rounded-md border border-input bg-card px-2 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';
  const cambiada = 'border-primary bg-primary/5';
  const orig = (a: AnimalCanalEdicion) => filaDe(a);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Beef className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            <Link to="/recibo-materia-prima/editar-canal-caliente" className="hover:underline">
              Editar información canal caliente
            </Link>
          </p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            {data ? `OB${data.orden.reference}` : 'Orden'}
            {data && <span className="ml-2 text-base font-normal text-muted-foreground">{data.orden.cliente} · {fmtFecha(data.orden.date)}</span>}
          </h1>
        </div>
        <Link to="/recibo-materia-prima/editar-canal-caliente" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}

      {data && (
        <>
          <Card className="overflow-hidden">
            {data.animales.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted-foreground">Esta orden aún no tiene animales sacrificados; no hay canales que editar.</p>
            ) : (
              <div className="scrollbar-app overflow-x-auto">
                <table className="w-full min-w-[80rem] text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                      <th>No.</th>
                      <th>Código</th>
                      <th>Turno</th>
                      <th>Especie</th>
                      <th className="w-24">PEP (kg)</th>
                      <th className="w-24">Piel (kg)</th>
                      <th>Pieza</th>
                      <th className="w-24">PEC (kg)</th>
                      <th className="w-28">PEF (kg)</th>
                      <th className="w-36">Destino</th>
                      <th className="w-44">Bodega</th>
                      <th className="w-28">Cava</th>
                      <th className="min-w-48">Observación</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.animales.map((a) => {
                      const f = filas[a.eventoId];
                      if (!f) return null;
                      const o = orig(a);
                      const piezas: (PiezaCanalEdicion | null)[] = a.piezas.length ? a.piezas : [null];
                      return piezas.map((p, k) => {
                        const v = p ? f.piezas[p.id] : null;
                        const ov = p ? o.piezas[p.id] : null;
                        return (
                          <tr key={p?.id ?? a.eventoId} className={cn('[&>td]:px-2 [&>td]:py-1.5 [&>td]:align-middle', k > 0 && 'border-t-0')}>
                            {k === 0 && (
                              <>
                                <td rowSpan={piezas.length} className="tabular-nums font-semibold">
                                  {a.sequence}
                                </td>
                                <td rowSpan={piezas.length} className="font-mono text-xs">
                                  {a.codigo}
                                </td>
                                <td rowSpan={piezas.length} className="tabular-nums">
                                  {a.turno}
                                </td>
                                <td rowSpan={piezas.length}>
                                  <select value={f.especie} onChange={(e) => setAnimal(a.eventoId, { especie: e.target.value as CanalAnimalTipo | '' })} className={cn(celda, 'w-28', f.especie !== o.especie && cambiada)} aria-label={`Especie animal ${a.sequence}`}>
                                    {!f.especie && <option value="">—</option>}
                                    {data.opciones.especies.map((t) => (
                                      <option key={t} value={t}>
                                        {ESPECIE[t]}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td rowSpan={piezas.length}>
                                  <input value={f.pepKg} onChange={(e) => setAnimal(a.eventoId, { pepKg: e.target.value })} inputMode="decimal" disabled={!a.pieId} title={a.pieId ? undefined : 'Sin registro en Peso en Pie'} className={cn(celda, 'text-right', f.pepKg !== o.pepKg && cambiada)} aria-label={`PEP animal ${a.sequence}`} />
                                </td>
                                <td rowSpan={piezas.length}>
                                  <input value={f.pielKg} onChange={(e) => setAnimal(a.eventoId, { pielKg: e.target.value })} inputMode="decimal" className={cn(celda, 'text-right', f.pielKg !== o.pielKg && cambiada)} aria-label={`Piel animal ${a.sequence}`} />
                                </td>
                              </>
                            )}
                            {p && v && ov ? (
                              <>
                                <td className="whitespace-nowrap text-xs">{PIEZA[p.pieza]}</td>
                                <td>
                                  <input value={v.pesoKg} onChange={(e) => setPieza(a.eventoId, p.id, { pesoKg: e.target.value })} inputMode="decimal" className={cn(celda, 'text-right', v.pesoKg !== ov.pesoKg && cambiada)} aria-label={`PEC ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                </td>
                                <td>
                                  <input value={v.pecfKg} onChange={(e) => setPieza(a.eventoId, p.id, { pecfKg: e.target.value })} inputMode="decimal" disabled={!p.despachada} placeholder={p.despachada ? '' : 'Sin despachar'} title={p.despachada ? `Peso de despacho en ${p.ordenDespacho}` : 'Se toma al despachar la pieza'} className={cn(celda, 'text-right', v.pecfKg !== ov.pecfKg && cambiada)} aria-label={`PEF ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                </td>
                                <td>
                                  <input value={v.destino} onChange={(e) => setPieza(a.eventoId, p.id, { destino: e.target.value.toUpperCase() })} list="cc-destinos" className={cn(celda, v.destino !== ov.destino && cambiada)} aria-label={`Destino ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                </td>
                                <td>
                                  <input value={v.bodega} onChange={(e) => setPieza(a.eventoId, p.id, { bodega: e.target.value })} list="cc-bodegas" className={cn(celda, v.bodega !== ov.bodega && cambiada)} aria-label={`Bodega ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                </td>
                                <td>
                                  <input value={v.cava} onChange={(e) => setPieza(a.eventoId, p.id, { cava: e.target.value.toUpperCase() })} list="cc-cavas" className={cn(celda, v.cava !== ov.cava && cambiada)} aria-label={`Cava ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                </td>
                                <td>
                                  <input value={v.observaciones} onChange={(e) => setPieza(a.eventoId, p.id, { observaciones: e.target.value })} className={cn(celda, v.observaciones !== ov.observaciones && cambiada)} aria-label={`Observación ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                </td>
                              </>
                            ) : (
                              <td colSpan={7} className="text-xs text-muted-foreground">
                                Canal sin pesar en Canal Caliente.
                              </td>
                            )}
                          </tr>
                        );
                      });
                    })}
                  </tbody>
                </table>
                <datalist id="cc-destinos">
                  {data.opciones.destinos.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
                <datalist id="cc-bodegas">
                  {data.opciones.bodegas.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
                <datalist id="cc-cavas">
                  {data.opciones.cavas.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
            )}
          </Card>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button type="button" variant="outline" onClick={deshacer} disabled={!resumen.celdas && !resumen.invalidos}>
              <RotateCcw /> Deshacer
            </Button>
            <Button type="button" size="lg" onClick={() => void guardar()} disabled={!resumen.cambios.length || resumen.invalidos > 0 || editar.isPending} className="h-12 px-6">
              {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
              {resumen.celdas ? `Guardar ${fmtEntero(resumen.celdas)} ${resumen.celdas === 1 ? 'cambio' : 'cambios'}` : 'Guardar'}
            </Button>
          </div>
          {resumen.invalidos > 0 && <p className="text-center text-xs text-destructive">Hay valores no numéricos o fuera de rango; corrígelos para poder guardar.</p>}
          {error && (
            <p role="alert" className="text-center text-sm text-destructive">
              {error}
            </p>
          )}
          {mensaje && (
            <p role="status" className="text-center text-sm font-medium text-primary">
              {mensaje}
            </p>
          )}
        </>
      )}
    </div>
  );
}
