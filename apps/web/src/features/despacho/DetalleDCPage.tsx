import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, Copy, FileText, History, LoaderCircle, MessageCircle, Printer, RefreshCw, Scale, SquarePen, Truck } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { AvisosChip } from '@/features/informes/InformeDespostePage';
import { duracionMin } from './informe-canal-fria-export';
import { textoWhatsAppOrden } from './listar-dc-export';
import { EstadoOrdenChip, TipoChip } from './ListarDCPage';
import { cargarRemisionCanales, TIPO_DESPACHO, useDetalleOrdenDC, type DetalleOrdenDC } from './ordenes-api';
import { generarRemisionCanalesPdf } from './remision-canales-pdf';

/* 08A Despacho → 08.1 Listar → ficha de la orden de despacho 2.0: la vista de FrigoAPP (OS No.,
 * fechas, cliente, estado) con estado real y avisos, el contenido según el tipo (canales: piezas,
 * animales, lotes, caliente/frío, merma; posta: empaques, unds, kg, productos, origen OP/OC,
 * arrumes), la línea de tiempo (registrada → lecturas → cierre → guía), el personal, las
 * remisiones con su guía y el acceso al informe del tipo, editar y crear la guía. */

const kg2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const soloHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const ACCION: Record<string, { texto: string; clase: string }> = {
  creada: { texto: 'Registrada', clase: 'bg-muted text-muted-foreground' },
  pistoleo: { texto: 'Lectura', clase: 'bg-sky-100 text-sky-800' },
  arrume: { texto: 'Arrume', clase: 'bg-violet-100 text-violet-800' },
  cerrada: { texto: 'Alistada', clase: 'bg-emerald-100 text-emerald-800' },
  guia: { texto: 'Guía', clase: 'bg-amber-100 text-amber-900' },
};
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export function DetalleDCPage() {
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useDetalleOrdenDC(id);
  const { user } = useAuth();
  const [pdf, setPdf] = useState<DocumentoPdf | null>(null);
  const [generando, setGenerando] = useState(false);
  const [errorPdf, setErrorPdf] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoWhatsAppOrden(data, window.location.href);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  const imprimir = async (ordenId: string) => {
    setGenerando(true);
    setErrorPdf(null);
    try {
      const datos = await cargarRemisionCanales(ordenId);
      const r = await generarRemisionCanalesPdf(datos, user?.fullName ?? '');
      setPdf({ url: URL.createObjectURL(r.doc.output('blob')), nombre: r.nombre });
    } catch (err) {
      setErrorPdf(mensajeError(err, 'No se pudo generar la remisión.'));
    } finally {
      setGenerando(false);
    }
  };
  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo="Remisión de despacho de canales" onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Truck className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to="/despacho/listar" className="hover:underline">
                Despacho · Listar
              </Link>
            </p>
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
              Orden de despacho {data ? `DC${data.dc}` : ''}
              {data && <TipoChip tipo={data.tipo} />}
              {data && <EstadoOrdenChip estado={data.estadoReal} cerradaAt={data.cerradaAt} />}
              {data && <AvisosChip avisos={data.avisos} />}
            </h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Acciones de la orden" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          {data && (
            <>
              <Link to={`${TIPO_DESPACHO[data.tipo].informe}/${data.id}`} title={`Informe de ${TIPO_DESPACHO[data.tipo].label.toLowerCase()} de esta orden`} className={botonIcono}>
                <FileText className="size-6" />
              </Link>
              {!data.alistada && (
                <Link to={`/despacho/editar/${data.id}`} title="Editar información" className={botonIcono}>
                  <SquarePen className="size-6" />
                </Link>
              )}
              <Link to={`/despacho/registrar?como=${data.id}`} title="Registrar otra orden igual (mismo tipo, cliente y tienda)" aria-label="Registrar otra orden igual" className={botonIcono}>
                <Copy className="size-6" />
              </Link>
              <button type="button" title="Copiar resumen para WhatsApp" aria-label="Copiar resumen para WhatsApp" onClick={() => void copiarWhatsApp()} className={botonIcono}>
                <MessageCircle className={cn('size-6', copiado ? 'text-emerald-600' : 'text-emerald-700')} />
              </button>
            </>
          )}
        </div>
        <Link to="/despacho/listar" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>
      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de despacho o no se pudo cargar.</Card>}
      {errorPdf && <Card role="alert" className="px-5 py-3 text-sm text-destructive">{errorPdf}</Card>}
      {data && <Ficha o={data} imprimir={() => void imprimir(data.id)} generando={generando} />}
    </div>
  );
}

/** Ficha 2.0 de la orden; también la usa Editar información encima del formulario. */
export function Ficha({ o, imprimir, generando, compacta }: { o: DetalleOrdenDC; imprimir: () => void; generando: boolean; compacta?: boolean }) {
  const t = TIPO_DESPACHO[o.tipo];
  const r = o.registrado;
  const c = o.contenido;
  const ti = o.tiempos;
  const posta = o.tipo === 'posta';
  const registrado = posta ? `${fmtEntero(r.productos)} empaques` : `${fmtEntero(r.canales + r.recibidas)} canales${r.recibidas ? ` (${fmtEntero(r.recibidas)} recibidas)` : ''}`;
  const sinGuia = o.alistada && o.remisiones.some((m) => !m.guia);
  return (
    <>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="DC No." valor={`DC${o.dc}`} destacado />
          <Dato etiqueta="Tipo de despacho" valor={t.label} />
          <Dato etiqueta="Fec. de registro" valor={<>{fmtFecha(o.fechaRegistro)}{o.registroDesfasado && <span className="ml-1 text-[11px] text-amber-700" title="La estación la creó pasada la medianoche y guardó la fecha del día anterior">desfasada</span>}</>} />
          <Dato etiqueta="Fec. de proceso" valor={fmtFecha(o.fecha)} destacado />
          <Dato etiqueta="Estado" valor={<EstadoOrdenChip estado={o.estadoReal} cerradaAt={o.cerradaAt} />} />
          <Dato etiqueta="Registrado" valor={r.empaques ? `${registrado} · ${kg2.format(r.kg)} kg` : 'Nada todavía'} />
        </dl>
        <dl className="grid grid-cols-2 divide-y divide-border border-t border-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
          <Dato etiqueta="Cliente" valor={o.cliente.nit ? `${o.cliente.nit} - ${o.cliente.concepto}` : o.cliente.concepto} className="col-span-2" />
          <Dato etiqueta={o.tienda ? 'Tienda' : 'Destino'} valor={o.destino ?? 'Al cliente'} className="col-span-2" />
          <Dato etiqueta="Guía de transporte" valor={o.guia ? <Link to={`/despacho/guias-transporte?buscar=${encodeURIComponent(o.guia.codigo)}`} className="font-semibold text-primary underline-offset-2 hover:underline" title={`${o.guia.placa} · ${o.guia.conductor}`}>{o.guia.codigo}</Link> : sinGuia ? <Link to={`/despacho/guias-transporte?dc=${o.id}`} className="font-medium text-amber-800 underline-offset-2 hover:underline">Sin guía · crear</Link> : '—'} />
          <Dato etiqueta="Alistamiento" valor={ti.primera ? `${soloHora(ti.primera)} – ${ti.ultima ? soloHora(ti.ultima) : ''} · ${duracionMin(ti.minutosAlistamiento)}${ti.empaquesHora ? ` · ${ti.empaquesHora} emp/h` : ''}` : '—'} />
        </dl>
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {t.label}: {t.descripcion}. Registrada por {o.creadaPor} el {fmtHora(o.creadaAt)}.
          {ti.esperaMin != null && ti.esperaMin > 0 ? ` Primera lectura ${duracionMin(ti.esperaMin)} después.` : ''}
          {ti.minutosTotal != null ? ` Cerrada ${duracionMin(ti.minutosTotal)} después de registrarla.` : ''}
          {!o.alistada && o.estado === 'activo' && ' Está abierta en la estación; cuando la cierren quedará alistada con su remisión.'}
          {!o.alistada && o.estado === 'inactivo' && ' No se muestra en la estación; actívala en Editar información para que la vean.'}
        </p>
        {o.avisos.length > 0 && (
          <ul className="flex flex-col gap-1 border-t border-border bg-amber-50/60 px-4 py-2 text-xs">
            {o.avisos.map((a, i) => (
              <li key={i} className={cn('flex items-start gap-1.5', a.grave ? 'text-red-800' : 'text-amber-900')}>
                <span className={cn('mt-1 size-1.5 shrink-0 rounded-full', a.grave ? 'bg-red-500' : 'bg-amber-500')} />
                {a.texto}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {r.empaques > 0 && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 text-sm">
            <span className="font-semibold">{posta ? 'Productos despachados' : 'Canales despachadas'}</span>
            <Link to={`${t.informe}/${o.id}`} className="ml-auto text-xs font-medium text-primary underline-offset-2 hover:underline">
              Ver el informe completo →
            </Link>
          </div>
          {posta ? (
            <>
              <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
                <Dato etiqueta="Empaques · unds." valor={`${fmtEntero(c.productos.empaques)} · ${fmtEntero(c.productos.unds)}`} />
                <Dato etiqueta="Cant. (kg)" valor={kg2.format(c.productos.kg)} destacado />
                <Dato etiqueta="Productos" valor={fmtEntero(c.productos.productos)} />
                <Dato etiqueta="Origen" valor={c.productos.porOrigen.length ? c.productos.porOrigen.map((x) => `${x.origen} (${x.empaques})`).join(', ') : '—'} className="col-span-2" />
                <Dato etiqueta="Arrumes" valor={c.productos.arrumes.length ? <>{c.productos.arrumes.length}{c.productos.arrumes.some((a) => a.brutoKg != null) && <span className={cn('ml-1 text-xs', c.productos.arrumesFuera ? 'font-semibold text-amber-700' : 'text-emerald-700')}>{c.productos.arrumesDifKg > 0 ? '+' : ''}{kg2.format(c.productos.arrumesDifKg)} kg</span>}</> : '—'} />
              </dl>
              {c.productos.arrumes.length > 0 && (
                <div className="scrollbar-app overflow-x-auto border-t border-border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                      <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                        <th>
                          <span className="inline-flex items-center gap-1"><Scale className="size-3.5" /> Arrume</span>
                        </th>
                        <th className="text-right">Empaques</th>
                        <th className="text-right">Esperado (kg)</th>
                        <th className="text-right">Báscula (kg)</th>
                        <th className="text-right">Diferencia</th>
                        <th>Terminado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {c.productos.arrumes.map((a) => (
                        <tr key={a.numero ?? a.terminadoAt} className={cn('tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', a.fuera && 'bg-amber-50/60')}>
                          <td className="font-semibold">N.º {a.numero ?? '?'}</td>
                          <td className="text-right">{fmtEntero(a.empaques)}</td>
                          <td className="text-right">{kg2.format(a.esperadoKg)}</td>
                          <td className="text-right">{a.brutoKg == null ? <span className="text-muted-foreground">sin pesar</span> : kg2.format(a.brutoKg)}</td>
                          <td className={cn('text-right', a.difKg == null ? 'text-muted-foreground' : a.fuera ? 'font-semibold text-amber-700' : 'text-emerald-700')}>{a.difKg == null ? '—' : `${a.difKg > 0 ? '+' : ''}${kg2.format(a.difKg)}`}</td>
                          <td className="text-xs text-muted-foreground">{fmtHora(a.terminadoAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-6 sm:divide-x sm:divide-y-0">
              <Dato etiqueta="Piezas · animales" valor={`${fmtEntero(c.canales.piezas)} · ${fmtEntero(c.canales.animales)}${c.canales.recibidas ? ` · ${c.canales.recibidas} recibidas` : ''}`} />
              <Dato etiqueta="Lotes de sacrificio" valor={c.canales.lotes.length ? <span className="inline-flex flex-wrap justify-center gap-x-2">{c.canales.lotes.map((l) => <Link key={l} to={`/recibo-materia-prima/informe-sacrificio/${l}`} className="text-primary underline-offset-2 hover:underline">OB{l}</Link>)}</span> : '—'} />
              <Dato etiqueta="Caliente (kg)" valor={kg1.format(c.canales.calienteKg + (o.tipo === 'caliente' ? c.canales.recibidasKg : 0))} destacado />
              <Dato etiqueta="Frío (kg)" valor={c.canales.frioKg == null ? (o.tipo === 'frio' ? 'Sin pesar' : '—') : kg1.format(c.canales.frioKg + c.canales.recibidasKg)} />
              <Dato etiqueta="Merma" valor={c.canales.mermaPct == null ? '—' : `${c.canales.mermaPct} %`} />
              <Dato etiqueta="Sin peso en frío" valor={c.canales.sinPesoFrio ? <span className="text-amber-700">{c.canales.sinPesoFrio}</span> : '—'} />
            </dl>
          )}
        </Card>
      )}

      {o.alistada && (
        <Card className="overflow-hidden">
          <h2 className="px-4 pt-3 text-sm font-semibold">Remisiones y guía de transporte</h2>
          <div className="scrollbar-app mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Remisión</th>
                  <th>Tienda · OC</th>
                  <th className="text-right">Empaques</th>
                  <th>Guía de transporte</th>
                  <th>Vehículo · conductor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {o.remisiones.map((m) => (
                  <tr key={m.codigo} className="[&>td]:px-3 [&>td]:py-2">
                    <td className="font-mono font-semibold">
                      {m.codigo}
                      {o.tipo !== 'posta' && (
                        <button type="button" onClick={imprimir} disabled={generando} title="Ver y descargar remisión de canales" aria-label={`Ver y descargar remisión ${m.codigo}`} className="ml-2 inline-flex text-primary disabled:opacity-50">
                          <Printer className="size-4" />
                        </button>
                      )}
                    </td>
                    <td>{m.tienda ? `${m.tienda}${m.ocNumero ? ` · OC ${m.ocNumero}` : ''}` : (o.destino ?? 'Al cliente')}</td>
                    <td className="text-right tabular-nums">{fmtEntero(m.empaques)}</td>
                    <td>
                      {m.guia ? (
                        <Link to={`/despacho/guias-transporte?buscar=${encodeURIComponent(m.guia.codigo)}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                          {m.guia.codigo}
                        </Link>
                      ) : (
                        <Link to={`/despacho/guias-transporte?dc=${o.id}`} className="text-xs font-medium text-amber-800 underline-offset-2 hover:underline">
                          Sin guía · crearla con esta orden
                        </Link>
                      )}
                    </td>
                    <td className="text-muted-foreground">{m.guia ? `${m.guia.placa} · ${m.guia.conductor}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {!o.alistada && o.preordenes.length > 0 && (
        <Card className="overflow-hidden">
          <h2 className="px-4 pt-3 text-sm font-semibold">Pre-órdenes (tiendas) en alistamiento</h2>
          <div className="scrollbar-app mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Tienda</th>
                  <th>OC</th>
                  <th>Estado</th>
                  <th className="text-right">Empaques despachados</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {o.preordenes.map((p) => (
                  <tr key={p.id} className="[&>td]:px-3 [&>td]:py-2">
                    <td>{p.tienda ?? 'Pre-orden sin tienda'}</td>
                    <td>{p.ocNumero ?? '—'}</td>
                    <td>{p.estado === 'terminado' ? 'Alistamiento terminado' : 'En alistamiento'}</td>
                    <td className="text-right tabular-nums">{fmtEntero(p.empaques)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {!compacta && (o.personal.length > 0 || o.linea.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
          {o.personal.length > 0 && (
            <Card className="overflow-hidden">
              <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">Personal de la estación</div>
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                    <th>Operario</th>
                    <th className="text-right">Empaques</th>
                    <th className="text-right">Kg</th>
                    <th>Primera – última</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {o.personal.map((p) => (
                    <tr key={p.id} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                      <td className="max-w-48 truncate">{p.nombre}</td>
                      <td className="text-right">{fmtEntero(p.empaques)}</td>
                      <td className="text-right">{kg1.format(p.kg)}</td>
                      <td>{soloHora(p.primera)} – {soloHora(p.ultima)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          {o.linea.length > 0 && (
            <Card className="overflow-hidden">
              <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm font-semibold">
                <History className="size-4 text-muted-foreground" /> Línea de tiempo
              </div>
              <ul className="divide-y divide-border">
                {o.linea.map((b, i) => {
                  const a = ACCION[b.accion] ?? { texto: b.accion, clase: 'bg-muted text-muted-foreground' };
                  return (
                    <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 py-2 text-sm">
                      <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">{fmtHora(b.fecha)}</span>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', a.clase)}>{a.texto}</span>
                      <span className="min-w-0 flex-1">{b.detalle}</span>
                      <span className="text-xs text-muted-foreground">{b.usuario}</span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}