import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRightLeft, Beef, ChevronRight, CircleX, Filter, LoaderCircle, RefreshCw, Users, X } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { useBodegasDestino } from './api';
import { estadoAntiguedad, RUTA_GENERAL_CANALES, useCanGrupos, useCanOrdenes, useCanPiezas, useCanProductos, useTrasladarCanales, type ModoCanales, type NivelPiezasCanales, type NivelProductosCanales, type TrasladoCanalesHecho } from './canales-api';
import { generarInventarioCanalesExcel, generarInventarioCanalesPdf } from './inventario-canales-export';

/* 08B Inventario → 01.8.1 General canales: la "Existencias (canales)" de FrigoAPP, por cliente o
 * por bodega (botón B / personas), en cuatro niveles: grupos (kg) → tipos de pieza (canal
 * completa, media con cola, media SR, recibidas) → órdenes de sacrificio OB / recibos RC (unidades,
 * kg, fecha de sacrificio, días, estado) → piezas (precinto, turno, cava, kg). Informes PDF y Excel
 * "Reporte de inventario de canales" en el nivel de piezas de ambos modos; traslado de piezas
 * entre bodegas (⇄) en el nivel 4 del modo bodega. */

const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const pad = (k: number, n: number) => String(k).padStart(Math.max(2, String(n).length), '0');
const th = 'bg-muted/50 text-left text-xs text-muted-foreground [&>tr>th]:whitespace-nowrap [&>tr>th]:px-3 [&>tr>th]:py-2.5 [&>tr>th]:font-semibold';
const tr = 'tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2';
const tfoot = 'bg-muted/30 text-xs font-semibold [&>tr>td]:px-3 [&>tr>td]:py-2';
const filtro = 'inline-flex size-7 items-center justify-center rounded text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const ORIGEN: Record<'canal' | 'recibida', string> = { canal: 'Beneficio', recibida: 'Recibo de canales' };

export const GeneralCanalesClientePage = () => <Base modo="cliente" />;
export const GeneralCanalesBodegaPage = () => <Base modo="bodega" />;

function Base({ modo }: { modo: ModoCanales }) {
  const { id, codigo, orden } = useParams();
  const nivel = orden ? 4 : codigo ? 3 : id ? 2 : 1;
  const raiz = `${RUTA_GENERAL_CANALES}/${modo}`;
  const grupos = useCanGrupos(modo, nivel === 1);
  const productos = useCanProductos(modo, id, nivel === 2);
  const ordenes = useCanOrdenes(modo, id, codigo, nivel === 3);
  const piezas = useCanPiezas(modo, id, codigo, orden, nivel === 4);
  const q = nivel === 1 ? grupos : nivel === 2 ? productos : nivel === 3 ? ordenes : piezas;
  const generadoAt = q.data?.generadoAt;
  const { user } = useAuth();
  const puede = usePuede(RUTA_GENERAL_CANALES);

  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  const generar = async (fn: (r: NivelProductosCanales, op: string) => Promise<{ doc?: { output: (t: 'blob') => Blob }; url?: string; nombre: string; hoja?: HojaSacrificio }>, titulo: string) => {
    if (!productos.data) return;
    setGenerando(true);
    try {
      const r = await fn(productos.data, user?.fullName ?? '');
      setPdf({ url: r.url ?? URL.createObjectURL(r.doc!.output('blob')), nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${productos.data.grupo.nombre}` });
    } finally {
      setGenerando(false);
    }
  };

  const [trasladando, setTrasladando] = useState(false);
  const cerrarTraslado = useCallback(() => setTrasladando(false), []);
  const [hecho, setHecho] = useState<TrasladoCanalesHecho | null>(null);

  const grupo = (productos.data ?? ordenes.data ?? piezas.data)?.grupo;
  const producto = (ordenes.data ?? piezas.data)?.producto;
  const migas: { label: string; to?: string }[] = [
    { label: modo === 'cliente' ? 'Por cliente' : 'Por bodega', to: nivel > 1 ? raiz : undefined },
    ...(id ? [{ label: grupo ? grupo.nombre : '…', to: nivel > 2 ? `${raiz}/${id}` : undefined }] : []),
    ...(codigo ? [{ label: producto ? `${producto.codigo} - ${producto.nombre}` : codigo, to: nivel > 3 ? `${raiz}/${id}/${codigo}` : undefined }] : []),
    ...(orden ? [{ label: orden }] : []),
  ];
  const volver = nivel === 1 ? null : nivel === 2 ? raiz : nivel === 3 ? `${raiz}/${id}` : `${raiz}/${id}/${codigo}`;
  const puedeTrasladar = modo === 'bodega' && nivel === 4 && puede('editar');

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      {puedeTrasladar && piezas.data && <TrasladoDialog abierto={trasladando} d={piezas.data} onCerrar={cerrarTraslado} onHecho={setHecho} />}
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Beef className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">Inventario · General canales · {modo === 'cliente' ? 'por cliente' : 'por bodega'}</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              Existencias de canales{generadoAt ? <span className="ml-2 text-base font-normal text-muted-foreground">al {fmtHora(generadoAt)}</span> : null}
            </h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Acciones" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void q.refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-6', q.isFetching && 'animate-spin')} />
          </button>
          {modo === 'cliente' ? (
            <Link to={`${RUTA_GENERAL_CANALES}/bodega`} title="Ver existencias por bodega" aria-label="Ver existencias por bodega" className={cn(botonIcono, 'font-serif text-2xl font-bold leading-none')}>
              B
            </Link>
          ) : (
            <Link to={`${RUTA_GENERAL_CANALES}/cliente`} title="Ver existencias por cliente" aria-label="Ver existencias por cliente" className={botonIcono}>
              <Users className="size-6" />
            </Link>
          )}
          {nivel === 2 && (
            <>
              <button type="button" title="Reporte de inventario de canales (PDF)" aria-label="Reporte de inventario de canales en PDF" onClick={() => void generar(generarInventarioCanalesPdf, 'Reporte de inventario de canales')} disabled={!productos.data || generando} className={cn(botonIcono, !productos.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="PDF" />
              </button>
              <button type="button" title="Reporte de inventario de canales (Excel)" aria-label="Reporte de inventario de canales en Excel" onClick={() => void generar(async (r, op) => generarInventarioCanalesExcel(r, op), 'Reporte de inventario de canales · Excel')} disabled={!productos.data || generando} className={cn(botonIcono, !productos.data && 'text-muted-foreground/60')}>
                <IconoArchivo letra="X" />
              </button>
            </>
          )}
          {puedeTrasladar && (
            <button type="button" title="Trasladar piezas a otra bodega" aria-label="Trasladar piezas a otra bodega" onClick={() => setTrasladando(true)} disabled={!piezas.data?.piezas.length} className={cn(botonIcono, !piezas.data?.piezas.length && 'cursor-default text-muted-foreground/60 hover:bg-transparent')}>
              <ArrowRightLeft className="size-6" />
            </button>
          )}
        </div>
        {volver && (
          <Link to={volver} title="Cerrar y volver al nivel anterior" aria-label="Cerrar y volver al nivel anterior" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
            <CircleX className="size-6" />
          </Link>
        )}
      </header>

      <nav aria-label="Nivel de la existencia" className="flex flex-wrap items-center gap-1 text-sm">
        {migas.map((m, k) => (
          <span key={k} className="inline-flex items-center gap-1">
            {k > 0 && <ChevronRight className="size-4 text-muted-foreground" />}
            {m.to ? (
              <Link to={m.to} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {m.label}
              </Link>
            ) : (
              <span className="font-semibold">{m.label}</span>
            )}
          </span>
        ))}
      </nav>

      {hecho && (
        <Card className="flex items-start gap-3 border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <p className="flex-1">
            Remisión <strong>TBB{hecho.tbb}</strong>: {fmtEntero(hecho.piezas)} pieza(s) · {kg1.format(hecho.kg)} kg trasladadas de {hecho.origen} a <strong>{hecho.destino}</strong>.{hecho.cambiaDueno && ' Las canales ahora son del cliente de la bodega destino.'}
          </p>
          <button type="button" onClick={() => setHecho(null)} aria-label="Cerrar aviso" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </Card>
      )}
      {nivel === 1 && grupos.data && grupos.data.ambiguas > 0 && (
        <Card className="border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {grupos.data.ambiguas} canal(es) no se pudieron ubicar: su bodega tiene el mismo nombre en más de un cliente. Revisa los nombres de las bodegas.
        </Card>
      )}

      <Card className="overflow-hidden">
        {q.isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : q.isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la existencia. Revisa la conexión con el servidor y vuelve a intentar.</p>
        ) : nivel === 1 ? (
          <Grupos modo={modo} d={grupos.data!} raiz={raiz} />
        ) : nivel === 2 ? (
          <Productos d={productos.data!} raiz={raiz} />
        ) : nivel === 3 ? (
          <Ordenes d={ordenes.data!} raiz={raiz} />
        ) : (
          <Piezas d={piezas.data!} />
        )}
      </Card>
    </div>
  );
}

function Grupos({ modo, d, raiz }: { modo: ModoCanales; d: NonNullable<ReturnType<typeof useCanGrupos>['data']>; raiz: string }) {
  if (!d.grupos.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">No hay canales en existencia en ninguna bodega.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>{modo === 'cliente' ? 'Cliente' : 'Bodega'}</th>
            {modo === 'bodega' && <th>Cliente dueño</th>}
            <th className="text-right">Tipos de pieza</th>
            <th className="text-right">Unidades</th>
            <th className="text-right">Cant. (kg)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.grupos.map((g, k) => (
            <tr key={g.id} className={tr}>
              <td className="text-muted-foreground">{pad(k + 1, d.grupos.length)}</td>
              <td>
                <Link to={`${raiz}/${g.id}`} className={cn(filtro, 'mr-2')} title={`Canales de ${g.nombre}`} aria-label={`Ver canales de ${g.nombre}`}>
                  <Filter className="size-4" />
                </Link>
                {modo === 'cliente' ? `${g.nit ? `${g.nit} - ` : ''}${g.nombre}` : `${g.code} - ${g.nombre}`}
              </td>
              {modo === 'bodega' && <td className="text-muted-foreground">{g.cliente}</td>}
              <td className="text-right">{fmtEntero(g.productos)}</td>
              <td className="text-right">{fmtEntero(g.unidades)}</td>
              <td className="text-right font-semibold">{kg1.format(g.kg)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={modo === 'bodega' ? 3 : 2} className="text-right">
              Totales · {fmtEntero(d.totales.grupos)} {modo === 'cliente' ? 'clientes' : 'bodegas'}
            </td>
            <td />
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg1.format(d.totales.kg)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Productos({ d, raiz }: { d: NivelProductosCanales; raiz: string }) {
  if (!d.productos.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">{d.grupo.nombre} no tiene canales en existencia.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Pieza</th>
            {d.modo === 'cliente' && <th>Bodegas</th>}
            <th className="text-right">Órdenes</th>
            <th className="text-right">Unidades</th>
            <th className="text-right">Cant. (kg)</th>
            <th>Sacrificio más antiguo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.productos.map((p, k) => {
            const e = estadoAntiguedad(p.diasMasAntigua);
            return (
              <tr key={p.codigo} className={tr}>
                <td className="text-muted-foreground">{pad(k + 1, d.productos.length)}</td>
                <td>
                  <Link to={`${raiz}/${d.grupo.id}/${encodeURIComponent(p.codigo)}`} className={cn(filtro, 'mr-2')} title={`Órdenes de ${p.producto}`} aria-label={`Ver órdenes de ${p.producto}`}>
                    <Filter className="size-4" />
                  </Link>
                  {p.codigo} - {p.producto}
                </td>
                {d.modo === 'cliente' && (
                  <td className="max-w-56 truncate text-muted-foreground" title={p.bodegas.join(', ')}>
                    {p.bodegas.join(', ')}
                  </td>
                )}
                <td className="text-right">{fmtEntero(p.ordenes)}</td>
                <td className="text-right">{fmtEntero(p.unidades)}</td>
                <td className="text-right font-semibold">{kg1.format(p.kg)}</td>
                <td>
                  {p.sacrificioMasAntiguo ? fmtFecha(p.sacrificioMasAntiguo) : '—'}
                  {p.diasMasAntigua != null && <span className={cn('ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>{p.diasMasAntigua} d</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={d.modo === 'cliente' ? 3 : 2} className="text-right">
              Totales · {fmtEntero(d.totales.ordenes)} órdenes
            </td>
            <td />
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg1.format(d.totales.kg)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Ordenes({ d, raiz }: { d: NonNullable<ReturnType<typeof useCanOrdenes>['data']>; raiz: string }) {
  if (!d.ordenes.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">Ya no hay {d.producto.nombre.toLowerCase()} en existencia.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Orden No.</th>
            <th>Origen</th>
            <th>Sacrificio para</th>
            <th>{d.modo === 'cliente' ? 'Bodegas' : 'Cavas'}</th>
            <th>Especies</th>
            <th className="text-right">Unidades</th>
            <th className="text-right">Cant. (kg)</th>
            <th>Fec. sacrificio</th>
            <th className="text-right">Días</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.ordenes.map((o, k) => {
            const e = estadoAntiguedad(o.dias);
            return (
              <tr key={o.orden} className={cn(tr, o.dias != null && o.dias > 7 && 'bg-red-50/70', o.dias != null && o.dias > 3 && o.dias <= 7 && 'bg-amber-50/70')}>
                <td className="text-muted-foreground">{pad(k + 1, d.ordenes.length)}</td>
                <td className="font-semibold">
                  <Link to={`${raiz}/${d.grupo.id}/${encodeURIComponent(d.producto.codigo)}/${o.orden}`} className={cn(filtro, 'mr-2')} title={`Piezas de la ${o.orden}`} aria-label={`Ver piezas de la ${o.orden}`}>
                    <Filter className="size-4" />
                  </Link>
                  {o.orden}
                </td>
                <td className="text-muted-foreground">{ORIGEN[o.tipo]}</td>
                <td className="max-w-56 truncate" title={o.ordenCliente}>
                  {o.ordenCliente}
                </td>
                <td className="max-w-48 truncate text-muted-foreground" title={(d.modo === 'cliente' ? o.bodegas : o.cavas).join(', ')}>
                  {(d.modo === 'cliente' ? o.bodegas : o.cavas).join(', ') || '—'}
                </td>
                <td className="whitespace-nowrap" title={o.especiesTexto || undefined}>
                  {o.especies.length ? (
                    <span className="inline-flex flex-wrap gap-1">
                      {o.especies.map((e) => (
                        <span key={e.especie} className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold">
                          {fmtEntero(e.unidades)} {e.especie}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="text-right">{fmtEntero(o.unidades)}</td>
                <td className="text-right font-semibold">{kg1.format(o.kg)}</td>
                <td>{o.fechaSacrificio ? fmtFecha(o.fechaSacrificio) : '—'}</td>
                <td className="text-right">{o.dias ?? '—'}</td>
                <td>
                  <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>{e.label}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={6} className="text-right">
              Totales · {fmtEntero(d.totales.ordenes)} órdenes
            </td>
            <td className="text-right tabular-nums">{fmtEntero(d.totales.unidades)}</td>
            <td className="text-right tabular-nums text-sm">{kg1.format(d.totales.kg)}</td>
            <td colSpan={3} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Piezas({ d }: { d: NivelPiezasCanales }) {
  if (!d.piezas.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">La {d.orden} ya no tiene piezas de {d.producto.nombre.toLowerCase()} aquí.</p>;
  return (
    <div className="scrollbar-app overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={th}>
          <tr>
            <th>No.</th>
            <th>Orden No.</th>
            <th>Precinto · barcode</th>
            <th>Turno</th>
            <th>Especie</th>
            <th>Bodega · cava</th>
            <th className="text-right">Cant. (kg)</th>
            <th>Fec. sacrificio</th>
            <th className="text-right">Días</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {d.piezas.map((p, k) => {
            const e = estadoAntiguedad(p.dias);
            return (
              <tr key={p.id} className={tr}>
                <td className="text-muted-foreground">{pad(k + 1, d.piezas.length)}</td>
                <td>{d.orden}</td>
                <td className="font-mono font-semibold">
                  {p.tipo === 'canal' ? (
                    <Link to={`/recibo-materia-prima/consultar-animal?codigo=${encodeURIComponent(p.codigo)}`} className="text-primary underline-offset-2 hover:underline" title="Ver la trazabilidad del animal">
                      {p.codigo}
                    </Link>
                  ) : (
                    p.codigo
                  )}
                </td>
                <td>{p.turno ?? '—'}</td>
                <td>{p.especie ?? '—'}</td>
                <td className="text-muted-foreground">
                  {p.bodega.code} - {p.bodega.nombre}
                  {p.cava ? ` · ${p.cava}` : ''}
                </td>
                <td className="text-right font-semibold">{kg1.format(p.kg)}</td>
                <td>{p.fechaSacrificio ? fmtFecha(p.fechaSacrificio) : '—'}</td>
                <td className="text-right">{p.dias ?? '—'}</td>
                <td>
                  <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>{e.label}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className={tfoot}>
          <tr>
            <td colSpan={6} className="text-right">
              Totales · {fmtEntero(d.totales.piezas)} piezas
            </td>
            <td className="text-right tabular-nums text-sm">{kg1.format(d.totales.kg)}</td>
            <td colSpan={3} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Traslado de piezas de canal entre bodegas: una pieza o todas las de la orden, a una bodega de cualquier cliente. */
function TrasladoDialog({ abierto, d, onCerrar, onHecho }: { abierto: boolean; d: NivelPiezasCanales; onCerrar: () => void; onHecho: (h: TrasladoCanalesHecho) => void }) {
  const destinos = useBodegasDestino(abierto);
  const trasladar = useTrasladarCanales();
  const [seleccion, setSeleccion] = useState<'todas' | string>('todas');
  const [destinoId, setDestinoId] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setSeleccion('todas');
    setDestinoId('');
    setObservaciones('');
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !trasladar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto) return null;
  const origen = d.piezas[0]?.bodega;
  const elegidas = seleccion === 'todas' ? d.piezas : d.piezas.filter((p) => p.id === seleccion);
  const destino = destinos.data?.find((b) => b.id === destinoId) ?? null;
  const puedeGuardar = !!origen && elegidas.length > 0 && !!destino && destino.id !== origen.id && !trasladar.isPending;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar || !destino || !origen) return;
    setError(null);
    try {
      const h = await trasladar.mutateAsync({ origenBodegaId: origen.id, destinoBodegaId: destino.id, piezas: elegidas.map((p) => ({ id: p.id, tipo: p.tipo })), observaciones: observaciones.trim() || undefined });
      onHecho(h);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo hacer el traslado.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !trasladar.isPending && onCerrar()}>
      <form onSubmit={guardar} role="dialog" aria-modal aria-labelledby="traslado-canales-titulo" className="scrollbar-app max-h-full w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <ArrowRightLeft className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="traslado-canales-titulo" className="text-base font-semibold">
              Traslado de canales entre bodegas
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Las piezas pasan a la bodega destino y queda la remisión TBB. Si la bodega es de otro cliente, las canales pasan a ser de ese cliente.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={trasladar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Orden No." htmlFor="tc-orden">
            <Input id="tc-orden" readOnly tabIndex={-1} value={d.orden} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Sacrificio para" htmlFor="tc-cliente">
            <Input id="tc-cliente" readOnly tabIndex={-1} value={d.ordenCliente ?? '—'} className={bloqueado} />
          </Campo>
          <Campo etiqueta="Pieza" htmlFor="tc-producto" className="sm:col-span-2">
            <Input id="tc-producto" readOnly tabIndex={-1} value={`${d.producto.codigo} - ${d.producto.nombre}`} className={cn(bloqueado, 'text-primary')} />
          </Campo>
          <Campo etiqueta={`Origen · ${origen ? `${origen.code} - ${origen.nombre}` : ''} (${d.grupo.cliente.concepto})`} htmlFor="tc-pieza">
            <Select id="tc-pieza" value={seleccion} onChange={(e) => setSeleccion(e.target.value)}>
              <option value="todas">Todas las piezas ({d.piezas.length})</option>
              {d.piezas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo} ({kg1.format(p.kg)} kg{p.cava ? ` · ${p.cava}` : ''})
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="Destino (cliente - bodega)" htmlFor="tc-destino">
            <Combobox id="tc-destino" value={destinoId} onChange={setDestinoId} options={(destinos.data ?? []).filter((b) => b.id !== origen?.id).map((b) => ({ value: b.id, label: `${b.cliente} - ${b.code} ${b.nombre}` }))} placeholder={destinos.isLoading ? 'Cargando bodegas…' : 'Escribe el cliente o la bodega'} emptyText="Ninguna bodega coincide" />
          </Campo>
          <Campo etiqueta="Observaciones (opcional)" htmlFor="tc-obs" className="sm:col-span-2">
            <Input id="tc-obs" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} autoComplete="off" />
          </Campo>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Se trasladan {fmtEntero(elegidas.length)} pieza(s) · {kg1.format(elegidas.reduce((s, p) => s + p.kg, 0))} kg{destino ? ` a ${destino.cliente} - ${destino.code} ${destino.nombre}${destino.clienteId !== d.grupo.cliente.id ? ' · cambian de dueño' : ''}.` : '.'}
          </p>
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
              {error}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={trasladar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {trasladar.isPending && <LoaderCircle className="animate-spin" />}
            Trasladar
          </Button>
        </div>
      </form>
    </div>
  );
}
