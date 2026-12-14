import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, LoaderCircle, RefreshCw, Truck, Wifi, WifiOff } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CanalCalienteIcon } from '@/components/icons/CanalCalienteIcon';
import { PesoEnPieIcon } from '@/components/icons/PesoEnPieIcon';
import { RotuladoDesposteIcon } from '@/components/icons/RotuladoDesposteIcon';
import { SacrificioIcon } from '@/components/icons/SacrificioIcon';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useClientes } from '@/features/clientes/api';
import { useControl, useEjecutivo, useHistoriaAlertas, usePerdidas, usePrevisto, useResumenJornada, useTendencias, type ResumenJornada } from './api';
import { HistoriaAlertasNota, ResumenEjecutivo, SeccionControl, SeccionPerdidas, SeccionPrevisto, SeccionTendencias } from './Dashboard2';
import { CarruselesAlertas } from './AlertasCarrusel';
import { fmtDiaCorto, fmtEntero, fmtFechaLarga, fmtHora, fmtHoraLocal, fmtHoras, fmtKg, fmtKgTexto, fmtMesCorto, fmtMin, fmtPct, sumarDias, variacion } from './formato';
import { BarraRanking, Cifra, COLOR, Dato, Pausas, Proceso, rellenarBloques, Seccion, SinDatos, TooltipCaja, Variacion } from './ui';

/* ------------------------------------------------------------------------------------------------
 * Tablero de la jornada, pensado para decidir. Arriba la línea de proceso completa y las alertas;
 * después un bloque por proceso (Beneficio, Desposte, Despacho) con su velocidad, su jornada
 * minuto a minuto, sus órdenes y su histórico de 30 días.
 * ---------------------------------------------------------------------------------------------- */

type EtapaId = 'recepcion' | 'beneficio' | 'canal' | 'desposte' | 'logistica';

const ICONO_ETAPA: Record<EtapaId, React.ComponentType<{ className?: string }>> = {
  recepcion: PesoEnPieIcon,
  beneficio: SacrificioIcon,
  canal: CanalCalienteIcon,
  desposte: RotuladoDesposteIcon,
  logistica: Truck,
};

type Estado = 'sin-actividad' | 'en-proceso' | 'completo';
const estadoDe = (actividad: number, abiertos: number): Estado => (actividad === 0 && abiertos === 0 ? 'sin-actividad' : abiertos > 0 ? 'en-proceso' : 'completo');

const ejeX = { tick: { fontSize: 11, fill: COLOR.textoSuave }, axisLine: false, tickLine: false } as const;
const ejeY = { tick: { fontSize: 11, fill: COLOR.textoSuave }, axisLine: false, tickLine: false, width: 44 } as const;
const kgCorto = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10_000 || v % 1000 === 0 ? 0 : 1)} t` : `${Math.round(v)}`);
const kgHoraTexto = (v: number) => (v ? `${fmtEntero(Math.round(v))}` : '—');
// Tonos de la marca para apilar estaciones o etapas sin salir de la paleta.
const TONOS = [COLOR.primario, 'oklch(0.47 0.09 178 / 0.7)', 'oklch(0.47 0.09 178 / 0.45)', 'oklch(0.47 0.09 178 / 0.25)', COLOR.grisBarra];

export function DashboardPage() {
  // null = jornada actual (hoy en el calendario de Bogotá, lo decide el servidor).
  const [fecha, setFecha] = useState<string | null>(null);
  const [cliente, setCliente] = useState<string>('');
  const { data, isLoading, isFetching, isError, refetch } = useResumenJornada(fecha);
  // Dashboard 2.0: bloques independientes, cargan en paralelo con la jornada.
  const ejecutivo = useEjecutivo(fecha, cliente || null);
  const perdidas = usePerdidas(fecha, cliente || null);
  const tendencias = useTendencias(fecha, cliente || null);
  const previsto = usePrevisto(fecha);
  const control = useControl(fecha);
  const historia = useHistoriaAlertas(fecha);
  const clientes = useClientes();
  const historiaMapa = historia.data ? Object.fromEntries(historia.data.historia.map((h) => [h.id, h])) : undefined;
  const fechaMostrada = data?.fecha ?? fecha;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{data?.hoy || !fechaMostrada ? 'Jornada de hoy' : 'Jornada'}</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{fechaMostrada ? fmtFechaLarga(fechaMostrada) : '…'}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={cliente} onChange={(e) => setCliente(e.target.value)} aria-label="Filtrar por cliente" className="h-9 rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Todos los clientes</option>
            {(clientes.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.concepto}
              </option>
            ))}
          </select>
          <SelectorFecha fecha={fechaMostrada} hoy={!!data?.hoy} onCambiar={setFecha} actualizando={isFetching && !isLoading} generadoAt={data?.generadoAt} onRefrescar={() => void refetch()} />
        </div>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          No se pudo cargar el resumen de la jornada. Revisa la conexión con el servidor y vuelve a intentar.
        </div>
      )}

      {(data || ejecutivo.data) && <ResumenEjecutivo e={ejecutivo.data} cargando={ejecutivo.isLoading} error={ejecutivo.isError} historia={historia.data} alertas={data?.alertas} />}
      {data && (
        <>
          <LineaProceso r={data} />
          <CarruselesAlertas alertas={data.alertas} historia={historiaMapa} />
          <HistoriaAlertasNota h={historia.data} />
          <SeccionPerdidas q={perdidas} />
          <SeccionTendencias q={tendencias} />
          <SeccionPrevisto q={previsto} />
          <SeccionControl q={control} />

          <Proceso id="beneficio" icono={SacrificioIcon} titulo="Beneficio" resumen={`${fmtEntero(data.beneficio.sacrificados)} animales · ${fmtKgTexto(data.canalCaliente.kg)} de canal caliente · rendimiento ${fmtPct(data.beneficio.rendimientoJornada)}`}>
            <div className="grid gap-6 xl:grid-cols-3">
              <VelocidadLinea r={data} />
              <LineaSacrificioJornada r={data} />
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              <LotesJornada r={data} />
              <VelocidadHistorica r={data} />
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              <RendimientoCanal r={data} />
              <VolumenDiario r={data} />
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              <RendimientoClientes r={data} />
              <Pesos r={data} />
            </div>
          </Proceso>

          <Proceso id="desposte" icono={RotuladoDesposteIcon} titulo="Desposte" resumen={`${fmtKgTexto(data.desposte.kg)} etiquetados · ${fmtEntero(data.desposte.etiquetas)} etiquetas · ${fmtEntero(data.desposte.ordenes)} OP · ${fmtEntero(data.desposte.ritmo.entrada.canales)} canales entraron`}>
            <div className="grid gap-6 xl:grid-cols-3">
              <VelocidadDesposte r={data} />
              <LineaDesposteJornada r={data} />
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              <OrdenesProduccion r={data} />
              <MixCategorias r={data} />
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              <ProductividadEstaciones r={data} />
              <TopProductos r={data} />
              <VelocidadDesposteHistorica r={data} />
            </div>
          </Proceso>

          <Proceso id="despacho" icono={Truck} titulo="Despacho" resumen={`${fmtKgTexto(data.logistica.ritmo.kgJornada)} despachados · ${fmtEntero(data.logistica.ritmo.canastillasJornada)} canastillas · ${fmtEntero(data.logistica.ritmo.ordenes.length)} órdenes · ${fmtEntero(data.logistica.arrumesTerminados)} arrumes`}>
            <div className="grid gap-6 xl:grid-cols-3">
              <VelocidadDespacho r={data} />
              <LineaDespachoJornada r={data} />
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              <OrdenesDespachoJornada r={data} />
              <VelocidadDespachoHistorica r={data} />
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              <CanalesEnCavas r={data} />
              <DespachosClientes r={data} />
            </div>
          </Proceso>

          <div className="grid gap-6 xl:grid-cols-2">
            <Pendientes items={data.pendientes} />
            <Estaciones e={data.estaciones} hoy={data.hoy} />
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Selector de jornada ---------- */

function SelectorFecha({ fecha, hoy, onCambiar, actualizando, generadoAt, onRefrescar }: { fecha: string | null; hoy: boolean; onCambiar: (f: string | null) => void; actualizando: boolean; generadoAt?: string; onRefrescar: () => void }) {
  const btn = 'flex h-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-accent disabled:opacity-40 disabled:hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <div className="flex flex-wrap items-center gap-2">
      {generadoAt && <span className="mr-1 hidden text-xs text-muted-foreground sm:inline">{hoy ? `Actualizado ${fmtHora(generadoAt)}` : 'Jornada anterior'}</span>}
      <button type="button" className={cn(btn, 'w-9')} onClick={() => fecha && onCambiar(sumarDias(fecha, -1))} aria-label="Día anterior" disabled={!fecha}>
        <ChevronLeft className="size-4" />
      </button>
      <label className={cn(btn, 'gap-2 px-3 text-sm')}>
        <CalendarDays className="size-4 text-muted-foreground" />
        <input type="date" value={fecha ?? ''} onChange={(e) => onCambiar(e.target.value || null)} className="bg-transparent outline-none" aria-label="Elegir jornada" />
      </label>
      <button type="button" className={cn(btn, 'w-9')} onClick={() => fecha && onCambiar(sumarDias(fecha, 1))} aria-label="Día siguiente" disabled={!fecha || hoy}>
        <ChevronRight className="size-4" />
      </button>
      {!hoy && fecha && (
        <button type="button" className={cn(btn, 'px-3 text-sm font-semibold')} onClick={() => onCambiar(null)}>
          Hoy
        </button>
      )}
      <button type="button" className={cn(btn, 'w-9')} onClick={onRefrescar} aria-label="Actualizar" title="Actualizar">
        <RefreshCw className={cn('size-4', actualizando && 'animate-spin')} />
      </button>
    </div>
  );
}

/* ---------- Línea de proceso: la jornada contra su promedio ---------- */

function LineaProceso({ r }: { r: ResumenJornada }) {
  const { recepcion, beneficio, canalCaliente, desposte, logistica } = r;
  const despachos = logistica.caliente.total + logistica.frio.total + logistica.posta.total;
  const despachosCerrados = logistica.caliente.cerradas + logistica.frio.cerradas + logistica.posta.cerradas;
  const kgDesposte = desposte.kg + desposte.kgAcondicionamiento;
  const etapas: { id: EtapaId; nombre: string; cifra: string; unidad: string; variacion: number | null; sub: string; estado: Estado }[] = [
    {
      id: 'recepcion',
      nombre: 'Recepción',
      cifra: fmtEntero(recepcion.animalesPie),
      unidad: 'animales en pie',
      variacion: variacion(recepcion.animalesPie, recepcion.promedioAnimales30),
      sub: `${fmtKgTexto(recepcion.kgPie)} en pie · ${fmtEntero(recepcion.guias)} guías`,
      estado: estadoDe(recepcion.animalesPie + recepcion.guias, recepcion.guiasAbiertas),
    },
    {
      id: 'beneficio',
      nombre: 'Beneficio',
      cifra: fmtEntero(beneficio.sacrificados),
      unidad: beneficio.animalesProgramados ? `de ${fmtEntero(beneficio.animalesProgramados)} programados` : 'sacrificados',
      variacion: variacion(beneficio.sacrificados, beneficio.promedioSacrificados30),
      sub: `${fmtEntero(beneficio.pieles)} pieles · ${fmtKgTexto(beneficio.kgPieles)}`,
      estado: estadoDe(beneficio.sacrificados + beneficio.ordenes, beneficio.ordenesActivas),
    },
    {
      id: 'canal',
      nombre: 'Canal caliente',
      cifra: fmtKg(canalCaliente.kg).valor,
      unidad: `${fmtKg(canalCaliente.kg).unidad} · ${fmtEntero(canalCaliente.piezas)} piezas`,
      variacion: variacion(canalCaliente.kg, canalCaliente.promedioKg30),
      sub: beneficio.rendimientoJornada != null ? `Rendimiento ${fmtPct(beneficio.rendimientoJornada)}` : canalCaliente.lotesAbiertos ? `${canalCaliente.lotesAbiertos} lote(s) sin cerrar` : 'Sin pesaje',
      estado: estadoDe(canalCaliente.piezas, canalCaliente.lotesAbiertos),
    },
    {
      id: 'desposte',
      nombre: 'Desposte',
      cifra: fmtKg(kgDesposte).valor,
      unidad: `${fmtKg(kgDesposte).unidad} · ${fmtEntero(desposte.etiquetas + desposte.etiquetasAcondicionamiento)} etiquetas`,
      variacion: variacion(desposte.kg, desposte.promedioKg30),
      sub: `${fmtEntero(desposte.ordenesActivas)} OP abiertas · ${fmtEntero(desposte.canastillasCerradas)} canastillas`,
      estado: estadoDe(desposte.etiquetas + desposte.ordenes, desposte.ordenesActivas),
    },
    {
      id: 'logistica',
      nombre: 'Despachos',
      cifra: fmtEntero(despachos),
      unidad: despachos ? `${fmtEntero(despachosCerrados)} cerrados` : 'órdenes',
      variacion: variacion(despachos, logistica.promedioDespachos30),
      sub: `${fmtEntero(logistica.traslados)} traslados · ${fmtEntero(logistica.arrumesTerminados)} arrumes`,
      estado: estadoDe(despachos + logistica.traslados, despachos - despachosCerrados + logistica.trasladosActivos),
    },
  ];

  return (
    <Card aria-label="Línea de proceso" className="overflow-hidden">
      <ol className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5">
        {etapas.map((et, i) => {
          const Icono = ICONO_ETAPA[et.id];
          return (
            <li key={et.id} className={cn('relative flex flex-col gap-3 px-5 py-4', i < etapas.length - 1 && 'border-b border-border xl:border-b-0 xl:border-r', i % 2 === 0 && i < etapas.length - 1 && 'sm:border-r xl:border-r')}>
              {i < etapas.length - 1 && (
                <span aria-hidden className="absolute -right-2.5 top-1/2 hidden size-5 -translate-y-1/2 items-center justify-center rounded-full bg-card text-muted-foreground ring-1 ring-border xl:flex">
                  <ChevronRight className="size-3.5" />
                </span>
              )}
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
                  <Icono className="size-6" />
                </span>
                <h2 className="whitespace-nowrap text-sm font-semibold">{et.nombre}</h2>
                <EstadoEtapa estado={et.estado} />
              </div>
              <div>
                <p className={cn('text-3xl font-semibold leading-none tabular-nums tracking-tight', et.cifra === '0' && 'text-muted-foreground/60')}>{et.cifra}</p>
                <p className="mt-1.5 text-sm text-muted-foreground">{et.unidad}</p>
              </div>
              <div className="flex flex-col gap-1">
                <Variacion pct={et.variacion} />
                <p className="text-xs text-muted-foreground">{et.sub}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function EstadoEtapa({ estado }: { estado: Estado }) {
  if (estado === 'sin-actividad') return null;
  return (
    <span className={cn('ml-auto shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[0.7rem] font-semibold', estado === 'en-proceso' ? 'bg-amber-100 text-amber-800' : 'bg-primary/10 text-primary')}>
      {estado === 'en-proceso' ? 'En proceso' : 'Completo'}
    </span>
  );
}

/* ---------- Línea de sacrificio: velocidad y ciclo ---------- */

function VelocidadLinea({ r }: { r: ResumenJornada }) {
  const { velocidad, ciclo, pausas } = r.sacrificio;
  const minutosPausa = pausas.reduce((a, pz) => a + pz.minutos, 0);
  const difCiclo = ciclo.promedioMin != null && ciclo.promedio30Min != null ? ciclo.promedioMin - ciclo.promedio30Min : null;
  const total = (ciclo.stunPielMin ?? 0) + (ciclo.pielCanalMin ?? 0);
  return (
    <Seccion titulo="Velocidad de la línea" nota="sacrificio → canal caliente">
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-4">
          <Cifra
            valor={velocidad.canalesHora ? velocidad.canalesHora.toFixed(0) : '—'}
            unidad="canales/h"
            pie={velocidad.canalesHora ? <Variacion pct={variacion(velocidad.canalesHora, velocidad.canalesHora30)} /> : <span className="text-xs text-muted-foreground">sin pesaje en la jornada</span>}
          />
          <Cifra
            valor={fmtMin(ciclo.promedioMin)}
            pie={
              <span className="text-xs text-muted-foreground">
                ciclo por animal{difCiclo != null ? ` · ${difCiclo > 0 ? '+' : ''}${Math.round(difCiclo)} min vs. 30 días` : ''}
              </span>
            }
            tono={difCiclo == null ? undefined : difCiclo <= 0 ? 'ok' : difCiclo > 10 ? 'error' : 'aviso'}
          />
        </div>

        {total > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Dónde se va el tiempo (promedio por animal)</p>
            <div className="flex h-3 overflow-hidden rounded-full bg-muted">
              <div className="bg-primary" style={{ width: `${((ciclo.stunPielMin ?? 0) / total) * 100}%` }} title="Insensibilizado → pielado" />
              <div className="bg-[oklch(0.47_0.09_178_/_0.45)]" style={{ width: `${((ciclo.pielCanalMin ?? 0) / total) * 100}%` }} title="Pielado → canal pesada" />
            </div>
            <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
              <span>
                <span className="mr-1 inline-block size-2 rounded-full bg-primary" />
                Insensibilizado → pielado <strong className="text-foreground">{fmtMin(ciclo.stunPielMin)}</strong>
              </span>
              <span>
                <span className="mr-1 inline-block size-2 rounded-full bg-[oklch(0.47_0.09_178_/_0.45)]" />
                Pielado → canal <strong className="text-foreground">{fmtMin(ciclo.pielCanalMin)}</strong>
              </span>
            </div>
          </div>
        )}

        <dl className="grid grid-cols-3 gap-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Cadencia</dt>
            <dd className="font-semibold tabular-nums">{ciclo.cadenciaMin != null ? `${ciclo.cadenciaMin.toFixed(1)} min` : '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Horas activas</dt>
            <dd className="font-semibold tabular-nums">{velocidad.horasActivas ? fmtHoras(velocidad.horasActivas) : '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Pausas</dt>
            <dd className={cn('font-semibold tabular-nums', minutosPausa >= 30 && 'text-[oklch(0.45_0.12_70)]')}>{pausas.length ? `${pausas.length} · ${fmtMin(minutosPausa)}` : 'Ninguna'}</dd>
          </div>
        </dl>

        {pausas.length > 0 && <Pausas pausas={pausas} sujeto="Línea detenida" />}
      </div>
    </Seccion>
  );
}

/* ---------- Línea de sacrificio: la jornada por bloques de 15 minutos ---------- */

function LineaSacrificioJornada({ r }: { r: ResumenJornada }) {
  const datos = rellenarBloques(r.sacrificio.bloques, (bloque) => ({ bloque, insensibilizados: 0, pielados: 0, canales: 0 }));
  return (
    <Seccion titulo="Línea de sacrificio de la jornada" nota="animales por bloque de 15 minutos en cada etapa" className="xl:col-span-2">
      {datos.length ? (
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={1} barCategoryGap="25%">
            <CartesianGrid vertical={false} stroke={COLOR.borde} strokeDasharray="3 3" />
            <XAxis dataKey="bloque" {...ejeX} interval={datos.length > 24 ? 3 : 1} />
            <YAxis {...ejeY} allowDecimals={false} width={32} />
            <Tooltip content={<TooltipCaja />} />
            <Bar dataKey="insensibilizados" name="Insensibilizados" fill={COLOR.texto} radius={[2, 2, 0, 0]} />
            <Bar dataKey="pielados" name="Pielados" fill={COLOR.grisBarra} radius={[2, 2, 0, 0]} />
            <Bar dataKey="canales" name="Canal pesada" fill={COLOR.primario} radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <SinDatos texto="Sin sacrificio en esta jornada." />
      )}
      {datos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span><span className="mr-1 inline-block size-2 rounded-sm" style={{ background: COLOR.texto }} />Insensibilizados</span>
          <span><span className="mr-1 inline-block size-2 rounded-sm" style={{ background: COLOR.grisBarra }} />Pielados</span>
          <span><span className="mr-1 inline-block size-2 rounded-sm bg-primary" />Canal caliente pesada</span>
        </div>
      )}
    </Seccion>
  );
}

/* ---------- Lotes de la jornada: inicio, fin, duración y ciclo ---------- */

function LotesJornada({ r }: { r: ResumenJornada }) {
  const { lotes } = r.sacrificio;
  const maxCiclo = Math.max(0, ...lotes.map((l) => (l.stunPielMin ?? 0) + (l.pielCanalMin ?? 0)));
  return (
    <Seccion titulo="Lotes de la jornada" nota="orden de beneficio · tiempo por etapa" className="xl:col-span-2">
      {lotes.length ? (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="[&>th]:pb-2 [&>th]:font-medium">
                <th>Lote</th>
                <th>Cliente</th>
                <th className="text-right">Animales</th>
                <th className="text-right">Inicio</th>
                <th className="text-right">Fin</th>
                <th className="text-right">Duración</th>
                <th className="w-56 pl-4">Ciclo por animal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lotes.map((l) => {
                const a = l.stunPielMin ?? 0;
                const b = l.pielCanalMin ?? 0;
                return (
                  <tr key={l.lote} className="[&>td]:py-2 tabular-nums">
                    <td className="font-semibold">OB{l.lote}</td>
                    <td className="max-w-48 truncate">{l.cliente ?? '—'}</td>
                    <td className="text-right">
                      {fmtEntero(l.animales)}
                      {l.canales < l.animales && <span className="block text-xs text-[oklch(0.45_0.12_70)]">{l.animales - l.canales} sin pesar</span>}
                    </td>
                    <td className="text-right">{fmtHoraLocal(l.inicio)}</td>
                    <td className="text-right">{fmtHoraLocal(l.fin)}</td>
                    <td className="text-right">{fmtMin(l.duracionMin)}</td>
                    <td className="pl-4">
                      <div className="flex items-center gap-2">
                        <div className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className="bg-primary" style={{ width: `${maxCiclo ? (a / maxCiclo) * 100 : 0}%` }} title={`Insensibilizado → pielado ${fmtMin(a)}`} />
                          <div className="bg-[oklch(0.47_0.09_178_/_0.45)]" style={{ width: `${maxCiclo ? (b / maxCiclo) * 100 : 0}%` }} title={`Pielado → canal ${fmtMin(b)}`} />
                        </div>
                        <span className="w-14 text-right text-xs font-semibold">{fmtMin(l.cicloMin)}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <SinDatos texto="Sin lotes de beneficio en esta jornada." />
      )}
    </Seccion>
  );
}

/* ---------- Velocidad y ciclo en los últimos 30 días ---------- */

function VelocidadHistorica({ r }: { r: ResumenJornada }) {
  const datos = r.sacrificio.serie.map((s) => ({ dia: fmtDiaCorto(s.dia), velocidad: Number(s.canalesHora.toFixed(1)), ciclo: s.cicloMin == null ? null : Math.round(s.cicloMin), canales: s.canales }));
  return (
    <Seccion titulo="Velocidad y ciclo por jornada" nota="últimos 30 días">
      {datos.length ? (
        <ResponsiveContainer width="100%" height={230}>
          <ComposedChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={COLOR.borde} strokeDasharray="3 3" />
            <XAxis dataKey="dia" {...ejeX} />
            <YAxis yAxisId="v" {...ejeY} width={32} />
            <YAxis yAxisId="c" orientation="right" {...ejeY} width={36} tickFormatter={(v: number) => `${v}'`} />
            <Tooltip content={<TooltipCaja formato={(n, v) => (n === 'Canales/hora' ? `${v.toFixed(1)} /h` : n === 'Ciclo' ? fmtMin(v) : fmtEntero(v))} />} />
            <ReferenceLine yAxisId="v" y={r.sacrificio.velocidad.canalesHora30 || undefined} stroke={COLOR.textoSuave} strokeDasharray="4 4" />
            <Bar yAxisId="v" dataKey="velocidad" name="Canales/hora" fill={COLOR.primario} radius={[3, 3, 0, 0]} />
            <Line yAxisId="c" type="monotone" dataKey="ciclo" name="Ciclo" stroke={COLOR.texto} strokeWidth={2} dot={{ r: 3, fill: COLOR.texto }} connectNulls />
          </ComposedChart>
        </ResponsiveContainer>
      ) : (
        <SinDatos texto="Sin sacrificio en los últimos 30 días." />
      )}
      <p className="mt-2 text-xs text-muted-foreground">Barras: canales pesadas por hora activa. Línea: minutos promedio de sacrificio a canal pesada.</p>
    </Seccion>
  );
}

/* ---------- Beneficio: rendimiento en canal ---------- */

function RendimientoCanal({ r }: { r: ResumenJornada }) {
  const { beneficio } = r;
  const datos = beneficio.mensual.map((m) => ({ mes: fmtMesCorto(m.mes), rendimiento: m.rendimiento == null ? null : Number(m.rendimiento.toFixed(1)), animales: m.animales }));
  const dif = beneficio.rendimientoJornada != null && beneficio.rendimiento30 != null ? beneficio.rendimientoJornada - beneficio.rendimiento30 : null;
  return (
    <Seccion titulo="Rendimiento en canal" nota="kg canal caliente ÷ kg en pie" className="xl:col-span-1">
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-4">
          <Cifra valor={fmtPct(beneficio.rendimientoJornada)} pie={<span className="text-xs text-muted-foreground">jornada</span>} tono={dif == null ? undefined : dif >= 0 ? 'ok' : dif < -2 ? 'error' : 'aviso'} />
          <Cifra valor={fmtPct(beneficio.rendimiento30)} pie={<span className="text-xs text-muted-foreground">últimos 30 días</span>} />
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold text-muted-foreground">Últimos 12 meses</p>
          {datos.length ? (
            <ResponsiveContainer width="100%" height={170}>
              <ComposedChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COLOR.borde} strokeDasharray="3 3" />
                <XAxis dataKey="mes" {...ejeX} />
                <YAxis yAxisId="r" domain={[40, 65]} {...ejeY} tickFormatter={(v: number) => `${v}%`} />
                <YAxis yAxisId="a" orientation="right" hide />
                <Tooltip content={<TooltipCaja formato={(n, v) => (n === 'Rendimiento' ? fmtPct(v) : fmtEntero(v))} />} />
                <Bar yAxisId="a" dataKey="animales" name="Animales" fill={COLOR.grisBarra} radius={[3, 3, 0, 0]} />
                <ReferenceLine yAxisId="r" y={beneficio.rendimiento30 ?? undefined} stroke={COLOR.textoSuave} strokeDasharray="4 4" />
                <Line yAxisId="r" type="monotone" dataKey="rendimiento" name="Rendimiento" stroke={COLOR.primario} strokeWidth={2.5} dot={{ r: 3, fill: COLOR.primario }} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <SinDatos texto="Sin histórico de beneficio para este periodo." />
          )}
        </div>
      </div>
    </Seccion>
  );
}

/* ---------- Volumen diario: animales, kg canal y kg etiquetados (30 días) ---------- */

function VolumenDiario({ r }: { r: ResumenJornada }) {
  const datos = r.serie.map((p) => ({ dia: fmtDiaCorto(p.dia), animales: p.sacrificados, canal: Math.round(p.kgCanal), desposte: Math.round(p.kgEtiquetado), hoy: p.dia === r.fecha }));
  const hayDatos = datos.some((d) => d.animales || d.canal || d.desposte);
  return (
    <Seccion titulo="Volumen de los últimos 30 días" nota="animales sacrificados · kg canal caliente · kg etiquetados" className="xl:col-span-2">
      {hayDatos ? (
        <ResponsiveContainer width="100%" height={250}>
          <ComposedChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={COLOR.borde} strokeDasharray="3 3" />
            <XAxis dataKey="dia" {...ejeX} interval={2} />
            <YAxis yAxisId="kg" {...ejeY} tickFormatter={kgCorto} />
            <YAxis yAxisId="an" orientation="right" {...ejeY} width={32} />
            <Tooltip content={<TooltipCaja formato={(n, v) => (n === 'Animales' ? fmtEntero(v) : fmtKgTexto(v))} />} />
            <Bar yAxisId="kg" dataKey="canal" name="Canal caliente" fill={COLOR.primario} radius={[3, 3, 0, 0]} />
            <Bar yAxisId="kg" dataKey="desposte" name="Desposte" fill={COLOR.primarioSuave} radius={[3, 3, 0, 0]} />
            <Line yAxisId="an" type="monotone" dataKey="animales" name="Animales" stroke={COLOR.texto} strokeWidth={2} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      ) : (
        <SinDatos texto="Sin actividad registrada en los últimos 30 días." />
      )}
    </Seccion>
  );
}

/* ---------- Canales en cavas ---------- */

function CanalesEnCavas({ r }: { r: ResumenJornada }) {
  const total = r.cavas.reduce((a, c) => a + c.piezas, 0);
  const kg = r.cavas.reduce((a, c) => a + c.kg, 0);
  const maxKg = Math.max(0, ...r.cavas.map((c) => c.kg));
  return (
    <Seccion titulo="Canales en cavas" nota={`${fmtEntero(total)} piezas · ${fmtKgTexto(kg)} en frío`} className="xl:col-span-2">
      {r.cavas.length ? (
        <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
          {r.cavas.map((c) => {
            const viejas = c.piezasMas4Dias > 0;
            return (
              <BarraRanking
                key={`${c.bodega}-${c.cava}`}
                label={`${c.cava} · ${c.bodega}`}
                valor={c.kg}
                max={maxKg}
                texto={`${fmtEntero(c.piezas)} pz · ${fmtKgTexto(c.kg)}`}
                sub={`${c.diasPromedio.toFixed(1)} días en promedio · la más antigua ${c.diasMax.toFixed(1)} d${viejas ? ` · ${c.piezasMas4Dias} con más de 4 días` : ''}`}
                tono={viejas ? 'ambar' : 'primario'}
              />
            );
          })}
        </div>
      ) : (
        <SinDatos texto="No hay canales en inventario." />
      )}
    </Seccion>
  );
}

/* ---------- Rendimiento por cliente (30 días) ---------- */

function RendimientoClientes({ r }: { r: ResumenJornada }) {
  const filas = r.beneficio.rendimientoClientes.filter((c) => c.rendimiento != null);
  return (
    <Seccion titulo="Rendimiento por cliente" nota="últimos 30 días">
      {filas.length ? (
        <ul className="divide-y divide-border">
          {filas.map((c) => {
            const dif = r.beneficio.rendimiento30 != null && c.rendimiento != null ? c.rendimiento - r.beneficio.rendimiento30 : 0;
            return (
              <li key={c.cliente} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{c.cliente}</p>
                  <p className="text-xs text-muted-foreground">
                    {fmtEntero(c.animales)} animales · {fmtEntero(c.lotes)} lotes
                  </p>
                </div>
                <span className={cn('text-sm font-semibold tabular-nums', dif >= 1 ? 'text-primary' : dif <= -1 ? 'text-destructive' : '')}>{fmtPct(c.rendimiento)}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <SinDatos texto="Sin lotes de beneficio en los últimos 30 días." />
      )}
    </Seccion>
  );
}

/* ---------- Desposte: velocidad de la sala ---------- */

function VelocidadDesposte({ r }: { r: ResumenJornada }) {
  const { ritmo } = r.desposte;
  const minutosPausa = ritmo.pausas.reduce((a, pz) => a + pz.minutos, 0);
  const estacionesActivas = r.desposte.estacionesJornada.length;
  return (
    <Seccion titulo="Velocidad del desposte" nota="kg etiquetados por hora activa">
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-4">
          <Cifra valor={kgHoraTexto(ritmo.kgHora)} unidad="kg/h" pie={ritmo.kgHora ? <Variacion pct={variacion(ritmo.kgHora, ritmo.kgHora30)} /> : <span className="text-xs text-muted-foreground">sin etiquetado en la jornada</span>} />
          <Cifra
            valor={ritmo.etiquetasHora ? fmtEntero(Math.round(ritmo.etiquetasHora)) : '—'}
            unidad="etiq./h"
            pie={<span className="text-xs text-muted-foreground">{estacionesActivas ? `${estacionesActivas} estaciones · ${kgHoraTexto(ritmo.kgHora / estacionesActivas)} kg/h cada una` : 'toda la sala'}</span>}
          />
        </div>

        <dl className="grid grid-cols-3 gap-3 text-sm">
          <Dato etiqueta="Entraron" valor={ritmo.entrada.canales ? `${fmtEntero(ritmo.entrada.canales)} canales` : '—'} />
          <Dato etiqueta="Horas activas" valor={ritmo.horasActivas ? fmtHoras(ritmo.horasActivas) : '—'} />
          <Dato etiqueta="Pausas" valor={ritmo.pausas.length ? `${ritmo.pausas.length} · ${fmtMin(minutosPausa)}` : 'Ninguna'} tono={minutosPausa >= 30 ? 'aviso' : undefined} />
        </dl>

        <dl className="grid grid-cols-3 gap-3 text-sm">
          <Dato etiqueta="Kg de canal" valor={ritmo.entrada.kg ? fmtKgTexto(ritmo.entrada.kg) : '—'} />
          <Dato etiqueta="Canastillas" valor={fmtEntero(r.desposte.canastillasCerradas)} />
          <Dato etiqueta="Rendimiento 30 d" valor={ritmo.rendimiento30 == null ? '—' : <span title={ritmo.rendimiento30 > 100 ? 'Más kilos etiquetados que de canal: las órdenes de despacho no incluyen todas las canales despostadas' : undefined}>{fmtPct(ritmo.rendimiento30, 0)}</span>} tono={ritmo.rendimiento30 != null && ritmo.rendimiento30 > 100 ? 'aviso' : undefined} />
        </dl>

        <Pausas pausas={ritmo.pausas} sujeto="Sala detenida" />
      </div>
    </Seccion>
  );
}

/* ---------- Desposte: la jornada por bloques de 15 minutos y estación ---------- */

function LineaDesposteJornada({ r }: { r: ResumenJornada }) {
  const { ritmo } = r.desposte;
  const datos = rellenarBloques(ritmo.bloques, (bloque) => ({ bloque, kg: 0, etiquetas: 0, porEstacion: {} as Record<string, number> })).map((b) => ({
    bloque: b.bloque,
    etiquetas: b.etiquetas,
    ...Object.fromEntries(ritmo.estaciones.map((e) => [e, Math.round(b.porEstacion[e] ?? 0)])),
  }));
  const nombre = (e: string) => e.replace('BOV-', '');
  return (
    <Seccion titulo="Sala de desposte en la jornada" nota="kg etiquetados por bloque de 15 minutos, apilados por estación" className="xl:col-span-2">
      {datos.length ? (
        <>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="20%">
              <CartesianGrid vertical={false} stroke={COLOR.borde} strokeDasharray="3 3" />
              <XAxis dataKey="bloque" {...ejeX} interval={datos.length > 24 ? 3 : 1} />
              <YAxis {...ejeY} tickFormatter={kgCorto} width={40} />
              <Tooltip content={<TooltipCaja formato={(n, v) => (n === 'Etiquetas' ? fmtEntero(v) : fmtKgTexto(v))} />} />
              {ritmo.estaciones.map((e, i) => (
                <Bar key={e} dataKey={e} name={nombre(e)} stackId="kg" fill={TONOS[i % TONOS.length]} radius={i === ritmo.estaciones.length - 1 ? [2, 2, 0, 0] : undefined} />
              ))}
              <Line type="monotone" dataKey="etiquetas" name="Etiquetas" stroke="transparent" dot={false} />
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
            {ritmo.estaciones.map((e, i) => (
              <span key={e}>
                <span className="mr-1 inline-block size-2 rounded-sm" style={{ background: TONOS[i % TONOS.length] }} />
                {nombre(e)}
              </span>
            ))}
          </div>
        </>
      ) : (
        <SinDatos texto="Sin etiquetado en esta jornada." />
      )}
    </Seccion>
  );
}

/* ---------- Desposte: qué se está sacando (categorías) ---------- */

function MixCategorias({ r }: { r: ResumenJornada }) {
  const filas = [...r.desposte.ritmo.categorias].sort((a, b) => (b.kg - a.kg) || (b.participacion30 ?? 0) - (a.participacion30 ?? 0));
  const totalJornada = filas.reduce((a, c) => a + c.kg, 0);
  const hayJornada = totalJornada > 0;
  const max = Math.max(0, ...filas.map((c) => (hayJornada ? c.kg : c.participacion30 ?? 0)));
  const corto = (c: string) => c.replace(/^RES\s+/, '').replace(/CARNES? DE /, '').toLowerCase().replace(/^\w/, (m) => m.toUpperCase());
  return (
    <Seccion titulo="Qué salió del desposte" nota={hayJornada ? 'kg por categoría en la jornada' : 'participación en los últimos 30 días'}>
      {filas.length ? (
        <div className="flex flex-col gap-2.5">
          {filas.map((c, i) => {
            const pctJornada = hayJornada ? (c.kg / totalJornada) * 100 : null;
            const dif = pctJornada != null && c.participacion30 != null ? pctJornada - c.participacion30 : null;
            return (
              <BarraRanking
                key={c.categoria}
                label={corto(c.categoria)}
                valor={hayJornada ? c.kg : c.participacion30 ?? 0}
                max={max}
                texto={hayJornada ? fmtPct(pctJornada, 0) : fmtPct(c.participacion30, 0)}
                sub={hayJornada ? `${fmtKgTexto(c.kg)} · ${fmtEntero(c.etiquetas)} etiquetas${dif != null && Math.abs(dif) >= 2 ? ` · ${dif > 0 ? '+' : ''}${dif.toFixed(0)} pts vs. 30 días` : ''}` : undefined}
                tono={i === 0 ? 'primario' : 'gris'}
              />
            );
          })}
        </div>
      ) : (
        <SinDatos texto="Sin etiquetado en los últimos 30 días." />
      )}
    </Seccion>
  );
}

/* ---------- Desposte: velocidad por jornada (30 días) ---------- */

function VelocidadDesposteHistorica({ r }: { r: ResumenJornada }) {
  const { ritmo } = r.desposte;
  const datos = ritmo.serie.map((s) => ({ dia: fmtDiaCorto(s.dia), kgHora: Math.round(s.kgHora), kg: Math.round(s.kg), horas: s.horasActivas }));
  return (
    <Seccion titulo="Velocidad por jornada" nota="últimos 30 días · kg/h activa">
      {datos.length ? (
        <ResponsiveContainer width="100%" height={230}>
          <ComposedChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={COLOR.borde} strokeDasharray="3 3" />
            <XAxis dataKey="dia" {...ejeX} />
            <YAxis yAxisId="v" {...ejeY} width={36} tickFormatter={kgCorto} />
            <YAxis yAxisId="h" orientation="right" {...ejeY} width={30} tickFormatter={(v: number) => `${v}h`} />
            <Tooltip content={<TooltipCaja formato={(n, v) => (n === 'Horas activas' ? fmtHoras(v) : n === 'kg/h' ? `${fmtEntero(v)} kg/h` : fmtKgTexto(v))} />} />
            <ReferenceLine yAxisId="v" y={ritmo.kgHora30 || undefined} stroke={COLOR.textoSuave} strokeDasharray="4 4" />
            <Bar yAxisId="v" dataKey="kgHora" name="kg/h" fill={COLOR.primario} radius={[3, 3, 0, 0]} />
            <Line yAxisId="h" type="monotone" dataKey="horas" name="Horas activas" stroke={COLOR.texto} strokeWidth={2} dot={{ r: 3, fill: COLOR.texto }} />
            <Line yAxisId="v" dataKey="kg" name="kg etiquetados" stroke="transparent" dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      ) : (
        <SinDatos texto="Sin etiquetado en los últimos 30 días." />
      )}
      <p className="mt-2 text-xs text-muted-foreground">Barras: kg etiquetados por hora activa. Línea: horas activas de la sala.</p>
    </Seccion>
  );
}

/* ---------- Desposte: productividad por estación ---------- */

function ProductividadEstaciones({ r }: { r: ResumenJornada }) {
  const { estacionesJornada, estaciones7 } = r.desposte;
  const filas = estacionesJornada.length ? estacionesJornada : estaciones7.map((e) => ({ estacion: e.estacion, etiquetas: Math.round(e.etiquetas / Math.max(1, e.dias)), kg: e.kg / Math.max(1, e.dias) }));
  const esPromedio = !estacionesJornada.length;
  const maxKg = Math.max(0, ...filas.map((f) => f.kg));
  return (
    <Seccion titulo="Productividad por estación" nota={esPromedio ? 'promedio diario de los últimos 7 días' : 'kg etiquetados en la jornada'}>
      {filas.length ? (
        <div className="flex flex-col gap-3">
          {filas.map((f) => (
            <BarraRanking key={f.estacion} label={f.estacion.replace('BOV-', '')} valor={f.kg} max={maxKg} texto={fmtKgTexto(f.kg)} sub={`${fmtEntero(f.etiquetas)} etiquetas · ${f.etiquetas ? fmtKgTexto(f.kg / f.etiquetas) : '—'} por etiqueta`} />
          ))}
        </div>
      ) : (
        <SinDatos texto="Sin etiquetado en la jornada ni en los últimos 7 días." />
      )}
    </Seccion>
  );
}

/* ---------- Desposte: productos con más kg (7 días) ---------- */

function TopProductos({ r }: { r: ResumenJornada }) {
  const max = Math.max(0, ...r.desposte.topProductos.map((p) => p.kg));
  return (
    <Seccion titulo="Productos con más kilos" nota="últimos 7 días">
      {r.desposte.topProductos.length ? (
        <div className="flex flex-col gap-2.5">
          {r.desposte.topProductos.map((p) => (
            <BarraRanking key={p.codigo} label={p.nombre} valor={p.kg} max={max} texto={fmtKgTexto(p.kg)} sub={`${p.codigo} · ${fmtEntero(p.etiquetas)} etiquetas`} tono="gris" />
          ))}
        </div>
      ) : (
        <SinDatos texto="Sin etiquetado en los últimos 7 días." />
      )}
    </Seccion>
  );
}

/* ---------- Órdenes de producción recientes: entrada vs salida ---------- */

function OrdenesProduccion({ r }: { r: ResumenJornada }) {
  const filas = r.desposte.ordenesRecientes;
  return (
    <Seccion titulo="Órdenes de producción recientes" nota="kg de canal que entraron vs. kg etiquetados" className="xl:col-span-2">
      {filas.length ? (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="[&>th]:pb-2 [&>th]:font-medium">
                <th>OP</th>
                <th>Cliente</th>
                <th className="text-right">Canales</th>
                <th className="text-right">Kg canal</th>
                <th className="text-right">Kg etiquetado</th>
                <th className="text-right">Rendimiento</th>
                <th className="text-right">Etiquetado</th>
                <th className="text-right">Ritmo</th>
                <th className="text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filas.map((o) => {
                const rend = o.kgCanal > 0 ? (o.kgEtiquetado / o.kgCanal) * 100 : null;
                return (
                  <tr key={o.op} className="[&>td]:py-2 tabular-nums">
                    <td className="font-semibold">OP{o.op}</td>
                    <td className="max-w-48 truncate">
                      {o.cliente}
                      <span className="block text-xs text-muted-foreground">{fmtDiaCorto(o.fecha)}</span>
                    </td>
                    <td className="text-right">{fmtEntero(o.canales)}</td>
                    <td className="text-right">{fmtKgTexto(o.kgCanal)}</td>
                    <td className="text-right">
                      {fmtKgTexto(o.kgEtiquetado)}
                      <span className="block text-xs text-muted-foreground">{fmtEntero(o.etiquetas)} etiq.</span>
                    </td>
                    <td className={cn('text-right font-semibold', rend != null && rend > 100 && 'text-[oklch(0.45_0.12_70)]')} title={rend != null && rend > 100 ? 'Más kilos etiquetados que de canal: la orden de despacho no tiene todas las canales que se despostaron' : undefined}>
                      {fmtPct(rend, 0)}
                    </td>
                    <td className="text-right">
                      {fmtHoras(o.horasEtiquetado)}
                      {o.horas != null && <span className="block text-xs text-muted-foreground">cerrada en {fmtHoras(o.horas)}</span>}
                    </td>
                    <td className="text-right">{o.kgHora ? `${fmtEntero(Math.round(o.kgHora))} kg/h` : '—'}</td>
                    <td className="text-right">
                      <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', o.estado === 'activo' ? 'bg-amber-100 text-amber-800' : 'bg-primary/10 text-primary')}>{o.estado === 'activo' ? 'Abierta' : 'Cerrada'}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <SinDatos texto="No hay órdenes de producción." />
      )}
    </Seccion>
  );
}

/* ---------- Despacho: velocidad del pistoleo ---------- */

function VelocidadDespacho({ r }: { r: ResumenJornada }) {
  const { ritmo } = r.logistica;
  const difOrden = ritmo.minutosPorOrden != null && ritmo.minutosPorOrden30 != null ? ritmo.minutosPorOrden - ritmo.minutosPorOrden30 : null;
  const abiertas = ritmo.ordenes.filter((o) => !o.cerrada).length;
  return (
    <Seccion titulo="Velocidad del despacho" nota="kg pistoleados por hora activa">
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-4">
          <Cifra valor={kgHoraTexto(ritmo.kgHora)} unidad="kg/h" pie={ritmo.kgHora ? <Variacion pct={variacion(ritmo.kgHora, ritmo.kgHora30)} /> : <span className="text-xs text-muted-foreground">sin pistoleo en la jornada</span>} />
          <Cifra
            valor={fmtMin(ritmo.minutosPorOrden)}
            pie={<span className="text-xs text-muted-foreground">por orden cerrada{difOrden != null ? ` · ${difOrden > 0 ? '+' : ''}${Math.round(difOrden)} min vs. 30 días` : ''}</span>}
            tono={difOrden == null ? undefined : difOrden <= 0 ? 'ok' : difOrden > 10 ? 'error' : 'aviso'}
          />
        </div>

        <dl className="grid grid-cols-3 gap-3 text-sm">
          <Dato etiqueta="Canastillas/h" valor={ritmo.canastillasHora ? fmtEntero(Math.round(ritmo.canastillasHora)) : '—'} />
          <Dato etiqueta="Horas activas" valor={ritmo.horasActivas ? fmtHoras(ritmo.horasActivas) : '—'} />
          <Dato etiqueta="Órdenes" valor={ritmo.ordenes.length ? `${fmtEntero(ritmo.ordenes.length - abiertas)} de ${fmtEntero(ritmo.ordenes.length)} cerradas` : '—'} tono={abiertas ? 'aviso' : undefined} />
        </dl>

        <dl className="grid grid-cols-3 gap-3 text-sm">
          <Dato etiqueta="Kg por arrume" valor={ritmo.kgPorArrume == null ? '—' : fmtKgTexto(ritmo.kgPorArrume)} />
          <Dato etiqueta="Promedio 30 d" valor={ritmo.kgPorArrume30 == null ? '—' : fmtKgTexto(ritmo.kgPorArrume30)} />
          <Dato etiqueta="Traslados" valor={r.logistica.traslados ? `${fmtEntero(r.logistica.traslados)}${r.logistica.trasladosActivos ? ` · ${r.logistica.trasladosActivos} abiertos` : ''}` : '—'} />
        </dl>
      </div>
    </Seccion>
  );
}

/* ---------- Despacho: la jornada por bloques de 15 minutos ---------- */

function LineaDespachoJornada({ r }: { r: ResumenJornada }) {
  const datos = rellenarBloques(r.logistica.ritmo.bloques, (bloque) => ({ bloque, canastillas: 0, kg: 0 })).map((b) => ({ ...b, kg: Math.round(b.kg) }));
  return (
    <Seccion titulo="Despacho en la jornada" nota="kg y canastillas pistoleadas por bloque de 15 minutos" className="xl:col-span-2">
      {datos.length ? (
        <ResponsiveContainer width="100%" height={250}>
          <ComposedChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="20%">
            <CartesianGrid vertical={false} stroke={COLOR.borde} strokeDasharray="3 3" />
            <XAxis dataKey="bloque" {...ejeX} interval={datos.length > 24 ? 3 : 1} />
            <YAxis yAxisId="kg" {...ejeY} tickFormatter={kgCorto} width={40} />
            <YAxis yAxisId="c" orientation="right" {...ejeY} width={30} allowDecimals={false} />
            <Tooltip content={<TooltipCaja formato={(n, v) => (n === 'Canastillas' ? fmtEntero(v) : fmtKgTexto(v))} />} />
            <Bar yAxisId="kg" dataKey="kg" name="kg" fill={COLOR.primario} radius={[2, 2, 0, 0]} />
            <Line yAxisId="c" type="linear" dataKey="canastillas" name="Canastillas" stroke={COLOR.texto} strokeWidth={2} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      ) : (
        <SinDatos texto="Sin pistoleo de despacho en esta jornada." />
      )}
      {datos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span><span className="mr-1 inline-block size-2 rounded-sm bg-primary" />kg despachados</span>
          <span><span className="mr-1 inline-block h-0.5 w-3 align-middle" style={{ background: COLOR.texto }} />canastillas</span>
        </div>
      )}
    </Seccion>
  );
}

/* ---------- Despacho: órdenes de la jornada ---------- */

const TIPO_DC: Record<string, string> = { caliente: 'Caliente', frio: 'Frío', posta: 'Posta' };

function OrdenesDespachoJornada({ r }: { r: ResumenJornada }) {
  const filas = r.logistica.ritmo.ordenes;
  const maxKg = Math.max(0, ...filas.map((o) => o.kg));
  return (
    <Seccion titulo="Órdenes de despacho de la jornada" nota="cuándo se pistoleó y cuánto tardó cada una" className="xl:col-span-2">
      {filas.length ? (
        <div className="scrollbar-app max-h-[26rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
              <tr className="[&>th]:pb-2 [&>th]:font-medium">
                <th>Orden</th>
                <th>Cliente</th>
                <th className="text-right">Canastillas</th>
                <th className="text-right">Arrumes</th>
                <th className="w-40 pl-4">Kg</th>
                <th className="text-right">Inicio</th>
                <th className="text-right">Fin</th>
                <th className="text-right">Duración</th>
                <th className="text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filas.map((o) => (
                <tr key={o.dc} className="[&>td]:py-2 tabular-nums">
                  <td className="font-semibold">
                    DC{o.dc}
                    <span className="block text-xs font-normal text-muted-foreground">{TIPO_DC[o.tipo] ?? o.tipo}</span>
                  </td>
                  <td className="max-w-48 truncate">{o.cliente}</td>
                  <td className="text-right">{fmtEntero(o.canastillas)}</td>
                  <td className="text-right">{fmtEntero(o.arrumes)}</td>
                  <td className="pl-4">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${maxKg ? Math.max(2, (o.kg / maxKg) * 100) : 0}%` }} />
                      </div>
                      <span className="w-16 text-right text-xs font-semibold">{fmtKgTexto(o.kg)}</span>
                    </div>
                  </td>
                  <td className="text-right">{fmtHoraLocal(o.inicio)}</td>
                  <td className="text-right">{fmtHoraLocal(o.fin)}</td>
                  <td className="text-right">{fmtMin(o.duracionMin)}</td>
                  <td className="text-right">
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', o.cerrada ? 'bg-primary/10 text-primary' : 'bg-amber-100 text-amber-800')}>{o.cerrada ? 'Cerrada' : 'Abierta'}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <SinDatos texto="Sin órdenes de despacho en esta jornada." />
      )}
      {r.despachoHoy && r.despachoHoy.ordenes > 0 && (r.despachoHoy.sinGuia > 0 || r.despachoHoy.desfasadas > 0 || r.despachoHoy.abiertas > 0) && (
        <p className="mt-2 border-t border-border pt-2 text-xs text-muted-foreground">
          {r.despachoHoy.abiertas > 0 && `  · `}
          {r.despachoHoy.sinGuia > 0 && `  · `}
          {r.despachoHoy.desfasadas > 0 && ` con fecha de registro de ayer · `}
          <Link to="/despacho/listar" className="font-medium text-primary underline-offset-2 hover:underline">
            Ver en Listar órdenes de despacho
          </Link>
        </p>
      )}
    </Seccion>
  );
}

/* ---------- Despacho: velocidad por jornada (30 días) ---------- */

function VelocidadDespachoHistorica({ r }: { r: ResumenJornada }) {
  const { ritmo } = r.logistica;
  const datos = ritmo.serie.map((s) => ({ dia: fmtDiaCorto(s.dia), kg: Math.round(s.kg), kgHora: Math.round(s.kgHora), ordenes: s.ordenes }));
  return (
    <Seccion titulo="Despachos por jornada" nota="últimos 30 días">
      {datos.length ? (
        <ResponsiveContainer width="100%" height={230}>
          <ComposedChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={COLOR.borde} strokeDasharray="3 3" />
            <XAxis dataKey="dia" {...ejeX} />
            <YAxis yAxisId="kg" {...ejeY} width={36} tickFormatter={kgCorto} />
            <YAxis yAxisId="o" orientation="right" {...ejeY} width={28} allowDecimals={false} />
            <Tooltip content={<TooltipCaja formato={(n, v) => (n === 'Órdenes' ? fmtEntero(v) : n === 'kg/h' ? `${fmtEntero(v)} kg/h` : fmtKgTexto(v))} />} />
            <Bar yAxisId="kg" dataKey="kg" name="kg despachados" fill={COLOR.primario} radius={[3, 3, 0, 0]} />
            <Line yAxisId="o" type="monotone" dataKey="ordenes" name="Órdenes" stroke={COLOR.texto} strokeWidth={2} dot={{ r: 3, fill: COLOR.texto }} />
            <Line yAxisId="kg" dataKey="kgHora" name="kg/h" stroke="transparent" dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      ) : (
        <SinDatos texto="Sin despachos en los últimos 30 días." />
      )}
      <p className="mt-2 text-xs text-muted-foreground">Barras: kg pistoleados. Línea: órdenes con despacho ese día.</p>
    </Seccion>
  );
}

/* ---------- Logística: despachos por cliente (30 días) ---------- */

function DespachosClientes({ r }: { r: ResumenJornada }) {
  const filas = r.logistica.porCliente;
  const datos = filas.map((c) => ({ cliente: c.cliente.length > 18 ? `${c.cliente.slice(0, 17)}…` : c.cliente, kg: Math.round(c.kg), ordenes: c.ordenes }));
  return (
    <Seccion titulo="Despachos por cliente" nota="últimos 30 días · kg netos despachados">
      {filas.length ? (
        <ResponsiveContainer width="100%" height={Math.max(150, filas.length * 34)}>
          <BarChart data={datos} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke={COLOR.borde} strokeDasharray="3 3" />
            <XAxis type="number" {...ejeX} tickFormatter={kgCorto} />
            <YAxis type="category" dataKey="cliente" {...ejeY} width={120} />
            <Tooltip content={<TooltipCaja formato={(n, v) => (n === 'Órdenes' ? fmtEntero(v) : fmtKgTexto(v))} />} />
            <Bar dataKey="kg" name="kg" fill={COLOR.primario} radius={[0, 3, 3, 0]} />
            <Bar dataKey="ordenes" name="Órdenes" fill="transparent" />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <SinDatos texto="Sin despachos en los últimos 30 días." />
      )}
    </Seccion>
  );
}

/* ---------- Pesos promedio por tipo de animal (30 días) ---------- */

function Pesos({ r }: { r: ResumenJornada }) {
  const pie = r.recepcion.pesoPorTipo;
  const canal = r.canalCaliente.pesoPorTipo;
  return (
    <Seccion titulo="Pesos promedio" nota="últimos 30 días">
      <div className="grid grid-cols-2 gap-5">
        <div>
          <p className="mb-2 text-xs font-semibold text-muted-foreground">En pie</p>
          {pie.length ? (
            <ul className="space-y-1.5">
              {pie.map((t) => (
                <li key={t.tipo} className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="capitalize">{t.tipo.toLowerCase()}</span>
                  <span className="font-semibold tabular-nums">
                    {fmtKgTexto(t.promedioKg)} <span className="text-xs font-normal text-muted-foreground">· {fmtEntero(t.animales)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">—</p>
          )}
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-muted-foreground">Canal caliente</p>
          {canal.length ? (
            <ul className="space-y-1.5">
              {canal.map((t) => (
                <li key={t.tipo} className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="capitalize">{t.tipo}</span>
                  <span className="font-semibold tabular-nums">
                    {fmtKgTexto(t.promedioKg)} <span className="text-xs font-normal text-muted-foreground">· {fmtEntero(t.piezas)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">—</p>
          )}
        </div>
      </div>
    </Seccion>
  );
}

/* ---------- Pendientes y estaciones ---------- */

function Pendientes({ items }: { items: ResumenJornada['pendientes'] }) {
  return (
    <Seccion titulo="Pendientes de días anteriores" nota={items.length ? <span className="rounded-full bg-destructive/10 px-2 py-0.5 font-semibold text-destructive">{items.length}</span> : undefined}>
      {items.length === 0 ? (
        <SinDatos texto="Nada pendiente: todas las órdenes de días anteriores están cerradas." />
      ) : (
        <ul className="divide-y divide-border">
          {items.map((p) => (
            <li key={`${p.tipo}${p.numero}`} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
              <span className="text-sm font-semibold tabular-nums">
                {p.tipo}
                {p.numero}
              </span>
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-sm">{p.cliente}</p>
                <p className="text-xs text-muted-foreground">{p.tipo === 'OP' ? 'Producción' : p.tipo === 'OT' ? 'Traslado' : `Despacho ${p.detalle ?? ''}`} sin cerrar</p>
              </div>
              <span className={cn('shrink-0 text-xs font-semibold tabular-nums', p.dias >= 3 ? 'text-destructive' : 'text-[oklch(0.45_0.12_70)]')}>{p.dias === 1 ? '1 día' : `${p.dias} días`}</span>
            </li>
          ))}
        </ul>
      )}
    </Seccion>
  );
}

function Estaciones({ e, hoy }: { e: ResumenJornada['estaciones']; hoy: boolean }) {
  return (
    <Seccion titulo="Estaciones" nota={hoy ? `${fmtEntero(e.encendidas)} de ${fmtEntero(e.total)} encendidas` : `${fmtEntero(e.total)} registradas`}>
      {e.lista.length === 0 ? (
        <SinDatos texto="No hay estaciones registradas." />
      ) : (
        <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {e.lista.map((s) => (
            <li key={s.numero} className="flex items-center gap-2.5 rounded-lg bg-muted/40 px-3 py-2">
              <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums', s.encendida ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>{s.numero}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{s.equipo}</span>
              {hoy && (s.encendida ? <Wifi className="size-3.5 text-primary" aria-label="Encendida" /> : <WifiOff className="size-3.5 text-muted-foreground/60" aria-label="Apagada" />)}
            </li>
          ))}
        </ul>
      )}
    </Seccion>
  );
}
