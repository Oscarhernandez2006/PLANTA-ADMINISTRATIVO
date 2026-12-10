import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Barcode, ChevronLeft, ChevronRight, LoaderCircle, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { ConfirmarPinDialog } from '@/components/ui/confirmar-pin-dialog';
import { EtiquetaPreview } from '@/components/EtiquetaPreview';
import { formatPieza, type EtiquetaDesposteDatos } from '@/components/etiqueta-desposte-geometria';
import { PrecintoPreview, type DatosPrecinto } from '@/components/PrecintoPreview';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useTrazabilidadAnimal, type TrazabilidadAnimal } from '@/features/informes/api';
import { ES_CODIGO_ETIQUETA, useBuscarEtiqueta, useEliminarCanastilla, useEliminarEtiqueta, useTrazabilidadEtiqueta, type BusquedaEtiqueta, type CanalOrigen, type EstadoEtiqueta, type TrazabilidadEtiqueta } from './api';

/* 07 Embalaje → 07.2 Consultar etiqueta. Se pistolea o digita el código de barras/QR de una
 * etiqueta (o de una canastilla, que lista sus piezas) y se muestra la etiqueta tal como se
 * imprimió con toda su trazabilidad: la misma información del modal de la estación —estado,
 * rotulado, canales y animales de origen con sus precintos, OP/OD, OT/OC, traslados, despacho,
 * pre-orden, guía y remisión— en formato de página y solo lectura. */

const kg = (n: number | null | undefined, dec = 2) => (n == null ? '—' : `${n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`);
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const fmtDia = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', timeZone: 'America/Bogota' }).format(new Date(iso)).replace('.', '');
const fmtFechaHora = (iso: string) => `${fmtDia(iso)} · ${fmtHora(iso)}`;
const ESTADO_CLASE: Record<EstadoEtiqueta, string> = {
  disponible: 'bg-emerald-600 text-white',
  en_proceso: 'bg-amber-400 text-amber-950',
  transformada: 'bg-violet-600 text-white',
  en_despacho: 'bg-sky-100 text-sky-900 ring-1 ring-sky-400',
  despachada: 'bg-sky-600 text-white',
  eliminada: 'bg-red-600 text-white',
};
const ESTADO_ORDEN: Record<string, string> = { activo: 'Abierta', inactivo: 'Cerrada', facturado: 'Cerrada' };
const TIPO_DC: Record<string, string> = { caliente: 'Canal caliente', frio: 'Canal fría', posta: 'Posta' };
const ESTADO_PICKING: Record<string, string> = { en_curso: 'En curso', terminado: 'Terminada' };
const NOMBRE_PIEZA: Record<CanalOrigen['pieza'], string> = { canal: 'Canal completa', cizq: 'Media izq.', cder: 'Media der.' };

export function ConsultarEtiquetaPage() {
  const [params, setParams] = useSearchParams();
  const codigo = params.get('codigo') ?? '';
  const id = params.get('id');
  const [texto, setTexto] = useState(codigo);
  const busqueda = useBuscarEtiqueta(codigo);
  const valido = ES_CODIGO_ETIQUETA.test(texto.replace(/\s/g, ''));

  useEffect(() => setTexto(codigo), [codigo]);
  // Etiqueta suelta: se abre de una vez. Paquete en canastilla: se muestra la canastilla con ese
  // paquete ya elegido. Canastilla pistoleada: se elige la pieza.
  useEffect(() => {
    const b = busqueda.data;
    if (!b || id) return;
    // La API completa un código digitado corto (OP41C3 → OP41C0003): la URL queda con el completo.
    if (b.codigo !== codigo) return setParams({ codigo: b.codigo }, { replace: true });
    const abrir = b.piezaId ?? (b.tipo !== 'canastilla' && b.piezas.length === 1 ? b.piezas[0].id : null);
    if (abrir) setParams({ codigo, id: abrir }, { replace: true });
  }, [busqueda.data, codigo, id, setParams]);

  const buscar = (e: React.FormEvent) => {
    e.preventDefault();
    const c = texto.replace(/\s/g, '').toUpperCase();
    if (ES_CODIGO_ETIQUETA.test(c)) setParams({ codigo: c });
  };
  const esCanastilla = busqueda.data?.tipo === 'canastilla' && busqueda.data.codigo === codigo;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Search className="size-6" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">Embalaje</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Consultar etiqueta</h1>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form onSubmit={buscar} className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Barcode className="size-3.5" /> Código de barras / QR
            </span>
            <Input value={texto} onChange={(e) => setTexto(e.target.value.toUpperCase().replace(/[^0-9A-Z\s]/g, '').slice(0, 16))} autoFocus placeholder="Ej. OP110001" aria-describedby="ayuda-etiqueta" className="w-full font-mono text-base tracking-wider sm:w-60" onFocus={(e) => e.target.select()} />
          </label>
          <Button type="submit" disabled={!valido || busqueda.isFetching} className="h-9">
            {busqueda.isFetching ? <LoaderCircle className="animate-spin" /> : <Search />}
            Buscar
          </Button>
          <p id="ayuda-etiqueta" className="basis-full text-xs text-muted-foreground">
            Pistolea la etiqueta de una pieza (desposte o acondicionamiento) o la de una canastilla; de la canastilla se elige la pieza que se quiere ver.
          </p>
        </form>
      </Card>

      {busqueda.isError && (
        <Card className="px-5 py-6 text-sm text-destructive" role="alert">
          {mensajeError(busqueda.error, 'No se pudo buscar la etiqueta.')}
        </Card>
      )}

      {esCanastilla && busqueda.data && <PiezasCanastilla b={busqueda.data} seleccionada={id} onElegir={(pid) => setParams({ codigo, id: pid })} />}

      {id && <HojaDeVida id={id} />}
    </div>
  );
}

function PiezasCanastilla({ b, seleccionada, onElegir }: { b: BusquedaEtiqueta; seleccionada: string | null; onElegir: (id: string) => void }) {
  const c = b.canastilla!;
  const puede = usePuede('/embalaje/consultar-etiqueta');
  const [eliminando, setEliminando] = useState(false);
  const vivas = b.piezas.filter((p) => !p.eliminada);
  const activas = vivas.length;
  const elegida = b.piezas.find((p) => p.id === seleccionada) ?? null;
  // Con una pieza elegida la lista se pliega para dejar la hoja de vida arriba.
  const [abierta, setAbierta] = useState(!elegida);
  useEffect(() => setAbierta(!elegida), [elegida]);
  return (
    <Card className="overflow-hidden">
      <EliminarCanastilla
        abierto={eliminando}
        onCerrar={() => setEliminando(false)}
        canastilla={{ id: c.id, numero: c.numero, codigo: c.codigo, piezas: activas, netoKg: vivas.reduce((s, p) => s + p.netoKg, 0), productoCodigo: c.productoCodigo, productoNombre: c.productoNombre }}
      />
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">
          Canastilla {c.numero} · {c.orden} · {c.productoCodigo} - {c.productoNombre}
        </h2>
        <p className="text-xs text-muted-foreground">
          {c.codigo && c.codigo !== b.codigo ? <>Canastilla {c.codigo} (pistoleaste el paquete {b.codigo})</> : <>Código {b.codigo}</>}
          {!c.cerrada && <span className="font-semibold text-amber-700"> · canastilla abierta (no cuenta en inventario)</span>} · {activas} piezas en inventario de {b.piezas.length}.{' '}
          {elegida ? `Viendo la pieza ${formatPieza(elegida.pieza)} (${elegida.codigo ?? '—'}).` : 'Elige la pieza que quieres ver.'}
        </p>
        <div className="ml-auto flex items-center gap-3">
          {elegida && (
            <button type="button" onClick={() => setAbierta((v) => !v)} className="text-xs font-medium text-primary underline-offset-2 hover:underline">
              {abierta ? 'Ocultar piezas' : 'Elegir otra pieza'}
            </button>
          )}
          {activas > 0 && puede('eliminar') && (
            <Button type="button" variant="outline" size="sm" onClick={() => setEliminando(true)} className="border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800">
              <Trash2 /> Eliminar canastilla del inventario
            </Button>
          )}
        </div>
      </div>
      {abierta && (
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">Pieza</th>
            <th className="px-4 py-2 font-medium">Código</th>
            <th className="px-4 py-2 text-right font-medium">Neto</th>
            <th className="px-4 py-2 font-medium">Estado</th>
          </tr>
        </thead>
        <tbody>
          {b.piezas.map((p) => (
            <tr key={p.id} onClick={() => onElegir(p.id)} className={cn('cursor-pointer border-t border-border hover:bg-muted/40', seleccionada === p.id && 'bg-primary/5', p.eliminada && 'text-muted-foreground')} aria-selected={seleccionada === p.id}>
              <td className="px-4 py-2 font-semibold">{formatPieza(p.pieza)}</td>
              <td className="px-4 py-2 font-mono">{p.codigo ?? '—'}</td>
              <td className="px-4 py-2 text-right tabular-nums">{kg(p.netoKg)}</td>
              <td className="px-4 py-2">{p.eliminada ? <span className="text-destructive">Eliminada{p.eliminadaPor ? ` por ${p.eliminadaPor}` : ''}</span> : 'En inventario'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      )}
    </Card>
  );
}

/** Los mismos datos con que se imprimió, para que la ilustración sea idéntica a la etiqueta física. */
function datosEtiqueta(t: TrazabilidadEtiqueta): EtiquetaDesposteDatos {
  const e = t.etiqueta;
  return {
    tienda: e.tiendaCodigo,
    tiendaNombre: e.tiendaNombre,
    lote: t.acondicionamiento ? `OC${t.acondicionamiento.ocNumber}` : `OP${t.ordenesProduccion[0]?.opNumber ?? 0}`,
    productoCodigo: e.productoCodigo,
    productoNombre: e.productoNombre,
    empaque: e.empaque,
    pieza: e.pieza,
    netoKg: e.netoKg,
    sacrificio: e.fechaSacrificio,
    produccion: e.fechaEmpaque,
    vencimiento: e.fechaVencimiento ?? e.fechaEmpaque,
    conservacion: e.conservacion,
    temperatura: e.temperatura,
    ref: e.ref ?? '',
    codigo: e.codigo ?? undefined,
    diseno: e.diseno ?? undefined,
    ...(e.empaque === 'AL VACIO' ? { taraKg: e.taraKg } : {}),
  };
}

function diasVence(iso: string | null) {
  if (!iso) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.round((new Date(`${iso}T00:00:00`).getTime() - hoy.getTime()) / 86_400_000);
}

/** Canales del lote sin repetir pieza, y un registro por animal. */
function loteDe(t: TrazabilidadEtiqueta) {
  const vistas = new Set<string>();
  const canales = t.ordenesProduccion.flatMap((op) => op.canales.filter((c) => (vistas.has(c.piezaId) ? false : (vistas.add(c.piezaId), true))));
  const porEvento = new Map<string, CanalOrigen>();
  for (const c of canales) if (!porEvento.has(c.eventoId)) porEvento.set(c.eventoId, c);
  return { canales, animales: [...porEvento.values()] };
}


function Chip({ children }: { children: ReactNode }) {
  return <li className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">{children}</li>;
}

/** Modal de eliminación de la canastilla completa con PIN de supervisor: salen del inventario todos sus paquetes. */
function EliminarCanastilla({ canastilla: c, abierto, onCerrar, bloqueo }: { canastilla: { id: string; numero: number; codigo: string | null; piezas: number; netoKg: number | null; productoCodigo: string; productoNombre: string }; abierto: boolean; onCerrar: () => void; bloqueo?: string | null }) {
  const eliminar = useEliminarCanastilla(c.id);
  return (
    <ConfirmarPinDialog
      abierto={abierto}
      destructiva
      titulo={`Eliminar la canastilla ${c.numero}${c.codigo ? ` (${c.codigo})` : ''} del inventario`}
      accion={`Eliminar ${c.piezas} ${c.piezas === 1 ? 'paquete' : 'paquetes'}`}
      descripcion={
        bloqueo ?? (
          <>
            <p>
              <b className="text-foreground">{c.productoCodigo} - {c.productoNombre}</b> · {c.piezas} {c.piezas === 1 ? 'paquete' : 'paquetes'} · {kg(c.netoKg)}.
            </p>
            <p className="mt-1">El inventario se maneja por canastilla: salen todos sus paquetes a la vez. No se borran: cada uno seguirá con su hoja de vida, marcado como eliminado y con quién lo eliminó.</p>
          </>
        )
      }
      onCerrar={onCerrar}
      onConfirmar={async (pin) => {
        if (bloqueo) return bloqueo;
        try {
          await eliminar.mutateAsync(pin);
          return null;
        } catch (err) {
          return mensajeError(err, 'No se pudo eliminar la canastilla.');
        }
      }}
    />
  );
}

/** Modal de eliminación con PIN de supervisor. La etiqueta sale del inventario pero no del sistema. */
function EliminarEtiqueta({ t, abierto, onCerrar }: { t: TrazabilidadEtiqueta; abierto: boolean; onCerrar: () => void }) {
  const e = t.etiqueta;
  const eliminar = useEliminarEtiqueta(e.id);
  const bloqueo = t.despacho
    ? `Está en el despacho DC${t.despacho.dcNumber}: quítala del despacho antes de eliminarla.`
    : t.traslado
      ? `Ya se trasladó a proceso (OT${t.traslado.otNumber}): no se puede eliminar.`
      : null;
  // Paquete en canastilla: se elimina la canastilla completa, no paquete por paquete.
  if (e.canastilla) {
    return <EliminarCanastilla abierto={abierto} onCerrar={onCerrar} bloqueo={bloqueo} canastilla={{ ...e.canastilla, productoCodigo: e.productoCodigo, productoNombre: e.productoNombre }} />;
  }
  return (
    <ConfirmarPinDialog
      abierto={abierto}
      destructiva
      titulo={`Eliminar la etiqueta ${e.codigo ?? '—'} del inventario`}
      accion="Eliminar"
      descripcion={
        bloqueo ?? (
          <>
            <p>
              <b className="text-foreground">{e.productoCodigo} - {e.productoNombre}</b> · {kg(e.netoKg)}.
            </p>
            <p className="mt-1">Deja de contar en el inventario, pero no se borra: al consultarla seguirá con toda su hoja de vida, marcada como eliminada y con quién la eliminó.</p>
          </>
        )
      }
      onCerrar={onCerrar}
      onConfirmar={async (pin) => {
        if (bloqueo) return bloqueo;
        try {
          await eliminar.mutateAsync(pin);
          return null;
        } catch (err) {
          return mensajeError(err, 'No se pudo eliminar la etiqueta.');
        }
      }}
    />
  );
}

function Identidad({ t }: { t: TrazabilidadEtiqueta }) {
  const e = t.etiqueta;
  const puede = usePuede('/embalaje/consultar-etiqueta');
  const [eliminando, setEliminando] = useState(false);
  useEffect(() => setEliminando(false), [e.id]);
  const dias = diasVence(e.fechaVencimiento);
  const { animales, canales } = loteDe(t);
  const unica = t.origenes.length === 1 && !t.origenesSinCanal ? t.origenes[0] : null;
  const lote = t.acondicionamiento ? `OC${t.acondicionamiento.ocNumber} ← OT${t.acondicionamiento.otNumber}` : t.ordenesProduccion.map((o) => `OP${o.opNumber}`).join(', ');
  const kpis: { label: string; valor: string; detalle?: string; alerta?: boolean }[] = [
    { label: 'Peso neto', valor: kg(e.netoKg), detalle: `Bruto ${kg(e.brutoKg)} · tara ${kg(e.taraKg)}` },
    { label: 'Vencimiento', valor: e.fechaVencimiento ? fmtFecha(e.fechaVencimiento) : '—', detalle: dias == null ? undefined : dias < 0 ? `Vencida hace ${-dias} día(s)` : dias === 0 ? 'Vence hoy' : `Faltan ${dias} día(s)`, alerta: dias != null && dias <= 3 },
    { label: 'Lote', valor: lote, detalle: `Sacrificio ${fmtFecha(e.fechaSacrificio)} · empaque ${fmtFecha(e.fechaEmpaque)}` },
    { label: 'Canales de origen', valor: `${animales.length} animal(es)`, detalle: unica ? `Canal ${unica.posicion} de ${unica.totalCanales}${t.tipo === 'desposte' ? ` · pieza ${unica.piezaEnCanal} de ${unica.piezasPorCanal}` : ''}` : `${canales.length} pieza(s) · ${[...new Set(t.ordenesProduccion.map((o) => `OD${o.odNumber}`))].join(', ')}` },
  ];
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      {!e.anulada && <EliminarEtiqueta t={t} abierto={eliminando} onCerrar={() => setEliminando(false)} />}
      {e.anulada && (
        <div className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          <Trash2 className="mt-0.5 size-5 shrink-0" />
          <p>
            <span className="font-semibold">Etiqueta eliminada del inventario</span> {e.anuladaAt ? `el ${fmtFechaHora(e.anuladaAt)}` : ''} por {e.anuladaPor ?? '—'}. Ya no cuenta en el inventario; abajo se conserva toda su trazabilidad.
          </p>
        </div>
      )}
      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <p className="font-mono text-3xl font-semibold tracking-wider sm:text-4xl">{e.codigo ?? '—'}</p>
            <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', ESTADO_CLASE[t.estado.clave])}>{t.estado.texto}</span>
            {!e.anulada && puede('eliminar') && (
              <Button type="button" variant="outline" size="sm" onClick={() => setEliminando(true)} className="ml-auto border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800">
                <Trash2 /> {e.canastilla ? `Eliminar canastilla ${e.canastilla.numero} del inventario` : 'Eliminar del inventario'}
              </Button>
            )}
          </div>
          <p className="mt-1 text-base font-semibold">
            {e.productoCodigo} - {e.productoNombre}
          </p>
          <p className="text-sm text-muted-foreground">
            Pieza {formatPieza(e.pieza)} · etiquetada el {fmtFechaHora(e.createdAt)} por {e.operario}
            {e.estacion && ` · ${e.estacion}`}
          </p>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            <Chip>{t.tipo === 'desposte' ? 'Desposte' : 'Acondicionamiento'}</Chip>
            <Chip>
              Tienda {e.tiendaCodigo} - {e.tiendaNombre}
            </Chip>
            <Chip>{e.empaque}</Chip>
            <Chip>
              {e.conservacion} · {e.temperatura}
            </Chip>
            {e.bodega && <Chip>Bodega {e.bodega}</Chip>}
            {e.canastilla && <Chip>Canastilla {e.canastilla.numero}{e.canastilla.codigo ? ` · ${e.canastilla.codigo}` : ''}</Chip>}
            {e.ref && <Chip>Ref. {e.ref}</Chip>}
            {e.sobrante && <Chip>Sobrante</Chip>}
          </ul>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {kpis.map((k) => (
              <div key={k.label} className="rounded-lg bg-muted/50 px-3 py-2">
                <dt className="text-xs text-muted-foreground">{k.label}</dt>
                <dd className="text-sm font-semibold">{k.valor}</dd>
                {k.detalle && <dd className={cn('text-xs', k.alerta ? 'font-medium text-destructive' : 'text-muted-foreground')}>{k.detalle}</dd>}
              </div>
            ))}
          </dl>
        </div>
        <figure className="mx-auto w-56 md:mx-0">
          <EtiquetaPreview className="w-full drop-shadow-md" datos={datosEtiqueta(t)} />
          <figcaption className="mt-1 text-center text-[11px] text-muted-foreground">Así se imprimió la etiqueta</figcaption>
        </figure>
      </div>
    </Card>
  );
}


type Fase = 'beneficio' | 'desposte' | 'acondicionamiento' | 'logistica' | 'final';
type PasoHoja = { fase: Fase; titulo: string; at: string | null; operario?: string | null; datos?: [string, ReactNode][]; estado?: 'hecho' | 'pendiente' | 'sin_registro' | 'alerta'; extra?: ReactNode };

const FASES: { fase: Fase; titulo: string; descripcion: string }[] = [
  { fase: 'beneficio', titulo: 'Beneficio', descripcion: 'Del camión a la cava: el animal del que salió la pieza.' },
  { fase: 'desposte', titulo: 'Desposte', descripcion: 'Orden de producción, etiquetado y canastilla.' },
  { fase: 'acondicionamiento', titulo: 'Acondicionamiento', descripcion: 'Traslado de materia prima a sala y orden de acondicionamiento.' },
  { fase: 'logistica', titulo: 'Logística y despacho', descripcion: 'Bodegas, orden de despacho, pre-orden, guía y remisión.' },
  { fase: 'final', titulo: 'Situación actual', descripcion: '' },
];

function HojaDeVida({ id }: { id: string }) {
  const { data: t, isLoading, isError, error } = useTrazabilidadEtiqueta(id);
  const lote = useMemo(() => (t ? loteDe(t) : { canales: [], animales: [] }), [t]);
  const origenEventos = useMemo(() => new Set(t?.origenes.map((o) => o.eventoId) ?? []), [t]);
  const inicial = Math.max(0, lote.animales.findIndex((a) => origenEventos.has(a.eventoId)));
  const [sel, setSel] = useState(0);
  useEffect(() => setSel(inicial), [inicial, id]);
  if (isLoading)
    return (
      <div className="flex h-40 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    );
  if (isError || !t)
    return (
      <Card className="px-5 py-6 text-sm text-destructive" role="alert">
        {mensajeError(error, 'No se pudo cargar la trazabilidad de la etiqueta.')}
      </Card>
    );
  const i = Math.min(sel, Math.max(0, lote.animales.length - 1));
  return (
    <>
      <Identidad t={t} />
      <Hoja t={t} animales={lote.animales} i={i} onI={setSel} origenEventos={origenEventos} />
      <Origen t={t} canales={lote.canales} animales={lote.animales} i={i} onI={setSel} origenEventos={origenEventos} />
    </>
  );
}

function Datos({ filas }: { filas: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-[max-content_1fr]">
      {filas.map(([et, v], j) => (
        <div key={j} className="contents">
          <dt className="text-muted-foreground">{et}</dt>
          <dd className="min-w-0 break-words">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Pasos de la etiqueta después de impresa (desposte/acondicionamiento, logística y despacho). */
function pasosEtiqueta(t: TrazabilidadEtiqueta): PasoHoja[] {
  const e = t.etiqueta;
  const ac = t.acondicionamiento;
  const d = t.despacho;
  const faseRotulado: Fase = t.tipo === 'desposte' ? 'desposte' : 'acondicionamiento';
  const pasos: PasoHoja[] = [];

  for (const op of t.ordenesProduccion)
    pasos.push({
      fase: 'desposte',
      titulo: `Orden de producción OP${op.opNumber}`,
      at: null,
      operario: op.creadaPor,
      datos: [
        ['Fecha de proceso', fmtFecha(op.processDate)],
        ['Orden de despacho a sala', `OD${op.odNumber} · ${fmtFecha(op.odProcessDate)}`],
        ['Canales despostadas', op.canales.length],
        ['Estado', ESTADO_ORDEN[op.status] ?? op.status],
      ],
    });
  if (ac) {
    pasos.push({
      fase: 'desposte',
      titulo: 'Piezas de desposte que entraron al acondicionamiento',
      at: null,
      datos: [
        ['Etiquetas de origen', t.origenes.length + t.origenesSinCanal],
        ['Órdenes', t.ordenesProduccion.map((o) => `OP${o.opNumber}`).join(', ') || '—'],
        ['Kilos trasladados', kg(ac.entradas.reduce((s, x) => s + x.netoKg, 0))],
      ],
    });
    pasos.push({
      fase: 'acondicionamiento',
      titulo: `Traslado de M.P. (postas) a sala OT${ac.otNumber}`,
      at: null,
      datos: [
        ['Fecha', fmtFecha(ac.otProcessDate)],
        ['Productos trasladados', ac.entradas.length],
      ],
      extra: (
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer text-xs font-medium text-primary">Ver los {ac.entradas.length} productos trasladados</summary>
          <div className="mt-2 max-h-72 overflow-auto rounded-md border border-border">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted/80 text-left text-muted-foreground backdrop-blur">
                <tr>
                  <th className="px-2 py-1 font-medium">Código</th>
                  <th className="px-2 py-1 font-medium">Producto</th>
                  <th className="px-2 py-1 text-right font-medium">Unds</th>
                  <th className="px-2 py-1 text-right font-medium">Neto</th>
                  <th className="px-2 py-1 font-medium">Lote</th>
                </tr>
              </thead>
              <tbody>
                {ac.entradas.map((x, k) => (
                  <tr key={`${x.codigo}-${k}`} className="border-t border-border">
                    <td className="px-2 py-1 font-mono">{x.codigo}</td>
                    <td className="px-2 py-1">
                      {x.productoCodigo} - {x.productoNombre}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">{x.unds}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{kg(x.netoKg)}</td>
                    <td className="px-2 py-1">{x.opNumber ? `OP${x.opNumber}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ),
    });
    pasos.push({
      fase: 'acondicionamiento',
      titulo: `Orden de acondicionamiento OC${ac.ocNumber}`,
      at: null,
      operario: ac.creadaPor,
      datos: [
        ['Proceso', ac.proceso],
        ['Fecha de proceso', fmtFecha(ac.processDate)],
        ['Estado', ESTADO_ORDEN[ac.status] ?? ac.status],
      ],
    });
  }

  for (const h of t.historial) {
    const base = { at: h.at, operario: h.operario };
    switch (h.id) {
      case 'rotulado':
        pasos.push({
          fase: faseRotulado,
          titulo: h.accion,
          ...base,
          datos: [
            ['Producto', `${e.productoCodigo} - ${e.productoNombre}`],
            ['Pieza', formatPieza(e.pieza)],
            ['Bruto / tara', `${kg(e.brutoKg)} / ${kg(e.taraKg)}`],
            ['Neto', kg(e.netoKg)],
            ['Empaque', e.empaque],
            ['Conservación', `${e.conservacion} · ${e.temperatura}`],
            ['Tienda', `${e.tiendaCodigo} - ${e.tiendaNombre}`],
            ['F. sacrificio / empaque / vencimiento', `${fmtFecha(e.fechaSacrificio)} / ${fmtFecha(e.fechaEmpaque)} / ${e.fechaVencimiento ? fmtFecha(e.fechaVencimiento) : '—'}`],
            ['Estación', e.estacion ?? '—'],
            ...(e.canastilla ? ([['Canastilla', `N.º ${e.canastilla.numero}${e.canastilla.codigo ? ` · ${e.canastilla.codigo}` : ''}${e.canastilla.netoKg != null ? ` · ${kg(e.canastilla.netoKg)}` : ''}`]] as [string, ReactNode][]) : []),
            ...(e.bodega ? ([['Bodega', e.bodega]] as [string, ReactNode][]) : []),
            ...(e.sobrante ? ([['Observación', 'Sobrante']] as [string, ReactNode][]) : []),
          ],
        });
        break;
      case 'canastilla':
      case 'cierre-op':
        pasos.push({ fase: faseRotulado === 'desposte' || h.id === 'cierre-op' ? 'desposte' : 'acondicionamiento', titulo: h.accion, ...base });
        break;
      case 'traslado':
        pasos.push({
          fase: 'acondicionamiento',
          titulo: h.accion,
          ...base,
          datos: t.traslado ? [['Peso al trasladar', kg(t.traslado.netoKg)], ['Transformada en', t.traslado.transformadoOc ? `OC${t.traslado.transformadoOc}` : 'Pendiente']] : [],
        });
        break;
      case 'acondicionamiento':
        pasos.push({ fase: 'acondicionamiento', titulo: h.accion, ...base });
        break;
      case 'despacho':
        pasos.push({
          fase: 'logistica',
          titulo: h.accion,
          ...base,
          datos: d
            ? [
                ['Tipo de despacho', TIPO_DC[d.tipo] ?? d.tipo],
                ['Fecha de proceso', fmtFecha(d.processDate)],
                ['Orden creada por', d.creadaPor],
                ['Registrada como', d.comoCanastilla ? `canastilla ${d.codigo}` : `pieza ${d.codigo}`],
                ['Bruto / tara', `${kg(d.brutoKg)} / ${kg(d.taraKg)}`],
                ['Peso de despacho', kg(d.netoKg)],
                ['Diferencia vs. etiqueta', kg(e.netoKg - d.netoKg)],
                ['Cliente', `${d.cliente.razonSocial}${d.cliente.nit ? ` · NIT ${d.cliente.nit}` : ''}`],
                [d.destino.puntoEnvio ? 'Punto de envío' : 'Destino', `${d.destino.razonSocial}${d.destino.direccion ? ` · ${d.destino.direccion}` : ''}${d.destino.municipio ? ` · ${[d.destino.municipio, d.destino.departamento].filter(Boolean).join(' - ')}` : ''}${d.destino.telefono ? ` · Tel. ${d.destino.telefono}` : ''}`],
              ]
            : [],
        });
        if (d?.arrume)
          pasos.push({
            fase: 'logistica',
            titulo: 'Pesaje del arrume',
            at: d.arrume.at,
            operario: d.arrume.operario,
            datos: [
              ['Peso bruto arrume', kg(d.arrume.pesoBrutoKg)],
              ['Tara canastillas', kg(d.arrume.taraCanastillaKg)],
              ['Tara estiba', kg(d.arrume.taraEstibaKg)],
              ...(d.arrume.terminadoAt ? ([['Terminado', fmtFechaHora(d.arrume.terminadoAt)]] as [string, ReactNode][]) : []),
            ],
          });
        break;
      case 'picking': {
        const pk = d?.preorden;
        pasos.push({
          fase: 'logistica',
          titulo: h.accion,
          ...base,
          datos: pk
            ? [
                ['Orden de compra', pk.ocNumero ?? '—'],
                ['Tienda', pk.tienda ?? '—'],
                ['Estado', ESTADO_PICKING[pk.status] ?? pk.status],
                ['Código pistoleado', pk.codigo],
                ['Asignada a', pk.asignadoA ?? '—'],
                ['Pre-orden creada', `${fmtFechaHora(pk.creadaAt)} · ${pk.creadaPor}`],
                ...(pk.terminadoAt ? ([['Terminada', `${fmtFechaHora(pk.terminadoAt)}${pk.terminadoPor ? ` · ${pk.terminadoPor}` : ''}`]] as [string, ReactNode][]) : []),
              ]
            : [],
        });
        break;
      }
      case 'cierre-dc': {
        const g = d?.guia;
        pasos.push({
          fase: 'logistica',
          titulo: h.accion,
          ...base,
          datos: [
            ...(d?.remisionCodigo ? ([['Remisión', <span className="font-semibold">{d.remisionCodigo}</span>]] as [string, ReactNode][]) : []),
            ...(d?.tiendaRemision ? ([['Tienda de la remisión', d.tiendaRemision]] as [string, ReactNode][]) : []),
            ...(g
              ? ([
                  ['Guía de transporte', <span className="font-semibold">{g.codigo}</span>],
                  ['Fecha de la guía', g.fecha ? fmtFecha(g.fecha) : '—'],
                  ['Vehículo', `${g.tipoVehiculo ?? '—'}${g.placa ? ` · ${g.placa}` : ''}`],
                  ['Conductor', `${g.conductor ?? '—'}${g.cedula ? ` · C.C. ${g.cedula}` : ''}`],
                  ...(g.observacion ? [['Observación', g.observacion]] : []),
                ] as [string, ReactNode][])
              : ([['Guía de transporte', 'La orden se cerró sin guía de transporte.']] as [string, ReactNode][])),
          ],
        });
        break;
      }
      case 'anulacion':
        pasos.push({ fase: 'final', titulo: h.accion, ...base, estado: 'alerta', datos: [['Motivo', 'Eliminada del inventario con PIN de supervisor; la trazabilidad se conserva.']] });
        break;
      default:
        // Reimpresiones y traslados entre bodegas (TBB) llegan con id propio.
        pasos.push({ fase: h.accion.startsWith('Traslado entre bodegas') ? 'logistica' : faseRotulado, titulo: h.accion, ...base });
    }
  }

  if (!d && !t.traslado && !e.anulada)
    pasos.push({ fase: 'logistica', titulo: 'Despacho', at: null, estado: 'pendiente', datos: [['Situación', `Aún no ha salido en ninguna orden de despacho; sigue en inventario${e.bodega ? ` en ${e.bodega}` : ''}.`]] });
  if (d && !d.cerrada) pasos.push({ fase: 'logistica', titulo: `Cierre de despacho DC${d.dcNumber}`, at: null, estado: 'pendiente', datos: [['Situación', 'La orden sigue abierta; la guía y la remisión se asignan al cerrar.']] });
  pasos.push({ fase: 'final', titulo: t.estado.texto, at: null, estado: 'hecho', datos: [['Etiquetada', `${fmtFechaHora(e.createdAt)} · ${e.operario}`]] });

  const tiempo = (p: PasoHoja) => (p.at ? new Date(p.at).getTime() : Number.NEGATIVE_INFINITY);
  return FASES.flatMap((f) =>
    pasos
      .map((p, k) => ({ p, k }))
      .filter(({ p }) => p.fase === f.fase)
      // Las órdenes (sin hora) van primero y luego los movimientos en orden cronológico.
      .sort((a, b) => tiempo(a.p) - tiempo(b.p) || a.k - b.k)
      .map(({ p }) => p),
  );
}

function Hoja({ t, animales, i, onI, origenEventos }: { t: TrazabilidadEtiqueta; animales: CanalOrigen[]; i: number; onI: (i: number) => void; origenEventos: Set<string> }) {
  const a = animales[i] ?? null;
  const precinto = a?.piezasAnimal[0]?.precinto ?? a?.precinto ?? '';
  const animal = useTrazabilidadAnimal(precinto);
  const pasos = useMemo(() => pasosEtiqueta(t), [t]);
  const beneficio: PasoHoja[] = (animal.data?.pasos ?? []).map((p) => ({ fase: 'beneficio', titulo: p.etapa, at: p.at, operario: p.operario, estado: p.estado, datos: p.datos.map((x) => [x.etiqueta, x.valor] as [string, ReactNode]) }));
  const todos = [...beneficio, ...pasos];
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-sm font-semibold">Hoja de vida</h2>
      <p className="mb-4 text-xs text-muted-foreground">Todo lo que le pasó a esta pieza, desde la llegada del animal hasta hoy, con la hora y el operario de cada paso.</p>
      <div className="flex flex-col gap-6">
        {FASES.map((f) => {
          const lista = todos.filter((p) => p.fase === f.fase);
          if (!lista.length && f.fase !== 'beneficio') return null;
          return (
            <section key={f.fase}>
              <header className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-1.5">
                <h3 className="text-base font-semibold">{f.titulo}</h3>
                {f.descripcion && <p className="text-xs text-muted-foreground">{f.descripcion}</p>}
              </header>
              {f.fase === 'beneficio' && <AnimalDeOrigen t={t} animales={animales} i={i} onI={onI} origenEventos={origenEventos} animal={animal.data} cargando={animal.isFetching} error={animal.isError ? mensajeError(animal.error, 'No se pudo cargar el beneficio del animal.') : null} />}
              {lista.length > 0 && <LineaPasos pasos={lista} />}
            </section>
          );
        })}
      </div>
    </Card>
  );
}

function AnimalDeOrigen({ t, animales, i, onI, origenEventos, animal, cargando, error }: { t: TrazabilidadEtiqueta; animales: CanalOrigen[]; i: number; onI: (i: number) => void; origenEventos: Set<string>; animal: TrazabilidadAnimal | undefined; cargando: boolean; error: string | null }) {
  const a = animales[i] ?? null;
  if (!a) return <p className="mb-3 text-sm text-muted-foreground">La orden de producción no tiene canales registradas: no se puede mostrar el beneficio.</p>;
  const ir = (d: number) => onI((i + d + animales.length) % animales.length);
  const esOrigen = origenEventos.has(a.eventoId);
  const unica = t.origenes.length === 1 && !t.origenesSinCanal;
  const r = animal?.resumen;
  const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);
  return (
    <div className="mb-4 rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {animales.length > 1 && (
          <button type="button" onClick={() => ir(-1)} aria-label="Animal anterior" className="flex size-8 items-center justify-center rounded-lg hover:bg-accent">
            <ChevronLeft className="size-4" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {animal ? (
              <Link to={`/recibo-materia-prima/consultar-animal?codigo=${animal.codigo}`} className="font-mono text-primary underline-offset-2 hover:underline">
                {animal.codigo}
              </Link>
            ) : (
              <span className="font-mono">{a.piezasAnimal[0]?.precinto ?? a.precinto ?? '—'}</span>
            )}
            <span className="ml-2 font-normal text-muted-foreground">
              animal {i + 1} de {animales.length} del lote · OB{a.reference} · turno {a.piezasAnimal[0]?.turno ?? a.turno} · {a.cliente}
            </span>
            {esOrigen && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{unica ? 'canal de la que salió la pieza' : 'origen de la pieza'}</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {unica
              ? 'La pieza sale de esta canal según el orden de desposte y las piezas por canal del producto. Con las flechas puedes recorrer las demás canales del lote.'
              : t.origenesSinCanal
                ? 'No se pudo determinar la canal exacta (producto sin "piezas por canal"): el lote completo es el origen; recorre los animales con las flechas.'
                : 'Las piezas que entraron al acondicionamiento salieron de varias canales del lote; recorre los animales con las flechas.'}
          </p>
        </div>
        {animales.length > 1 && (
          <button type="button" onClick={() => ir(1)} aria-label="Animal siguiente" className="flex size-8 items-center justify-center rounded-lg hover:bg-accent">
            <ChevronRight className="size-4" />
          </button>
        )}
      </div>
      {cargando && !animal && (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" /> Cargando el beneficio del animal…
        </p>
      )}
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
      {animal && (
        <dl className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Tipo', animal.identidad.tipo ?? '—'],
            ['Guía · corral', `${animal.identidad.guia ?? '—'}${animal.identidad.corral ? ` · ${animal.identidad.corral}` : ''}`],
            ['Procedencia', `${animal.identidad.procedencia ?? '—'}${animal.identidad.proveedor ? ` · ${animal.identidad.proveedor}` : ''}`],
            ['Peso en pie', kg(r?.pepKg)],
            ['Peso en caliente', `${kg(r?.pecKg, 1)}${r?.rendimiento != null ? ` · ${pct(r.rendimiento)}` : ''}`],
            ['Piel · frío', `${kg(r?.pielKg, 1)} · ${r?.pecfKg == null ? 'sin pesar' : kg(r.pecfKg, 1)}`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-md bg-card px-2.5 py-1.5">
              <dt className="text-[11px] text-muted-foreground">{k}</dt>
              <dd className="text-sm font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function LineaPasos({ pasos }: { pasos: PasoHoja[] }) {
  return (
    <ol className="relative ml-2 border-l border-border">
      {pasos.map((p, k) => {
        const estado = p.estado ?? 'hecho';
        return (
          <li key={`${p.titulo}-${k}`} className="relative pb-5 pl-6 last:pb-0">
            <span
              aria-hidden
              className={cn(
                'absolute -left-[7px] top-1 size-3.5 rounded-full border-2 bg-card',
                estado === 'hecho' ? 'border-primary bg-primary' : estado === 'alerta' ? 'border-red-600 bg-red-600' : estado === 'pendiente' ? 'border-muted-foreground/50' : 'border-dashed border-muted-foreground/60',
              )}
            />
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <h4 className={cn('text-sm font-semibold', estado === 'alerta' && 'text-destructive', (estado === 'pendiente' || estado === 'sin_registro') && 'text-muted-foreground')}>{p.titulo}</h4>
              {p.at ? (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {fmtFechaHora(p.at)}
                  {p.operario && ` · ${p.operario}`}
                </span>
              ) : estado === 'pendiente' || estado === 'sin_registro' ? (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{estado === 'pendiente' ? 'Pendiente' : 'Sin registro'}</span>
              ) : (
                p.operario && <span className="text-xs text-muted-foreground">creada por {p.operario}</span>
              )}
            </div>
            {p.datos && p.datos.length > 0 && (
              <div className="mt-1.5">
                <Datos filas={p.datos} />
              </div>
            )}
            {p.extra}
          </li>
        );
      })}
    </ol>
  );
}

function Origen({ t, canales, animales, i, onI, origenEventos }: { t: TrazabilidadEtiqueta; canales: CanalOrigen[]; animales: CanalOrigen[]; i: number; onI: (i: number) => void; origenEventos: Set<string> }) {
  if (!canales.length) return null;
  const a = animales[i];
  const ir = (d: number) => onI((i + d + animales.length) % animales.length);
  const caliente = canales.reduce((s, c) => s + c.pesoCalienteKg, 0);
  const frio = canales.reduce((s, c) => s + (c.pesoFrioKg ?? 0), 0);
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div>
        <h2 className="text-sm font-semibold">
          Lote de canales de la {t.ordenesProduccion.map((o) => `OD${o.odNumber}`).join(', ')}{' '}
          <span className="font-normal text-muted-foreground">
            · {animales.length} animales · {canales.length} piezas · caliente {kg(caliente, 1)}
            {frio ? ` · frío ${kg(frio, 1)}` : ''}
          </span>
        </h2>
        <p className="text-xs text-muted-foreground">Las canales resaltadas son el origen de la pieza. Toca una fila para ver ese animal en la hoja de vida y su precinto; el precinto abre la ficha completa del animal.</p>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="max-h-[28rem] overflow-auto rounded-lg border border-border">
          <table className="w-full whitespace-nowrap text-sm">
            <thead className="sticky top-0 bg-muted/80 text-left text-xs text-muted-foreground backdrop-blur">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Precinto</th>
                <th className="px-3 py-2 font-medium">Lote</th>
                <th className="px-3 py-2 font-medium">Turno</th>
                <th className="px-3 py-2 font-medium">Pieza</th>
                <th className="px-3 py-2 font-medium">Tipo</th>
                <th className="px-3 py-2 text-right font-medium">Caliente</th>
                <th className="px-3 py-2 text-right font-medium">Frío</th>
                <th className="px-3 py-2 font-medium">Proveedor</th>
              </tr>
            </thead>
            <tbody>
              {canales.map((c, k) => {
                const origen = origenEventos.has(c.eventoId);
                const actual = c.eventoId === a.eventoId;
                return (
                  <tr key={c.piezaId} onClick={() => onI(animales.findIndex((x) => x.eventoId === c.eventoId))} className={cn('cursor-pointer border-t border-border hover:bg-muted/40', actual && 'bg-primary/5', origen && 'font-semibold')} aria-selected={actual}>
                    <td className="px-3 py-1.5 tabular-nums text-muted-foreground">{k + 1}</td>
                    <td className="px-3 py-1.5 font-mono">
                      {c.precinto ? (
                        <Link to={`/recibo-materia-prima/consultar-animal?codigo=${encodeURIComponent(c.precinto)}`} className="text-primary underline-offset-2 hover:underline" onClick={(ev) => ev.stopPropagation()}>
                          {c.precinto}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      OB{c.reference} · {fmtFecha(c.obDate)}
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">{c.turno}</td>
                    <td className="px-3 py-1.5">{NOMBRE_PIEZA[c.pieza]}</td>
                    <td className="px-3 py-1.5">{c.canalAnimalTipo ?? '—'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{kg(c.pesoCalienteKg, 1)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{kg(c.pesoFrioKg, 1)}</td>
                    <td className="px-3 py-1.5">{c.proveedor ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="rounded-lg border border-border bg-muted/30 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <button type="button" onClick={() => ir(-1)} disabled={animales.length < 2} aria-label="Animal anterior" className="flex size-9 items-center justify-center rounded-lg hover:bg-accent disabled:opacity-40">
              <ChevronLeft className="size-5" />
            </button>
            <div className="text-center leading-tight">
              <p className="text-sm font-semibold">
                Animal {i + 1} de {animales.length}
                {origenEventos.has(a.eventoId) && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">origen de la pieza</span>}
              </p>
              <p className="text-xs text-muted-foreground">
                OB{a.reference} · turno {a.piezasAnimal[0]?.turno ?? a.turno} · {a.cliente}
                {a.proveedor && ` · ${a.proveedor}`}
              </p>
            </div>
            <button type="button" onClick={() => ir(1)} disabled={animales.length < 2} aria-label="Animal siguiente" className="flex size-9 items-center justify-center rounded-lg hover:bg-accent disabled:opacity-40">
              <ChevronRight className="size-5" />
            </button>
          </div>
          {a.canalTipo ? (
            <ul className="flex flex-col gap-3">
              {a.piezasAnimal.map((p) => (
                <li key={p.id}>
                  <Link to={`/recibo-materia-prima/consultar-animal?codigo=${encodeURIComponent(p.precinto ?? '')}`} title="Abrir la ficha completa del animal" className="block rounded-md ring-primary/40 hover:ring-2">
                    <PrecintoPreview datos={datosPrecinto(a, p)} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">Esta canal no tiene precinto.</p>
          )}
        </div>
      </div>
    </Card>
  );
}

function datosPrecinto(c: CanalOrigen, p: CanalOrigen['piezasAnimal'][number]): DatosPrecinto {
  const turno = p.turno ?? c.turno;
  const [y, m, d] = c.obDate.split('-');
  return {
    fechaSacrificio: `${d}/${m}/${y}`,
    lote: c.reference,
    guia: c.guias.join(', ') || '—',
    expendio: c.expendio ?? '',
    cliente: c.cliente,
    tipoAnimal: c.canalAnimalTipo ? c.canalAnimalTipo.toUpperCase() : '—',
    ref: turno,
    turno,
    pesoKg: p.pesoKg,
    canalTipo: c.canalTipo!,
    pieza: p.pieza,
    codigo: p.precinto ?? '',
  };
}
