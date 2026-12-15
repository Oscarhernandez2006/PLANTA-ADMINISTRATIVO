import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Barcode, Camera, ChevronLeft, ChevronRight, Clock, FileText, Link2, LoaderCircle, MessageCircle, RotateCcw, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { EscanerCamara, soportaEscaner } from '@/components/ui/escaner-camara';
import { useAuth } from '@/features/auth/auth-context';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { ConfirmarPinDialog } from '@/components/ui/confirmar-pin-dialog';
import { EtiquetaPreview } from '@/components/EtiquetaPreview';
import { formatPieza, type EtiquetaDesposteDatos } from '@/components/etiqueta-desposte-geometria';
import { PrecintoPreview, type DatosPrecinto } from '@/components/PrecintoPreview';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useTrazabilidadAnimal, type TrazabilidadAnimal } from '@/features/informes/api';
import { ES_CODIGO_ETIQUETA, useBuscarEtiqueta, useBuscarEtiquetasAvanzado, useEliminarCanastilla, useEliminarEtiqueta, useEliminarPiezas, useRestaurarEtiqueta, useTrazabilidadEtiqueta, type BusquedaEtiqueta, type CanalOrigen, type EstadoEtiqueta, type FiltroBusquedaEtiquetas, type TrazabilidadEtiqueta } from './api';
import { generarHojaVidaEtiquetaPdf, textoWhatsAppEtiqueta } from './etiqueta-hoja-vida-pdf';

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
  pendiente: 'bg-orange-500 text-white',
  retoma: 'bg-amber-600 text-white',
  vencida: 'bg-red-100 text-red-800 ring-1 ring-red-400',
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

const CLAVE_RECIENTES = 'sigpro.consultar-etiqueta.recientes';
interface Reciente {
  codigo: string;
  texto: string;
  at: string;
}
const leerRecientes = (): Reciente[] => {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_RECIENTES) ?? '[]') as Reciente[];
  } catch {
    return [];
  }
};
const ESTADO_TEXTO: Record<EstadoEtiqueta, string> = { disponible: 'Disponible', pendiente: 'Pendiente', retoma: 'Retoma', vencida: 'Vencida', en_proceso: 'En proceso', transformada: 'Transformada', en_despacho: 'En despacho', despachada: 'Despachada', eliminada: 'Eliminada' };

export function ConsultarEtiquetaPage() {
  const [params, setParams] = useSearchParams();
  const codigo = params.get('codigo') ?? '';
  const id = params.get('id');
  const [texto, setTexto] = useState(codigo);
  const busqueda = useBuscarEtiqueta(codigo);
  const valido = ES_CODIGO_ETIQUETA.test(texto.replace(/\s/g, ''));
  // 2.0: búsqueda sin código, recientes y cámara.
  const [modo, setModo] = useState<'codigo' | 'avanzado'>(codigo || id ? 'codigo' : 'codigo');
  const [filtro, setFiltro] = useState<FiltroBusquedaEtiquetas>({ orden: '', producto: '', tienda: '', fecha: '', canastilla: '', precinto: '', tipo: '' });
  const [filtroActivo, setFiltroActivo] = useState<FiltroBusquedaEtiquetas | null>(null);
  const avanzada = useBuscarEtiquetasAvanzado(filtroActivo);
  const [recientes, setRecientes] = useState<Reciente[]>(() => leerRecientes());
  const [camara, setCamara] = useState(false);
  // El botón siempre está: si el navegador no puede (sin https, sin permiso), el diálogo lo explica.
  const puedeCamara = true;
  void soportaEscaner;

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

  const recordar = useCallback((r: Reciente) => {
    setRecientes((xs) => {
      const nuevo = [r, ...xs.filter((x) => x.codigo !== r.codigo)].slice(0, 10);
      localStorage.setItem(CLAVE_RECIENTES, JSON.stringify(nuevo));
      return nuevo;
    });
  }, []);

  const abrirCodigo = (c: string) => {
    const limpio = c.replace(/\s/g, '').toUpperCase();
    // Un precinto leído con la cámara (21-292I) abre la búsqueda por precinto.
    if (/^\d{1,7}-\d{1,5}[123][ID]?$/.test(limpio)) {
      setModo('avanzado');
      const f = { orden: '', producto: '', tienda: '', fecha: '', canastilla: '', precinto: limpio, tipo: '' as const };
      setFiltro(f);
      setFiltroActivo(f);
      return;
    }
    if (ES_CODIGO_ETIQUETA.test(limpio)) setParams({ codigo: limpio });
  };
  const buscar = (e: React.FormEvent) => {
    e.preventDefault();
    abrirCodigo(texto);
  };
  const buscarAvanzado = (e: React.FormEvent) => {
    e.preventDefault();
    setFiltroActivo({ ...filtro });
  };
  const esCanastilla = busqueda.data?.tipo === 'canastilla' && busqueda.data.codigo === codigo;
  const hayFiltro = Object.values(filtro).some((v) => v && String(v).trim());

  return (
    <div className="flex flex-col gap-5">
      <EscanerCamara
        abierto={camara}
        onCerrar={() => setCamara(false)}
        onCodigo={(c) => {
          setCamara(false);
          abrirCodigo(c);
        }}
      />
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Search className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Embalaje</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Consultar etiqueta</h1>
        </div>
        <button type="button" onClick={() => setModo(modo === 'codigo' ? 'avanzado' : 'codigo')} aria-pressed={modo === 'avanzado'} title={modo === 'codigo' ? 'Buscar sin código (orden, producto, tienda, fecha, canastilla, precinto)' : 'Volver a buscar por código'} className={cn('flex size-9 items-center justify-center rounded-md text-foreground/70 hover:bg-accent hover:text-foreground', modo === 'avanzado' && 'bg-primary/10 text-primary')}>
          <SlidersHorizontal className="size-5" />
        </button>
        {puedeCamara && (
          <button type="button" onClick={() => setCamara(true)} title="Leer el código con la cámara" className="flex size-9 items-center justify-center rounded-md text-foreground/70 hover:bg-accent hover:text-foreground">
            <Camera className="size-5" />
          </button>
        )}
      </header>

      {modo === 'codigo' ? (
        <Card className="p-3 sm:p-4">
          <form onSubmit={buscar} className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
              <span className="inline-flex items-center gap-1">
                <Barcode className="size-3.5" /> Código de barras / QR
              </span>
              <Input value={texto} onChange={(e) => setTexto(e.target.value.toUpperCase().replace(/[^0-9A-Z\s-]/g, '').slice(0, 16))} autoFocus placeholder="Ej. OP110001 · 21-292I" aria-describedby="ayuda-etiqueta" className="w-full font-mono text-base tracking-wider sm:w-60" onFocus={(e) => e.target.select()} />
            </label>
            <Button type="submit" disabled={(!valido && !/^\d{1,7}-\d{1,5}[123][ID]?$/.test(texto.replace(/\s/g, ''))) || busqueda.isFetching} className="h-9">
              {busqueda.isFetching ? <LoaderCircle className="animate-spin" /> : <Search />}
              Buscar
            </Button>
            {puedeCamara && (
              <Button type="button" variant="outline" className="h-9" onClick={() => setCamara(true)}>
                <Camera /> Cámara
              </Button>
            )}
            <p id="ayuda-etiqueta" className="basis-full text-xs text-muted-foreground">
              Pistolea la etiqueta de una pieza (desposte o acondicionamiento), la de una canastilla o un precinto (21-292I: todas las piezas de ese animal). Sin el código, usa <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => setModo('avanzado')}>buscar sin código</button>.
            </p>
            {recientes.length > 0 && (
              <div className="flex basis-full flex-wrap items-center gap-1.5 text-xs">
                <Clock className="size-3.5 text-muted-foreground" />
                {recientes.map((r) => (
                  <button key={r.codigo} type="button" onClick={() => setParams({ codigo: r.codigo })} title={`${r.texto} · ${fmtFechaHora(r.at)}`} className="rounded-full bg-muted px-2 py-0.5 font-mono hover:bg-accent">
                    {r.codigo}
                  </button>
                ))}
                <button type="button" onClick={() => { localStorage.removeItem(CLAVE_RECIENTES); setRecientes([]); }} className="text-muted-foreground hover:underline">
                  limpiar
                </button>
              </div>
            )}
          </form>
        </Card>
      ) : (
        <Card className="p-3 sm:p-4">
          <form onSubmit={buscarAvanzado} className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Orden
              <Input value={filtro.orden} onChange={(e) => setFiltro({ ...filtro, orden: e.target.value.toUpperCase() })} placeholder="OP11 · OC16" className="font-mono" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2">
              Producto (código o nombre)
              <Input value={filtro.producto} onChange={(e) => setFiltro({ ...filtro, producto: e.target.value })} placeholder="12082 · lomo fino" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Tienda
              <Input value={filtro.tienda} onChange={(e) => setFiltro({ ...filtro, tienda: e.target.value })} placeholder="23 · Éxito Norte" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Fecha de empaque
              <Input type="date" value={filtro.fecha} onChange={(e) => setFiltro({ ...filtro, fecha: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Canastilla N.º
              <Input value={filtro.canastilla} inputMode="numeric" onChange={(e) => setFiltro({ ...filtro, canastilla: e.target.value.replace(/\D/g, '') })} placeholder="12" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Precinto del animal
              <Input value={filtro.precinto} onChange={(e) => setFiltro({ ...filtro, precinto: e.target.value.toUpperCase() })} placeholder="21-292I" className="font-mono" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Tipo
              <Select value={filtro.tipo ?? ''} onChange={(e) => setFiltro({ ...filtro, tipo: e.target.value as FiltroBusquedaEtiquetas['tipo'] })}>
                <option value="">Todas</option>
                <option value="desposte">Desposte</option>
                <option value="acondicionamiento">Acondicionamiento</option>
              </Select>
            </label>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
              <Button type="submit" disabled={!hayFiltro || avanzada.isFetching} className="h-9">
                {avanzada.isFetching ? <LoaderCircle className="animate-spin" /> : <Search />}
                Buscar
              </Button>
              <Button type="button" variant="outline" className="h-9" onClick={() => { setFiltro({ orden: '', producto: '', tienda: '', fecha: '', canastilla: '', precinto: '', tipo: '' }); setFiltroActivo(null); }}>
                Limpiar
              </Button>
              <p className="text-xs text-muted-foreground">Combina los datos que tengas; con el precinto salen todas las piezas que salieron de esa canal.</p>
            </div>
          </form>
          {avanzada.isError && (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {mensajeError(avanzada.error, 'No se pudo buscar.')}
            </p>
          )}
          {avanzada.data && (
            <div className="mt-3 overflow-hidden rounded-md border">
              <div className="flex items-center justify-between bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
                <span>
                  {avanzada.data.total} {avanzada.data.total === 1 ? 'pieza' : 'piezas'}
                  {avanzada.data.truncado ? ' (se muestran 300: afina la búsqueda)' : ''}
                </span>
              </div>
              {avanzada.data.filas.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">Ninguna etiqueta coincide.</p>
              ) : (
                <div className="scrollbar-app max-h-96 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted/60 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">Código</th>
                        <th className="px-3 py-1.5 font-medium">Orden</th>
                        <th className="px-3 py-1.5 font-medium">Producto</th>
                        <th className="px-3 py-1.5 font-medium">Tienda</th>
                        <th className="px-3 py-1.5 text-right font-medium">Neto</th>
                        <th className="px-3 py-1.5 font-medium">Canast.</th>
                        <th className="px-3 py-1.5 font-medium">Empaque</th>
                        <th className="px-3 py-1.5 font-medium">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {avanzada.data.filas.map((f) => (
                        <tr key={f.id} onClick={() => { setModo('codigo'); setParams(f.codigo ? { codigo: f.codigo, id: f.id } : { id: f.id }); }} className={cn('cursor-pointer border-t hover:bg-muted/40', f.estado === 'eliminada' && 'text-muted-foreground')}>
                          <td className="px-3 py-1.5 font-mono">{f.codigo ?? '—'}</td>
                          <td className="px-3 py-1.5">{f.orden}</td>
                          <td className="max-w-56 truncate px-3 py-1.5" title={`${f.productoCodigo} - ${f.productoNombre}`}>
                            {f.productoCodigo} - {f.productoNombre}
                          </td>
                          <td className="max-w-40 truncate px-3 py-1.5" title={f.tienda}>
                            {f.tienda}
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{kg(f.netoKg)}</td>
                          <td className="px-3 py-1.5">{f.canastilla ?? '—'}</td>
                          <td className="px-3 py-1.5">{fmtFecha(f.fechaEmpaque)}</td>
                          <td className="px-3 py-1.5">
                            <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', ESTADO_CLASE[f.estado])}>{ESTADO_TEXTO[f.estado]}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {busqueda.isError && (
        <Card className="px-5 py-6 text-sm text-destructive" role="alert">
          {mensajeError(busqueda.error, 'No se pudo buscar la etiqueta.')}
        </Card>
      )}

      {esCanastilla && busqueda.data && <PiezasCanastilla b={busqueda.data} seleccionada={id} onElegir={(pid) => setParams({ codigo, id: pid })} />}

      {id && <HojaDeVida id={id} onCargada={(t) => t.etiqueta.codigo && recordar({ codigo: t.etiqueta.codigo, texto: `${t.etiqueta.productoCodigo} ${t.etiqueta.productoNombre}`, at: new Date().toISOString() })} />}
    </div>
  );
}

function PiezasCanastilla({ b, seleccionada, onElegir }: { b: BusquedaEtiqueta; seleccionada: string | null; onElegir: (id: string) => void }) {
  const c = b.canastilla!;
  const puede = usePuede('/embalaje/consultar-etiqueta');
  const [eliminando, setEliminando] = useState(false);
  const [eliminandoPiezas, setEliminandoPiezas] = useState(false);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const eliminarPiezas = useEliminarPiezas();
  const vivas = b.piezas.filter((p) => !p.eliminada && !p.salida);
  const activas = vivas.length;
  const elegida = b.piezas.find((p) => p.id === seleccionada) ?? null;
  // Con una pieza elegida la lista se pliega para dejar la hoja de vida arriba.
  const [abierta, setAbierta] = useState(!elegida);
  useEffect(() => setAbierta(!elegida), [elegida]);
  useEffect(() => setMarcadas(new Set()), [b.codigo]);
  const marcar = (id: string, v: boolean) => setMarcadas((s) => { const n = new Set(s); if (v) n.add(id); else n.delete(id); return n; });
  const kgMarcadas = b.piezas.filter((p) => marcadas.has(p.id)).reduce((s, p) => s + p.netoKg, 0);
  return (
    <Card className="overflow-hidden">
      <EliminarCanastilla
        abierto={eliminando}
        onCerrar={() => setEliminando(false)}
        canastilla={{ id: c.id, numero: c.numero, codigo: c.codigo, piezas: activas, netoKg: vivas.reduce((s, p) => s + p.netoKg, 0), productoCodigo: c.productoCodigo, productoNombre: c.productoNombre }}
      />
      <ConfirmarPinDialog
        abierto={eliminandoPiezas}
        destructiva
        motivo={{ placeholder: 'Ej.: empaques rotos en la canastilla' }}
        titulo={`Eliminar ${marcadas.size} ${marcadas.size === 1 ? 'pieza' : 'piezas'} de la canastilla ${c.numero}`}
        accion={`Eliminar ${marcadas.size}`}
        descripcion={
          <>
            <p>
              <b className="text-foreground">{c.productoCodigo} - {c.productoNombre}</b> · {marcadas.size} de {activas} piezas · {kg(kgMarcadas)}.
            </p>
            <p className="mt-1">La canastilla queda con {activas - marcadas.size} {activas - marcadas.size === 1 ? 'pieza' : 'piezas'} y se le recalculan unds, neto y bruto. Cada pieza queda marcada con quién pidió, qué supervisor autorizó y el motivo.</p>
          </>
        }
        onCerrar={() => setEliminandoPiezas(false)}
        onConfirmar={async (pin, motivo) => {
          try {
            await eliminarPiezas.mutateAsync({ ids: [...marcadas], pin, motivo });
            setMarcadas(new Set());
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudieron eliminar las piezas.');
          }
        }}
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
          {marcadas.size > 0 && puede('eliminar') && (
            <Button type="button" variant="outline" size="sm" onClick={() => setEliminandoPiezas(true)} className="border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800">
              <Trash2 /> Eliminar {marcadas.size} {marcadas.size === 1 ? 'pieza' : 'piezas'}
            </Button>
          )}
          {activas > 0 && puede('eliminar') && marcadas.size === 0 && (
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
            {puede('eliminar') && (
              <th className="w-8 px-3 py-2">
                <input type="checkbox" aria-label="Marcar todas las piezas en inventario" checked={activas > 0 && vivas.every((p) => marcadas.has(p.id))} onChange={(e) => setMarcadas(e.target.checked ? new Set(vivas.map((p) => p.id)) : new Set())} />
              </th>
            )}
            <th className="px-4 py-2 font-medium">Pieza</th>
            <th className="px-4 py-2 font-medium">Código</th>
            <th className="px-4 py-2 text-right font-medium">Neto</th>
            <th className="px-4 py-2 font-medium">Estado</th>
          </tr>
        </thead>
        <tbody>
          {b.piezas.map((p) => (
            <tr key={p.id} onClick={() => onElegir(p.id)} className={cn('cursor-pointer border-t border-border hover:bg-muted/40', seleccionada === p.id && 'bg-primary/5', p.eliminada && 'text-muted-foreground', marcadas.has(p.id) && 'bg-red-50/60')} aria-selected={seleccionada === p.id}>
              {puede('eliminar') && (
                <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                  {!p.eliminada && !p.salida && <input type="checkbox" aria-label={`Marcar la pieza ${formatPieza(p.pieza)}`} checked={marcadas.has(p.id)} onChange={(e) => marcar(p.id, e.target.checked)} />}
                </td>
              )}
              <td className="px-4 py-2 font-semibold">{formatPieza(p.pieza)}</td>
              <td className="px-4 py-2 font-mono">{p.codigo ?? '—'}</td>
              <td className="px-4 py-2 text-right tabular-nums">{kg(p.netoKg)}</td>
              <td className="px-4 py-2">
                {p.eliminada ? (
                  <span className="text-destructive">Eliminada{p.eliminadaPor ? ` por ${p.eliminadaPor}` : ''}</span>
                ) : p.salida ? (
                  <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', ESTADO_CLASE[p.salida.clave])}>{p.salida.texto}</span>
                ) : (
                  'En inventario'
                )}
              </td>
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

/** Qué pasa si se elimina: cómo queda la canastilla y el rendimiento de la orden (2.0). */
function Impacto({ t, canastillaCompleta }: { t: TrazabilidadEtiqueta; canastillaCompleta?: boolean }) {
  const i = t.impacto;
  if (!i) return null;
  const lote = t.acondicionamiento ? `OC${t.acondicionamiento.ocNumber}` : `OP${t.ordenesProduccion[0]?.opNumber ?? ''}`;
  return (
    <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <b>Impacto:</b>{' '}
      {i.canastilla ? (canastillaCompleta ? `la canastilla ${i.canastilla.numero} queda vacía (${i.canastilla.piezas} piezas · ${kg(i.canastilla.kg)} salen del inventario)` : `la canastilla ${i.canastilla.numero} pasa de ${i.canastilla.piezas} a ${i.canastilla.piezasDespues} piezas (${kg(i.canastilla.kg)} → ${kg(i.canastilla.kgDespues)})`) : 'la pieza no está en canastilla'}
      {i.orden.rendimiento != null && !canastillaCompleta && `; el rendimiento de la ${lote} pasa de ${i.orden.rendimiento} % a ${i.orden.rendimientoDespues} %`}.
    </p>
  );
}

/** Modal de eliminación de la canastilla completa con PIN de supervisor: salen del inventario todos sus paquetes. */
function EliminarCanastilla({ canastilla: c, abierto, onCerrar, bloqueo, impacto }: { canastilla: { id: string; numero: number; codigo: string | null; piezas: number; netoKg: number | null; productoCodigo: string; productoNombre: string }; abierto: boolean; onCerrar: () => void; bloqueo?: string | null; impacto?: ReactNode }) {
  const eliminar = useEliminarCanastilla(c.id);
  return (
    <ConfirmarPinDialog
      abierto={abierto}
      destructiva
      motivo={{ placeholder: 'Ej.: producto devuelto en mal estado' }}
      titulo={`Eliminar la canastilla ${c.numero}${c.codigo ? ` (${c.codigo})` : ''} del inventario`}
      accion={`Eliminar ${c.piezas} ${c.piezas === 1 ? 'paquete' : 'paquetes'}`}
      descripcion={
        bloqueo ?? (
          <>
            <p>
              <b className="text-foreground">{c.productoCodigo} - {c.productoNombre}</b> · {c.piezas} {c.piezas === 1 ? 'paquete' : 'paquetes'} · {kg(c.netoKg)}.
            </p>
            <p className="mt-1">El inventario se maneja por canastilla: salen todos sus paquetes a la vez. No se borran: cada uno seguirá con su hoja de vida, marcado con quién lo pidió, qué supervisor autorizó y el motivo.</p>
            {impacto}
          </>
        )
      }
      onCerrar={onCerrar}
      onConfirmar={async (pin, motivo) => {
        if (bloqueo) return bloqueo;
        try {
          await eliminar.mutateAsync({ pin, motivo });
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
    return <EliminarCanastilla abierto={abierto} onCerrar={onCerrar} bloqueo={bloqueo} canastilla={{ ...e.canastilla, productoCodigo: e.productoCodigo, productoNombre: e.productoNombre }} impacto={<Impacto t={t} canastillaCompleta />} />;
  }
  return (
    <ConfirmarPinDialog
      abierto={abierto}
      destructiva
      motivo={{ placeholder: 'Ej.: empaque roto' }}
      titulo={`Eliminar la etiqueta ${e.codigo ?? '—'} del inventario`}
      accion="Eliminar"
      descripcion={
        bloqueo ?? (
          <>
            <p>
              <b className="text-foreground">{e.productoCodigo} - {e.productoNombre}</b> · {kg(e.netoKg)}.
            </p>
            <p className="mt-1">Deja de contar en el inventario, pero no se borra: al consultarla seguirá con toda su hoja de vida, marcada con quién la pidió, qué supervisor autorizó y el motivo.</p>
            <Impacto t={t} />
          </>
        )
      }
      onCerrar={onCerrar}
      onConfirmar={async (pin, motivo) => {
        if (bloqueo) return bloqueo;
        try {
          await eliminar.mutateAsync({ pin, motivo });
          return null;
        } catch (err) {
          return mensajeError(err, 'No se pudo eliminar la etiqueta.');
        }
      }}
    />
  );
}

function Identidad({ t, onNavegar }: { t: TrazabilidadEtiqueta; onNavegar: (id: string) => void }) {
  const e = t.etiqueta;
  const puede = usePuede('/embalaje/consultar-etiqueta');
  const { user } = useAuth();
  const [eliminando, setEliminando] = useState(false);
  const [restaurando, setRestaurando] = useState(false);
  const [motivoRestaurar, setMotivoRestaurar] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<'wa' | 'link' | null>(null);
  const restaurar = useRestaurarEtiqueta(e.id);
  useEffect(() => {
    setEliminando(false);
    setRestaurando(false);
    setError(null);
  }, [e.id]);
  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  const verPdf = async () => {
    setGenerando(true);
    try {
      const { doc, nombre } = await generarHojaVidaEtiquetaPdf(t, user?.fullName ?? '');
      setPdf({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: `Hoja de vida · ${e.codigo ?? ''}` });
    } finally {
      setGenerando(false);
    }
  };
  const enlace = `${window.location.origin}/embalaje/consultar-etiqueta?${e.codigo ? `codigo=${encodeURIComponent(e.codigo)}&` : ''}id=${e.id}`;
  const copiar = async (que: 'wa' | 'link') => {
    const texto = que === 'wa' ? textoWhatsAppEtiqueta(t, enlace) : enlace;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(que);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };
  const dias = diasVence(e.fechaVencimiento);
  const { animales, canales } = loteDe(t);
  const unica = t.origenes.length === 1 && !t.origenesSinCanal ? t.origenes[0] : null;
  const lote = t.acondicionamiento ? `OC${t.acondicionamiento.ocNumber} ← OT${t.acondicionamiento.otNumber}` : t.ordenesProduccion.map((o) => `OP${o.opNumber}`).join(', ');
  const s = t.situacion;
  // Navegación entre piezas hermanas (mismo producto en la orden).
  const hermanas = t.hermanas.piezas;
  const idx = hermanas.findIndex((h) => h.id === e.id);
  const anterior = idx > 0 ? hermanas[idx - 1] : null;
  const siguiente = idx >= 0 && idx < hermanas.length - 1 ? hermanas[idx + 1] : null;
  const kpis: { label: string; valor: string; detalle?: string; alerta?: boolean }[] = [
    { label: 'Peso neto', valor: kg(e.netoKg), detalle: `Bruto ${kg(e.brutoKg)} · tara ${kg(e.taraKg)}${t.hermanas.promedioKg ? ` · promedio del producto ${kg(t.hermanas.promedioKg)}` : ''}` },
    { label: 'Vencimiento', valor: e.fechaVencimiento ? fmtFecha(e.fechaVencimiento) : '—', detalle: dias == null ? undefined : dias < 0 ? `Vencida hace ${-dias} día(s)` : dias === 0 ? 'Vence hoy' : `Faltan ${dias} día(s)`, alerta: dias != null && dias <= 3 },
    { label: 'Lote', valor: lote, detalle: `Sacrificio ${fmtFecha(e.fechaSacrificio)} · empaque ${fmtFecha(e.fechaEmpaque)}` },
    { label: 'Canales de origen', valor: `${animales.length} animal(es)`, detalle: unica ? `Canal ${unica.posicion} de ${unica.totalCanales}${t.tipo === 'desposte' ? ` · pieza ${unica.piezaEnCanal} de ${unica.piezasPorCanal}` : ''}` : `${canales.length} pieza(s) · ${[...new Set(t.ordenesProduccion.map((o) => `OD${o.odNumber}`))].join(', ')}` },
  ];
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando PDF…'} onCerrar={cerrarPdf} />
      {!e.anulada && <EliminarEtiqueta t={t} abierto={eliminando} onCerrar={() => setEliminando(false)} />}
      {e.anulada && (
        <div className="flex flex-col gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          <div className="flex items-start gap-3">
            <Trash2 className="mt-0.5 size-5 shrink-0" />
            <p className="min-w-0 flex-1">
              <span className="font-semibold">Etiqueta eliminada del inventario</span> {e.anuladaAt ? `el ${fmtFechaHora(e.anuladaAt)}` : ''}
              {t.eliminacion ? (
                <>
                  {' '}· la pidió <b>{t.eliminacion.solicito}</b>
                  {t.eliminacion.autorizo ? <> · autorizó <b>{t.eliminacion.autorizo}</b></> : null} · motivo: <i>{t.eliminacion.motivo}</i>
                  {t.eliminacion.impacto ? <span className="text-red-700/80"> · {t.eliminacion.impacto}</span> : null}
                </>
              ) : (
                <> por {e.anuladaPor ?? '—'} (sin motivo registrado: eliminación anterior a la 2.0)</>
              )}
              . Ya no cuenta en el inventario; abajo se conserva toda su trazabilidad.
            </p>
            {t.restaurable && puede('deshacer') && !restaurando && (
              <Button type="button" variant="outline" size="sm" onClick={() => setRestaurando(true)} className="shrink-0 border-red-300 bg-white text-red-800 hover:bg-red-100">
                <RotateCcw /> Restaurar
              </Button>
            )}
          </div>
          {restaurando && (
            <form
              className="flex flex-wrap items-center gap-2 rounded-md bg-white/70 p-2"
              onSubmit={async (ev) => {
                ev.preventDefault();
                if (motivoRestaurar.trim().length < 5) return;
                setError(null);
                try {
                  await restaurar.mutateAsync(motivoRestaurar.trim());
                  setRestaurando(false);
                  setMotivoRestaurar('');
                } catch (err) {
                  setError(mensajeError(err, 'No se pudo restaurar la etiqueta.'));
                }
              }}
            >
              <Input value={motivoRestaurar} onChange={(ev) => setMotivoRestaurar(ev.target.value)} maxLength={300} placeholder="Motivo de la restauración (obligatorio)" className="h-8 min-w-0 flex-1 bg-white text-xs" autoFocus />
              <Button type="submit" size="sm" disabled={motivoRestaurar.trim().length < 5 || restaurar.isPending}>
                {restaurar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <RotateCcw className="size-4" />} Volver al inventario
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setRestaurando(false)}>
                Cancelar
              </Button>
              {error && <p className="basis-full text-xs font-medium text-destructive">{error}</p>}
            </form>
          )}
        </div>
      )}
      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <p className="font-mono text-3xl font-semibold tracking-wider sm:text-4xl">{e.codigo ?? '—'}</p>
            <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', ESTADO_CLASE[t.estado.clave])}>{t.estado.texto}</span>
            {hermanas.length > 1 && (
              <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                <button type="button" disabled={!anterior} onClick={() => anterior && onNavegar(anterior.id)} title={anterior ? `Pieza anterior ${anterior.codigo ?? ''}` : 'Es la primera'} className="flex size-7 items-center justify-center rounded-md hover:bg-accent disabled:opacity-30">
                  <ChevronLeft className="size-4" />
                </button>
                {idx + 1} / {hermanas.length}
                <button type="button" disabled={!siguiente} onClick={() => siguiente && onNavegar(siguiente.id)} title={siguiente ? `Pieza siguiente ${siguiente.codigo ?? ''}` : 'Es la última'} className="flex size-7 items-center justify-center rounded-md hover:bg-accent disabled:opacity-30">
                  <ChevronRight className="size-4" />
                </button>
              </span>
            )}
            <span className="ml-auto flex items-center gap-1">
              <button type="button" onClick={() => void verPdf()} title="PDF: hoja de vida de la etiqueta" className="flex size-8 items-center justify-center rounded-md text-foreground/70 hover:bg-accent hover:text-foreground">
                <FileText className="size-4 text-red-700" />
              </button>
              <button type="button" onClick={() => void copiar('wa')} title="Copiar texto para WhatsApp" className="flex size-8 items-center justify-center rounded-md text-foreground/70 hover:bg-accent hover:text-foreground">
                <MessageCircle className={cn('size-4', copiado === 'wa' ? 'text-emerald-600' : 'text-emerald-700')} />
              </button>
              <button type="button" onClick={() => void copiar('link')} title="Copiar enlace a esta etiqueta" className="flex size-8 items-center justify-center rounded-md text-foreground/70 hover:bg-accent hover:text-foreground">
                <Link2 className={cn('size-4', copiado === 'link' && 'text-emerald-600')} />
              </button>
              {!e.anulada && puede('eliminar') && (
                <Button type="button" variant="outline" size="sm" onClick={() => setEliminando(true)} className="ml-1 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800">
                  <Trash2 /> {e.canastilla ? `Eliminar canastilla ${e.canastilla.numero}` : 'Eliminar del inventario'}
                </Button>
              )}
            </span>
          </div>
          {/* 2.0: lo que "disponible" escondía. */}
          {(s.pendiente || s.retoma || s.vencida || (s.diasVence != null && s.diasVence >= 0 && s.diasVence <= 3) || s.enPreordenEnCurso || s.inventarios.length > 0 || s.reimpresiones > 0 || s.noImpresa || s.reprocesada || e.bodega) && (
            <ul className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
              {s.pendiente && !e.anulada && <li className="rounded-full bg-orange-100 px-2 py-0.5 text-orange-800">Pendiente: {e.canastilla ? `canastilla ${e.canastilla.numero} sin cerrar` : 'sin canastilla'} · no cuenta en inventario</li>}
              {s.retoma && <li className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">Retoma (bodega 17)</li>}
              {s.vencida && <li className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">Vencida</li>}
              {!s.vencida && s.diasVence != null && s.diasVence <= 3 && <li className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">Vence {s.diasVence === 0 ? 'hoy' : `en ${s.diasVence} día(s)`}</li>}
              {e.bodega && <li className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800">Bodega {e.bodega}</li>}
              {s.enPreordenEnCurso && <li className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800">En pre-orden en curso{s.enPreordenEnCurso.ocNumero ? ` · OC ${s.enPreordenEnCurso.ocNumero}` : ''}{s.enPreordenEnCurso.tienda ? ` · ${s.enPreordenEnCurso.tienda}` : ''}</li>}
              {s.inventarios.map((i) => (
                <li key={i.oi} className={cn('rounded-full px-2 py-0.5', i.punteada ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')} title={i.punteadaAt ? `Punteada ${fmtFechaHora(i.punteadaAt)}` : 'Incluida en el inventario pero no punteada'}>
                  OI{i.oi} {i.punteada ? 'punteada' : 'sin puntear'}
                  {i.bodega ? ` · ${i.bodega}` : ''}
                </li>
              ))}
              {s.reimpresiones > 0 && <li className="rounded-full bg-violet-100 px-2 py-0.5 text-violet-800">Reimpresa {s.reimpresiones === 1 ? '1 vez' : `${s.reimpresiones} veces`}</li>}
              {s.noImpresa && <li className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">No impresa</li>}
              {s.reprocesada && <li className="rounded-full bg-violet-100 px-2 py-0.5 text-violet-800">Reprocesada</li>}
            </ul>
          )}
          {t.anomalias.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1">
              {t.anomalias.map((a, i) => (
                <li key={i} className={cn('flex items-start gap-2 rounded-md px-2 py-1 text-xs', a.grave ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900')}>
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <span>{a.texto}</span>
                </li>
              ))}
            </ul>
          )}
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
            {e.canastilla && (
              <Chip>
                Canastilla {e.canastilla.numero}{e.canastilla.codigo ? ` · ${e.canastilla.codigo}` : ''} · {e.canastilla.piezas} piezas · {kg(e.canastilla.netoKg)}{e.canastilla.cerrada ? '' : ' · abierta'}
              </Chip>
            )}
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

function HojaDeVida({ id, onCargada }: { id: string; onCargada?: (t: TrazabilidadEtiqueta) => void }) {
  const [params, setParams] = useSearchParams();
  const { data: t, isLoading, isError, error } = useTrazabilidadEtiqueta(id);
  const lote = useMemo(() => (t ? loteDe(t) : { canales: [], animales: [] }), [t]);
  const origenEventos = useMemo(() => new Set(t?.origenes.map((o) => o.eventoId) ?? []), [t]);
  const inicial = Math.max(0, lote.animales.findIndex((a) => origenEventos.has(a.eventoId)));
  const [sel, setSel] = useState(0);
  useEffect(() => setSel(inicial), [inicial, id]);
  useEffect(() => {
    if (t && onCargada) onCargada(t);
    // Solo al cambiar de etiqueta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.etiqueta.id]);
  // Navegar a una pieza hermana conserva el código de búsqueda en la URL (vuelve a la canastilla si aplica).
  const navegar = (pid: string, codigo?: string | null) => setParams(codigo ? { codigo, id: pid } : { ...(params.get('codigo') ? { codigo: params.get('codigo')! } : {}), id: pid });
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
      <Identidad t={t} onNavegar={(pid) => navegar(pid, t.hermanas.piezas.find((h) => h.id === pid)?.codigo)} />
      <Canastilla t={t} />
      <Hoja t={t} animales={lote.animales} i={i} onI={setSel} origenEventos={origenEventos} />
      <Origen t={t} canales={lote.canales} animales={lote.animales} i={i} onI={setSel} origenEventos={origenEventos} />
      <Hermanas t={t} onNavegar={(pid) => navegar(pid, t.hermanas.piezas.find((h) => h.id === pid)?.codigo)} />
    </>
  );
}

/** 2.0: la canastilla de la pieza con sus totales, estado y quién la cerró. */
function Canastilla({ t }: { t: TrazabilidadEtiqueta }) {
  const c = t.etiqueta.canastilla;
  if (!c) return null;
  const datos: [string, ReactNode][] = [
    ['Piezas en inventario', `${c.piezas}${c.unds != null && c.unds !== c.piezas ? ` (cerrada con ${c.unds})` : ''}`],
    ['Neto / tara / bruto', `${kg(c.netoKg)} · ${kg(c.taraKg)} · ${kg(c.brutoKg)}`],
    ['Tienda', c.tienda],
    ['Estado', c.cerrada ? `Cerrada ${c.cerradaAt ? fmtFechaHora(c.cerradaAt) : ''}${c.cerradaPor ? ` por ${c.cerradaPor}` : ''}` : 'Abierta (sus piezas no cuentan en inventario)'],
    ['Salida', c.enDespacho ? 'En despacho' : c.enOT ? 'Trasladada a proceso' : 'En planta'],
  ];
  return (
    <Card className="flex flex-col gap-2 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">
          Canastilla {c.numero}
          {c.codigo ? <span className="ml-2 font-mono text-xs font-normal text-muted-foreground">{c.codigo}</span> : null}
        </h2>
        {c.codigo && (
          <Link to={`/embalaje/consultar-etiqueta?codigo=${encodeURIComponent(c.codigo)}`} className="text-xs font-semibold text-primary underline-offset-2 hover:underline">
            Ver todas sus piezas
          </Link>
        )}
      </div>
      <Datos filas={datos} />
    </Card>
  );
}

/** 2.0: piezas del mismo producto en la misma orden, para comparar y navegar. */
function Hermanas({ t, onNavegar }: { t: TrazabilidadEtiqueta; onNavegar: (id: string) => void }) {
  const h = t.hermanas;
  const [abierto, setAbierto] = useState(false);
  if (h.total <= 1) return null;
  const e = t.etiqueta;
  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-muted/40">
        <h2 className="text-sm font-semibold">
          Piezas hermanas · {e.productoCodigo} {e.productoNombre} en {t.acondicionamiento ? `OC${t.acondicionamiento.ocNumber}` : `OP${t.ordenesProduccion[0]?.opNumber ?? ''}`}
        </h2>
        <p className="text-xs text-muted-foreground">
          {h.total} piezas{h.eliminadas ? ` · ${h.eliminadas} eliminadas` : ''} · promedio {kg(h.promedioKg)}
        </p>
        <span className="ml-auto text-xs font-medium text-primary">{abierto ? 'Ocultar' : 'Ver'}</span>
      </button>
      {abierto && (
        <div className="scrollbar-app max-h-80 overflow-auto border-t">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted/60 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-1.5 font-medium">Pieza</th>
                <th className="px-4 py-1.5 font-medium">Código</th>
                <th className="px-4 py-1.5 text-right font-medium">Neto</th>
                <th className="px-4 py-1.5 text-right font-medium">vs prom.</th>
                <th className="px-4 py-1.5 font-medium">Canastilla</th>
                {t.tipo === 'desposte' && <th className="px-4 py-1.5 font-medium">Canal</th>}
                <th className="px-4 py-1.5 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {h.piezas.map((p) => {
                const dif = h.promedioKg ? ((p.netoKg - h.promedioKg) / h.promedioKg) * 100 : 0;
                return (
                  <tr key={p.id} onClick={() => !p.actual && onNavegar(p.id)} className={cn('border-t tabular-nums', p.actual ? 'bg-primary/5 font-semibold' : 'cursor-pointer hover:bg-muted/40', p.eliminada && 'text-muted-foreground')}>
                    <td className="px-4 py-1.5">{formatPieza(p.pieza)}</td>
                    <td className="px-4 py-1.5 font-mono">{p.codigo ?? '—'}</td>
                    <td className="px-4 py-1.5 text-right">{kg(p.netoKg)}</td>
                    <td className={cn('px-4 py-1.5 text-right text-xs', Math.abs(dif) > 40 ? 'font-semibold text-red-700' : 'text-muted-foreground')}>{h.promedioKg ? `${dif > 0 ? '+' : ''}${dif.toFixed(0)} %` : '—'}</td>
                    <td className="px-4 py-1.5">{p.canastilla != null ? `${p.canastilla}${p.canastillaCerrada ? '' : ' (abierta)'}` : '—'}</td>
                    {t.tipo === 'desposte' && <td className="px-4 py-1.5">{p.canal ?? '—'}</td>}
                    <td className="px-4 py-1.5 text-xs">{p.eliminada ? <span className="text-destructive">Eliminada</span> : !p.impresa ? <span className="text-red-700">No impresa</span> : p.actual ? 'Esta' : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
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
