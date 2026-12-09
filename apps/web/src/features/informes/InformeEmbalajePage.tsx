import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleX, LoaderCircle, Lock, LockOpen, RefreshCw, Search, Store, Tag } from 'lucide-react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import { agruparPorTienda, useInformeEmbalaje, type EtiquetaEmbalaje, type InformeEmbalaje } from './api';
import { TIPOS, cfg, consecutivo, lote, type TipoInforme } from './tipo-informe';
import { generarInformeEmbalajeExcel, generarInformeEmbalajePdf, generarInformeEmbalajeTiendasExcel, generarInformeEmbalajeTiendasPdf } from './informe-embalaje-export';
import type { HojaSacrificio } from './sacrificio-excel';
import { VistaHoja } from './VistaHoja';

/* Informe detallado de embalaje de una OP (primera etiqueta de cada fila en Informe desposte):
 * una fila por etiqueta impresa, en el orden en que salieron de la impresora, con su código de
 * barras, producto, unidades, peso neto, operario, tienda y canastilla; totales abajo y un
 * resumen por producto. Se puede filtrar por producto o buscar por barcode/operario/tienda. */

const kg2 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtKg = (n: number | null | undefined) => (n == null ? '—' : kg2.format(n));
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const hora = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const fmtHora = (iso: string) => hora.format(new Date(iso));
const pad2 = (n: number) => String(n).padStart(2, '0');
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');
const operarioDe = (e: EtiquetaEmbalaje) => (e.operarioDocumento ? `${e.operarioDocumento} - ${e.operario}` : e.operario);

function Dato({ etiqueta, valor, destacado, className }: { etiqueta: string; valor: React.ReactNode; destacado?: boolean; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-0.5 px-4 py-3 text-center', className)}>
      <dt className="text-xs font-semibold text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-sm', destacado && 'font-semibold text-primary')}>{valor}</dd>
    </div>
  );
}

export const InformeEmbalajePage = () => <InformeEmbalajeBase tipo="desposte" porTiendas={false} />;
export const InformeEmbalajeAcondPage = () => <InformeEmbalajeBase tipo="acondicionamiento" porTiendas={false} />;
export const InformeEmbalajeTiendasAcondPage = () => <InformeEmbalajeBase tipo="acondicionamiento" porTiendas />;
/** Segunda etiqueta de la fila: las mismas etiquetas seccionadas por tienda (canales asignadas y subtotales). */
export const InformeEmbalajeTiendasPage = () => <InformeEmbalajeBase tipo="desposte" porTiendas />;

function InformeEmbalajeBase({ tipo, porTiendas }: { tipo: TipoInforme; porTiendas: boolean }) {
  const c = TIPOS[tipo];
  const { id } = useParams();
  const { data, isLoading, isError, isFetching, refetch } = useInformeEmbalaje(tipo, id);
  const { user } = useAuth();
  const tituloReporte = `{c.reporte.charAt(0)}${c.reporte.slice(1).toLowerCase()} ${porTiendas ? 'x tiendas' : 'detallado'}`;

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
  const verPdf = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await (porTiendas ? generarInformeEmbalajeTiendasPdf : generarInformeEmbalajePdf)(data, user?.fullName ?? '');
      setPdf({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: `${tituloReporte} · ${consecutivo(data)}` });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await (porTiendas ? generarInformeEmbalajeTiendasExcel : generarInformeEmbalajeExcel)(data, user?.fullName ?? '');
      setPdf({ url, nombre, hoja, titulo: `${tituloReporte} · Excel · ${consecutivo(data)}` });
    } finally {
      setGenerando(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando informe…'} contenido={pdf?.hoja ? <VistaHoja hoja={pdf.hoja} /> : undefined} onCerrar={cerrarPdf} />
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            {porTiendas ? <Store className="size-6" /> : <Tag className="size-6" />}
          </span>
          <div>
            <p className="text-sm text-muted-foreground">
              <Link to={c.ruta} className="hover:underline">
                {c.titulo}
              </Link>
              {data && (
                <>
                  {' / '}
                  <Link to={`{c.ruta}/${data.id}`} className="hover:underline">
                    Informe de producción
                  </Link>
                </>
              )}
            </p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{porTiendas ? 'Informe detallado de embalaje x tiendas' : 'Informe detallado de embalaje'} {data ? consecutivo(data) : ''}</h1>
          </div>
        </div>
        <div role="toolbar" aria-label="Archivos del informe" className="order-3 -mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:order-2 sm:-mb-1 sm:flex-1 sm:basis-auto">
          <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonBarra(true)}>
            <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
          </button>
          <button type="button" title={`${tituloReporte} en PDF`} aria-label={`${tituloReporte} en PDF`} onClick={() => void verPdf()} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="PDF" />
          </button>
          <button type="button" title={`${tituloReporte} en Excel`} aria-label={`${tituloReporte} en Excel`} onClick={() => void verExcel()} disabled={!data || generando} className={botonBarra(!!data)}>
            <IconoArchivo letra="X" />
          </button>
        </div>
        <Link to={c.ruta} title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={cn(botonIcono, 'order-2 -mb-1.5 ml-auto sm:order-3 sm:-mb-1')}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden de producción o no se pudo cargar.</Card>}
      {data && (porTiendas ? <CuerpoTiendas r={data} /> : <Cuerpo r={data} />)}
    </div>
  );
}

function Cabecera({ r }: { r: InformeEmbalaje }) {
  return (
    <Card className="overflow-hidden">
      <dl className="grid grid-cols-2 divide-y divide-border sm:grid-cols-7 sm:divide-x sm:divide-y-0">
        <Dato etiqueta="Cliente" valor={r.clienteNit ? `${r.clienteNit} - ${r.cliente}` : r.cliente} className="col-span-2" />
        <Dato etiqueta="Consecutivo" valor={consecutivo(r)} destacado />
        <Dato etiqueta="Fecha de sacrificio" valor={r.fechasSacrificio.map(fmtFecha).join(', ') || '—'} />
        <Dato etiqueta={`Fecha de ${cfg(r).fechaProceso}`} valor={fmtFecha(r.fechaIngreso)} />
        <Dato etiqueta="Etiquetas" valor={fmtEntero(r.totalesEtiquetas.etiquetas)} />
        <Dato
          etiqueta="Estado"
          valor={
            <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', r.cerrada ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
              {r.cerrada ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
              {r.cerrada ? 'Finalizada' : 'Activa'}
            </span>
          }
        />
      </dl>
    </Card>
  );
}

/* Informe x tiendas: una sección por tienda con las canales que le asignó la preparación, sus
 * etiquetas (numeradas desde 01 en cada tienda, como FrigoAPP) y subtotales; totales al final. */
function CuerpoTiendas({ r }: { r: InformeEmbalaje }) {
  const grupos = useMemo(() => agruparPorTienda(r), [r]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const t = r.totalesEtiquetas;
  const canalesAsignadas = grupos.reduce((s, g) => s + g.canales, 0);
  const conPreparacion = cfg(r).preparacion;

  return (
    <>
      <Cabecera r={r} />

      <Card className="overflow-hidden">
        <dl className={cn('grid grid-cols-2 divide-y divide-border sm:divide-x sm:divide-y-0', conPreparacion ? 'sm:grid-cols-4' : 'sm:grid-cols-3')}>
          <Dato etiqueta="Tiendas" valor={fmtEntero(grupos.length)} destacado />
          {conPreparacion && <Dato etiqueta="Canales repartidas" valor={`${fmtEntero(canalesAsignadas)} de ${fmtEntero(r.totalesTraslado.piezas)}`} />}
          <Dato etiqueta="Unidades" valor={fmtEntero(t.unds)} />
          <Dato etiqueta="Total (kg)" valor={fmtKg(t.kg)} />
        </dl>
      </Card>

      {grupos.length === 0 && <Card className="px-4 py-8 text-center text-sm text-muted-foreground">Esta orden aún no tiene etiquetas impresas{conPreparacion ? ' ni tiendas con canales asignadas' : ''}.</Card>}

      {grupos.map((g) => {
        const colapsada = abierta !== null && abierta !== g.codigo;
        return (
          <Card key={g.codigo} className="overflow-hidden">
            <button type="button" onClick={() => setAbierta(abierta === g.codigo ? null : g.codigo)} aria-expanded={!colapsada} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-muted/50 px-4 py-2.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <Store className="size-4 shrink-0 text-muted-foreground" />
              <h2 className="text-sm font-semibold">
                Tienda {g.codigo} <span className="font-normal text-muted-foreground">|</span> {g.nombre}
              </h2>
              <span className="ml-auto flex flex-wrap items-center gap-x-4 text-xs tabular-nums text-muted-foreground">
                {conPreparacion && (
                  <span>
                    <strong className="font-semibold text-foreground">{fmtEntero(g.canales)}</strong> {g.canales === 1 ? 'canal' : 'canales'}
                  </span>
                )}
                <span>
                  <strong className="font-semibold text-foreground">{fmtEntero(g.etiquetas.length)}</strong> etiquetas
                </span>
                <span>
                  <strong className="font-semibold text-foreground">{fmtKg(g.kg)}</strong> kg
                </span>
              </span>
            </button>
            {!colapsada &&
              (g.etiquetas.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">Sin etiquetas impresas para esta tienda.</p>
              ) : (
                <div className="scrollbar-app max-h-[60vh] overflow-auto">
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead className="sticky top-0 z-10 bg-card text-center text-xs text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">
                      <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
                        <th className="w-12">No.</th>
                        <th className="w-24">Barcode</th>
                        <th className="w-20">Código</th>
                        <th>Producto</th>
                        <th className="w-16">Unds.</th>
                        <th className="w-24">Peso (kg)</th>
                        <th className="w-20">Canast.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-center tabular-nums">
                      {g.etiquetas.map((e, i) => (
                        <tr key={e.id} className="hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-1.5">
                          <td>{pad2(i + 1)}</td>
                          <td>{e.codigo ?? '—'}</td>
                          <td>{e.productoCodigo}</td>
                          <td className="text-left">{e.producto}</td>
                          <td>{pad2(e.unds)}</td>
                          <td>{fmtKg(e.kg)}</td>
                          <td>{e.canastilla == null ? '—' : <span className={cn(!e.canastillaCerrada && 'text-muted-foreground')}>{e.canastilla}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="sticky bottom-0 border-t border-border bg-muted text-center text-sm font-semibold tabular-nums">
                      <tr className="[&>td]:px-2 [&>td]:py-2.5">
                        <td colSpan={4} className="text-right">
                          Subtotal tienda {g.codigo}
                        </td>
                        <td>{fmtEntero(g.unds)}</td>
                        <td>{fmtKg(g.kg)}</td>
                        <td className="font-normal text-muted-foreground">{fmtEntero(g.etiquetas.length)} etiq.</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ))}
          </Card>
        );
      })}

      {grupos.length > 0 && (
        <Card className="overflow-hidden">
          <dl className="grid grid-cols-2 divide-y divide-border bg-muted/30 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <Dato etiqueta="Unidades (etiquetas)" valor={fmtEntero(t.etiquetas)} destacado />
            <Dato etiqueta="Empaques" valor={fmtEntero(t.unds)} destacado />
            <Dato etiqueta="Total (kg)" valor={fmtKg(t.kg)} destacado />
            <Dato etiqueta="Mermas" valor={`${t.mermaKg >= 0 ? '+' : ''}${fmtKg(t.mermaKg)} kg | ${t.mermaPct == null ? '—' : `${t.mermaPct >= 0 ? '+' : ''}${fmtKg(t.mermaPct)} %`}`} />
          </dl>
        </Card>
      )}
    </>
  );
}

function Cuerpo({ r }: { r: InformeEmbalaje }) {
  const [producto, setProducto] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return r.etiquetas
      .map((e, i) => ({ e, n: i + 1 }))
      .filter(({ e }) => !producto || e.productoCodigo === producto)
      .filter(({ e }) => !q || [e.codigo, e.productoCodigo, e.producto, e.operario, e.operarioDocumento, e.tienda, e.tiendaCodigo, e.canastillaCodigo].some((v) => v?.toLowerCase().includes(q)));
  }, [r.etiquetas, producto, busqueda]);
  const filtrando = !!producto || !!busqueda.trim();
  const tot = filtrando ? { etiquetas: filtradas.length, unds: filtradas.reduce((s, x) => s + x.e.unds, 0), kg: filtradas.reduce((s, x) => s + x.e.kg, 0) } : r.totalesEtiquetas;

  return (
    <>
      <Cabecera r={r} />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 border-b border-border bg-muted/50 px-4 py-2.5">
          <h2 className="mr-auto text-sm font-semibold">Etiquetas impresas No. {lote(r)}</h2>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor="embalaje-producto">Producto</label>
            <Combobox id="embalaje-producto" value={producto} onChange={setProducto} options={r.porProducto.map((p) => ({ value: p.codigo, label: `${p.codigo} - ${p.producto}` }))} placeholder="Todos los productos" emptyText="Ningún producto coincide" className="w-full sm:w-72" />
          </div>
          <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Search className="size-3.5" /> Buscar
            </span>
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Barcode, operario, tienda, canastilla" className="w-full sm:w-64" />
          </label>
        </div>
        {r.etiquetas.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Esta orden aún no tiene etiquetas impresas.</p>
        ) : filtradas.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Ninguna etiqueta coincide con el filtro.</p>
        ) : (
          <div className="scrollbar-app max-h-[70vh] overflow-auto">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="sticky top-0 z-10 bg-card text-center text-xs text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
                  <th className="w-12">No.</th>
                  <th className="w-24">Barcode</th>
                  <th className="w-20">Código</th>
                  <th>Producto</th>
                  <th className="w-16">Unds.</th>
                  <th className="w-24">Peso (kg)</th>
                  <th>Operario</th>
                  <th className="w-36">Tienda</th>
                  <th className="w-20">Canast.</th>
                  <th className="w-24">Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-center tabular-nums">
                {filtradas.map(({ e, n }) => (
                  <tr key={e.id} className="hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-2 [&>td]:py-1.5">
                    <td>{pad2(n)}</td>
                    <td>{e.codigo ?? '—'}</td>
                    <td>{e.productoCodigo}</td>
                    <td className="text-left">
                      {e.producto}
                      {e.sobrante && <span className="ml-1.5 rounded-full bg-muted px-1.5 py-px text-[10px] font-semibold text-muted-foreground">sobrante</span>}
                    </td>
                    <td>{pad2(e.unds)}</td>
                    <td>{fmtKg(e.kg)}</td>
                    <td className="text-left">{operarioDe(e)}</td>
                    <td className="max-w-36 truncate text-left" title={`${e.tiendaCodigo} - ${e.tienda}`}>
                      {e.tiendaCodigo} - {e.tienda}
                    </td>
                    <td>{e.canastilla == null ? '—' : <span className={cn(!e.canastillaCerrada && 'text-muted-foreground')} title={e.canastillaCerrada ? 'Canastilla cerrada' : 'Canastilla abierta'}>{e.canastilla}</span>}</td>
                    <td className="text-muted-foreground">{fmtHora(e.fecha)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 border-t border-border bg-muted text-center text-sm font-semibold tabular-nums">
                <tr className="[&>td]:px-2 [&>td]:py-2.5">
                  <td colSpan={4} className="text-right">
                    {filtrando ? 'Totales del filtro' : 'Totales'}
                  </td>
                  <td>{fmtEntero(tot.unds)}</td>
                  <td>{fmtKg(tot.kg)}</td>
                  <td colSpan={4} className="text-left font-normal text-muted-foreground">
                    {fmtEntero(tot.etiquetas)} etiquetas{filtrando ? ` de ${fmtEntero(r.totalesEtiquetas.etiquetas)}` : ''}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
