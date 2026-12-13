import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, CalendarDays, CheckSquare, CircleX, Clock, FileText, History, Inbox, Info, Layers, LoaderCircle, Pencil, Printer, Save, Scissors, Square, Trash2, Truck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError, useBitacoraOB, useCandidatosOB, useCrearLoteOB, useCrearOB, useEliminarOB, useOrdenesDia, usePlanearOB, useSiguienteOB, type ClienteCandidato, type GuiaCandidata, type OrdenBeneficioCreada, type OrdenBeneficioStatus, type OrdenDia } from './api';
import { bloqueado, botonIcono, Campo, ESTADOS_OB, fmtFecha } from './campos';
import { datosDesdeCreada, datosDesdeDia, generarOrdenIngresoPdf, type DatosOrdenIngreso } from './orden-ingreso-pdf';

/* 02.1 Registrar 2.0: la misma orden de ingreso de FrigoAPP, pero con la bandeja de guías que
 * esperan orden (con todo lo que se sabe de cada una), apertura de varias de una vez o partida en
 * lotes, avisos antes de guardar, el panel de las órdenes del día con su avance por estación, la
 * planeación del sacrificio (posición y corral de salida que ve el Box), eliminación de órdenes sin
 * sacrificar con motivo, bitácora y la orden de ingreso en PDF. */

const MODULO = '/recibo-materia-prima/registrar';
const LOTE_KEY = 'sigpro.registrar-ob.tamano-lote';
const kg = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '—');
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
const horasDesde = (iso: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : null);
const textoEspera = (h: number | null) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(h < 10 ? 1 : 0)} h` : `${Math.floor(h / 24)} días`);
const claseEspera = (h: number | null) => (h == null ? 'text-muted-foreground' : h >= 24 ? 'text-red-700' : h >= 4 ? 'text-amber-700' : 'text-emerald-700');
const CHIP = 'rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors';
const chipActivo = (on: boolean) => cn(CHIP, on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground');

type GuiaConCliente = GuiaCandidata & { cliente: string; tarifa: number | null; clave: string };

/** Avisos antes de abrir la orden (no bloquean; informan). */
function avisosGuia(g: GuiaConCliente, cantidad: number, hoy: string): { texto: string; nivel: 'aviso' | 'info' }[] {
  const out: { texto: string; nivel: 'aviso' | 'info' }[] = [];
  const diaPesaje = g.pesadoHasta?.slice(0, 10) ?? g.fechaCamion;
  if (diaPesaje && diaPesaje !== hoy) out.push({ texto: `Pesada otro día (${fmtFecha(diaPesaje)}): la orden queda con fecha de hoy y el histórico tomará el peso en pie de esos animales.`, nivel: 'aviso' });
  if (g.tipoPesaje !== 'individual') out.push({ texto: g.tipoPesaje === 'promediado' ? 'Pesada por lote: el peso en pie de cada animal es el promedio del lote (el rendimiento individual saldrá plano).' : 'Parte de los animales se pesaron por lote (peso promediado).', nivel: 'info' });
  if (g.sinCorral > 0) out.push({ texto: `${g.sinCorral} ${g.sinCorral === 1 ? 'animal sin corral' : 'animales sin corral'} en Peso en Pie.`, nivel: 'aviso' });
  if (g.tarifa == null) out.push({ texto: `${g.cliente} no tiene tarifa de sacrificio en la hoja TARIFAS: el histórico quedará con tarifa 0.`, nivel: 'aviso' });
  if (cantidad >= 1 && cantidad < g.disponibles) out.push({ texto: `Quedarán ${g.disponibles - cantidad} animales de la guía para otra orden.`, nivel: 'info' });
  return out;
}

export function RegistrarOrdenPage() {
  const candidatos = useCandidatosOB();
  const siguiente = useSiguienteOB();
  const dia = useOrdenesDia();
  const crear = useCrearOB();
  const crearLote = useCrearLoteOB();
  const { user } = useAuth();
  const puede = usePuede(MODULO);
  const hoy = siguiente.data?.fecha ?? '';
  const operario = user?.fullName ?? '';

  // Bandeja: todas las guías con animales disponibles, aplanadas.
  const guias = useMemo<GuiaConCliente[]>(() => (candidatos.data ?? []).flatMap((c: ClienteCandidato) => c.guias.map((g) => ({ ...g, cliente: c.cliente, tarifa: c.tarifa, clave: `${c.cliente}|${g.guia}` }))).sort((a, b) => (a.pesadoDesde ?? '').localeCompare(b.pesadoDesde ?? '')), [candidatos.data]);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  useEffect(() => setSeleccion((s) => new Set([...s].filter((k) => guias.some((g) => g.clave === k)))), [guias]);

  // Formulario (misma pantalla de FrigoAPP).
  const [cliente, setCliente] = useState('');
  const [guia, setGuia] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [estado, setEstado] = useState<OrdenBeneficioStatus>('activo');
  const [tamanoLote, setTamanoLote] = useState(() => Number(localStorage.getItem(LOTE_KEY)) || 15);
  const [partir, setPartir] = useState(false);
  const [creadas, setCreadas] = useState<OrdenBeneficioCreada[]>([]);
  const [error, setError] = useState<string | null>(null);
  const clienteRef = useRef<HTMLDivElement>(null);
  useEffect(() => localStorage.setItem(LOTE_KEY, String(tamanoLote)), [tamanoLote]);

  const clienteSel = useMemo(() => candidatos.data?.find((c) => c.cliente === cliente) ?? null, [candidatos.data, cliente]);
  const guiaSel = useMemo(() => guias.find((g) => g.cliente === cliente && g.guia === guia) ?? null, [guias, cliente, guia]);
  useEffect(() => {
    const primera = clienteSel?.guias[0];
    setGuia((g) => (clienteSel?.guias.some((x) => x.guia === g) ? g : (primera?.guia ?? '')));
  }, [clienteSel]);
  useEffect(() => {
    if (guiaSel) setCantidad(String(guiaSel.disponibles));
    setPartir(false);
  }, [guiaSel]);

  const n = Number(cantidad);
  const cantidadValida = guiaSel != null && Number.isInteger(n) && n >= 1 && n <= guiaSel.disponibles;
  const partes = useMemo(() => {
    if (!guiaSel || !cantidadValida || !partir || tamanoLote < 1) return [];
    const out: number[] = [];
    let resto = n;
    while (resto > 0) {
      out.push(Math.min(tamanoLote, resto));
      resto -= tamanoLote;
    }
    return out;
  }, [guiaSel, cantidadValida, partir, tamanoLote, n]);
  const guardando = crear.isPending || crearLote.isPending;
  const puedeGuardar = !!clienteSel && !!guiaSel && cantidadValida && !guardando;
  const avisos = useMemo(() => (guiaSel ? avisosGuia(guiaSel, n, hoy) : []), [guiaSel, n, hoy]);
  const estimado = guiaSel?.rendimientoProveedor && guiaSel.pesoPromedioKg && cantidadValida ? Math.round(guiaSel.pesoPromedioKg * n * (guiaSel.rendimientoProveedor / 100)) : null;

  const elegirGuia = (g: GuiaConCliente) => {
    setCliente(g.cliente);
    setGuia(g.guia);
    setError(null);
  };
  const limpiar = () => {
    setCliente('');
    setGuia('');
    setCantidad('');
    setEstado('activo');
    setPartir(false);
  };

  const guardar = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!puedeGuardar || !guiaSel) return;
    setError(null);
    try {
      if (partes.length > 1) {
        const r = await crearLote.mutateAsync(partes.map((animalCount) => ({ cliente, guia: guiaSel.guia, animalCount, status: estado })));
        setCreadas(r.creadas);
        if (r.errores.length) setError(r.errores.map((x) => x.mensaje).join(' · '));
      } else {
        const r = await crear.mutateAsync({ cliente, guia: guiaSel.guia, animalCount: n, status: estado });
        setCreadas([r]);
      }
      limpiar();
      setTimeout(() => clienteRef.current?.querySelector<HTMLElement>('input,button')?.focus(), 0);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar la orden.'));
    }
  };

  // Abrir varias guías de la bandeja de una vez (en el orden en que se marcaron).
  const seleccionadas = useMemo(() => [...seleccion].map((k) => guias.find((g) => g.clave === k)).filter((g): g is GuiaConCliente => !!g), [seleccion, guias]);
  const abrirSeleccion = async () => {
    if (!seleccionadas.length || guardando) return;
    setError(null);
    try {
      const r = await crearLote.mutateAsync(seleccionadas.map((g) => ({ cliente: g.cliente, guia: g.guia, status: estado })));
      setCreadas(r.creadas);
      if (r.errores.length) setError(r.errores.map((x) => `${x.guia}: ${x.mensaje}`).join(' · '));
      setSeleccion(new Set());
      limpiar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron abrir las órdenes.'));
    }
  };
  const alternar = (clave: string) =>
    setSeleccion((s) => {
      const nx = new Set(s);
      if (nx.has(clave)) nx.delete(clave);
      else nx.add(clave);
      return nx;
    });

  // Orden de ingreso en PDF (de las recién creadas o de una del día).
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarDocumento = useCallback(() => {
    setDocumento((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarDocumento(), [cerrarDocumento]);
  const imprimir = async (datos: DatosOrdenIngreso[], titulo: string) => {
    if (!datos.length) return;
    setGenerando(true);
    try {
      const r = await generarOrdenIngresoPdf(datos, operario);
      setDocumento({ url: URL.createObjectURL(r.doc.output('blob')), nombre: r.nombre, titulo });
    } finally {
      setGenerando(false);
    }
  };
  // Las guías de las órdenes recién creadas ya no están en la bandeja: se guardan al crear.
  const guiasCreadasRef = useRef<Map<string, GuiaConCliente>>(new Map());
  useEffect(() => {
    for (const g of guias) guiasCreadasRef.current.set(g.clave, g);
  }, [guias]);

  const sinCandidatos = candidatos.isSuccess && guias.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando…'} onCerrar={cerrarDocumento} />
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Pencil className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Registrar</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Registrar orden de ingreso de M.P.</h1>
        </div>
        <Link to="/" title="Cerrar" aria-label="Cerrar" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      <div className="grid gap-5 xl:grid-cols-5">
        {/* Bandeja */}
        <Card className="flex flex-col overflow-hidden xl:col-span-2">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <Inbox className="size-4 text-primary" />
            <h2 className="text-sm font-semibold">Guías esperando orden</h2>
            <span className="text-xs text-muted-foreground">
              {guias.length} {guias.length === 1 ? 'guía' : 'guías'} · {fmtEntero(guias.reduce((s, g) => s + g.disponibles, 0))} animales
            </span>
            {guias.length > 1 && (
              <button type="button" className="ml-auto text-xs font-medium text-primary hover:underline" onClick={() => setSeleccion(seleccion.size === guias.length ? new Set() : new Set(guias.map((g) => g.clave)))}>
                {seleccion.size === guias.length ? 'Quitar selección' : 'Marcar todas'}
              </button>
            )}
          </div>
          <div className="scrollbar-app max-h-[34rem] flex-1 overflow-y-auto">
            {candidatos.isLoading ? (
              <div className="flex h-32 items-center justify-center text-muted-foreground">
                <LoaderCircle className="size-5 animate-spin" />
              </div>
            ) : sinCandidatos ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
                <Inbox className="size-7" />
                Ninguna guía cerrada en Peso en Pie tiene animales sin orden. Cuando la báscula cierre una guía, aparece aquí sola.
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {guias.map((g) => {
                  const marcada = seleccion.has(g.clave);
                  const activa = guiaSel?.clave === g.clave;
                  const espera = horasDesde(g.pesadoHasta ?? g.pesadoDesde);
                  return (
                    <li key={g.clave} className={cn('flex gap-3 px-3 py-3 transition-colors hover:bg-accent/50', activa && 'bg-primary/5')}>
                      <button type="button" onClick={() => alternar(g.clave)} title={marcada ? 'Quitar de la tanda' : 'Marcar para abrir en tanda'} className="mt-0.5 shrink-0 text-muted-foreground hover:text-primary">
                        {marcada ? <CheckSquare className="size-5 text-primary" /> : <Square className="size-5" />}
                      </button>
                      <button type="button" onClick={() => elegirGuia(g)} className="min-w-0 flex-1 text-left">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-semibold">{g.cliente}</span>
                          <span className="text-xs tabular-nums text-muted-foreground">{g.guia}</span>
                          <span className={cn('ml-auto inline-flex items-center gap-1 text-xs font-semibold tabular-nums', claseEspera(espera))} title={`Pesada ${g.pesadoDesde ? fechaHora(g.pesadoDesde) : '—'}${g.pesadoHasta && g.pesadoHasta !== g.pesadoDesde ? ` – ${hora(g.pesadoHasta)}` : ''}`}>
                            <Clock className="size-3" /> {textoEspera(espera)}
                          </span>
                        </div>
                        <div className="text-sm">
                          {g.proveedor ?? '—'}
                          <span className="text-muted-foreground"> · {g.procedencia ?? '—'}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
                          <span>
                            <b className="text-foreground">{g.disponibles}</b> {g.disponibles === 1 ? 'animal' : 'animales'}
                            {g.disponibles < g.animalesEnPie && ` de ${g.animalesEnPie}`}
                          </span>
                          <span>{g.tipos.map((t) => `${t.cantidad} ${t.tipo.toLowerCase()}`).join(' · ') || '—'}</span>
                          <span>
                            <b className="text-foreground">{kg.format(g.kgLibres)}</b> kg · prom. {g.pesoPromedioKg == null ? '—' : n1.format(g.pesoPromedioKg)}
                          </span>
                          {g.corrales.length > 0 && <span>corral {g.corrales.join(', ')}</span>}
                          {g.placa && (
                            <span className="inline-flex items-center gap-1">
                              <Truck className="size-3" /> {g.placa}
                            </span>
                          )}
                          {g.tipoPesaje !== 'individual' && <span className="rounded bg-amber-50 px-1.5 text-amber-800">por lote</span>}
                          {g.rendimientoProveedor != null && <span title={`${fmtEntero(g.resesProveedor)} reses del proveedor en los últimos 120 días`}>rend. esperado {g.rendimientoProveedor.toFixed(1)} %</span>}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {seleccionadas.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border bg-primary/5 px-4 py-3 text-sm">
              <Layers className="size-4 text-primary" />
              <span>
                <b>{seleccionadas.length}</b> {seleccionadas.length === 1 ? 'guía marcada' : 'guías marcadas'} · {fmtEntero(seleccionadas.reduce((s, g) => s + g.disponibles, 0))} animales
              </span>
              <Button type="button" size="sm" className="ml-auto" onClick={() => void abrirSeleccion()} disabled={guardando}>
                {crearLote.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
                Abrir {seleccionadas.length} {seleccionadas.length === 1 ? 'orden' : 'órdenes'}
              </Button>
            </div>
          )}
        </Card>

        {/* Formulario */}
        <form onSubmit={guardar} className="flex flex-col gap-4 xl:col-span-3">
          <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
            <Campo etiqueta="OB No." htmlFor="ob-numero">
              <Input id="ob-numero" readOnly tabIndex={-1} value={siguiente.data ? (partes.length > 1 ? `OB${siguiente.data.siguiente} – OB${siguiente.data.siguiente + partes.length - 1}` : `OB${siguiente.data.siguiente}`) : ''} className={cn(bloqueado, 'font-semibold text-primary')} />
            </Campo>
            <Campo etiqueta="Proceso" htmlFor="ob-proceso">
              <Input id="ob-proceso" readOnly tabIndex={-1} value="Sacrificio" className={bloqueado} />
            </Campo>
            <Campo etiqueta="Fec. de sacrificio" htmlFor="ob-fecha-sacrificio">
              <Input id="ob-fecha-sacrificio" type="date" readOnly tabIndex={-1} value={hoy} className={bloqueado} />
            </Campo>
            <Campo etiqueta="Fec. de proceso" htmlFor="ob-fecha-proceso">
              <Input id="ob-fecha-proceso" type="date" readOnly tabIndex={-1} value={hoy} className={bloqueado} />
            </Campo>
            <div ref={clienteRef} className="contents">
              <Campo etiqueta="Cliente" htmlFor="ob-cliente">
                <Combobox
                  id="ob-cliente"
                  value={cliente}
                  onChange={(v) => {
                    setCliente(v);
                    setError(null);
                  }}
                  options={(candidatos.data ?? []).map((c) => ({ value: c.cliente, label: `${c.cliente} · ${c.totalDisponibles} ${c.totalDisponibles === 1 ? 'animal' : 'animales'} por asignar` }))}
                  placeholder={candidatos.isLoading ? 'Cargando clientes…' : sinCandidatos ? 'Ningún cliente tiene animales pesados sin orden' : 'Escribe para buscar o toca una guía de la bandeja'}
                  emptyText="Ningún cliente coincide"
                />
              </Campo>
            </div>
            <Campo etiqueta="Estado" htmlFor="ob-estado">
              <Select id="ob-estado" value={estado} onChange={(e) => setEstado(e.target.value as OrdenBeneficioStatus)}>
                {ESTADOS_OB.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label} · {o.descripcion}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo etiqueta="Guía de movilización" htmlFor="ob-guia">
              <Select id="ob-guia" value={guia} onChange={(e) => setGuia(e.target.value)} disabled={!clienteSel}>
                {!clienteSel && <option value="">Primero elige el cliente</option>}
                {clienteSel?.guias.map((g) => (
                  <option key={g.guia} value={g.guia}>
                    {g.guia} · {g.proveedor ?? '—'} · {g.disponibles} de {g.animalesEnPie} disponibles{g.corrales.length ? ` · corral ${g.corrales.join(', ')}` : ''}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo etiqueta="Animales en la orden" htmlFor="ob-cantidad">
              <Input id="ob-cantidad" type="number" inputMode="numeric" min={1} max={guiaSel?.disponibles ?? undefined} value={cantidad} onChange={(e) => setCantidad(e.target.value)} disabled={!guiaSel} aria-invalid={!!guiaSel && !cantidadValida} />
            </Campo>

            {guiaSel && (
              <div className="sm:col-span-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                  <span>
                    <b>{guiaSel.proveedor ?? '—'}</b> · {guiaSel.procedencia ?? '—'}
                  </span>
                  <span className="tabular-nums">
                    {kg.format(guiaSel.kgLibres)} kg en pie · prom. {guiaSel.pesoPromedioKg == null ? '—' : n1.format(guiaSel.pesoPromedioKg)} kg
                  </span>
                  <span>{guiaSel.tipos.map((t) => `${t.cantidad} ${t.tipo.toLowerCase()}`).join(' · ')}</span>
                  {guiaSel.corrales.length > 0 && <span>corral {guiaSel.corrales.join(', ')}</span>}
                  {guiaSel.tarifa != null && <span>tarifa {kg.format(guiaSel.tarifa)} $/res</span>}
                  {estimado != null && (
                    <span className="ml-auto" title={`Rendimiento esperado ${guiaSel.rendimientoProveedor!.toFixed(1)} % (${fmtEntero(guiaSel.resesProveedor)} reses del proveedor en 120 días)`}>
                      ≈ <b>{kg.format(estimado)} kg</b> canal esperados
                    </span>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <button type="button" onClick={() => setPartir((p) => !p)} className={chipActivo(partir)} disabled={!cantidadValida || n <= 1}>
                    <Scissors className="mr-1 inline size-3" />
                    Partir en lotes
                  </button>
                  {partir && (
                    <>
                      <span className="text-muted-foreground">de</span>
                      <Input type="number" min={1} max={999} value={tamanoLote} onChange={(e) => setTamanoLote(Math.max(1, Number(e.target.value) || 1))} className="h-7 w-16 text-center" />
                      <span className="text-muted-foreground">animales →</span>
                      <span className="font-semibold tabular-nums">
                        {partes.length} {partes.length === 1 ? 'orden' : 'órdenes'}: {partes.join(' + ')}
                      </span>
                    </>
                  )}
                </div>
                {avisos.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs">
                    {avisos.map((a) => (
                      <li key={a.texto} className={cn('flex items-start gap-1.5', a.nivel === 'aviso' ? 'text-amber-800' : 'text-muted-foreground')}>
                        {a.nivel === 'aviso' ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> : <Info className="mt-0.5 size-3.5 shrink-0" />}
                        {a.texto}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive sm:col-span-2">
                {error}
              </p>
            )}
          </Card>

          <div className="flex items-center justify-center gap-3">
            <Button type="submit" size="lg" disabled={!puedeGuardar} title={partes.length > 1 ? `Abrir ${partes.length} órdenes (Enter)` : 'Guardar orden (Enter)'} className="h-14 w-14 p-0 [&_svg]:size-7">
              {guardando ? <LoaderCircle className="animate-spin" /> : <Save />}
              <span className="sr-only">Guardar orden</span>
            </Button>
            {partes.length > 1 && <span className="text-sm text-muted-foreground">Se abrirán {partes.length} órdenes seguidas</span>}
          </div>

          {creadas.length > 0 && (
            <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 border-primary/30 bg-primary/5 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                {creadas.map((c) => (
                  <p key={c.id}>
                    Orden <strong>OB{c.reference}</strong> abierta para {c.cliente} con {c.animalCount} {c.animalCount === 1 ? 'animal' : 'animales'} de la guía {c.guias[0]}.{c.disponiblesRestantes > 0 && ` Quedan ${c.disponiblesRestantes} por asignar en esa guía.`}{' '}
                    <Link to={`/recibo-materia-prima/informe-sacrificio/${c.reference}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                      Ver informe
                    </Link>
                  </p>
                ))}
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => void imprimir(creadas.map((c) => datosDesdeCreada(c, guiasCreadasRef.current.get(`${c.cliente}|${c.guias[0]}`) ?? null, operario, candidatos.data?.find((x) => x.cliente === c.cliente)?.tarifa ?? null)), creadas.length === 1 ? `Orden de ingreso OB${creadas[0].reference}` : `Órdenes de ingreso OB${creadas[0].reference} – OB${creadas[creadas.length - 1].reference}`)} disabled={generando}>
                <Printer /> Orden de ingreso (PDF)
              </Button>
            </Card>
          )}
        </form>
      </div>

      <OrdenesDelDia data={dia.data} cargando={dia.isLoading} puedeEliminar={puede('eliminar')} onImprimir={(o) => void imprimir([datosDesdeDia(o)], `Orden de ingreso OB${o.reference}`)} />
    </div>
  );
}

/* ---------------------------------- Órdenes del día ---------------------------------- */

function OrdenesDelDia({ data, cargando, puedeEliminar, onImprimir }: { data: ReturnType<typeof useOrdenesDia>['data']; cargando: boolean; puedeEliminar: boolean; onImprimir: (o: OrdenDia) => void }) {
  const planear = usePlanearOB();
  const [bitacoraDe, setBitacoraDe] = useState<OrdenDia | null>(null);
  const [eliminarDe, setEliminarDe] = useState<OrdenDia | null>(null);
  const [corralEdit, setCorralEdit] = useState<{ id: string; valor: string } | null>(null);
  const ordenes = data?.ordenes ?? [];
  const r = data?.resumen;

  // Posición del día: subir/bajar renumera las de la jornada (1..n) para que el Box las vea en ese orden.
  const delDia = ordenes.filter((o) => !o.deOtroDia);
  const mover = (o: OrdenDia, dir: -1 | 1) => {
    const lista = [...delDia];
    const i = lista.findIndex((x) => x.id === o.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    void planear.mutate(lista.map((x, k) => ({ id: x.id, ordenDia: k + 1 })));
  };
  const numerarTodas = () => void planear.mutate(delDia.map((x, k) => ({ id: x.id, ordenDia: k + 1 })));
  const guardarCorral = () => {
    if (!corralEdit) return;
    const o = ordenes.find((x) => x.id === corralEdit.id);
    if (o && (o.corralSalida ?? '') !== corralEdit.valor.trim().toUpperCase()) void planear.mutate([{ id: corralEdit.id, corralSalida: corralEdit.valor.trim() || null }]);
    setCorralEdit(null);
  };

  return (
    <Card className="overflow-hidden">
      <BitacoraDialog orden={bitacoraDe} onCerrar={() => setBitacoraDe(null)} />
      <EliminarDialog orden={eliminarDe} onCerrar={() => setEliminarDe(null)} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3">
        <CalendarDays className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">Órdenes del día{data ? ` · ${fmtFecha(data.jornada)}` : ''}</h2>
        {r && (
          <span className="text-xs tabular-nums text-muted-foreground">
            {r.ordenes} {r.ordenes === 1 ? 'orden' : 'órdenes'} · <b className="text-foreground">{fmtEntero(r.sacrificadas)}</b>/{fmtEntero(r.programadas)} sacrificadas · {fmtEntero(r.pieles)} pieles · {fmtEntero(r.canales)} canales · {kg.format(r.kgPie)} kg pie · {kg.format(r.kgCanal)} kg canal
            {r.programadas > 0 && r.kgPie > 0 && r.canales === r.programadas ? ` · ${((r.kgCanal / r.kgPie) * 100).toFixed(1)} %` : ''}
          </span>
        )}
        {delDia.length > 1 && (
          <button type="button" onClick={numerarTodas} className="ml-auto text-xs font-medium text-primary hover:underline" title="Asigna posición 1, 2, 3… en el orden actual (por número de OB) para que el Box las vea así">
            Numerar en este orden
          </button>
        )}
      </div>
      {cargando ? (
        <div className="flex h-24 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-5 animate-spin" />
        </div>
      ) : !ordenes.length ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Todavía no hay órdenes en esta jornada.</p>
      ) : (
        <div className="scrollbar-app overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                <th title="Posición prevista de sacrificio (la ve el Box)">Pos.</th>
                <th>OB</th>
                <th>Cliente · proveedor</th>
                <th>Guía</th>
                <th>Corral</th>
                <th title="Corral del que sale el lote (lo ve el Box)">Salida</th>
                <th>Animales</th>
                <th>Kg pie</th>
                <th>Box</th>
                <th>Pieles</th>
                <th>Canal caliente</th>
                <th>Rend.</th>
                <th>Abierta</th>
                <th>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ordenes.map((o) => {
                const i = delDia.findIndex((x) => x.id === o.id);
                return (
                  <tr key={o.id} className={cn('text-center tabular-nums hover:bg-accent/60 [&>td]:px-2 [&>td]:py-2 [&>td]:align-middle', o.deOtroDia && 'bg-amber-50/40')}>
                    <td>
                      {o.deOtroDia ? (
                        <span className="text-[11px] text-amber-800" title="Orden de otro día que sigue abierta">{fmtFecha(o.date).slice(0, 5)}</span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5">
                          <button type="button" onClick={() => mover(o, -1)} disabled={i <= 0 || planear.isPending} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30" title="Subir">
                            <ArrowUp className="size-3.5" />
                          </button>
                          <span className={cn('inline-flex size-6 items-center justify-center rounded-full text-xs font-bold', o.ordenDia ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>{o.ordenDia ?? '·'}</span>
                          <button type="button" onClick={() => mover(o, 1)} disabled={i < 0 || i >= delDia.length - 1 || planear.isPending} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30" title="Bajar">
                            <ArrowDown className="size-3.5" />
                          </button>
                        </span>
                      )}
                    </td>
                    <td className="font-semibold">
                      <Link to={`/recibo-materia-prima/informe-sacrificio/${o.reference}`} className="text-primary underline-offset-2 hover:underline">
                        OB{o.reference}
                      </Link>
                    </td>
                    <td className="min-w-44 whitespace-normal text-left">
                      <div className="font-medium">{o.cliente}</div>
                      <div className="text-xs text-muted-foreground">
                        {o.proveedor ?? '—'} · {o.procedencia ?? '—'}
                      </div>
                    </td>
                    <td className="text-xs">{o.guias.join(' / ')}</td>
                    <td>{o.corrales.join(', ') || '—'}</td>
                    <td>
                      {corralEdit?.id === o.id ? (
                        <Input autoFocus value={corralEdit.valor} onChange={(e) => setCorralEdit({ id: o.id, valor: e.target.value })} onBlur={guardarCorral} onKeyDown={(e) => (e.key === 'Enter' ? guardarCorral() : e.key === 'Escape' ? setCorralEdit(null) : undefined)} className="h-7 w-20 text-center uppercase" placeholder="corral" />
                      ) : (
                        <button type="button" onClick={() => setCorralEdit({ id: o.id, valor: o.corralSalida ?? '' })} className={cn('rounded px-2 py-0.5 text-xs hover:bg-muted', o.corralSalida ? 'font-semibold' : 'text-muted-foreground')} title="Corral de salida (lo ve el Box)">
                          {o.corralSalida ?? 'definir'}
                        </button>
                      )}
                    </td>
                    <td>
                      <b>{o.animalCount}</b>
                      <div className="text-[10px] text-muted-foreground">{o.tipos.map((t) => `${t.cantidad} ${t.tipo.toLowerCase()}`).join(' · ')}</div>
                    </td>
                    <td>{o.kgPie ? kg.format(o.kgPie) : '—'}</td>
                    <td>
                      <Avance n={o.box.n} total={o.animalCount} sub={o.box.n ? `${hora(o.box.primera)}–${hora(o.box.ultima)}` : 'pendiente'} />
                    </td>
                    <td>
                      <Avance n={o.pieles.n} total={o.animalCount} sub={o.pieles.cerradaAt ? `cerrada ${hora(o.pieles.cerradaAt)}` : o.pieles.n ? 'en proceso' : 'pendiente'} cerrada={!!o.pieles.cerradaAt} />
                    </td>
                    <td>
                      <Avance n={o.canal.n} total={o.animalCount} sub={o.canal.cerradaAt ? `cerrada ${hora(o.canal.cerradaAt)} · ${kg.format(o.canal.kg)} kg` : o.canal.n ? `${kg.format(o.canal.kg)} kg` : 'pendiente'} cerrada={!!o.canal.cerradaAt} />
                    </td>
                    <td className="font-semibold">{o.rendimiento == null ? '—' : `${o.rendimiento.toFixed(1)} %`}</td>
                    <td className="text-xs">
                      {hora(o.creadaAt)}
                      <div className="text-[10px] text-muted-foreground">{o.creadaPor}</div>
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-0.5">
                        <button type="button" onClick={() => onImprimir(o)} title="Orden de ingreso (PDF)" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                          <FileText className="size-4" />
                        </button>
                        <button type="button" onClick={() => setBitacoraDe(o)} title={`Bitácora · ${o.bitacora} ${o.bitacora === 1 ? 'anotación' : 'anotaciones'}`} className="relative rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                          <History className="size-4" />
                          {o.bitacora > 0 && <span className="absolute -right-0.5 -top-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">{o.bitacora}</span>}
                        </button>
                        <Link to={`/recibo-materia-prima/editar/${o.id}`} title="Editar información" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                          <Pencil className="size-4" />
                        </Link>
                        {puedeEliminar && o.eliminable && (
                          <button type="button" onClick={() => setEliminarDe(o)} title="Eliminar la orden (no tiene animales sacrificados)" className="rounded-md p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-700">
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="px-4 py-2 text-[11px] text-muted-foreground">Pos. y Salida son la planeación del día: el Box ve las órdenes en ese orden y con ese corral. Las flechas renumeran; "definir" fija el corral de salida. Las filas ámbar son órdenes de otro día que siguen abiertas.</p>
    </Card>
  );
}

function Avance({ n, total, sub, cerrada = false }: { n: number; total: number; sub: string; cerrada?: boolean }) {
  const pct = total ? Math.min(100, Math.round((n / total) * 100)) : 0;
  return (
    <div className="min-w-24">
      <div className="flex items-baseline justify-center gap-1 text-xs">
        <b>{n}</b>/{total}
      </div>
      <div className="mx-auto h-1.5 w-20 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', cerrada ? 'bg-emerald-500' : pct === 100 ? 'bg-primary' : 'bg-primary/60')} style={{ width: `${pct}%` }} />
      </div>
      <div className="text-[10px] text-muted-foreground">{sub}</div>
    </div>
  );
}

/* ---------------------------------- Diálogos ---------------------------------- */

const ACCION: Record<string, string> = { creada: 'Abierta', editada: 'Editada', planeada: 'Planeada', eliminada: 'Eliminada', movidos: 'Animales movidos', recibidos: 'Animales recibidos' };

function BitacoraDialog({ orden, onCerrar }: { orden: OrdenDia | null; onCerrar: () => void }) {
  const bitacora = useBitacoraOB(orden?.id ?? null);
  useEffect(() => {
    if (!orden) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [orden, onCerrar]);
  if (!orden) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div role="dialog" aria-modal className="scrollbar-app max-h-full w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-base font-semibold">Bitácora de la OB{orden.reference}</h2>
            <p className="text-xs text-muted-foreground">
              {orden.cliente} · {orden.guias.join(' / ')} · abierta por {orden.creadaPor} el {fechaHora(orden.creadaAt)}
            </p>
          </div>
          <button type="button" onClick={onCerrar} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Cerrar">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-4 py-3 text-sm">
          {bitacora.isLoading ? (
            <p className="text-xs text-muted-foreground">Cargando…</p>
          ) : !bitacora.data?.length ? (
            <p className="text-xs text-muted-foreground">Sin anotaciones (la orden se abrió antes de que existiera la bitácora).</p>
          ) : (
            <ul className="divide-y divide-border text-xs">
              {bitacora.data.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5">
                  <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{fechaHora(e.fecha)}</span>
                  <span className="font-medium">{e.usuario}</span>
                  <span className="rounded bg-muted px-1.5 text-[10px] font-semibold uppercase">{ACCION[e.accion] ?? e.accion}</span>
                  <span className="basis-full pl-[6.75rem]">{e.detalle}</span>
                  {e.motivo && <span className="basis-full pl-[6.75rem] italic text-muted-foreground">“{e.motivo}”</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function EliminarDialog({ orden, onCerrar }: { orden: OrdenDia | null; onCerrar: () => void }) {
  const eliminar = useEliminarOB();
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setMotivo('');
    setError(null);
  }, [orden]);
  if (!orden) return null;
  const confirmar = async () => {
    setError(null);
    try {
      await eliminar.mutateAsync({ id: orden.id, motivo: motivo.trim() });
      onCerrar();
    } catch (e) {
      setError(mensajeError(e, 'No se pudo eliminar la orden.'));
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !eliminar.isPending && onCerrar()}>
      <div role="dialog" aria-modal className="w-full max-w-md rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
            <Trash2 className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold">Eliminar la OB{orden.reference}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {orden.cliente} · {orden.animalCount} {orden.animalCount === 1 ? 'animal' : 'animales'} de la guía {orden.guias.join(' / ')}. Los animales vuelven a quedar disponibles para otra orden; el número OB{orden.reference} no se reutiliza. Queda en la bitácora con tu usuario.
            </p>
          </div>
        </div>
        <label className="mt-4 flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Motivo
          <Input autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej. se abrió con el cliente equivocado" onKeyDown={(e) => e.key === 'Enter' && motivo.trim().length >= 3 && void confirmar()} />
        </label>
        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={eliminar.isPending}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void confirmar()} disabled={motivo.trim().length < 3 || eliminar.isPending} className="bg-red-600 text-white hover:bg-red-700">
            {eliminar.isPending && <LoaderCircle className="animate-spin" />}
            Eliminar
          </Button>
        </div>
      </div>
    </div>
  );
}
