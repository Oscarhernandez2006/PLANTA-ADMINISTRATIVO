import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, ChevronDown, CircleAlert, CircleCheck, CloudUpload, FileSpreadsheet, History, LoaderCircle, Lock, Minus, Pencil, Plus, ReceiptText, RotateCcw, SlidersHorizontal, Snowflake, Trash2, Truck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { aplicanGastos, BASES, calcularLote, calcularTotales, NOMBRE_BASE, type BaseCompra, type LoteCalculado, type Tarifas, type TotalesLiquidacion } from './calculo';
import { NumeroInput } from './NumeroInput';
import { ESTADOS, fmtKg, fmtNum, fmtPct, fmtPesos, RUTA_LIQUIDACIONES, useAccionesLiquidacion, useBandeja, useConfigProveedor, useEliminarLiquidacion, useLiquidacion, usePreviaSiesa, type CambiosLiquidacion, type Destino, type EnvioSiesa, type Liquidacion, type LoteVista, type ValidacionSiesa } from './api';
import { EstadoChip } from './LiquidacionesPage';
import { descargarHojaCanal } from './hoja-canal-excel';

/* 08C. Liquidaciones → LI-…: el espacio para liquidar (2.0). A la izquierda una tarjeta por orden
 * con lo que se digita (cómo se compró, peso en finca, precio por kg y gastos), sin tablas anchas;
 * a la derecha el comprobante en vivo con el botón LIQUIDAR. Lo digitado se guarda solo (mismo
 * cálculo del servidor, que recalcula al guardar y al liquidar). Abajo: canales, indicadores y
 * bitácora. */

const TARIFAS = ['sacrificioAnimal', 'retomaAnimal', 'pielKg', 'grasaKgAnimal', 'grasaPrecioKg', 'viscerasAnimal'] as const;
type Tarifa = (typeof TARIFAS)[number];
const NOMBRE_TARIFA: Record<Tarifa, { label: string; unidad: string; dec: number }> = {
  sacrificioAnimal: { label: 'Sacrificio por animal', unidad: '$', dec: 0 },
  retomaAnimal: { label: 'Retoma por animal', unidad: '$', dec: 0 },
  viscerasAnimal: { label: 'Vísceras por animal', unidad: '$', dec: 0 },
  pielKg: { label: 'Piel · precio por kg', unidad: '$', dec: 0 },
  grasaKgAnimal: { label: 'Grasa · kg por animal', unidad: 'kg', dec: 2 },
  grasaPrecioKg: { label: 'Grasa · precio por kg', unidad: '$', dec: 0 },
};

interface LoteBorrador {
  base: BaseCompra;
  pesoFincaKg: number | null;
  precioKg: number | null;
  flete: number | null;
  comision: number | null;
  otros: number | null;
}
interface Borrador {
  tarifas: Tarifas;
  lotes: Record<string, LoteBorrador>;
  aceptaFrioEstimado: boolean;
  observaciones: string;
  datos: Record<DatoSiesa, string>;
}

/** Datos para SIESA de la hoja CANAL: se pueden completar también ya liquidada (no cambian el costo). */
const DATOS_SIESA = [
  ['facturaProveedor', 'Factura del proveedor', 'P. EJ. PRG-327'],
  ['nitProveedor', 'NIT del proveedor (SIESA)', ''],
  ['nitFlete', 'NIT del flete', 'Transportador'],
  ['nitComisionista', 'NIT del comisionista', 'Si hubo comisión'],
] as const;
type DatoSiesa = (typeof DATOS_SIESA)[number][0];

const fmtFechaHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso)).replace('.', '');
const fmtDia = (fecha: string) => {
  const [y, m, d] = fecha.split('-').map(Number);
  const s = new Intl.DateTimeFormat('es-CO', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(y, m - 1, d)).replace(/\./g, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

function borradorDe(l: Liquidacion): Borrador {
  return {
    tarifas: { ...l.tarifas },
    lotes: Object.fromEntries(l.lotes.map((x) => [x.id, { base: x.base, pesoFincaKg: x.calculo.pesoFincaKg, precioKg: x.calculo.precioKg, flete: x.flete || null, comision: x.comision || null, otros: x.otros || null }])),
    aceptaFrioEstimado: l.aceptaFrioEstimado,
    observaciones: l.observaciones ?? '',
    datos: Object.fromEntries(DATOS_SIESA.map(([k]) => [k, l.datosSiesa[k] ?? ''])) as Record<DatoSiesa, string>,
  };
}

/** Lo que cambió del borrador frente a lo guardado (para el autoguardado). */
function cambiosDe(l: Liquidacion, b: Borrador, soloDatos = false): CambiosLiquidacion | null {
  const c: CambiosLiquidacion = {};
  for (const [k] of DATOS_SIESA) if ((b.datos[k].trim() || null) !== l.datosSiesa[k]) c[k] = b.datos[k].trim() || null;
  if (soloDatos) return Object.keys(c).length ? c : null;
  const tarifas: Partial<Tarifas> = {};
  for (const k of TARIFAS) if ((b.tarifas[k] ?? 0) !== l.tarifas[k]) tarifas[k] = b.tarifas[k] ?? 0;
  if (Object.keys(tarifas).length) c.tarifas = tarifas;
  const lotes: NonNullable<CambiosLiquidacion['lotes']> = [];
  for (const x of l.lotes) {
    const d = b.lotes[x.id];
    if (!d) continue;
    const cambio: NonNullable<CambiosLiquidacion['lotes']>[number] = { id: x.id };
    if (d.base !== x.base) cambio.base = d.base;
    if ((d.pesoFincaKg || null) !== x.calculo.pesoFincaKg) cambio.pesoFincaKg = d.pesoFincaKg || null;
    if ((d.precioKg || null) !== x.calculo.precioKg) cambio.precioKg = d.precioKg || null;
    for (const k of ['flete', 'comision', 'otros'] as const) if ((d[k] ?? 0) !== x[k]) cambio[k] = d[k] ?? 0;
    if (Object.keys(cambio).length > 1) lotes.push(cambio);
  }
  if (lotes.length) c.lotes = lotes;
  if (b.aceptaFrioEstimado !== l.aceptaFrioEstimado) c.aceptaFrioEstimado = b.aceptaFrioEstimado;
  if ((b.observaciones.trim() || null) !== l.observaciones) c.observaciones = b.observaciones.trim() || null;
  return Object.keys(c).length ? c : null;
}

type Dialogo = null | 'agregar' | 'eliminar' | 'reabrir' | 'siesa' | 'liquidar' | 'tarifas';

export function LiquidacionPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: l, isLoading, isError } = useLiquidacion(id);
  const acciones = useAccionesLiquidacion(id);
  const eliminar = useEliminarLiquidacion();
  const puede = usePuede(RUTA_LIQUIDACIONES);
  const [b, setB] = useState<Borrador | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo>(null);
  const [pestana, setPestana] = useState<'canales' | 'indicadores' | 'bitacora'>('canales');

  // El borrador solo se rehace cuando cambia la estructura (otra liquidación, estado u órdenes);
  // al autoguardar no se pisa lo que se sigue digitando.
  const llave = l ? `${l.id}|${l.estado}|${l.lotes.map((x) => x.id).join(',')}` : '';
  useEffect(() => {
    if (l) setB(borradorDe(l));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [llave]);

  const pendiente = l?.estado === 'pendiente';
  const editable = !!pendiente && puede('editar');
  const editableDatos = (pendiente || l?.estado === 'liquidado') && puede('editar');
  const cambios = useMemo(() => (l && b && editableDatos ? cambiosDe(l, b, !editable) : null), [l, b, editable, editableDatos]);
  const cambiosRef = useRef(cambios);
  cambiosRef.current = cambios;
  const guardando = acciones.editar.isPending;

  const guardarAhora = useCallback(async () => {
    const c = cambiosRef.current;
    if (!c) return true;
    try {
      await acciones.editar.mutateAsync(c);
      setErrorGuardar(null);
      return true;
    } catch (err) {
      setErrorGuardar(mensajeError(err, 'No se pudo guardar.'));
      return false;
    }
  }, [acciones.editar]);

  const firma = cambios ? JSON.stringify(cambios) : '';
  useEffect(() => {
    if (!firma || guardando || errorGuardar) return;
    const t = window.setTimeout(() => void guardarAhora(), 700);
    return () => window.clearTimeout(t);
  }, [firma, guardando, errorGuardar, guardarAhora]);

  useEffect(() => {
    if (!firma) return;
    const antes = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', antes);
    return () => window.removeEventListener('beforeunload', antes);
  }, [firma]);

  // Resultado en vivo con lo digitado (pendiente) o el congelado (liquidado / SIESA).
  const vista = useMemo(() => {
    if (!l) return null;
    if (!pendiente || !b) return { lotes: l.lotes, totales: l.totales };
    const lotes = l.lotes.map((x): LoteVista => {
      const d = b.lotes[x.id];
      if (!d) return x;
      return { ...x, base: d.base, flete: d.flete ?? 0, comision: d.comision ?? 0, otros: d.otros ?? 0, calculo: calcularLote({ base: d.base, pesoFincaKg: d.pesoFincaKg, precioKg: d.precioKg, flete: d.flete ?? 0, comision: d.comision ?? 0, otros: d.otros ?? 0, animales: x.calculo.animales }, b.tarifas) };
    });
    return { lotes, totales: calcularTotales(lotes.map((x) => x.calculo), b.aceptaFrioEstimado) };
  }, [l, b, pendiente]);

  if (isLoading || (l && !b))
    return (
      <div className="flex h-72 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-7 animate-spin" />
      </div>
    );
  if (isError || !l || !b || !vista)
    return (
      <Card className="px-5 py-6 text-sm text-destructive">
        No se pudo cargar la liquidación.{' '}
        <Link to={RUTA_LIQUIDACIONES} className="font-semibold underline">
          Volver a liquidaciones
        </Link>
      </Card>
    );

  const t = vista.totales;
  const setLote = (loteId: string, cambio: Partial<LoteBorrador>) => setB((p) => (p ? { ...p, lotes: { ...p.lotes, [loteId]: { ...p.lotes[loteId], ...cambio } } } : p));
  const ocupado = guardando || acciones.liquidar.isPending || acciones.quitar.isPending;
  const ejecutar = async (fn: () => Promise<unknown>, ok: string, porDefecto: string) => {
    try {
      if (!(await guardarAhora())) return 'Primero hay que guardar lo digitado; revisa el error.';
      await fn();
      if (ok) setAviso(ok);
      return null;
    } catch (err) {
      return mensajeError(err, porDefecto);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {dialogo === 'agregar' && <AgregarOrdenesDialog l={l} onCerrar={() => setDialogo(null)} onAgregar={(ids) => ejecutar(() => acciones.agregar.mutateAsync(ids), `Se agregaron ${ids.length} orden(es).`, 'No se pudieron agregar las órdenes.')} />}
      {dialogo === 'eliminar' && (
        <MotivoDialog
          titulo={`Eliminar ${l.codigo}`}
          descripcion="Las órdenes vuelven a Por liquidar y lo digitado se pierde. La liquidación queda borrada con su bitácora."
          accion="Eliminar"
          destructiva
          onCerrar={() => setDialogo(null)}
          onConfirmar={(motivo) =>
            ejecutar(
              async () => {
                await eliminar.mutateAsync({ id: l.id, motivo });
                navigate(RUTA_LIQUIDACIONES);
              },
              '',
              'No se pudo eliminar la liquidación.',
            )
          }
        />
      )}
      {dialogo === 'reabrir' && <MotivoDialog titulo={`Reabrir ${l.codigo}`} descripcion="Vuelve a pendiente para corregirla; el resultado se recalcula con los datos actuales y hay que liquidarla de nuevo." accion="Reabrir" onCerrar={() => setDialogo(null)} onConfirmar={(motivo) => ejecutar(() => acciones.reabrir.mutateAsync(motivo), `${l.codigo} volvió a pendiente.`, 'No se pudo reabrir.')} />}
      {dialogo === 'siesa' && <SiesaDialog l={l} onCerrar={() => setDialogo(null)} onEnviar={(datos) => ejecutar(() => acciones.siesa.mutateAsync(datos), `${l.codigo} quedó cargada a SIESA.`, 'No se pudo cargar a SIESA.')} onValidar={(datos) => acciones.validarSiesa.mutateAsync(datos)} />}
      {dialogo === 'liquidar' && (
        <MotivoDialog
          titulo={`Liquidar ${l.codigo}`}
          descripcion={
            <>
              Se liquidan <b className="text-foreground">{t.n} animales</b> de {t.lotes} {t.lotes === 1 ? 'orden' : 'órdenes'} por <b className="text-foreground">{fmtPesos(t.costo)}</b> ({fmtPesos(t.costoKgCaliente)} por kg caliente). El resultado queda congelado; para cambiarlo hay que reabrirla.
            </>
          }
          accion="Liquidar"
          sinMotivo
          onCerrar={() => setDialogo(null)}
          onConfirmar={() => ejecutar(() => acciones.liquidar.mutateAsync(), `¡${l.codigo} liquidada!`, 'No se pudo liquidar.')}
        />
      )}
      {dialogo === 'tarifas' && <TarifasPanel proveedor={l.proveedor} b={b} editable={editable} onCambiar={(tarifas) => setB((p) => (p ? { ...p, tarifas } : p))} onCerrar={() => setDialogo(null)} n={t.n} />}

      {/* Encabezado */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <Link to={RUTA_LIQUIDACIONES} title="Volver a liquidaciones" className={botonIcono}>
          <ArrowLeft className="size-6" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Liquidaciones</p>
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xl font-bold tracking-tight sm:text-2xl">
            <span className="tabular-nums">{l.codigo}</span>
            <EstadoChip estado={l.estado} className="text-xs" />
          </h1>
          <p className="truncate text-sm font-medium text-foreground/80">{l.proveedor}</p>
        </div>
        {editableDatos && <EstadoGuardado guardando={guardando} pendientes={!!cambios} error={errorGuardar} onReintentar={() => setErrorGuardar(null)} />}
        <div className="flex flex-wrap gap-2">
          {editable && (
            <Button type="button" variant="outline" onClick={() => setDialogo('agregar')} disabled={ocupado}>
              <Plus /> Agregar órdenes
            </Button>
          )}
          {pendiente && puede('eliminar') && (
            <Button type="button" variant="ghost" onClick={() => setDialogo('eliminar')} disabled={ocupado} className="text-destructive hover:bg-destructive/10 hover:text-destructive">
              <Trash2 /> Eliminar
            </Button>
          )}
        </div>
      </header>

      <Pasos l={l} />

      {aviso && (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <Check className="size-4 shrink-0" />
          <p className="flex-1 font-medium">{aviso}</p>
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar aviso" className={cn(botonIcono, 'size-7')}>
            <X className="size-4" />
          </button>
        </div>
      )}
      {l.estado === 'liquidado' && l.siesa.error && (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <p>
            Último intento de carga a SIESA{l.siesa.intentoAt ? ` (${fmtFechaHora(l.siesa.intentoAt)})` : ''}: {l.siesa.error}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_23rem]">
        {/* Órdenes */}
        <div className="flex min-w-0 flex-col gap-4">
          {vista.lotes.map((x, i) => (
            <TarjetaLote key={x.id} x={x} d={b.lotes[x.id]} indice={i + 1} editable={editable} pendiente={pendiente} ultimoPrecio={l.ultimoPrecio} onCambiar={(c) => setLote(x.id, c)} onQuitar={editable && vista.lotes.length > 1 ? () => void ejecutar(() => acciones.quitar.mutateAsync(x.id), `OB${x.reference} volvió a Por liquidar.`, 'No se pudo quitar la orden.').then((e) => e && setAviso(e)) : undefined} ocupado={ocupado} />
          ))}
          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex-1 text-sm font-semibold">Datos para SIESA</h2>
              <span className="text-xs text-muted-foreground">Van en el Excel CANAL; se pueden completar también ya liquidada.</span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {DATOS_SIESA.map(([k, label, ayuda]) => (
                <div key={k}>
                  <label htmlFor={`lq-${k}`} className="mb-1 block text-xs font-semibold text-muted-foreground">
                    {label}
                  </label>
                  {editableDatos ? (
                    <Input id={`lq-${k}`} data-campo value={b.datos[k]} maxLength={k === 'facturaProveedor' ? 40 : 20} placeholder={k === 'nitProveedor' ? (l.datosSiesa.nitProveedorMaestro ?? 'NIT') : ayuda} onChange={(e) => setB({ ...b, datos: { ...b.datos, [k]: e.target.value.toUpperCase() } })} className="h-10 font-medium" />
                  ) : (
                    <p className="flex h-10 items-center rounded-lg bg-muted/40 px-3 text-sm font-medium">{l.datosSiesa[k] ?? (k === 'nitProveedor' ? l.datosSiesa.nitProveedorMaestro : null) ?? '—'}</p>
                  )}
                  {k === 'nitProveedor' && l.datosSiesa.nitProveedorMaestro && <p className="mt-1 text-[11px] text-muted-foreground">Si se deja vacío va {l.datosSiesa.nitProveedorMaestro}, el del maestro de proveedores.</p>}
                </div>
              ))}
            </div>
          </Card>
          <Card className="p-4">
            <label htmlFor="lq-obs" className="text-xs font-semibold text-muted-foreground">
              Observaciones
            </label>
            {editable ? (
              <textarea id="lq-obs" rows={2} maxLength={500} value={b.observaciones} placeholder="Notas de la negociación, acuerdos con el proveedor…" onChange={(e) => setB({ ...b, observaciones: e.target.value.toUpperCase() })} className="mt-1.5 w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 focus-visible:outline-none" />
            ) : (
              <p className="mt-1 text-sm">{l.observaciones || '—'}</p>
            )}
          </Card>
        </div>

        {/* Comprobante */}
        <Comprobante
          l={l}
          t={t}
          lotes={vista.lotes}
          b={b}
          editable={editable}
          puedeLiquidar={pendiente && puede('cerrar')}
          ocupado={ocupado}
          onAceptarFrio={(v) => setB({ ...b, aceptaFrioEstimado: v })}
          onTarifas={() => setDialogo('tarifas')}
          onLiquidar={() => setDialogo('liquidar')}
          onSiesa={l.estado === 'liquidado' && puede('siesa') ? () => setDialogo('siesa') : undefined}
          onReabrir={l.estado === 'liquidado' && puede('reabrir') ? () => setDialogo('reabrir') : undefined}
        />
      </div>

      {/* Detalle */}
      <Card className="overflow-hidden">
        <div className="flex gap-1 border-b border-border px-3 pt-2" role="tablist">
          {(
            [
              ['canales', `Costo por canal · ${t.n}`],
              ['indicadores', 'Indicadores'],
              ['bitacora', `Bitácora · ${l.bitacora.length}`],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" role="tab" aria-selected={pestana === v} onClick={() => setPestana(v)} className={cn('-mb-px border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors', pestana === v ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {label}
            </button>
          ))}
        </div>
        {pestana === 'canales' ? <Canales lotes={vista.lotes} destinos={l.destinos} /> : pestana === 'indicadores' ? <Indicadores t={t} /> : <Bitacora l={l} />}
      </Card>
    </div>
  );
}

/* ───────────────────────── Encabezado ───────────────────────── */

function EstadoGuardado({ guardando, pendientes, error, onReintentar }: { guardando: boolean; pendientes: boolean; error: string | null; onReintentar: () => void }) {
  if (error)
    return (
      <button type="button" onClick={onReintentar} title={error} className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 text-xs font-semibold text-destructive">
        <CircleAlert className="size-3.5" /> No se guardó · Reintentar
      </button>
    );
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium', guardando || pendientes ? 'bg-muted text-muted-foreground' : 'bg-emerald-50 text-emerald-700')}>
      {guardando || pendientes ? <LoaderCircle className="size-3.5 animate-spin" /> : <CircleCheck className="size-3.5" />}
      {guardando ? 'Guardando…' : pendientes ? 'Cambios por guardar' : 'Guardado'}
    </span>
  );
}

/** Pendiente → Liquidado → Cargado a SIESA, con quién y cuándo. */
function Pasos({ l }: { l: Liquidacion }) {
  const pasos = [
    { titulo: 'Pendiente', detalle: `Creada ${fmtFechaHora(l.creadaAt)} · ${l.creadaPor}`, hecho: true, actual: l.estado === 'pendiente' },
    { titulo: 'Liquidado', detalle: l.liquidadaAt ? `${fmtFechaHora(l.liquidadaAt)} · ${l.liquidadaPor}` : 'Cuando todo esté digitado', hecho: l.estado !== 'pendiente', actual: l.estado === 'liquidado' },
    { titulo: 'Cargado a SIESA', detalle: l.siesa.at ? `Doc. ${l.siesa.documento} · ${fmtFechaHora(l.siesa.at)}` : 'Después de liquidar', hecho: l.estado === 'siesa', actual: l.estado === 'siesa' },
  ];
  return (
    <ol className="grid gap-2 rounded-2xl border border-border bg-card p-2 shadow-sm sm:grid-cols-3">
      {pasos.map((p, i) => (
        <li key={p.titulo} className={cn('flex items-center gap-3 rounded-xl px-3 py-2', p.actual && 'bg-primary/5')}>
          <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold', p.hecho ? 'bg-primary text-primary-foreground' : 'border-2 border-dashed border-border text-muted-foreground')}>{p.hecho && !p.actual ? <Check className="size-4" /> : i + 1}</span>
          <span className="min-w-0">
            <span className={cn('block text-sm font-semibold', !p.hecho && 'text-muted-foreground')}>{p.titulo}</span>
            <span className="block truncate text-xs text-muted-foreground">{p.detalle}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/* ───────────────────────── Órdenes ───────────────────────── */

function TarjetaLote({ x, d, indice, editable, pendiente, ultimoPrecio, onCambiar, onQuitar, ocupado }: { x: LoteVista; d: LoteBorrador | undefined; indice: number; editable: boolean; pendiente: boolean; ultimoPrecio: Liquidacion['ultimoPrecio']; onCambiar: (c: Partial<LoteBorrador>) => void; onQuitar?: () => void; ocupado: boolean }) {
  const c = x.calculo;
  const enPie = aplicanGastos(x.base);
  const completo = c.errores.length === 0;
  const gastosLote = (x.flete || 0) + (x.comision || 0) + (x.otros || 0);
  const [verGastos, setVerGastos] = useState(gastosLote > 0);
  const tipos = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of c.animales) m.set(a.tipo, (m.get(a.tipo) ?? 0) + 1);
    return [...m].map(([tipo, n]) => `${n} ${tipo.toLowerCase()}`).join(' · ');
  }, [c.animales]);
  const pesoDe: Record<BaseCompra, number | null> = { finca: c.pesoFincaKg, planta: c.pesoPlantaKg, caliente: c.calienteKg, fria: c.frioKg };

  return (
    <section className={cn('overflow-hidden rounded-2xl border bg-card shadow-sm transition-colors', pendiente && !completo ? 'border-border' : 'border-border', pendiente && completo && 'border-emerald-300')}>
      {/* Cabecera de la orden */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted/30 px-4 py-3">
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold', completo ? 'bg-emerald-500 text-white' : 'bg-amber-100 text-amber-800')} title={completo ? 'Lista' : c.errores.join(' ')}>
          {completo ? <Check className="size-4" /> : indice}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 text-base font-bold">
            OB{x.reference}
            <span className="text-sm font-medium text-muted-foreground">{fmtDia(x.date)}</span>
          </p>
          <p className="truncate text-xs text-muted-foreground" title={`${x.guias.join(', ')} · ${x.procedencia ?? ''}`}>
            <b className="text-foreground/80">{c.n} animales</b> ({tipos}) · {x.procedencia ?? 'Sin procedencia'} · Guía {x.guias.join(', ') || '—'}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-medium text-muted-foreground">Costo de la orden</p>
          <p className="text-lg leading-tight font-bold tabular-nums">{fmtPesos(c.costo)}</p>
        </div>
        {onQuitar && (
          <button type="button" title={`Quitar OB${x.reference} de la liquidación (vuelve a Por liquidar)`} onClick={onQuitar} disabled={ocupado} className={cn(botonIcono, 'size-8 text-muted-foreground hover:text-destructive')}>
            <X className="size-4" />
          </button>
        )}
      </div>

      <div className="flex flex-col gap-4 p-4">
        {/* ¿Cómo se compró? */}
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted-foreground">¿Cómo se compró?</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label={`Base de compra OB${x.reference}`}>
            {BASES.map((base) => {
              const activa = x.base === base;
              const peso = pesoDe[base];
              return (
                <button
                  key={base}
                  type="button"
                  role="radio"
                  aria-checked={activa}
                  disabled={!editable}
                  onClick={() => onCambiar({ base })}
                  className={cn('flex flex-col items-start rounded-xl border-2 px-3 py-2 text-left transition-all', activa ? 'border-primary bg-primary/5 shadow-sm' : 'border-border bg-background hover:border-primary/40', !editable && !activa && 'opacity-45', !editable && 'cursor-default')}
                >
                  <span className={cn('flex w-full items-center justify-between text-xs font-semibold', activa ? 'text-primary' : 'text-muted-foreground')}>
                    {NOMBRE_BASE[base]}
                    {activa && <Check className="size-3.5" />}
                  </span>
                  <span className="text-base font-bold tabular-nums">
                    {peso != null ? fmtNum(peso) : base === 'finca' ? <span className="text-sm font-medium text-muted-foreground">por digitar</span> : '—'}
                    {peso != null && <span className="ml-1 text-xs font-medium text-muted-foreground">kg</span>}
                    {base === 'fria' && c.frioEstimados > 0 && (
                      <span className="ml-1 text-xs text-amber-600" title={`${c.frioEstimados} canal(es) con frío estimado`}>
                        *
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Lo que se digita */}
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1.15fr]">
          <div>
            <p className="mb-1.5 flex items-center justify-between text-xs font-semibold text-muted-foreground">
              Peso en finca
              <span className="font-normal">{x.base === 'finca' ? 'obligatorio' : 'opcional'}</span>
            </p>
            {editable && d ? <NumeroInput grande value={d.pesoFincaKg} decimales={1} sufijo="kg" placeholder="0" onChange={(v) => onCambiar({ pesoFincaKg: v })} aria-label={`Peso en finca OB${x.reference}`} /> : <Valor texto={fmtNum(c.pesoFincaKg)} sufijo="kg" />}
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Precio por kg</p>
            {editable && d ? <NumeroInput grande value={d.precioKg} prefijo="$" placeholder="0" onChange={(v) => onCambiar({ precioKg: v })} aria-label={`Precio por kg OB${x.reference}`} /> : <Valor texto={c.precioKg != null ? fmtPesos(c.precioKg).slice(1) : '—'} prefijo="$" />}
            {editable && ultimoPrecio && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {d?.precioKg === ultimoPrecio.precioKg ? (
                  <>Sugerido: último pagado ({ultimoPrecio.codigo})</>
                ) : (
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => onCambiar({ precioKg: ultimoPrecio.precioKg })}>
                    Usar último pagado: {fmtPesos(ultimoPrecio.precioKg)}
                  </button>
                )}
              </p>
            )}
          </div>
          <div className="flex flex-col justify-between rounded-xl bg-muted/50 px-3.5 py-2.5">
            <p className="text-xs font-semibold text-muted-foreground">Compra</p>
            <p className="text-xl font-bold tabular-nums">{fmtPesos(c.compra)}</p>
            <p className="truncate text-[11px] text-muted-foreground tabular-nums">{c.pesoBaseKg != null && c.precioKg != null ? `${fmtNum(c.pesoBaseKg)} kg × ${fmtPesos(c.precioKg)}` : 'Peso de la base × precio'}</p>
          </div>
        </div>

        {/* Gastos del lote */}
        {enPie ? (
          <div className="rounded-xl border border-border">
            <button type="button" onClick={() => setVerGastos(!verGastos)} className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm">
              <Truck className="size-4 text-muted-foreground" />
              <span className="flex-1 font-medium">Flete, comisión y otros gastos</span>
              <span className="tabular-nums text-muted-foreground">{gastosLote ? fmtPesos(gastosLote) : 'Sin gastos'}</span>
              <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', verGastos && 'rotate-180')} />
            </button>
            {verGastos && (
              <div className="grid gap-3 border-t border-border p-3.5 sm:grid-cols-3">
                {(
                  [
                    ['flete', 'Flete'],
                    ['comision', 'Comisión'],
                    ['otros', 'Otros'],
                  ] as const
                ).map(([k, label]) => (
                  <div key={k}>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">{label}</p>
                    {editable && d ? <NumeroInput value={d[k]} prefijo="$" placeholder="0" onChange={(v) => onCambiar({ [k]: v })} aria-label={`${label} OB${x.reference}`} /> : <Valor texto={fmtPesos(x[k]).slice(1)} prefijo="$" pequeno />}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="rounded-xl bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">Compra en canal: no lleva sacrificio, flete, comisión ni otros gastos.</p>
        )}

        {/* Resultado de la orden */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-dashed border-border pt-3 text-sm sm:grid-cols-5">
          <Mini nombre="Compra" valor={fmtPesos(c.compra)} />
          <Mini nombre="+ Gastos" valor={fmtPesos(c.gastos.total)} />
          <Mini nombre="− Recuperaciones" valor={fmtPesos(c.recuperaciones.total)} />
          <Mini nombre="$ / kg caliente" valor={fmtPesos(c.costoKgCaliente)} />
          <Mini nombre="Rend. en planta" valor={fmtPct(c.rendimientoPlanta)} />
        </div>
        {pendiente && !completo && (
          <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
            <CircleAlert className="size-3.5" /> {c.errores.join(' ')}
          </p>
        )}
      </div>
    </section>
  );
}

function Valor({ texto, prefijo, sufijo, pequeno }: { texto: string; prefijo?: string; sufijo?: string; pequeno?: boolean }) {
  return (
    <div className={cn('flex items-center rounded-lg border border-transparent bg-muted/40 px-3 font-semibold tabular-nums', pequeno ? 'h-9 text-sm' : 'h-12 text-lg')}>
      {prefijo && <span className="mr-1 text-sm font-normal text-muted-foreground">{prefijo}</span>}
      <span className="flex-1 text-right">{texto}</span>
      {sufijo && <span className="ml-1.5 text-sm font-normal text-muted-foreground">{sufijo}</span>}
    </div>
  );
}

function Mini({ nombre, valor }: { nombre: string; valor: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[11px] text-muted-foreground">{nombre}</p>
      <p className="truncate font-semibold tabular-nums">{valor}</p>
    </div>
  );
}

/* ───────────────────────── Comprobante ───────────────────────── */

function Comprobante({ l, t, lotes, b, editable, puedeLiquidar, ocupado, onAceptarFrio, onTarifas, onLiquidar, onSiesa, onReabrir }: { l: Liquidacion; t: TotalesLiquidacion; lotes: LoteVista[]; b: Borrador; editable: boolean; puedeLiquidar: boolean; ocupado: boolean; onAceptarFrio: (v: boolean) => void; onTarifas: () => void; onLiquidar: () => void; onSiesa?: () => void; onReabrir?: () => void }) {
  const [abierto, setAbierto] = useState<null | 'gastos' | 'recuperaciones'>(null);
  const s = (f: (c: LoteCalculado) => number) => lotes.reduce((a, x) => a + f(x.calculo), 0);
  const pendiente = l.estado === 'pendiente';
  const listos = lotes.filter((x) => x.calculo.errores.length === 0).length;
  const tarifas = pendiente ? b.tarifas : l.tarifas;

  return (
    <aside className="lg:sticky lg:top-4">
      <div className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
        <div className={cn('h-1.5', ESTADOS[l.estado].banda)} />
        {!pendiente && (
          <div className={cn('pointer-events-none absolute top-4 right-4 rotate-[-8deg] rounded-md border-[2.5px] px-2.5 py-0.5 text-xs font-black tracking-widest uppercase opacity-85', l.estado === 'siesa' ? 'border-sky-500 text-sky-600' : 'border-emerald-500 text-emerald-600')}>
            {l.estado === 'siesa' ? 'En SIESA' : 'Liquidado'}
          </div>
        )}
        <div className="p-5">
          <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            <ReceiptText className="size-4" /> Comprobante
          </p>
          <p className={cn('mt-1 truncate text-sm text-muted-foreground tabular-nums', !pendiente && 'pr-24')}>
            {t.n} animales · {t.lotes} {t.lotes === 1 ? 'orden' : 'órdenes'} · {fmtKg(t.calienteKg)} caliente
          </p>

          <div className="mt-4 flex flex-col text-sm">
            <Renglon nombre="Compra" valor={t.compra} detalle={t.pesoBaseKg != null ? `${fmtNum(t.pesoBaseKg)} kg comprados` : undefined} />
            <Renglon nombre="+ Gastos" valor={t.gastos} abierto={abierto === 'gastos'} onAbrir={() => setAbierto(abierto === 'gastos' ? null : 'gastos')}>
              <Sub nombre={`Sacrificio (${fmtPesos(tarifas.sacrificioAnimal)} c/u)`} valor={s((c) => c.gastos.sacrificio)} />
              <Sub nombre="Flete" valor={s((c) => c.gastos.flete)} />
              <Sub nombre="Comisión" valor={s((c) => c.gastos.comision)} />
              <Sub nombre="Otros" valor={s((c) => c.gastos.otros)} />
            </Renglon>
            <Renglon nombre="− Recuperaciones" valor={t.recuperaciones} negativo abierto={abierto === 'recuperaciones'} onAbrir={() => setAbierto(abierto === 'recuperaciones' ? null : 'recuperaciones')}>
              <Sub nombre={`Retoma (${fmtPesos(tarifas.retomaAnimal)} c/u)`} valor={s((c) => c.recuperaciones.retoma)} />
              <Sub nombre={`Piel (${fmtKg(t.pielKg)} × ${fmtPesos(tarifas.pielKg)})`} valor={s((c) => c.recuperaciones.piel)} />
              <Sub nombre={`Grasa (${fmtNum(tarifas.grasaKgAnimal)} kg × ${fmtPesos(tarifas.grasaPrecioKg)})`} valor={s((c) => c.recuperaciones.grasa)} />
              <Sub nombre={`Vísceras (${fmtPesos(tarifas.viscerasAnimal)} c/u)`} valor={s((c) => c.recuperaciones.visceras)} />
            </Renglon>
          </div>

          <div className="mt-4 rounded-xl bg-primary/5 px-4 py-3">
            <p className="text-xs font-semibold text-primary">Costo total</p>
            <p className={cn('text-3xl font-black tracking-tight tabular-nums', t.costo == null ? 'text-muted-foreground' : 'text-primary')}>{fmtPesos(t.costo)}</p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Cifra nombre="$/kg caliente" valor={fmtPesos(t.costoKgCaliente)} />
            <Cifra nombre="$/kg frío" valor={fmtPesos(t.costoKgFrio)} marca={t.frioEstimados > 0} />
            <Cifra nombre="Por canal" valor={fmtPesos(t.promedioCanal)} />
            <Cifra nombre="Rend. en planta" valor={fmtPct(t.rendimientoPlanta)} />
          </div>

          <button type="button" onClick={onTarifas} className="mt-3 flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-xs font-medium text-muted-foreground hover:text-primary">
            <SlidersHorizontal className="size-3.5" /> {editable ? 'Ver o ajustar tarifas' : 'Ver tarifas'}
          </button>

          {pendiente && (
            <div className="mt-3 space-y-2 border-t border-border pt-4">
              <Chequeo ok={listos === lotes.length} texto={listos === lotes.length ? 'Todas las órdenes completas' : `${listos} de ${lotes.length} órdenes completas`} />
              {t.frioEstimados > 0 && (
                <label className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg p-2 text-xs', b.aceptaFrioEstimado ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900')}>
                  <input type="checkbox" className="mt-0.5 size-4 accent-primary" disabled={!editable} checked={b.aceptaFrioEstimado} onChange={(e) => onAceptarFrio(e.target.checked)} />
                  <span>
                    <b className="flex items-center gap-1">
                      <Snowflake className="size-3.5" /> Usar frío estimado
                    </b>
                    {t.frioEstimados} {t.frioEstimados === 1 ? 'canal no se ha despachado' : 'canales no se han despachado'}; se estimó con {fmtNum(l.mermaFrioPct)} % de merma.
                  </span>
                </label>
              )}
              {puedeLiquidar && (
                <Button type="button" onClick={onLiquidar} disabled={!t.listo || ocupado} className="mt-2 h-12 w-full text-base font-bold shadow-md">
                  <Lock className="size-5" /> Liquidar {t.costo != null && t.listo ? fmtPesos(t.costo) : ''}
                </Button>
              )}
              {!t.listo && <p className="text-center text-[11px] text-muted-foreground">Completa lo que falta para poder liquidar.</p>}
            </div>
          )}
          {!pendiente && (
            <div className="mt-4 space-y-2 border-t border-border pt-4">
              {l.estado === 'siesa' ? (
                <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">
                  Cargada a SIESA con el documento <b>{l.siesa.documento}</b>
                  {l.siesa.por ? ` por ${l.siesa.por}` : ''}.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Liquidada {l.liquidadaAt ? fmtFechaHora(l.liquidadaAt) : ''} por {l.liquidadaPor}. El resultado está congelado.</p>
              )}
              {onSiesa && (
                <Button type="button" onClick={onSiesa} className="h-11 w-full text-base font-semibold">
                  <CloudUpload className="size-5" /> Cargar a SIESA
                </Button>
              )}
              <BotonExcelCanal id={l.id} />
              {onReabrir && (
                <Button type="button" variant="outline" onClick={onReabrir} className="w-full">
                  <RotateCcw /> Reabrir para corregir
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

/** Descarga la hoja CANAL (Excel de costos que lee el software que sube a SIESA). */
function BotonExcelCanal({ id }: { id: string }) {
  const [estado, setEstado] = useState<{ cargando: boolean; error: string | null }>({ cargando: false, error: null });
  const descargar = async () => {
    setEstado({ cargando: true, error: null });
    try {
      await descargarHojaCanal(id);
      setEstado({ cargando: false, error: null });
    } catch (err) {
      setEstado({ cargando: false, error: mensajeError(err, 'No se pudo generar el Excel.') });
    }
  };
  return (
    <>
      <Button type="button" variant="outline" onClick={() => void descargar()} disabled={estado.cargando} className="w-full">
        {estado.cargando ? <LoaderCircle className="animate-spin" /> : <FileSpreadsheet />} Descargar Excel CANAL
      </Button>
      {estado.error && <p className="text-xs font-medium text-destructive">{estado.error}</p>}
    </>
  );
}

function Renglon({ nombre, valor, detalle, negativo, abierto, onAbrir, children }: { nombre: string; valor: number | null; detalle?: string; negativo?: boolean; abierto?: boolean; onAbrir?: () => void; children?: React.ReactNode }) {
  return (
    <div className="border-b border-dashed border-border py-2 last:border-0">
      <button type="button" onClick={onAbrir} disabled={!onAbrir} className="flex w-full items-center gap-2 text-left disabled:cursor-default">
        <span className="flex-1 font-medium">{nombre}</span>
        <span className={cn('font-semibold tabular-nums', negativo && 'text-emerald-700')}>{fmtPesos(valor)}</span>
        {onAbrir && <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', abierto && 'rotate-180')} />}
      </button>
      {detalle && <p className="text-[11px] text-muted-foreground tabular-nums">{detalle}</p>}
      {abierto && <div className="mt-1.5 space-y-1 pl-3">{children}</div>}
    </div>
  );
}

function Sub({ nombre, valor }: { nombre: string; valor: number }) {
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="flex-1 truncate">{nombre}</span>
      <span className="tabular-nums">{fmtPesos(valor)}</span>
    </p>
  );
}

function Cifra({ nombre, valor, marca }: { nombre: string; valor: string; marca?: boolean }) {
  return (
    <div className="rounded-lg border border-border px-3 py-2">
      <p className="text-[11px] text-muted-foreground">{nombre}</p>
      <p className="truncate text-sm font-bold tabular-nums">
        {valor}
        {marca && <span className="ml-0.5 text-amber-600">*</span>}
      </p>
    </div>
  );
}

function Chequeo({ ok, texto }: { ok: boolean; texto: string }) {
  return (
    <p className={cn('flex items-center gap-2 text-xs font-medium', ok ? 'text-emerald-700' : 'text-amber-700')}>
      <span className={cn('flex size-4 items-center justify-center rounded-full', ok ? 'bg-emerald-500 text-white' : 'bg-amber-100')}>{ok ? <Check className="size-3" /> : <Minus className="size-3" />}</span>
      {texto}
    </p>
  );
}

/** Panel lateral con las tarifas de la liquidación (se guardan solas). */
function TarifasPanel({ proveedor, b, editable, n, onCambiar, onCerrar }: { proveedor: string; b: Borrador; editable: boolean; n: number; onCambiar: (t: Tarifas) => void; onCerrar: () => void }) {
  const cfg = useConfigProveedor(proveedor).data?.efectivo;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCerrar]);
  const distintas = cfg && TARIFAS.some((k) => cfg[k] !== b.tarifas[k]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div role="dialog" aria-modal aria-label="Tarifas de la liquidación" className="flex h-full w-full max-w-sm flex-col border-l border-border bg-card shadow-2xl">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          <SlidersHorizontal className="size-5 text-primary" />
          <h2 className="flex-1 text-base font-semibold">Tarifas</h2>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </div>
        <div className="scrollbar-app flex-1 space-y-4 overflow-y-auto p-5">
          <p className="text-xs text-muted-foreground">Gastos y recuperaciones de esta liquidación ({n} animales). {editable ? 'Los cambios se guardan solos y el comprobante se recalcula al instante.' : ''}</p>
          {(Object.keys(NOMBRE_TARIFA) as Tarifa[]).map((k) => (
            <div key={k}>
              <p className="mb-1 text-xs font-semibold text-muted-foreground">{NOMBRE_TARIFA[k].label}</p>
              {editable ? <NumeroInput value={b.tarifas[k]} decimales={NOMBRE_TARIFA[k].dec} prefijo={NOMBRE_TARIFA[k].unidad === '$' ? '$' : undefined} sufijo={NOMBRE_TARIFA[k].unidad === 'kg' ? 'kg' : undefined} onChange={(v) => onCambiar({ ...b.tarifas, [k]: v ?? 0 })} /> : <Valor texto={NOMBRE_TARIFA[k].unidad === '$' ? fmtPesos(b.tarifas[k]).slice(1) : fmtNum(b.tarifas[k])} prefijo={NOMBRE_TARIFA[k].unidad === '$' ? '$' : undefined} sufijo={NOMBRE_TARIFA[k].unidad === 'kg' ? 'kg' : undefined} pequeno />}
            </div>
          ))}
        </div>
        {editable && cfg && (
          <div className="border-t border-border p-4">
            <Button type="button" variant="outline" className="w-full" disabled={!distintas} onClick={() => onCambiar(Object.fromEntries(TARIFAS.map((k) => [k, cfg[k]])) as unknown as Tarifas)}>
              <RotateCcw /> {distintas ? 'Volver a las tarifas del proveedor' : 'Son las tarifas del proveedor'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── Detalle (pestañas) ───────────────────────── */

const DESTINO: Record<Destino['tipo'], { label: string }> = {
  desposte: { label: 'Desposte' },
  frio: { label: 'Despacho frío' },
  caliente: { label: 'Despacho caliente' },
  posta: { label: 'Despacho posta' },
  inventario: { label: 'En inventario' },
};
const MEDIA: Record<string, string> = { cizq: '½ izq.', cder: '½ der.' };

/** Detalle del destino: la OP del desposte, el cliente (y tienda) del despacho o la bodega. */
const detalleDestino = (d: Destino) =>
  d.tipo === 'desposte' ? `${d.documento}${d.ops.length ? ` - ${d.ops.join(', ')}` : ''}${d.cliente ? ` · ${d.cliente}` : ''}` : d.tipo === 'inventario' ? d.bodega || d.cliente || 'Sin ubicar' : [d.documento, d.cliente, d.tienda].filter(Boolean).join(' · ');

/** Destinos de un animal agrupados: si las dos medias van al mismo lugar se muestra una sola vez. */
function gruposDestino(destinos: Destino[] | undefined) {
  const grupos = new Map<string, { d: Destino; piezas: string[] }>();
  for (const d of destinos ?? []) {
    const k = `${d.tipo}|${detalleDestino(d)}`;
    if (!grupos.has(k)) grupos.set(k, { d, piezas: [] });
    grupos.get(k)!.piezas.push(d.pieza);
  }
  return [...grupos.values()];
}

/** Columna Destino (qué se hizo) u Orden (a dónde: OP, despacho, bodega), una línea por grupo de medias. */
function CeldaDestino({ destinos, campo }: { destinos?: Destino[]; campo: 'destino' | 'orden' }) {
  const grupos = gruposDestino(destinos);
  if (!grupos.length) return <span className="text-muted-foreground">—</span>;
  const varios = grupos.length > 1;
  return (
    <div className="flex min-w-0 flex-col">
      {grupos.map(({ d, piezas }) => {
        const titulo = `${DESTINO[d.tipo].label}${d.documento ? ` · ${d.documento}` : ''}${d.ops.length ? ` → ${d.ops.join(', ')}` : ''}${d.cliente ? ` · ${d.cliente}` : ''}${d.tienda ? ` · ${d.tienda}` : ''}${d.bodega ? ` · ${d.bodega}` : ''}`;
        return (
          <span key={`${d.tipo}${piezas.join()}`} className="truncate text-xs" title={titulo}>
            {campo === 'destino' ? (
              <>
                {varios && <span className="mr-1 font-semibold text-muted-foreground">{piezas.map((p) => MEDIA[p] ?? p).join(' ')}</span>}
                {DESTINO[d.tipo].label}
              </>
            ) : (
              detalleDestino(d)
            )}
          </span>
        );
      })}
    </div>
  );
}
function Canales({ lotes, destinos }: { lotes: LoteVista[]; destinos: Record<string, Destino[]> }) {
  return (
    <div className="scrollbar-app max-h-[36rem] overflow-y-auto">
      <table className="w-full table-fixed text-sm">
        <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground shadow-[0_1px_0_var(--color-border)]">
          <tr className="[&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold [&>th]:whitespace-nowrap sm:[&>th]:px-3">
            <th className="w-14">Turno</th>
            <th className="w-24">Código</th>
            <th className="hidden w-20 md:table-cell">Tipo</th>
            <th className="hidden text-right sm:table-cell">Pie kg</th>
            <th className="text-right">Caliente kg</th>
            <th className="hidden text-right sm:table-cell">
              Frío kg<span className="inline-block w-3" />
            </th>
            <th className="hidden text-right xl:table-cell">Piel kg</th>
            <th className="hidden text-right md:table-cell">Rend.</th>
            <th className="text-right">Costo canal</th>
            <th className="hidden text-right lg:table-cell">$/kg caliente</th>
            <th className="hidden text-right xl:table-cell">$/kg frío</th>
            <th className="w-[8%] pl-5!">Destino</th>
            <th className="w-[23%]">Orden</th>
          </tr>
        </thead>
        {lotes.map((x) => (
          <tbody key={x.id} className="divide-y divide-border/70">
            <tr className="bg-muted/40 text-xs">
              <td colSpan={13} className="px-3 py-1.5">
                <span className="font-semibold">
                  OB{x.reference} · {x.calculo.n} animales · {fmtPesos(x.calculo.costo)}
                </span>
              </td>
            </tr>
            {x.calculo.animales.map((a) => (
              <tr key={a.id} className="tabular-nums hover:bg-accent/40 [&>td]:px-2 [&>td]:py-1.5 [&>td]:whitespace-nowrap sm:[&>td]:px-3">
                <td className="font-semibold">{a.turno ?? '—'}</td>
                <td>{a.codigo ?? '—'}</td>
                <td className="hidden text-xs md:table-cell">{a.tipo}</td>
                <td className="hidden text-right sm:table-cell">{fmtNum(a.pesoPieKg)}</td>
                <td className="text-right">{fmtNum(a.calienteKg)}</td>
                <td className="hidden text-right sm:table-cell">
                  {fmtNum(a.frioKg)}
                  <span title={a.frioEstimado ? 'Peso frío estimado' : undefined} className="inline-block w-3 text-left text-amber-600">
                    {a.frioEstimado ? '*' : ''}
                  </span>
                </td>
                <td className="hidden text-right xl:table-cell">{fmtNum(a.pielKg)}</td>
                <td className="hidden text-right md:table-cell">{fmtPct(a.rendimiento)}</td>
                <td className="text-right font-semibold">{fmtPesos(a.costoCanal)}</td>
                <td className="hidden text-right lg:table-cell">{fmtPesos(a.costoKgCaliente)}</td>
                <td className="hidden text-right xl:table-cell">{fmtPesos(a.costoKgFrio)}</td>
                <td className="pl-5!">
                  <CeldaDestino destinos={destinos[a.id]} campo="destino" />
                </td>
                <td>
                  <CeldaDestino destinos={destinos[a.id]} campo="orden" />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
function Indicadores({ t }: { t: TotalesLiquidacion }) {
  const bruto = (t.compra ?? 0) + t.gastos;
  return (
    <div className="grid gap-6 p-5 lg:grid-cols-3">
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Rendimiento en canal caliente</h3>
        <Barra nombre="Sobre la base de compra" valor={t.rendimiento} max={0.7} />
        <Barra nombre="Sobre el peso en finca" valor={t.rendimientoFinca} max={0.7} />
        <Barra nombre="Sobre el peso en planta" valor={t.rendimientoPlanta} max={0.7} />
      </div>
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Mermas</h3>
        <Barra nombre="Viaje (finca → planta)" valor={t.mermaViaje} max={0.1} extra={t.mermaViajeKg != null ? fmtKg(t.mermaViajeKg) : undefined} tono="bg-amber-500" />
        <Barra nombre="Frío (caliente → frío)" valor={t.mermaFrio} max={0.05} extra={t.mermaFrioKg != null ? fmtKg(t.mermaFrioKg) : undefined} tono="bg-sky-500" />
        <div className="grid grid-cols-3 gap-2 pt-2">
          <Cifra nombre="Prom. finca" valor={fmtKg(t.promedioFincaKg)} />
          <Cifra nombre="Prom. planta" valor={fmtKg(t.promedioPlantaKg)} />
          <Cifra nombre="Prom. canal" valor={fmtKg(t.promedioCalienteKg)} />
        </div>
      </div>
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">¿Cómo se forma el costo?</h3>
        <Barra nombre="Compra" valor={bruto ? (t.compra ?? 0) / bruto : null} max={1} extra={fmtPesos(t.compra)} />
        <Barra nombre="Gastos" valor={bruto ? t.gastos / bruto : null} max={1} extra={fmtPesos(t.gastos)} tono="bg-amber-500" />
        <Barra nombre="Recuperaciones (se restan)" valor={bruto ? t.recuperaciones / bruto : null} max={1} extra={`− ${fmtPesos(t.recuperaciones)}`} tono="bg-emerald-500" />
        <p className="pt-1 text-xs text-muted-foreground">Porcentajes sobre compra + gastos.</p>
      </div>
    </div>
  );
}

function Barra({ nombre, valor, max, extra, tono = 'bg-primary' }: { nombre: string; valor: number | null; max: number; extra?: string; tono?: string }) {
  return (
    <div>
      <div className="flex items-baseline gap-2 text-xs">
        <span className="flex-1 text-muted-foreground">{nombre}</span>
        {extra && <span className="text-muted-foreground tabular-nums">{extra}</span>}
        <span className="w-14 text-right text-sm font-bold tabular-nums">{fmtPct(valor)}</span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full transition-all duration-500', tono)} style={{ width: `${valor == null ? 0 : Math.min(100, (valor / max) * 100)}%` }} />
      </div>
    </div>
  );
}

const ICONO_ACCION: Record<string, React.ComponentType<{ className?: string }>> = { crear: Plus, editar: Pencil, agregar: Plus, quitar: Minus, liquidar: Lock, reabrir: RotateCcw, siesa: CloudUpload, siesa_error: CircleAlert, eliminar: Trash2 };

function Bitacora({ l }: { l: Liquidacion }) {
  return (
    <ol className="relative p-5 pl-12">
      <span className="absolute top-6 bottom-6 left-[1.6rem] w-px bg-border" />
      {l.bitacora.map((r) => {
        const Icono = ICONO_ACCION[r.accion] ?? History;
        return (
          <li key={r.id} className="relative pb-4 last:pb-0">
            <span className={cn('absolute top-0 -left-[2.05rem] flex size-6 items-center justify-center rounded-full border bg-card', r.accion === 'liquidar' ? 'border-emerald-400 text-emerald-600' : r.accion === 'siesa' ? 'border-sky-400 text-sky-600' : r.accion === 'siesa_error' ? 'border-destructive text-destructive' : 'border-border text-muted-foreground')}>
              <Icono className="size-3.5" />
            </span>
            <p className="text-sm">{r.detalle}</p>
            {r.motivo && <p className="text-xs text-muted-foreground">Motivo: {r.motivo}</p>}
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {fmtFechaHora(r.fecha)} · {r.usuario}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

/* ───────────────────────── Diálogos ───────────────────────── */

function Modal({ titulo, icono, onCerrar, children, ancho = 'max-w-lg' }: { titulo: string; icono: React.ReactNode; onCerrar: () => void; children: React.ReactNode; ancho?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCerrar]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div role="dialog" aria-modal aria-label={titulo} className={cn('scrollbar-app max-h-full w-full overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-2xl', ancho)}>
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">{icono}</span>
          <h2 className="min-w-0 flex-1 pt-2 text-base font-semibold">{titulo}</h2>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function MotivoDialog({ titulo, descripcion, accion, destructiva, sinMotivo, onCerrar, onConfirmar }: { titulo: string; descripcion: React.ReactNode; accion: string; destructiva?: boolean; sinMotivo?: boolean; onCerrar: () => void; onConfirmar: (motivo: string) => Promise<string | null> }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const valido = sinMotivo || motivo.trim().length >= 5;
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valido || enviando) return;
    setEnviando(true);
    setError(null);
    const err = await onConfirmar(motivo.trim());
    setEnviando(false);
    if (err) setError(err);
    else onCerrar();
  };
  return (
    <Modal titulo={titulo} icono={destructiva ? <Trash2 className="size-5" /> : <Lock className="size-5" />} onCerrar={() => !enviando && onCerrar()}>
      <form onSubmit={enviar}>
        <p className="mt-3 text-sm text-muted-foreground">{descripcion}</p>
        {!sinMotivo && (
          <>
            <label htmlFor="lq-motivo" className="mt-4 block text-xs font-semibold text-muted-foreground">
              Motivo
            </label>
            <textarea id="lq-motivo" autoFocus rows={3} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value.toUpperCase())} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" />
          </>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" variant={destructiva ? 'destructive' : 'default'} disabled={!valido || enviando} autoFocus={sinMotivo}>
            {enviando && <LoaderCircle className="animate-spin" />} {accion}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SiesaDialog({ l, onCerrar, onEnviar, onValidar }: { l: Liquidacion; onCerrar: () => void; onEnviar: (datos: EnvioSiesa) => Promise<string | null>; onValidar: (datos: EnvioSiesa) => Promise<ValidacionSiesa> }) {
  const previa = usePreviaSiesa(l.id, true);
  const [destino, setDestino] = useState<{ fecha: string; empresa: string; co: string; bodega: string } | null>(null);
  const [documento, setDocumento] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [validacion, setValidacion] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<null | 'validar' | 'enviar' | 'manual'>(null);
  useEffect(() => {
    if (previa.data && !destino) setDestino({ fecha: previa.data.destino.fecha, empresa: String(previa.data.destino.empresa), co: previa.data.destino.co, bodega: previa.data.destino.bodega });
  }, [previa.data, destino]);
  const p = previa.data;
  const datos = (): EnvioSiesa => ({ fecha: destino?.fecha, empresa: Number(destino?.empresa) || undefined, co: destino?.co.trim() || undefined, bodega: destino?.bodega.trim() || undefined });
  const destinoOk = !!destino && /^\d{4}-\d{2}-\d{2}$/.test(destino.fecha) && Number(destino.empresa) > 0 && !!destino.co.trim() && !!destino.bodega.trim();
  const listo = !!p?.configurado && destinoOk && !p.sinReferencia.length;
  const cambiar = (k: 'fecha' | 'empresa' | 'co' | 'bodega', v: string) => {
    setDestino((d) => (d ? { ...d, [k]: v } : d));
    setValidacion(null);
  };
  const validar = async () => {
    setEnviando('validar');
    setError(null);
    setValidacion(null);
    try {
      const r = await onValidar(datos());
      setValidacion(`SIESA validó ${r.canales} canales: lotes — ${r.lotes}; canales — ${r.movimientos}`);
    } catch (err) {
      setError(mensajeError(err, 'SIESA no validó los datos.'));
    }
    setEnviando(null);
  };
  const enviar = async (d: EnvioSiesa, tipo: 'enviar' | 'manual') => {
    setEnviando(tipo);
    setError(null);
    const err = await onEnviar(d);
    setEnviando(null);
    if (err) setError(err);
    else onCerrar();
  };
  const campo = 'h-10 font-medium';
  return (
    <Modal titulo={`Cargar ${l.codigo} a SIESA`} icono={<CloudUpload className="size-5" />} onCerrar={() => !enviando && onCerrar()} ancho="max-w-3xl">
      <p className="mt-3 text-sm text-muted-foreground">
        Se envía a SIESA un lote por canal y después cada canal con su <b className="text-foreground">peso en frío</b> y su <b className="text-foreground">costo total</b>. Al cargarla queda en <b className="text-foreground">Cargado a SIESA</b> y ya no se puede reabrir.
      </p>
      {previa.isLoading || !destino ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Preparando los datos…</p>
      ) : previa.isError || !p ? (
        <p className="mt-4 text-sm font-medium text-destructive">{mensajeError(previa.error, 'No se pudieron preparar los datos para SIESA.')}</p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Fecha
              <Input type="date" value={destino.fecha} onChange={(e) => cambiar('fecha', e.target.value)} className={campo} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Empresa
              <Input inputMode="numeric" value={destino.empresa} maxLength={3} onChange={(e) => cambiar('empresa', e.target.value.replace(/\D/g, ''))} className={campo} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Centro de operación
              <Input value={destino.co} maxLength={10} onChange={(e) => cambiar('co', e.target.value.trim())} className={campo} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Bodega
              <Input value={destino.bodega} maxLength={15} onChange={(e) => cambiar('bodega', e.target.value.trim())} className={campo} />
            </label>
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-border">
            <div className="scrollbar-app max-h-64 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Lote</th>
                    <th className="px-3 py-2 text-left font-semibold">Tipo</th>
                    <th className="px-3 py-2 text-left font-semibold">Referencia</th>
                    <th className="px-3 py-2 text-right font-semibold">Peso frío</th>
                    <th className="px-3 py-2 text-right font-semibold">Costo total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {p.canales.map((c) => (
                    <tr key={c.lote} className={cn(!c.referencia && 'bg-red-50')}>
                      <td className="px-3 py-1.5 font-mono font-semibold">{c.lote}</td>
                      <td className="px-3 py-1.5">{c.tipo || '—'}</td>
                      <td className="px-3 py-1.5 font-mono">{c.referencia ?? <span className="font-sans font-semibold text-destructive">Sin referencia</span>}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fmtKg(c.pesoKg)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fmtPesos(c.costoTotal)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="sticky bottom-0 bg-muted/90 text-sm font-semibold">
                  <tr>
                    <td className="px-3 py-2" colSpan={3}>{p.totales.canales} canales</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtKg(p.totales.pesoKg)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtPesos(p.totales.costoTotal)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
          {p.sinReferencia.length > 0 && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
              No hay referencia de SIESA para {p.sinReferencia.join(', ')}. Solo hay referencias para novilla, novillo, toro y vaca.
            </p>
          )}

          {p.configurado ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="h-11" onClick={() => void validar()} disabled={!listo || !!enviando}>
                {enviando === 'validar' ? <LoaderCircle className="animate-spin" /> : <Check />} Validar con SIESA
              </Button>
              <Button type="button" className="h-11 flex-1" onClick={() => void enviar(datos(), 'enviar')} disabled={!listo || !!enviando}>
                {enviando === 'enviar' ? <LoaderCircle className="animate-spin" /> : <CloudUpload />} Cargar {p.totales.canales} canales a SIESA
              </Button>
            </div>
          ) : (
            <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">La conexión directa con SIESA aún no está configurada en el servidor (SIESA_INVENTARIO_TOKEN). Si ya la cargaste en SIESA, registra el número del documento.</p>
          )}
          {validacion && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{validacion}</p>}
        </>
      )}
      <form
        className="mt-4 flex flex-wrap items-end gap-2 border-t border-border pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (documento.trim()) void enviar({ documento: documento.trim() }, 'manual');
        }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor="lq-doc" className="text-xs font-semibold text-muted-foreground">
            {p?.configurado ? 'O registra una carga hecha a mano · documento SIESA' : 'Documento SIESA'}
          </label>
          <Input id="lq-doc" value={documento} maxLength={60} onChange={(e) => setDocumento(e.target.value.toUpperCase())} placeholder="P. EJ. LGA-000123" />
        </div>
        <Button type="submit" variant={p?.configurado ? 'outline' : 'default'} disabled={!documento.trim() || !!enviando}>
          {enviando === 'manual' && <LoaderCircle className="animate-spin" />} Registrar
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </Modal>
  );
}
function AgregarOrdenesDialog({ l, onCerrar, onAgregar }: { l: Liquidacion; onCerrar: () => void; onAgregar: (ids: string[]) => Promise<string | null> }) {
  const { data, isLoading } = useBandeja('', '');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ordenes = (data?.ordenes ?? []).filter((o) => normalizar(o.proveedor) === normalizar(l.proveedor));
  const enviar = async () => {
    setEnviando(true);
    const err = await onAgregar([...sel]);
    setEnviando(false);
    if (err) setError(err);
    else onCerrar();
  };
  return (
    <Modal titulo={`Agregar órdenes de ${l.proveedor}`} icono={<Plus className="size-5" />} onCerrar={() => !enviando && onCerrar()} ancho="max-w-2xl">
      {isLoading ? (
        <div className="flex h-32 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      ) : ordenes.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No hay más órdenes de este proveedor por liquidar.</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {ordenes.map((o) => {
            const marcada = sel.has(o.id);
            return (
              <li key={o.id}>
                <button type="button" onClick={() => setSel((s) => (s.has(o.id) ? new Set([...s].filter((x) => x !== o.id)) : new Set([...s, o.id])))} className={cn('flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm tabular-nums transition-colors', marcada ? 'border-primary/50 bg-primary/5' : 'border-border hover:bg-accent/50')}>
                  <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md border', marcada ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>{marcada && <Check className="size-3.5" />}</span>
                  <span className="w-16 font-semibold">OB{o.reference}</span>
                  <span className="w-24 text-muted-foreground">{fmtDia(o.date)}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{o.guias.join(', ')}</span>
                  <span>{o.animales} anim.</span>
                  <span className="w-24 text-right">{fmtKg(o.kgCanal)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCerrar} disabled={enviando}>
          Cancelar
        </Button>
        <Button type="button" onClick={() => void enviar()} disabled={!sel.size || enviando}>
          {enviando && <LoaderCircle className="animate-spin" />} Agregar {sel.size || ''}
        </Button>
      </div>
    </Modal>
  );
}
