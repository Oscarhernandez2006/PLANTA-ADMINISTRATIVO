import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarDays, CircleX, Copy, Layers, LoaderCircle, MessageCircle, Pencil, RefreshCw, Save, Search, Warehouse } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarDialog } from '@/components/ui/confirmar-dialog';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { AvisosChip, hora } from '@/features/informes/InformeDespostePage';
import { duracionMin } from './informe-canal-fria-export';
import { EstadoOrdenChip, TipoChip } from './ListarDCPage';
import { duplicadasDe, ESTADOS_DC, TIPO_DESPACHO, useCandidatosDC, useContextoDC, useCrearLoteDC, useCrearOrdenDC, useDetalleOrdenDC, useRegistradasHoy, type ClienteCandidato, type ContextoDC, type LoteDCCreado, type OrdenDCCreada, type TiendaCandidata, type TipoDespacho } from './ordenes-api';

/* 08A Despacho → 08.2 Registrar O.D. 2.0: abre la orden de despacho como FrigoAPP (DC No., fechas,
 * cliente, estado) más el tipo (caliente, frío, posta), la tienda (posta) o el punto de envío
 * (canales), la fecha de proceso hoy / mañana (permiso `programar`) y, para posta, el registro en
 * lote: una DC por tienda (permiso `lote`). Antes de guardar muestra el contexto del cliente
 * (órdenes abiertas, la última, qué hay para despachar, alistadas sin guía), pide confirmación si
 * ya hay una igual abierta, permite repetir la última y deja ver en vivo lo registrado hoy. */

export const TIPOS: TipoDespacho[] = ['caliente', 'frio', 'posta'];
export const opcionCliente = (c: ClienteCandidato) => `${c.nit ?? 'SIN NIT'} - ${c.concepto}${c.tiendas.length ? ` · ${c.tiendas.length} ${c.tiendas.length === 1 ? 'tienda' : 'tiendas'}` : ''}`;
const MODULO = '/despacho/registrar';
const kg1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nombreTienda = (t: TiendaCandidata) => `${t.codigo} - ${t.nombre}`;

/** Tipo de despacho como botones (los tres se ven de una vez). */
export function SelectorTipo({ valor, onChange, disabled }: { valor: TipoDespacho | ''; onChange: (t: TipoDespacho) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Tipo de despacho" className="grid gap-2 sm:grid-cols-3">
      {TIPOS.map((t) => {
        const activo = valor === t;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={activo}
            disabled={disabled}
            onClick={() => onChange(t)}
            className={cn(
              'flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-70',
              activo ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card hover:bg-accent/60',
            )}
          >
            <span className={cn('text-sm font-semibold', activo && 'text-primary')}>{TIPO_DESPACHO[t].label}</span>
            <span className="text-xs text-muted-foreground">{TIPO_DESPACHO[t].descripcion}</span>
          </button>
        );
      })}
    </div>
  );
}

type Resultado = { clase: 'una'; orden: OrdenDCCreada } | { clase: 'lote'; lote: LoteDCCreado };

export function RegistrarDCPage() {
  const [params, setParams] = useSearchParams();
  const candidatos = useCandidatosDC();
  const crear = useCrearOrdenDC();
  const crearLote = useCrearLoteDC();
  const puede = usePuede(MODULO);
  const [tipo, setTipo] = useState<TipoDespacho | ''>('');
  const [clienteId, setClienteId] = useState('');
  const [tiendaId, setTiendaId] = useState('');
  const [puntoEnvioId, setPuntoEnvioId] = useState('');
  const [estado, setEstado] = useState<'activo' | 'inactivo'>('activo');
  const [cuando, setCuando] = useState<'hoy' | 'manana'>('hoy');
  const [modoLote, setModoLote] = useState(false);
  const [tiendasLote, setTiendasLote] = useState<string[]>([]);
  const [buscarTienda, setBuscarTienda] = useState('');
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmacion, setConfirmacion] = useState<{ message: string; duplicadas: { dc: number; tienda?: string; empaques?: number }[] } | null>(null);
  const [copiado, setCopiado] = useState(false);

  const hoy = candidatos.data?.fecha ?? '';
  const manana = candidatos.data?.manana ?? '';
  const clientes = candidatos.data?.clientes ?? [];
  const cliente = clientes.find((c) => c.id === clienteId) ?? null;
  const tiendas = tipo === 'posta' ? (cliente?.tiendas ?? []) : [];
  const puntos = tipo && tipo !== 'posta' ? (cliente?.puntosEnvio ?? []) : [];
  const contexto = useContextoDC(clienteId, tipo);
  const cx = contexto.data;

  // ?como=<id>: "Igual a la DC n" desde la lista o la ficha.
  const comoId = params.get('como');
  const como = useDetalleOrdenDC(comoId ?? undefined);
  useEffect(() => {
    if (!como.data || !clientes.length) return;
    setTipo(como.data.tipo);
    setClienteId(como.data.cliente.id);
    setTiendaId(como.data.tienda?.id ?? '');
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [como.data?.id, clientes.length]);

  const tiendasFiltradas = useMemo(() => {
    const q = buscarTienda.trim().toLowerCase();
    const xs = q ? tiendas.filter((t) => nombreTienda(t).toLowerCase().includes(q)) : tiendas;
    // Recientes primero (más DC registradas y más reciente), luego por código.
    return [...xs].sort((a, b) => (b.ultima ?? '').localeCompare(a.ultima ?? '') || b.dcs - a.dcs || a.codigo.localeCompare(b.codigo, undefined, { numeric: true }));
  }, [tiendas, buscarTienda]);
  const recientes = tiendas.filter((t) => t.dcs > 0).sort((a, b) => (b.ultima ?? '').localeCompare(a.ultima ?? '') || b.dcs - a.dcs).slice(0, 8);

  const puedeGuardar = !!tipo && !!cliente && !crear.isPending && !crearLote.isPending && (!modoLote || tiendasLote.length > 0);
  // Mismo criterio que el servidor: mismo tipo y, en posta, la misma tienda (o ninguna).
  const tiendaElegida = tiendas.find((t) => t.id === tiendaId) ?? null;
  const abiertasIguales = (cx?.abiertas ?? []).filter((a) => a.tipo === tipo && (tipo !== 'posta' || a.destino === (tiendaElegida ? nombreTienda(tiendaElegida) : null)));

  const limpiar = () => {
    setTiendaId('');
    setPuntoEnvioId('');
    setEstado('activo');
    setTiendasLote([]);
    setBuscarTienda('');
  };
  const guardar = async (confirmado = false) => {
    if (!puedeGuardar || !tipo || !cliente) return;
    setError(null);
    try {
      if (modoLote && tipo === 'posta') {
        const r = await crearLote.mutateAsync({ clienteId, tiendaIds: tiendasLote, processDate: cuando, confirmado });
        setResultado({ clase: 'lote', lote: r });
      } else {
        const r = await crear.mutateAsync({ tipo, clienteId, tiendaId: tipo === 'posta' && tiendaId ? tiendaId : null, puntoEnvioId: tipo !== 'posta' && puntoEnvioId ? puntoEnvioId : null, status: estado, processDate: cuando, confirmado });
        setResultado({ clase: 'una', orden: r });
      }
      limpiar();
      void contexto.refetch();
    } catch (err) {
      const dup = duplicadasDe(err);
      if (dup) setConfirmacion(dup);
      else setError(mensajeError(err, 'No se pudo registrar la orden de despacho.'));
    }
  };
  const repetirUltima = () => {
    if (!cx?.ultima) return;
    setTipo(cx.ultima.tipo);
    const t = tiendas.find((x) => nombreTienda(x) === cx.ultima!.destino);
    setTiendaId(t?.id ?? '');
    setModoLote(false);
  };
  const marcarUltimaJornada = () => {
    const nombres = new Set(cx?.tiendasUltimaJornada.tiendas ?? []);
    setTiendasLote(tiendas.filter((t) => nombres.has(nombreTienda(t))).map((t) => t.id));
  };
  const textoWhatsApp = () => {
    if (!resultado) return '';
    if (resultado.clase === 'una') {
      const o = resultado.orden;
      return `*DC${o.dc} · ${TIPO_DESPACHO[o.tipo].label}* · ${o.cliente}${o.tienda ? ` · ${o.tienda}` : ''}${o.puntoEnvio ? ` · ${o.puntoEnvio}` : ''} · proceso ${fmtFecha(o.fecha)} · ${o.estado === 'activo' ? 'abierta en la estación' : 'inactiva'}\n${window.location.origin}/despacho/listar/${o.id}`;
    }
    const l = resultado.lote;
    return [`*${l.ordenes.length} DC de despacho posta abiertas · ${l.cliente} · proceso ${fmtFecha(l.fecha)}*`, ...l.ordenes.map((o) => `• DC${o.dc} → ${o.tienda}`), `${window.location.origin}/despacho/listar?desde=${l.fecha}&hasta=${l.fecha}`].join('\n');
  };
  const copiarWhatsApp = async () => {
    const texto = textoWhatsApp();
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
      <ConfirmarDialog
        abierto={!!confirmacion}
        titulo="Ya hay una orden igual abierta"
        descripcion={
          <div className="space-y-2">
            <p>{confirmacion?.message}</p>
            {!!confirmacion?.duplicadas.length && (
              <ul className="list-disc pl-5 text-xs">
                {confirmacion.duplicadas.map((d, i) => (
                  <li key={i}>
                    DC{d.dc}
                    {d.tienda ? ` · ${d.tienda}` : ''}
                    {d.empaques != null ? ` · ${d.empaques} registrados` : ''}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">Si la estación ya está trabajando esa orden, mejor úsala. Solo crea otra si de verdad va a salir un despacho aparte.</p>
          </div>
        }
        accion="Crear de todas formas"
        onCerrar={() => setConfirmacion(null)}
        onConfirmar={async () => {
          setConfirmacion(null);
          await guardar(true);
          return null;
        }}
      />
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Pencil className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Despacho · Registrar</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Registrar orden de despacho</h1>
        </div>
        <Link to="/despacho/listar" title="Cerrar" aria-label="Cerrar" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
          className="flex flex-col gap-5"
        >
          <Card className="grid gap-4 p-4 sm:grid-cols-3 sm:p-5">
            <Campo etiqueta={modoLote ? 'DC No. (desde)' : 'DC No.'} htmlFor="dc-numero">
              <Input id="dc-numero" readOnly tabIndex={-1} value={candidatos.data ? `DC${candidatos.data.siguiente}${modoLote && tiendasLote.length > 1 ? ` – DC${candidatos.data.siguiente + tiendasLote.length - 1}` : ''}` : ''} className={cn(bloqueado, 'font-semibold text-primary')} title="Se asigna al guardar; caliente, frío y posta comparten la numeración" />
            </Campo>
            <Campo etiqueta="Fec. de registro" htmlFor="dc-fecha-registro">
              <Input id="dc-fecha-registro" readOnly tabIndex={-1} value={hoy ? fmtFecha(hoy) : ''} className={bloqueado} title="Siempre es el día de hoy (hora de la planta)" />
            </Campo>
            <Campo etiqueta="Fec. de proceso" htmlFor="dc-fecha">
              <div className="flex gap-1">
                {(['hoy', 'manana'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    id={v === 'hoy' ? 'dc-fecha' : undefined}
                    disabled={v === 'manana' && !puede('programar')}
                    onClick={() => setCuando(v)}
                    title={v === 'manana' && !puede('programar') ? 'Sin permiso para programar (Configuración → Permisos)' : v === 'manana' ? 'La orden queda para el proceso de mañana (la estación la verá con esa fecha)' : 'Proceso de hoy'}
                    className={cn('h-9 flex-1 rounded-md border px-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50', cuando === v ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card hover:bg-accent/60')}
                  >
                    {v === 'hoy' ? `Hoy${hoy ? ` · ${fmtFecha(hoy).slice(0, 5)}` : ''}` : `Mañana${manana ? ` · ${fmtFecha(manana).slice(0, 5)}` : ''}`}
                  </button>
                ))}
              </div>
            </Campo>
            <Campo etiqueta="Tipo de despacho" className="sm:col-span-3">
              <SelectorTipo
                valor={tipo}
                onChange={(t) => {
                  setTipo(t);
                  if (t !== 'posta') {
                    setTiendaId('');
                    setModoLote(false);
                    setTiendasLote([]);
                  } else setPuntoEnvioId('');
                }}
              />
            </Campo>
            <Campo etiqueta="Cliente" htmlFor="dc-cliente" className="sm:col-span-3">
              <Combobox
                id="dc-cliente"
                value={clienteId}
                onChange={(v) => {
                  setClienteId(v);
                  setTiendaId('');
                  setPuntoEnvioId('');
                  setTiendasLote([]);
                }}
                options={clientes.map((c) => ({ value: c.id, label: opcionCliente(c) }))}
                placeholder={candidatos.isLoading ? 'Cargando clientes…' : 'Escribe para buscar el cliente'}
                emptyText="Ningún cliente coincide"
              />
            </Campo>

            {tipo === 'posta' && cliente && (
              <div className="sm:col-span-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">{modoLote ? 'Tiendas (una orden por tienda)' : 'Tienda (opcional)'}</span>
                  {puede('lote') && tiendas.length > 1 && (
                    <button type="button" onClick={() => { setModoLote(!modoLote); setTiendaId(''); setTiendasLote([]); }} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium', modoLote ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')} title="Registrar varias órdenes de una vez, una por tienda">
                      <Layers className="size-3.5" /> {modoLote ? 'Registro en lote activo' : 'Registrar en lote'}
                    </button>
                  )}
                  {modoLote && cx?.tiendasUltimaJornada.tiendas.length ? (
                    <button type="button" onClick={marcarUltimaJornada} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground" title={`Marcar las ${cx.tiendasUltimaJornada.tiendas.length} tiendas de la última jornada (${fmtFecha(cx.tiendasUltimaJornada.fecha!)})`}>
                      <Copy className="size-3.5" /> Las de la última jornada ({cx.tiendasUltimaJornada.tiendas.length})
                    </button>
                  ) : null}
                  {modoLote && tiendasLote.length > 0 && (
                    <button type="button" onClick={() => setTiendasLote([])} className="text-xs text-muted-foreground underline-offset-2 hover:underline">
                      Quitar todas ({tiendasLote.length})
                    </button>
                  )}
                </div>
                {!modoLote ? (
                  <>
                    {recientes.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1">
                        {recientes.map((t) => (
                          <button key={t.id} type="button" onClick={() => setTiendaId(tiendaId === t.id ? '' : t.id)} className={cn('rounded-full px-2.5 py-1 text-xs font-medium', tiendaId === t.id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')} title={`${t.dcs} DC · última ${t.ultima ? fmtFecha(t.ultima) : '—'}`}>
                            {nombreTienda(t)}
                          </button>
                        ))}
                      </div>
                    )}
                    <Select id="dc-tienda" value={tiendaId} onChange={(e) => setTiendaId(e.target.value)} disabled={!tiendas.length}>
                      <option value="">{tiendas.length ? 'Al cliente · las tiendas se eligen al alistar' : 'El cliente no tiene tiendas'}</option>
                      {tiendasFiltradas.map((t) => (
                        <option key={t.id} value={t.id}>
                          {nombreTienda(t)}
                          {t.dcs ? ` · ${t.dcs} DC` : ''}
                        </option>
                      ))}
                    </Select>
                  </>
                ) : (
                  <div className="rounded-lg border border-border">
                    <label className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
                      <Search className="size-3.5" />
                      <input value={buscarTienda} onChange={(e) => setBuscarTienda(e.target.value)} placeholder="Buscar tienda" className="w-full bg-transparent text-sm text-foreground outline-none" />
                    </label>
                    <ul className="scrollbar-app grid max-h-64 gap-x-4 overflow-y-auto px-3 py-2 sm:grid-cols-2">
                      {tiendasFiltradas.map((t) => {
                        const marcada = tiendasLote.includes(t.id);
                        const abierta = cx?.abiertas.some((a) => a.tipo === 'posta' && a.destino === nombreTienda(t));
                        return (
                          <li key={t.id}>
                            <label className={cn('flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-accent/60', marcada && 'font-medium')}>
                              <input type="checkbox" checked={marcada} onChange={() => setTiendasLote(marcada ? tiendasLote.filter((x) => x !== t.id) : [...tiendasLote, t.id])} className="size-4 accent-primary" />
                              <span className="min-w-0 flex-1 truncate">{nombreTienda(t)}</span>
                              {abierta && <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-900" title="Ya tiene una DC abierta">abierta</span>}
                              {t.ultima && <span className="text-[11px] text-muted-foreground" title={`${t.dcs} DC registradas`}>{fmtFecha(t.ultima).slice(0, 5)}</span>}
                            </label>
                          </li>
                        );
                      })}
                      {tiendasFiltradas.length === 0 && <li className="py-3 text-center text-xs text-muted-foreground">Ninguna tienda coincide.</li>}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {tipo && tipo !== 'posta' && cliente && (
              <Campo etiqueta="Punto de envío (opcional)" htmlFor="dc-punto" className="sm:col-span-3">
                <Select id="dc-punto" value={puntoEnvioId} onChange={(e) => setPuntoEnvioId(e.target.value)} disabled={!puntos.length}>
                  <option value="">{puntos.length ? 'Al cliente · se puede elegir también al cerrar en la estación' : 'El cliente no tiene puntos de envío'}</option>
                  {puntos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.razonSocial}
                      {p.municipio ? ` · ${p.municipio}` : ''}
                    </option>
                  ))}
                </Select>
                {puntoEnvioId && (() => { const p = puntos.find((x) => x.id === puntoEnvioId); return p?.direccion ? <p className="mt-1 text-xs text-muted-foreground">{p.direccion}{p.municipio ? ` · ${p.municipio}` : ''}{p.departamento ? ` / ${p.departamento}` : ''}. La estación lo verá propuesto al cerrar la orden.</p> : null; })()}
              </Campo>
            )}

            {!modoLote && (
              <Campo etiqueta="Estado" htmlFor="dc-estado" className="sm:col-span-3">
                <Select id="dc-estado" value={estado} onChange={(e) => setEstado(e.target.value as 'activo' | 'inactivo')}>
                  {(['activo', 'inactivo'] as const).map((v) => (
                    <option key={v} value={v}>
                      {ESTADOS_DC[v].label} · {ESTADOS_DC[v].descripcion}
                    </option>
                  ))}
                </Select>
              </Campo>
            )}

            {abiertasIguales.length > 0 && !modoLote && (
              <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:col-span-3">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  Ya {abiertasIguales.length === 1 ? 'hay una orden igual abierta' : `hay ${abiertasIguales.length} órdenes iguales abiertas`}:{' '}
                  {abiertasIguales.map((a, i) => (
                    <Link key={a.id} to={`/despacho/listar/${a.id}`} className="font-semibold underline-offset-2 hover:underline">
                      {i ? ', ' : ''}DC{a.dc}
                      {a.destino ? ` (${a.destino})` : ''}
                    </Link>
                  ))}
                  . Al guardar se pedirá confirmación.
                </span>
              </p>
            )}
            <p className="text-xs text-muted-foreground sm:col-span-3">
              {modoLote
                ? `Se abren ${tiendasLote.length || 'N'} órdenes de despacho posta, una por tienda, con numeración consecutiva. Cada una sale a su tienda en una sola remisión.`
                : tipo === 'posta'
                  ? tiendaId
                    ? 'Despacho directo a la tienda: toda la orden sale a esa tienda en una sola remisión.'
                    : 'Despacho posta al cliente: la estación alista por pre-órdenes (tiendas) y al cerrar sale una remisión por tienda, cada una en la guía de su camión.'
                  : tipo
                    ? `La estación de ${TIPO_DESPACHO[tipo].label.toLowerCase()} pistolea las canales en esta orden y, al cerrarla, queda alistada con su remisión y su guía de transporte.`
                    : 'Elige el tipo de despacho: define en qué estación se trabaja la orden.'}
              {cuando === 'manana' && ' Queda programada para mañana: la estación la verá con esa fecha de proceso.'}
            </p>
            {error && (
              <p role="alert" className="text-sm text-destructive sm:col-span-3">
                {error}
              </p>
            )}
          </Card>

          <div className="flex items-center justify-center gap-3">
            {cx?.ultima && !modoLote && (
              <Button type="button" variant="outline" onClick={repetirUltima} className="h-10" title={`Igual a la DC${cx.ultima.dc}: ${TIPO_DESPACHO[cx.ultima.tipo].label}${cx.ultima.destino ? ` · ${cx.ultima.destino}` : ''}`}>
                <Copy /> Igual a la última (DC{cx.ultima.dc})
              </Button>
            )}
            <Button type="submit" size="lg" disabled={!puedeGuardar} title={modoLote ? `Registrar ${tiendasLote.length} órdenes` : 'Guardar orden'} className={cn('h-14 p-0 [&_svg]:size-7', modoLote ? 'px-5' : 'w-14')}>
              {crear.isPending || crearLote.isPending ? <LoaderCircle className="animate-spin" /> : modoLote ? <Layers /> : <Save />}
              {modoLote ? <span className="ml-2 text-base">Registrar {tiendasLote.length || ''} {tiendasLote.length === 1 ? 'orden' : 'órdenes'}</span> : <span className="sr-only">Guardar orden</span>}
            </Button>
          </div>

          {resultado && (
            <Card className="border-primary/30 bg-primary/5 px-4 py-3 text-sm">
              {resultado.clase === 'una' ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <p>
                    Orden <strong>DC{resultado.orden.dc}</strong> de {TIPO_DESPACHO[resultado.orden.tipo].label.toLowerCase()} {resultado.orden.estado === 'activo' ? 'abierta' : 'registrada inactiva'} para {resultado.orden.cliente}
                    {resultado.orden.tienda ? ` · ${resultado.orden.tienda}` : ''}
                    {resultado.orden.puntoEnvio ? ` · ${resultado.orden.puntoEnvio}` : ''} · proceso {fmtFecha(resultado.orden.fecha)}.{resultado.orden.estado === 'activo' && ' Ya aparece en la estación.'}
                  </p>
                  <Link to={`/despacho/listar/${resultado.orden.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                    Ver orden
                  </Link>
                  <Link to={`/despacho/registrar?como=${resultado.orden.id}`} onClick={() => { setTipo(resultado.orden.tipo); }} className="text-primary underline-offset-2 hover:underline">
                    Otra igual
                  </Link>
                  <button type="button" onClick={() => void copiarWhatsApp()} className="inline-flex items-center gap-1 text-emerald-700 underline-offset-2 hover:underline">
                    <MessageCircle className="size-4" /> {copiado ? 'Copiado' : 'WhatsApp'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <p>
                      <strong>{resultado.lote.ordenes.length} órdenes</strong> de despacho posta abiertas para {resultado.lote.cliente} · proceso {fmtFecha(resultado.lote.fecha)}. Ya aparecen en la estación.
                    </p>
                    <Link to={`/despacho/listar?desde=${resultado.lote.fecha}&hasta=${resultado.lote.fecha}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                      Ver en la lista
                    </Link>
                    <button type="button" onClick={() => void copiarWhatsApp()} className="inline-flex items-center gap-1 text-emerald-700 underline-offset-2 hover:underline">
                      <MessageCircle className="size-4" /> {copiado ? 'Copiado' : 'WhatsApp'}
                    </button>
                  </div>
                  <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
                    {resultado.lote.ordenes.map((o) => (
                      <li key={o.id}>
                        <Link to={`/despacho/listar/${o.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                          DC{o.dc}
                        </Link>{' '}
                        → {o.tienda}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}
        </form>

        <div className="flex flex-col gap-4">
          <PanelContexto cliente={cliente} tipo={tipo} cx={cx} cargando={contexto.isLoading} />
          <RegistradasHoy />
        </div>
      </div>
    </div>
  );
}

/** Lo que conviene saber del cliente antes de abrir la orden. */
function PanelContexto({ cliente, tipo, cx, cargando }: { cliente: ClienteCandidato | null; tipo: TipoDespacho | ''; cx: ContextoDC | undefined; cargando: boolean }) {
  if (!cliente) {
    return (
      <Card className="px-4 py-6 text-center text-sm text-muted-foreground">
        <Warehouse className="mx-auto mb-2 size-6 opacity-60" />
        Elige el cliente para ver sus órdenes abiertas, la última, lo que tiene listo para despachar y las alistadas sin guía.
      </Card>
    );
  }
  if (cargando || !cx) {
    return (
      <Card className="flex h-32 items-center justify-center text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin" />
      </Card>
    );
  }
  const inv = cx.inventario;
  return (
    <Card className="overflow-hidden text-sm">
      <div className="border-b border-border px-4 py-2.5 font-semibold">{cliente.concepto}</div>
      <dl className="divide-y divide-border">
        <div className="px-4 py-2.5">
          <dt className="text-xs font-semibold text-muted-foreground">Órdenes abiertas ({cx.abiertas.length})</dt>
          <dd className="mt-1">
            {cx.abiertas.length === 0 ? (
              <span className="text-muted-foreground">Ninguna.</span>
            ) : (
              <ul className="flex flex-col gap-1">
                {cx.abiertas.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-2 text-xs">
                    <Link to={`/despacho/listar/${a.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                      DC{a.dc}
                    </Link>
                    <TipoChip tipo={a.tipo} />
                    <span className="truncate">{a.destino ?? 'Al cliente'}</span>
                    <span className={cn('text-muted-foreground', !a.empaques && a.horas > 6 && 'font-semibold text-amber-700')}>{a.empaques ? `${a.empaques} registrados` : 'vacía'} · hace {a.horas < 48 ? `${a.horas} h` : `${Math.floor(a.horas / 24)} d`}</span>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div className="px-4 py-2.5">
          <dt className="text-xs font-semibold text-muted-foreground">Última {tipo ? `de ${TIPO_DESPACHO[tipo].label.toLowerCase()}` : ''}</dt>
          <dd className="mt-1 text-xs">
            {cx.ultima ? (
              <>
                <Link to={`/despacho/listar/${cx.ultima.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                  DC{cx.ultima.dc}
                </Link>{' '}
                · {fmtFecha(cx.ultima.fecha)}{cx.ultima.destino ? ` · ${cx.ultima.destino}` : ''} · {fmtEntero(cx.ultima.empaques)} empaques · {kg1.format(cx.ultima.kg)} kg
                {cx.ultima.minutosAlistamiento != null && ` · alistada en ${duracionMin(cx.ultima.minutosAlistamiento)}`}
                {cx.ultima.estado === 'activo' && <span className="ml-1 text-amber-700">(aún abierta)</span>}
              </>
            ) : (
              <span className="text-muted-foreground">Sin órdenes anteriores.</span>
            )}
          </dd>
        </div>
        <div className="px-4 py-2.5">
          <dt className="text-xs font-semibold text-muted-foreground">Listo para despachar</dt>
          <dd className="mt-1 space-y-1 text-xs">
            <p className={cn(tipo === 'posta' && 'font-medium')}>
              Posta: {inv.posta.canastillas ? `${fmtEntero(inv.posta.canastillas)} canastillas · ${kg1.format(inv.posta.kg)} kg` : 'nada en inventario'}
              {inv.posta.porTienda.length > 1 && (
                <span className="block text-muted-foreground">
                  {inv.posta.porTienda.slice(0, 5).map((t) => `${t.tienda}: ${t.canastillas}`).join(' · ')}
                  {inv.posta.porTienda.length > 5 ? ` · +${inv.posta.porTienda.length - 5} tiendas` : ''}
                </span>
              )}
              {inv.posta.porTienda.some((t) => (t.diasMasVieja ?? 0) > 7) && <span className="block text-amber-700">Hay canastillas con más de 7 días cerradas sin despachar.</span>}
            </p>
            <p className={cn(tipo === 'frio' && 'font-medium')}>
              Canal fría: {inv.frio.piezas ? `${fmtEntero(inv.frio.piezas)} piezas · ${kg1.format(inv.frio.kg)} kg · ${inv.frio.lotes} lotes` : 'nada en cava'}
              {inv.frio.diasMax != null && inv.frio.diasMax > 4 && <span className="ml-1 text-amber-700">(la más vieja {inv.frio.diasMax} días)</span>}
            </p>
            <p className={cn(tipo === 'caliente' && 'font-medium')}>Canal caliente: {inv.caliente.lotes ? `${inv.caliente.lotes} ${inv.caliente.lotes === 1 ? 'lote' : 'lotes'} hoy · ${fmtEntero(inv.caliente.animales)} animales` : 'sin sacrificio hoy'}</p>
          </dd>
        </div>
        {cx.sinGuia.length > 0 && (
          <div className="px-4 py-2.5">
            <dt className="text-xs font-semibold text-muted-foreground">Alistadas sin guía (7 días)</dt>
            <dd className="mt-1 text-xs">
              {cx.sinGuia.slice(0, 8).map((g, i) => (
                <Link key={g.id} to={`/despacho/guias-transporte?dc=${g.id}`} className="text-amber-800 underline-offset-2 hover:underline" title={`${fmtFecha(g.fecha)} · crear la guía`}>
                  {i ? ', ' : ''}DC{g.dc}
                </Link>
              ))}
              {cx.sinGuia.length > 8 && ` … +${cx.sinGuia.length - 8}`}
            </dd>
          </div>
        )}
      </dl>
    </Card>
  );
}

/** Registradas hoy (o para hoy), en vivo. */
function RegistradasHoy() {
  const { data, isFetching, refetch } = useRegistradasHoy();
  const filas = data?.filas ?? [];
  return (
    <Card className="overflow-hidden text-sm">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <CalendarDays className="size-4 text-muted-foreground" />
        <span className="font-semibold">Registradas hoy</span>
        <span className="text-xs text-muted-foreground">· {filas.length} {filas.length === 1 ? 'orden' : 'órdenes'} · se actualiza cada 15 s</span>
        <button type="button" onClick={() => void refetch()} className="ml-auto text-muted-foreground hover:text-foreground" title="Actualizar">
          <RefreshCw className={cn('size-4', isFetching && 'animate-spin')} />
        </button>
      </div>
      {filas.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">Todavía no hay órdenes registradas hoy.</p>
      ) : (
        <ul className="scrollbar-app max-h-[28rem] divide-y divide-border overflow-y-auto">
          {filas.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 text-xs">
              <Link to={`/despacho/listar/${f.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                DC{f.dc}
              </Link>
              <TipoChip tipo={f.tipo} />
              <span className="min-w-0 flex-1 truncate" title={`${f.cliente}${f.destino ? ` · ${f.destino}` : ''}`}>
                {f.cliente}
                {f.destino ? <span className="text-muted-foreground"> · {f.destino}</span> : ''}
              </span>
              {f.programada && <span className="rounded-full bg-sky-100 px-1.5 text-[10px] font-semibold text-sky-800" title={`Proceso ${fmtFecha(f.fecha)}`}>mañana</span>}
              <span className="text-muted-foreground" title={`Registrada ${hora(f.creadaAt)} por ${f.creadaPor}`}>
                {hora(f.creadaAt)} · {f.creadaPor}
              </span>
              <span className="tabular-nums">{f.empaques ? `${fmtEntero(f.empaques)} · ${kg1.format(f.kg)} kg` : '—'}</span>
              <EstadoOrdenChip estado={f.estadoReal} cerradaAt={f.cerradaAt} />
              <AvisosChip avisos={f.avisos} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
