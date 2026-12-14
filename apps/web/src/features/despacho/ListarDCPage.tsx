import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Ban, CalendarDays, FileSpreadsheet, FileText, Filter, ListOrdered, LoaderCircle, MessageCircle, PackageCheck, RefreshCw, Search, SquarePen, Truck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarPinDialog } from '@/components/ui/confirmar-pin-dialog';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn, plantToday } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { fmtEntero } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { AvisosChip, hora } from '@/features/informes/InformeDespostePage';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { duracionMin } from './informe-canal-fria-export';
import { ESTADO_REAL_ORDEN, generarListadoOrdenesExcel, generarListadoOrdenesPdf, textoWhatsAppOrdenes } from './listar-dc-export';
import { filtroValido, TIPO_DESPACHO, useLoteOrdenesDC, useOrdenesDespacho, type EstadoRealDC, type FiltroOrdenes, type ListaOrdenesDC, type ResultadoLoteDC, type TipoDespacho } from './ordenes-api';

/* 08A Despacho → 08.1 Listar / 08.3 Editar información (lista) 2.0: la "Lista de órdenes de
 * despacho" de FrigoAPP (DC No., tipo, cliente, destino, fecha, registrado, guía, estado) con
 * estado real y avisos, tiempos de alistamiento, resumen del rango que filtra, búsqueda, vista
 * por día, consolidado cliente × tipo con tiempos y personal, DC anuladas (los huecos del
 * consecutivo) y exportes (PDF, Excel, WhatsApp). En Listar la DC abre su ficha; en Editar
 * información abre el formulario de edición. */

const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const inicioMes = () => `${plantToday().slice(0, 7)}-01`;
const fechaHoraLocal = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));

type Pestana = 'ordenes' | 'dias' | 'consolidado' | 'anuladas';
type FiltroEstado = 'todas' | 'abiertas' | 'sin_guia' | 'avisos' | 'desfasadas' | 'pendientes_cierre' | 'vacias';
const FILTROS_ESTADO: { id: FiltroEstado; texto: string; soloEditar?: boolean }[] = [
  { id: 'todas', texto: 'Todas' },
  { id: 'abiertas', texto: 'Abiertas' },
  { id: 'sin_guia', texto: 'Sin guía' },
  { id: 'avisos', texto: 'Con aviso' },
  { id: 'desfasadas', texto: 'Registro desfasado' },
  { id: 'pendientes_cierre', texto: 'Pendientes de cierre', soloEditar: true },
  { id: 'vacias', texto: 'Vacías > 6 h', soloEditar: true },
];
const TIPO_CHIP: Record<TipoDespacho, string> = { caliente: 'bg-orange-100 text-orange-800', frio: 'bg-sky-100 text-sky-800', posta: 'bg-violet-100 text-violet-800' };

export function EstadoOrdenChip({ estado, cerradaAt }: { estado: EstadoRealDC; cerradaAt?: string | null }) {
  const e = ESTADO_REAL_ORDEN[estado];
  return (
    <span title={cerradaAt ? `Cerrada en la estación ${hora(cerradaAt)}` : undefined} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', e.clase)}>
      <span className={cn('size-1.5 rounded-full', e.punto)} /> {e.texto}
    </span>
  );
}

export const TipoChip = ({ tipo }: { tipo: TipoDespacho }) => <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', TIPO_CHIP[tipo])}>{TIPO_DESPACHO[tipo].corto}</span>;

function Tarjeta({ titulo, valor, detalle, tono, onClick, activo }: { titulo: string; valor: React.ReactNode; detalle?: React.ReactNode; tono?: 'alerta' | 'grave'; onClick?: () => void; activo?: boolean }) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp type={onClick ? 'button' : undefined} onClick={onClick} className={cn('flex flex-col gap-0.5 rounded-xl border bg-card px-4 py-3 text-left', onClick && 'hover:bg-accent/60', activo && 'ring-2 ring-primary', tono === 'alerta' && 'border-amber-300 bg-amber-50', tono === 'grave' && 'border-red-300 bg-red-50')}>
      <span className="text-xs font-semibold text-muted-foreground">{titulo}</span>
      <span className={cn('text-xl font-semibold tabular-nums', tono === 'grave' && 'text-red-700', tono === 'alerta' && 'text-amber-800')}>{valor}</span>
      {detalle && <span className="text-[11px] text-muted-foreground">{detalle}</span>}
    </Comp>
  );
}

export const ListarDCPage = () => <ListaBase para="listar" />;
export const EditarDCListaPage = () => <ListaBase para="editar" />;

function ListaBase({ para }: { para: 'listar' | 'editar' }) {
  const editar = para === 'editar';
  const ruta = editar ? '/despacho/editar' : '/despacho/listar';
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [borrador, setBorrador] = useState<FiltroOrdenes>({ desde: params.get('desde') ?? inicioMes(), hasta: params.get('hasta') ?? plantToday(), cliente: params.get('cliente') ?? '', tipo: (params.get('tipo') as FiltroOrdenes['tipo']) ?? '' });
  const [filtro, setFiltro] = useState(borrador);
  const [pestana, setPestana] = useState<Pestana>((params.get('ver') as Pestana) || 'ordenes');
  const [estado, setEstado] = useState<FiltroEstado>((params.get('estado') as FiltroEstado) || 'todas');
  const [dia, setDia] = useState<string | null>(params.get('dia'));
  const [buscar, setBuscar] = useState('');
  const { data, isLoading, isFetching, isError, refetch } = useOrdenesDespacho(filtro, para);
  const puede = usePuede('/despacho/editar');
  const [seleccion, setSeleccion] = useState<string[]>([]);
  const [lote, setLote] = useState<'cerrar' | 'anular' | null>(null);
  const [resultadoLote, setResultadoLote] = useState<ResultadoLoteDC | null>(null);
  const cerrarLote = useLoteOrdenesDC('cerrar');
  const anularLote = useLoteOrdenesDC('anular');
  const anuladaParam = params.get('anulada');
  useEffect(() => {
    const p = new URLSearchParams();
    p.set('desde', filtro.desde);
    p.set('hasta', filtro.hasta);
    if (filtro.cliente) p.set('cliente', filtro.cliente);
    if (filtro.tipo) p.set('tipo', filtro.tipo);
    if (pestana !== 'ordenes') p.set('ver', pestana);
    if (estado !== 'todas') p.set('estado', estado);
    if (dia) p.set('dia', dia);
    setParams(p, { replace: true });
  }, [filtro, pestana, estado, dia, setParams]);

  const todas = useMemo(() => data?.filas ?? [], [data]);
  const filas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return todas.filter((f) => {
      if (dia && f.fecha !== dia) return false;
      if (estado === 'abiertas' && f.estadoReal !== 'abierta_vacia' && f.estadoReal !== 'en_alistamiento') return false;
      if (estado === 'sin_guia' && f.estadoReal !== 'alistada_sin_guia') return false;
      if (estado === 'avisos' && !f.avisos.length) return false;
      if (estado === 'desfasadas' && !f.registroDesfasado) return false;
      if (estado === 'pendientes_cierre' && !(f.estadoReal === 'en_alistamiento' && f.fecha < (data?.hoy ?? ''))) return false;
      if (estado === 'vacias' && !(f.estadoReal === 'abierta_vacia' && Date.now() - Date.parse(f.creadaAt) > 6 * 3_600_000)) return false;
      if (q && !`dc${f.dc} ${f.cliente} ${f.destino ?? ''} ${f.guia ?? ''} ${f.guiaPlaca ?? ''} ${f.guiaConductor ?? ''} ${f.creadaPor}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [todas, estado, buscar, dia, data?.hoy]);
  const rangoInvalido = borrador.desde > borrador.hasta;
  const puedeFiltrar = filtroValido(borrador);
  const tot = filas.reduce((s, f) => ({ empaques: s.empaques + f.empaques, kg: s.kg + f.kg }), { empaques: 0, kg: 0 });
  const r = data?.resumen;

  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja?: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const cerrarDocumento = useCallback(() => {
    setDocumento((d) => {
      if (d) URL.revokeObjectURL(d.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarDocumento(), [cerrarDocumento]);
  const operario = user?.fullName ?? '';
  const verPdf = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await generarListadoOrdenesPdf(data, filas, filtro, operario);
      setDocumento({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: 'Órdenes de despacho · PDF' });
    } finally {
      setGenerando(false);
    }
  };
  const verExcel = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { url, nombre, hoja } = await generarListadoOrdenesExcel(data, filas, filtro, operario);
      setDocumento({ url, nombre, hoja, titulo: 'Órdenes de despacho · Excel' });
    } finally {
      setGenerando(false);
    }
  };
  const copiarWhatsApp = async () => {
    if (!data) return;
    const texto = textoWhatsAppOrdenes(data, filas, dia ? { ...filtro, desde: dia, hasta: dia } : filtro);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando…'} contenido={documento?.hoja ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <ConfirmarPinDialog
        abierto={lote === 'cerrar'}
        titulo={`Cerrar (alistar) ${seleccion.length} ${seleccion.length === 1 ? 'orden' : 'órdenes'}`}
        descripcion={`${seleccion.map((id) => `DC${todas.find((f) => f.id === id)?.dc ?? '?'}`).join(', ')}. Quedan alistadas como si la estación las hubiera cerrado (salen de inventario, se genera la remisión); las canales sin peso en frío salen con el peso caliente. Las que no cumplan las reglas (arrumes abiertos, inactivas, sin registros) se reportan sin cerrar.`}
        accion="Cerrar órdenes"
        motivo={{ etiqueta: 'Motivo (opcional)', placeholder: 'Ej.: cierre de la jornada; la estación no las cerró' }}
        onCerrar={() => setLote(null)}
        onConfirmar={async (pin, motivo) => {
          try {
            const r = await cerrarLote.mutateAsync({ ids: seleccion, pin, motivo: motivo || undefined });
            setResultadoLote(r);
            setSeleccion([]);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudieron cerrar las órdenes.');
          }
        }}
      />
      <ConfirmarPinDialog
        abierto={lote === 'anular'}
        titulo={`Anular ${seleccion.length} ${seleccion.length === 1 ? 'orden vacía' : 'órdenes vacías'}`}
        descripcion={`${seleccion.map((id) => `DC${todas.find((f) => f.id === id)?.dc ?? '?'}`).join(', ')}. Solo se anulan las que no tienen registros ni pre-órdenes; el número no se reutiliza y quedan en "Anuladas" con el motivo.`}
        accion="Anular"
        destructiva
        motivo={{ placeholder: 'Ej.: se abrieron por error / quedaron sin usar' }}
        onCerrar={() => setLote(null)}
        onConfirmar={async (pin, motivo) => {
          try {
            const r = await anularLote.mutateAsync({ ids: seleccion, pin, motivo });
            setResultadoLote(r);
            setSeleccion([]);
            return null;
          } catch (err) {
            return mensajeError(err, 'No se pudieron anular las órdenes.');
          }
        }}
      />
      {anuladaParam && (
        <Card role="status" className="flex items-center gap-2 border-primary/30 bg-primary/5 px-4 py-2 text-sm">
          <Ban className="size-4 text-muted-foreground" /> La DC{anuladaParam} quedó anulada: la encuentras en la pestaña Anuladas.
          <button type="button" onClick={() => setParams((p) => { p.delete('anulada'); return p; }, { replace: true })} className="ml-auto text-xs text-muted-foreground underline-offset-2 hover:underline">
            Cerrar
          </button>
        </Card>
      )}
      {resultadoLote && (
        <Card role="status" className={cn('px-4 py-3 text-sm', resultadoLote.errores.length ? 'border-amber-300 bg-amber-50' : 'border-primary/30 bg-primary/5')}>
          <p>
            {resultadoLote.ok.length ? `${resultadoLote.ok.length} ${resultadoLote.ok.length === 1 ? 'orden procesada' : 'órdenes procesadas'}: ${resultadoLote.ok.map((x) => `DC${x.dc}`).join(', ')}.` : 'Ninguna orden se procesó.'}
            {resultadoLote.errores.length > 0 && ` ${resultadoLote.errores.length} con error:`}
          </p>
          {resultadoLote.errores.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs text-amber-900">
              {resultadoLote.errores.map((x) => (
                <li key={x.id}>
                  {x.dc != null ? `DC${x.dc}` : x.id}: {x.error}
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={() => setResultadoLote(null)} className="mt-1 text-xs text-muted-foreground underline-offset-2 hover:underline">
            Cerrar
          </button>
        </Card>
      )}
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">{editar ? <SquarePen className="size-6" /> : <ListOrdered className="size-6" />}</span>
          <div>
            <p className="text-sm text-muted-foreground">Despacho · {editar ? 'Editar información' : 'Listar'}</p>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{editar ? 'Elige la orden de despacho a editar' : 'Lista de órdenes de despacho'}</h1>
          </div>
        </div>
        <div className="-mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:-mb-1 sm:flex-1 sm:basis-auto sm:justify-end">
          <button type="button" onClick={() => void verExcel()} disabled={!data || generando || !filas.length} title="Listado en Excel (estado, tiempos, guía, anuladas)" className={botonIcono}>
            <FileSpreadsheet className="size-5 text-emerald-700" />
          </button>
          <button type="button" onClick={() => void verPdf()} disabled={!data || generando || !filas.length} title="Listado en PDF" className={botonIcono}>
            <FileText className="size-5 text-red-700" />
          </button>
          <button type="button" onClick={() => void copiarWhatsApp()} disabled={!data || !filas.length} title="Copiar resumen del despacho para WhatsApp" className={botonIcono}>
            <MessageCircle className={cn('size-5', copiado ? 'text-emerald-600' : 'text-emerald-700')} />
          </button>
          <button type="button" title="Actualizar (se refresca solo cada minuto)" onClick={() => void refetch()} className={botonIcono}>
            <RefreshCw className={cn('size-5', isFetching && 'animate-spin')} />
          </button>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (puedeFiltrar) {
              setFiltro({ ...borrador });
              setDia(null);
            }
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3.5" /> Desde
            </span>
            <Input type="date" value={borrador.desde} onChange={(e) => setBorrador({ ...borrador, desde: e.target.value })} className="w-full sm:w-40" />
          </label>
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span>Hasta</span>
            <Input type="date" value={borrador.hasta} onChange={(e) => setBorrador({ ...borrador, hasta: e.target.value })} className="w-full sm:w-40" />
          </label>
          <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Truck className="size-3.5" /> Tipo de despacho
            </span>
            <Select value={borrador.tipo} onChange={(e) => setBorrador({ ...borrador, tipo: e.target.value as FiltroOrdenes['tipo'] })} className="w-full sm:w-44">
              <option value="">Todos</option>
              {(Object.keys(TIPO_DESPACHO) as TipoDespacho[]).map((t) => (
                <option key={t} value={t}>
                  {TIPO_DESPACHO[t].label}
                </option>
              ))}
            </Select>
          </label>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <label htmlFor={`filtro-cliente-dc-${para}`} className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> Cliente
            </label>
            <Combobox id={`filtro-cliente-dc-${para}`} value={borrador.cliente} onChange={(v) => setBorrador({ ...borrador, cliente: v })} options={(data?.clientes ?? []).map((x) => ({ value: x, label: x }))} placeholder="Todos los clientes · escribe para buscar" emptyText="Ningún cliente coincide" className="w-full sm:w-72" />
          </div>
          <Button type="submit" disabled={!puedeFiltrar || isFetching} className="h-9">
            {isFetching && !isLoading ? <LoaderCircle className="animate-spin" /> : <Filter />}
            Filtrar
          </Button>
          <label className="relative flex min-w-0 flex-1 basis-48 flex-col gap-1 text-xs font-medium text-muted-foreground sm:ml-auto sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Search className="size-3.5" /> Buscar
            </span>
            <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="DC, cliente, destino, guía, placa" className="w-full sm:w-60" />
          </label>
          {rangoInvalido && <p className="basis-full text-xs text-destructive">La fecha inicial no puede ser mayor que la final.</p>}
        </form>
      </Card>

      {r && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Tarjeta titulo="Órdenes" valor={fmtEntero(r.ordenes)} detalle={<>{r.porTipo.caliente.ordenes ? `${r.porTipo.caliente.ordenes} caliente · ` : ''}{r.porTipo.frio.ordenes} frío · {r.porTipo.posta.ordenes} posta</>} onClick={() => { setEstado('todas'); setDia(null); }} activo={estado === 'todas' && !dia} />
          <Tarjeta titulo="Empaques · kg" valor={fmtEntero(r.empaques)} detalle={`${kg1.format(r.kg)} kg`} />
          <Tarjeta titulo="Abiertas" valor={fmtEntero(r.abiertas)} detalle="Sin registros o en alistamiento" tono={r.abiertas ? 'alerta' : undefined} onClick={() => setEstado('abiertas')} activo={estado === 'abiertas'} />
          <Tarjeta titulo="Sin guía" valor={fmtEntero(r.sinGuia)} detalle="Alistadas sin guía de transporte" tono={r.sinGuia ? 'alerta' : undefined} onClick={() => setEstado('sin_guia')} activo={estado === 'sin_guia'} />
          <Tarjeta titulo="Con aviso" valor={fmtEntero(r.avisos)} detalle={r.graves ? `${r.graves} graves` : r.desfasadas ? `${r.desfasadas} con registro desfasado` : 'Cierre, guía, tiempos'} tono={r.graves ? 'grave' : r.avisos ? 'alerta' : undefined} onClick={() => setEstado('avisos')} activo={estado === 'avisos'} />
          <Tarjeta titulo="Anuladas" valor={fmtEntero(r.anuladas)} detalle={r.saltos ? `${r.saltos} números en otra fecha` : 'Explican los saltos del consecutivo'} onClick={() => setPestana('anuladas')} activo={pestana === 'anuladas'} />
        </div>
      )}

      <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
        {(
          [
            { id: 'ordenes', texto: 'Órdenes', n: filas.length },
            { id: 'dias', texto: 'Por día', n: data?.porDia.length ?? null },
            { id: 'consolidado', texto: 'Consolidado', n: null },
            { id: 'anuladas', texto: 'Anuladas', n: data?.anuladas.length ?? null },
          ] as { id: Pestana; texto: string; n: number | null }[]
        ).map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={pestana === p.id} onClick={() => setPestana(p.id)} className={cn('-mb-px rounded-t-md border-b-2 px-3 py-2 text-sm font-medium', pestana === p.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {p.texto}
            {p.n != null && <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums">{fmtEntero(p.n)}</span>}
          </button>
        ))}
      </div>

      {pestana === 'ordenes' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-1 border-b border-border px-3 py-2">
            {FILTROS_ESTADO.filter((f) => editar || !f.soloEditar).map((f) => (
              <button key={f.id} type="button" onClick={() => setEstado(f.id)} className={cn('rounded-full px-2.5 py-1 text-xs font-medium', estado === f.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')}>
                {f.texto}
              </button>
            ))}
            {editar && seleccion.length > 0 && (
              <span className="ml-auto flex flex-wrap items-center gap-1">
                <span className="text-xs text-muted-foreground">{seleccion.length} marcadas</span>
                {puede('cerrar') && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setLote('cerrar')} className="h-7 border-emerald-300 text-emerald-800 hover:bg-emerald-50">
                    <PackageCheck /> Cerrar
                  </Button>
                )}
                {puede('anular') && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setLote('anular')} className="h-7 border-red-200 text-red-700 hover:bg-red-50">
                    <Ban /> Anular vacías
                  </Button>
                )}
                <button type="button" onClick={() => setSeleccion([])} className="text-xs text-muted-foreground underline-offset-2 hover:underline">
                  Quitar
                </button>
              </span>
            )}
            {dia && (
              <button type="button" onClick={() => setDia(null)} className="ml-2 inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-1 text-xs font-medium text-sky-800" title="Quitar el filtro de día">
                <CalendarDays className="size-3" /> {fmtFecha(dia)} ×
              </button>
            )}
          </div>
          {isLoading ? (
            <div className="flex h-40 items-center justify-center text-muted-foreground">
              <LoaderCircle className="size-6 animate-spin" />
            </div>
          ) : isError ? (
            <p className="px-5 py-6 text-sm text-destructive">No se pudieron cargar las órdenes. Revisa la conexión con el servidor y vuelve a intentar.</p>
          ) : filas.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              {todas.length ? (
                'Ninguna orden coincide con el filtro de estado o la búsqueda.'
              ) : (
                <>
                  Sin órdenes de despacho entre {fmtFecha(filtro.desde)} y {fmtFecha(filtro.hasta)}
                  {filtro.tipo ? ` de ${TIPO_DESPACHO[filtro.tipo].label.toLowerCase()}` : ''}
                  {filtro.cliente ? ` para ${filtro.cliente}` : ''}. Amplía el rango de fechas o{' '}
                  <Link to="/despacho/registrar" className="font-semibold text-primary underline-offset-2 hover:underline">
                    registra una orden
                  </Link>
                  .
                </>
              )}
            </p>
          ) : (
            <div className="scrollbar-app overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                    {editar && (
                      <th className="w-8">
                        <input type="checkbox" aria-label="Marcar todas las abiertas" className="size-4 accent-primary" checked={filas.some((f) => f.estado === 'activo') && filas.filter((f) => f.estado === 'activo').every((f) => seleccion.includes(f.id))} onChange={(ev) => setSeleccion(ev.target.checked ? filas.filter((f) => f.estado === 'activo').map((f) => f.id) : [])} />
                      </th>
                    )}
                    <th>DC No.</th>
                    <th>Tipo</th>
                    <th>Cliente</th>
                    <th>Destino</th>
                    <th>Fec. de proceso</th>
                    <th className="text-right">Empaques</th>
                    <th className="text-right">Cant. (kg)</th>
                    <th title="Primera lectura · duración del alistamiento · hora de cierre">Alistamiento</th>
                    <th>Guía</th>
                    <th>Estado</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filas.map((f) => (
                    <tr key={f.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2', seleccion.includes(f.id) && 'bg-primary/5')}>
                      {editar && (
                        <td>
                          <input type="checkbox" aria-label={`Marcar DC${f.dc}`} className="size-4 accent-primary" disabled={f.estado !== 'activo'} title={f.estado !== 'activo' ? 'Solo se marcan órdenes abiertas' : f.empaques ? 'Cerrar en lote' : 'Anular en lote (vacía)'} checked={seleccion.includes(f.id)} onChange={(ev) => setSeleccion(ev.target.checked ? [...seleccion, f.id] : seleccion.filter((x) => x !== f.id))} />
                        </td>
                      )}
                      <td className="font-semibold">
                        <Link to={`${ruta}/${f.id}`} className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          DC{f.dc}
                        </Link>
                        {f.registroDesfasado && <span className="ml-1.5 text-[11px] text-amber-700" title={`Fecha de registro ${fmtFecha(f.fechaRegistro)}: la estación la creó pasada la medianoche`}>reg. {f.fechaRegistro.slice(8)}/{f.fechaRegistro.slice(5, 7)}</span>}
                      </td>
                      <td>
                        <TipoChip tipo={f.tipo} />
                      </td>
                      <td className="max-w-64 truncate" title={f.cliente}>
                        {f.clienteNit ? `${f.clienteNit} - ` : ''}
                        {f.cliente}
                      </td>
                      <td className="max-w-64 truncate" title={f.destino ?? undefined}>
                        {f.destino ?? <span className="text-muted-foreground">Al cliente</span>}
                      </td>
                      <td>{fmtFecha(f.fecha)}</td>
                      <td className="text-right">
                        {fmtEntero(f.empaques)}
                        {f.tipo === 'posta' && f.unds !== f.empaques && <span className="ml-1 text-[11px] text-muted-foreground">({fmtEntero(f.unds)} u)</span>}
                        {f.recibidas > 0 && <span className="ml-1 text-[11px] text-muted-foreground" title="Canales recibidas de terceros">({f.recibidas} rec.)</span>}
                      </td>
                      <td className="text-right">{kg1.format(f.kg)}</td>
                      <td title={f.tiempos.primera ? `Registrada ${hora(f.creadaAt)} · primera lectura ${hora(f.tiempos.primera)} · última ${hora(f.tiempos.ultima)}${f.cerradaAt ? ` · cerrada ${hora(f.cerradaAt)}` : ''}${f.tiempos.empaquesHora ? ` · ${f.tiempos.empaquesHora} emp/h` : ''} · ${f.operarios} ${f.operarios === 1 ? 'operario' : 'operarios'}` : `Registrada ${hora(f.creadaAt)} por ${f.creadaPor}`}>
                        {f.tiempos.primera ? (
                          <>
                            {hora(f.tiempos.primera)} · {duracionMin(f.tiempos.minutosAlistamiento)}
                            {f.cerradaAt && <span className="ml-1 text-[11px] text-muted-foreground">→ {hora(f.cerradaAt)}</span>}
                          </>
                        ) : (
                          <span className="text-muted-foreground">reg. {hora(f.creadaAt)}</span>
                        )}
                      </td>
                      <td>
                        {f.guia ? (
                          <Link to={`/despacho/guias-transporte?buscar=${encodeURIComponent(f.guia)}`} className="text-primary underline-offset-2 hover:underline" title={`${f.guiaPlaca ?? ''} ${f.guiaConductor ?? ''}`.trim() || 'Ver la guía'}>
                            {f.guia}
                            {f.guiaPlaca && <span className="ml-1 text-[11px] text-muted-foreground">{f.guiaPlaca}</span>}
                          </Link>
                        ) : f.sinGuia > 0 ? (
                          <Link to={`/despacho/guias-transporte?dc=${f.id}`} className="text-xs font-medium text-amber-800 underline-offset-2 hover:underline" title="Alistada sin guía de transporte: crearla con esta orden ya elegida">
                            Sin guía · crear
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <EstadoOrdenChip estado={f.estadoReal} cerradaAt={f.cerradaAt} />
                      </td>
                      <td>
                        <AvisosChip avisos={f.avisos} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-muted/30 text-xs font-semibold">
                  <tr className="[&>td]:px-3 [&>td]:py-2">
                    <td colSpan={editar ? 6 : 5}>
                      {fmtEntero(filas.length)} {filas.length === 1 ? 'orden' : 'órdenes'}
                      {filas.length !== todas.length && <span className="font-normal text-muted-foreground"> de {fmtEntero(todas.length)}</span>}
                    </td>
                    <td className="text-right tabular-nums">{fmtEntero(tot.empaques)}</td>
                    <td className="text-right tabular-nums">{kg1.format(tot.kg)}</td>
                    <td colSpan={4} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>
      )}

      {pestana === 'dias' && data && (
        <PorDia
          data={data}
          onVerDia={(f) => {
            setDia(f);
            setEstado('todas');
            setPestana('ordenes');
          }}
        />
      )}
      {pestana === 'consolidado' && data && <Consolidado data={data} />}
      {pestana === 'anuladas' && data && <Anuladas data={data} />}
    </div>
  );
}

/** Qué salió cada día: órdenes por tipo, empaques, kg, abiertas, sin guía y horario de la estación. */
function PorDia({ data, onVerDia }: { data: ListaOrdenesDC; onVerDia: (fecha: string) => void }) {
  const dias = data.porDia;
  const maxKg = Math.max(1, ...dias.map((d) => d.kg));
  return (
    <Card className="overflow-hidden">
      {dias.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">Sin órdenes en el rango.</p>
      ) : (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                <th>Fecha de proceso</th>
                <th className="text-right">Órdenes</th>
                <th>Por tipo</th>
                <th className="text-right">Clientes</th>
                <th className="text-right">Empaques</th>
                <th className="w-56">Kg</th>
                <th title="Primera y última lectura de la estación ese día">Estación</th>
                <th className="text-right">Abiertas</th>
                <th className="text-right">Sin guía</th>
                <th className="text-right">Con aviso</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {dias.map((d) => (
                <tr key={d.fecha} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2', d.fecha === data.hoy && 'bg-sky-50/50')}>
                  <td className="font-semibold">
                    {fmtFecha(d.fecha)}
                    {d.fecha === data.hoy && <span className="ml-1.5 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">Hoy</span>}
                  </td>
                  <td className="text-right">{fmtEntero(d.ordenes)}</td>
                  <td className="space-x-1">
                    {(Object.keys(d.porTipo) as TipoDespacho[]).filter((t) => d.porTipo[t].ordenes).map((t) => (
                      <span key={t} className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', TIPO_CHIP[t])} title={`${d.porTipo[t].empaques} empaques · ${kg1.format(d.porTipo[t].kg)} kg`}>
                        {TIPO_DESPACHO[t].corto} {d.porTipo[t].ordenes}
                      </span>
                    ))}
                  </td>
                  <td className="text-right">{fmtEntero(d.clientes)}</td>
                  <td className="text-right">{fmtEntero(d.empaques)}</td>
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="h-2 flex-1 overflow-hidden rounded bg-muted">
                        <span className="block h-full rounded bg-primary" style={{ width: `${(d.kg / maxKg) * 100}%` }} />
                      </span>
                      <span className="w-20 text-right text-xs font-semibold">{kg1.format(d.kg)}</span>
                    </span>
                  </td>
                  <td className="text-xs">{d.primera ? `${hora(d.primera)} – ${hora(d.ultima)}` : '—'}</td>
                  <td className={cn('text-right', d.abiertas && 'font-semibold text-amber-800')}>{d.abiertas || '—'}</td>
                  <td className={cn('text-right', d.sinGuia && 'font-semibold text-amber-800')}>{d.sinGuia || '—'}</td>
                  <td className={cn('text-right', d.avisos && 'text-amber-800')}>{d.avisos || '—'}</td>
                  <td>
                    <button type="button" onClick={() => onVerDia(d.fecha)} className="text-xs font-medium text-primary underline-offset-2 hover:underline">
                      Ver órdenes
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-muted/30 text-xs font-semibold">
              <tr className="[&>td]:px-3 [&>td]:py-2">
                <td>{dias.length} días</td>
                <td className="text-right tabular-nums">{fmtEntero(dias.reduce((s, d) => s + d.ordenes, 0))}</td>
                <td colSpan={2} />
                <td className="text-right tabular-nums">{fmtEntero(dias.reduce((s, d) => s + d.empaques, 0))}</td>
                <td className="text-right tabular-nums">{kg1.format(dias.reduce((s, d) => s + d.kg, 0))}</td>
                <td />
                <td className="text-right tabular-nums">{fmtEntero(dias.reduce((s, d) => s + d.abiertas, 0))}</td>
                <td className="text-right tabular-nums">{fmtEntero(dias.reduce((s, d) => s + d.sinGuia, 0))}</td>
                <td className="text-right tabular-nums">{fmtEntero(dias.reduce((s, d) => s + d.avisos, 0))}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Consolidado del rango: cliente × tipo, tiempos de alistamiento y personal de la estación. */
function Consolidado({ data }: { data: ListaOrdenesDC }) {
  const t = data.tiempos;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tarjeta titulo="Alistamiento" valor={duracionMin(t.alistamientoProm)} detalle={`Primera → última lectura · máx. ${duracionMin(t.alistamientoMax)}`} />
        <Tarjeta titulo="Espera" valor={duracionMin(t.esperaProm)} detalle={`Registro → primera lectura · máx. ${duracionMin(t.esperaMax)}`} tono={t.esperaMax != null && t.esperaMax > 240 ? 'alerta' : undefined} />
        <Tarjeta titulo="Registro → cierre" valor={duracionMin(t.cierreProm)} detalle={`Promedio · máx. ${duracionMin(t.cierreMax)}`} tono={t.cierreMax != null && t.cierreMax > 24 * 60 ? 'alerta' : undefined} />
        <Tarjeta titulo="Cierre → guía" valor={duracionMin(t.guiaProm)} detalle="Promedio en las que tienen guía" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">Por cliente y tipo de despacho</div>
          <div className="scrollbar-app overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Cliente</th>
                  <th>Tipo</th>
                  <th className="text-right">Órdenes</th>
                  <th className="text-right">Empaques</th>
                  <th className="text-right">Kg</th>
                  <th className="text-right">Sin guía</th>
                  <th className="text-right" title="Alistamiento promedio (primera → última lectura)">Alistamiento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.porClienteTipo.map((x) => (
                  <tr key={`${x.cliente}|${x.tipo}`} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                    <td className="max-w-64 truncate" title={x.cliente}>{x.cliente}</td>
                    <td>
                      <TipoChip tipo={x.tipo} />
                    </td>
                    <td className="text-right">{fmtEntero(x.ordenes)}</td>
                    <td className="text-right">{fmtEntero(x.empaques)}</td>
                    <td className="text-right font-semibold">{kg1.format(x.kg)}</td>
                    <td className={cn('text-right', x.sinGuia && 'font-semibold text-amber-800')}>{x.sinGuia || '—'}</td>
                    <td className="text-right">{duracionMin(x.alistamientoProm)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">Personal de la estación</div>
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-semibold">
                <th>Operario</th>
                <th className="text-right">Órdenes</th>
                <th className="text-right">Empaques</th>
                <th className="text-right">Kg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.personal.map((p) => (
                <tr key={p.id} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5">
                  <td className="max-w-56 truncate">{p.nombre}</td>
                  <td className="text-right">{fmtEntero(p.ordenes)}</td>
                  <td className="text-right">{fmtEntero(p.empaques)}</td>
                  <td className="text-right">{kg1.format(p.kg)}</td>
                </tr>
              ))}
              {data.personal.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-4 text-center text-xs text-muted-foreground">Sin lecturas en el rango.</td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

/** DC eliminadas en el rango: explican los saltos del consecutivo. */
function Anuladas({ data }: { data: ListaOrdenesDC }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm">
        <Ban className="size-4 text-muted-foreground" />
        <span className="font-semibold">Órdenes anuladas</span>
        <span className="text-muted-foreground">· eliminadas desde la estación o el administrativo; el número no se reutiliza</span>
      </div>
      {data.anuladas.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          Ninguna orden anulada en el rango.
          {data.saltos.length > 0 && <> Los números {data.saltos.map((n) => `DC${n}`).join(', ')} tienen otra fecha de proceso.</>}
        </p>
      ) : (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                <th>DC No.</th>
                <th>Tipo</th>
                <th>Cliente</th>
                <th>Fec. de proceso</th>
                <th>Creada</th>
                <th>Anulada</th>
                <th className="text-right" title="Registros que tenía al anularse">Registros</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.anuladas.map((a) => (
                <tr key={a.id} className="tabular-nums [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2">
                  <td className="font-semibold text-muted-foreground line-through">DC{a.dc}</td>
                  <td>
                    <TipoChip tipo={a.tipo} />
                  </td>
                  <td className="max-w-64 truncate">{a.cliente}</td>
                  <td>{fmtFecha(a.fecha)}</td>
                  <td>
                    {fechaHoraLocal(a.creadaAt)} <span className="text-xs text-muted-foreground">{a.creadaPor}</span>
                  </td>
                  <td>
                    {fechaHoraLocal(a.anuladaAt)}
                  </td>
                  <td className={cn('text-right', a.registros && 'font-semibold text-red-700')}>{a.registros || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.saltos.length > 0 && <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">Además, {data.saltos.map((n) => `DC${n}`).join(', ')} no aparecen porque su fecha de proceso está fuera del rango.</p>}
        </div>
      )}
    </Card>
  );
}
