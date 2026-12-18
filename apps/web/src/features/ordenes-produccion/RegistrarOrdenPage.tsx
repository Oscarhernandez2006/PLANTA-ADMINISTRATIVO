import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, CircleX, Copy, FileText, History, LayoutList, LoaderCircle, MessageCircle, Pencil, Plus, RotateCcw, Save, SquarePen, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADO_REAL_OP } from '@/features/informes/InformeDespostePage';
import type { EstadoRealOP } from '@/features/informes/api';
import { useCandidatosOP, useContextoOP, useCrearLoteOP, useCrearOP, type ContextoOP, type CrearOPInput, type OrdenProduccionCreada, type ServicioOP } from './api';
import { SERVICIOS, nombreOrden } from './ListarOrdenesPage';
import { generarOrdenProduccionPdf, textoWhatsAppOrden } from './orden-produccion-pdf';

/* 04.2 Registrar O.P. 2.0.
 *  - Desposte: cliente → al guardar se abre la OD de Canal Fría (la "T" de FrigoAPP, automática) y la
 *    OP ligada a ella; o se liga a una OD abierta del cliente que aún no tenga OP.
 *  - Acondicionamiento: cliente + tipo → se abre la OT (Traslado Porcionado / Inyectado) y la OC.
 *  - 2.0: panel de contexto del cliente (canales en cava, postas, órdenes de hoy, últimas), avisos antes
 *    de guardar (con confirmación cuando ya hay orden del cliente ese día), fecha de proceso
 *    (turno nocturno), registrar cerrada solo con permiso, motivo en bitácora, repetir la última, modo
 *    lote y, al guardar, ficha/informe/editar, PDF de la orden y texto para WhatsApp. */

const ESTADOS = [
  { value: 'activo', label: 'Activo', descripcion: 'orden abierta' },
  { value: 'inactivo', label: 'Inactivo', descripcion: 'orden cerrada' },
] as const;
const PROCESOS_OC = [
  { value: 'porcionado', label: 'Porcionado' },
  { value: 'inyectado', label: 'Inyectado' },
] as const;
type Estado = 'activo' | 'inactivo';
type Proceso = 'porcionado' | 'inyectado';
type FechaProceso = 'hoy' | 'manana';

const CLAVE_ULTIMA = 'sigpro.registrar-op.ultima';
interface Ultima {
  servicio: ServicioOP;
  clienteId: string;
  proceso: Proceso;
  fecha: string;
}
const leerUltima = (): Ultima | null => {
  try {
    const raw = localStorage.getItem(CLAVE_ULTIMA);
    return raw ? (JSON.parse(raw) as Ultima) : null;
  } catch {
    return null;
  }
};

const fmtKg = (n: number) => `${n.toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
const sumarDia = (iso: string) => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10);

/** Fila del modo lote (cada una es una orden). */
interface FilaLote {
  key: number;
  servicio: ServicioOP;
  clienteId: string;
  proceso: Proceso;
  fechaProceso: FechaProceso;
  fechaProgramada: string;
}

export function RegistrarOrdenProduccionPage() {
  const candidatos = useCandidatosOP();
  const crear = useCrearOP();
  const crearLote = useCrearLoteOP();
  const puede = usePuede('/orden-produccion/registrar');
  const puedeCerrar = puede('cerrar');
  const { user } = useAuth();

  const [servicio, setServicio] = useState<ServicioOP>('desposte');
  const [clienteId, setClienteId] = useState('');
  const [estado, setEstado] = useState<Estado>('activo');
  const [proceso, setProceso] = useState<Proceso>('porcionado');
  const [fechaProceso, setFechaProceso] = useState<FechaProceso>('hoy');
  const [fechaProgramada, setFechaProgramada] = useState('');
  // Fecha de sacrificio fijada a mano (YYYY-MM-DD); vacía = la estación la calcula al etiquetar.
  const [fechaSacrificio, setFechaSacrificio] = useState('');
  // Desposte: '' = abrir OD nueva (T); un id = ligar a esa OD abierta del cliente.
  const [odId, setOdId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [creadas, setCreadas] = useState<OrdenProduccionCreada[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ultima, setUltima] = useState<Ultima | null>(() => leerUltima());
  const [copiado, setCopiado] = useState<string | null>(null);

  const [lote, setLote] = useState(false);
  const [filasLote, setFilasLote] = useState<FilaLote[]>([]);
  const [erroresLote, setErroresLote] = useState<{ fila: number; error: string }[]>([]);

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

  const esDesposte = servicio === 'desposte';
  const hoy = candidatos.data?.fecha ?? '';
  const fechaProcesoIso = hoy ? (fechaProceso === 'manana' ? sumarDia(hoy) : hoy) : '';

  const clientes = candidatos.data?.clientes ?? [];
  const cliente = clientes.find((c) => c.id === clienteId) ?? null;
  const contexto = useContextoOP(clienteId || null, servicio);
  const ctx = contexto.data ?? null;
  // OD abiertas del cliente sin OP (candidatas) para ligar la OP en vez de abrir una nueva.
  const odsCliente = useMemo(() => (candidatos.data?.desposte ?? []).filter((o) => o.clienteId === clienteId), [candidatos.data, clienteId]);
  const odElegida = odsCliente.find((o) => o.id === odId) ?? null;

  useEffect(() => {
    if (odId && !odsCliente.some((o) => o.id === odId)) setOdId('');
  }, [odId, odsCliente]);
  useEffect(() => {
    if (estado === 'inactivo' && !puedeCerrar) setEstado('activo');
  }, [estado, puedeCerrar]);

  const puedeGuardar = !!cliente && !crear.isPending && (ctx?.cliente.activo ?? true);

  const cambiarServicio = (v: ServicioOP) => {
    setServicio(v);
    setOdId('');
    setFechaSacrificio('');
    setError(null);
    setConfirmar(null);
  };
  const cambiarCliente = (v: string) => {
    setClienteId(v);
    setOdId('');
    setError(null);
    setConfirmar(null);
  };

  const entrada = (confirmado: boolean): CrearOPInput => ({
    servicio,
    clienteId: esDesposte && odId ? undefined : clienteId,
    trasladoId: esDesposte && odId ? odId : undefined,
    status: estado,
    proceso: esDesposte ? undefined : proceso,
    fechaSacrificio: fechaSacrificio || null,
    processDate: esDesposte ? (fechaProceso === 'manana' ? fechaProcesoIso : null) : fechaProgramada || null,
    motivo: motivo.trim() || undefined,
    confirmado,
  });

  const guardar = async (e?: React.FormEvent, confirmado = false) => {
    e?.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    setConfirmar(null);
    try {
      const r = await crear.mutateAsync(entrada(confirmado));
      setCreadas((xs) => [r, ...xs]);
      const u: Ultima = { servicio, clienteId, proceso, fecha: new Date().toISOString() };
      localStorage.setItem(CLAVE_ULTIMA, JSON.stringify(u));
      setUltima(u);
      setClienteId('');
      setOdId('');
      setFechaSacrificio('');
      setMotivo('');
      setEstado('activo');
      setFechaProceso('hoy');
      setFechaProgramada('');
    } catch (err) {
      const data = (err as { response?: { data?: { confirmar?: boolean } } })?.response?.data;
      if (data?.confirmar) setConfirmar(mensajeError(err, 'Confirma para continuar.'));
      else setError(mensajeError(err, 'No se pudo registrar la orden de producción.'));
    }
  };

  const repetirUltima = () => {
    if (!ultima) return;
    cambiarServicio(ultima.servicio);
    setClienteId(ultima.clienteId);
    setProceso(ultima.proceso);
  };

  /* Modo lote. */
  const agregarFila = () => setFilasLote((xs) => [...xs, { key: Date.now() + xs.length, servicio, clienteId: '', proceso: 'porcionado', fechaProceso: 'hoy', fechaProgramada: '' }]);
  const editarFila = (key: number, patch: Partial<FilaLote>) => setFilasLote((xs) => xs.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  const quitarFila = (key: number) => setFilasLote((xs) => xs.filter((f) => f.key !== key));
  const guardarLote = async () => {
    const items = filasLote.filter((f) => f.clienteId);
    if (!items.length) return;
    setError(null);
    setErroresLote([]);
    try {
      const r = await crearLote.mutateAsync(
        items.map((f) => ({
          servicio: f.servicio,
          clienteId: f.clienteId,
          status: 'activo' as const,
          proceso: f.servicio === 'acondicionamiento' ? f.proceso : undefined,
          processDate: f.servicio === 'acondicionamiento' ? f.fechaProgramada || null : f.fechaProceso === 'manana' && hoy ? sumarDia(hoy) : null,
          // En lote no se pregunta orden por orden: se confirma de antemano.
          confirmado: true,
        })),
      );
      setCreadas((xs) => [...r.creadas.slice().reverse(), ...xs]);
      setErroresLote(r.errores);
      if (!r.errores.length) setFilasLote([]);
      else setFilasLote((xs) => xs.filter((_, i) => r.errores.some((e) => e.fila === i + 1)));
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar el lote.'));
    }
  };

  /* Salidas de una orden creada. */
  const verPdf = async (o: OrdenProduccionCreada) => {
    setGenerando(true);
    try {
      const { doc, nombre } = await generarOrdenProduccionPdf(o, user?.fullName ?? '', o.cliente === ctx?.cliente.nombre ? ctx : null);
      setPdf({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: `Orden de producción · ${nombreOrden(o.servicio, o.numero)}` });
    } finally {
      setGenerando(false);
    }
  };
  const copiarWhatsApp = async (o: OrdenProduccionCreada) => {
    const texto = textoWhatsAppOrden(o);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(o.id);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };

  const siguienteOD = candidatos.data?.siguiente.despacho;
  const clienteOpciones = clientes.map((c) => ({ value: c.id, label: `${c.nit ?? 'SIN NIT'} - ${c.cliente}` }));

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando PDF…'} onCerrar={cerrarPdf} />

      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Pencil className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Registrar</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Registrar orden de producción</h1>
        </div>
        {ultima && !lote && (
          <button type="button" onClick={repetirUltima} title={`Repetir la última: ${SERVICIOS[ultima.servicio].label} · ${clientes.find((c) => c.id === ultima.clienteId)?.cliente ?? '…'}`} className={botonIcono}>
            <RotateCcw className="size-5" />
            <span className="sr-only">Repetir la última</span>
          </button>
        )}
        <button type="button" onClick={() => setLote((v) => !v)} title={lote ? 'Volver a una sola orden' : 'Registrar varias órdenes de una vez'} aria-pressed={lote} className={cn(botonIcono, lote && 'bg-primary/10 text-primary')}>
          <LayoutList className="size-5" />
          <span className="sr-only">Modo lote</span>
        </button>
        <Link to="/orden-produccion/listar" title="Cerrar" aria-label="Cerrar" className={botonIcono}>
          <CircleX className="size-6" />
        </Link>
      </header>

      {lote ? (
        <Card className="flex flex-col gap-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Varias órdenes de una vez</h2>
              <p className="text-xs text-muted-foreground">Una fila por orden: cada desposte abre su OD nueva y cada acondicionamiento su OT. Todas quedan activas.</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={agregarFila}>
              <Plus className="size-4" /> Agregar fila
            </Button>
          </div>
          {filasLote.length === 0 && <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Agrega las órdenes del día y guárdalas todas con un solo botón.</p>}
          {filasLote.map((f, i) => (
            <div key={f.key} className="grid items-end gap-2 rounded-md border p-2 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
              <span className="pb-2 text-sm font-semibold text-muted-foreground">{i + 1}</span>
              <Campo etiqueta="Proceso" htmlFor={`lote-serv-${f.key}`}>
                <Select id={`lote-serv-${f.key}`} value={f.servicio} onChange={(e) => editarFila(f.key, { servicio: e.target.value as ServicioOP })}>
                  {Object.entries(SERVICIOS).map(([v, x]) => (
                    <option key={v} value={v}>
                      {x.label}
                    </option>
                  ))}
                </Select>
              </Campo>
              <Campo etiqueta="Cliente" htmlFor={`lote-cli-${f.key}`}>
                <Combobox id={`lote-cli-${f.key}`} value={f.clienteId} onChange={(v) => editarFila(f.key, { clienteId: v })} options={clienteOpciones} placeholder="Cliente" emptyText="Ningún cliente coincide" />
              </Campo>
              <Campo etiqueta="Tipo" htmlFor={`lote-proc-${f.key}`}>
                <Select id={`lote-proc-${f.key}`} value={f.proceso} disabled={f.servicio === 'desposte'} onChange={(e) => editarFila(f.key, { proceso: e.target.value as Proceso })}>
                  {PROCESOS_OC.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Campo>
              <Campo etiqueta="Fecha de proceso" htmlFor={`lote-fec-${f.key}`}>
                {f.servicio === 'acondicionamiento' ? (
                  <Input id={`lote-fec-${f.key}`} type="date" min={hoy || undefined} value={f.fechaProgramada || hoy} onChange={(e) => editarFila(f.key, { fechaProgramada: e.target.value })} />
                ) : (
                  <Select id={`lote-fec-${f.key}`} value={f.fechaProceso} onChange={(e) => editarFila(f.key, { fechaProceso: e.target.value as FechaProceso })}>
                    <option value="hoy">Hoy{hoy ? ` · ${fmtFecha(hoy)}` : ''}</option>
                    <option value="manana">Mañana{hoy ? ` · ${fmtFecha(sumarDia(hoy))}` : ''}</option>
                  </Select>
                )}
              </Campo>
              <button type="button" onClick={() => quitarFila(f.key)} title="Quitar fila" className={cn(botonIcono, 'mb-0.5 text-destructive')}>
                <Trash2 className="size-4" />
              </button>
              {erroresLote.find((e) => e.fila === i + 1) && <p className="text-xs text-destructive sm:col-span-6">{erroresLote.find((e) => e.fila === i + 1)?.error}</p>}
            </div>
          ))}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-center">
            <Button type="button" size="lg" disabled={!filasLote.some((f) => f.clienteId) || crearLote.isPending} onClick={guardarLote} title="Guardar todas" className="h-14 w-14 p-0 [&_svg]:size-7">
              {crearLote.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
              <span className="sr-only">Guardar todas</span>
            </Button>
          </div>
        </Card>
      ) : (
        <form onSubmit={guardar} className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card className="grid content-start gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
            <Campo etiqueta="Orden No." htmlFor="op-numero">
              <Input id="op-numero" readOnly tabIndex={-1} value={candidatos.data ? nombreOrden(servicio, candidatos.data.siguiente[servicio]) : ''} className={cn(bloqueado, 'font-semibold text-primary')} />
            </Campo>
            <Campo etiqueta="Proceso" htmlFor="op-servicio">
              <Select id="op-servicio" value={servicio} onChange={(e) => cambiarServicio(e.target.value as ServicioOP)}>
                {Object.entries(SERVICIOS).map(([v, x]) => (
                  <option key={v} value={v}>
                    {x.label}
                  </option>
                ))}
              </Select>
            </Campo>

            <Campo etiqueta="Cliente" htmlFor="op-cliente" className="sm:col-span-2">
              <Combobox id="op-cliente" value={clienteId} onChange={cambiarCliente} options={clienteOpciones} placeholder={candidatos.isLoading ? 'Cargando clientes…' : 'Escribe para buscar el cliente'} emptyText="Ningún cliente coincide" />
            </Campo>

            <Campo etiqueta="Fec. de proceso" htmlFor="op-fecha-proceso">
              {esDesposte ? (
                <>
                  <Select id="op-fecha-proceso" value={fechaProceso} onChange={(e) => setFechaProceso(e.target.value as FechaProceso)}>
                    <option value="hoy">Hoy{hoy ? ` · ${fmtFecha(hoy)}` : ''}</option>
                    <option value="manana">Mañana{hoy ? ` · ${fmtFecha(sumarDia(hoy))}` : ''} · turno nocturno</option>
                  </Select>
                  {fechaProceso === 'manana' && <p className="mt-1 text-xs text-muted-foreground">Para el turno que arranca en la noche y etiqueta de madrugada: la orden queda con la fecha de mañana.</p>}
                </>
              ) : (
                <Input id="op-fecha-proceso" type="date" min={hoy || undefined} value={fechaProgramada || hoy} onChange={(e) => setFechaProgramada(e.target.value)} />
              )}
            </Campo>
            <Campo etiqueta="Fec. de sacrificio" htmlFor="op-fecha-sacrificio">
              <div className="flex gap-1">
                <Input id="op-fecha-sacrificio" type="date" value={fechaSacrificio} max={hoy || undefined} onChange={(e) => setFechaSacrificio(e.target.value)} title="Opcional: si la dejas vacía, la estación la toma de las canales o postas al etiquetar" />
                {esDesposte && ctx?.canales.sacrificioSugerido && ctx.canales.sacrificioSugerido !== fechaSacrificio && (
                  <Button type="button" variant="outline" size="sm" className="shrink-0" title={`Usar la del sacrificio más antiguo en cava: ${fmtFecha(ctx.canales.sacrificioSugerido)}`} onClick={() => setFechaSacrificio(ctx.canales.sacrificioSugerido!)}>
                    Usar {fmtFecha(ctx.canales.sacrificioSugerido)}
                  </Button>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{fechaSacrificio ? 'Las etiquetas saldrán con esta fecha.' : esDesposte ? 'Vacía = la de las canales que entren a la OD.' : 'Vacía = la de las postas que entren al traslado.'}</p>
            </Campo>

            {esDesposte ? (
              <Campo etiqueta="Orden de despacho de Canal Fría (traslado de canales a sala)" htmlFor="op-od" className="sm:col-span-2">
                {odsCliente.length ? (
                  <Select id="op-od" value={odId} onChange={(e) => setOdId(e.target.value)}>
                    <option value="">{siguienteOD ? `OD${siguienteOD} nueva · se abre al guardar (T)` : 'OD nueva · se abre al guardar (T)'}</option>
                    {odsCliente.map((o) => (
                      <option key={o.id} value={o.id}>
                        OD{o.numero} · {fmtFecha(o.fecha)} · {o.piezas} piezas · {fmtKg(o.kg)}
                        {o.estado === 'facturado' ? ' · cerrada en Canal Fría' : ' · abierta'}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input id="op-od" readOnly tabIndex={-1} value={siguienteOD ? `OD${siguienteOD} · se abre al guardar (T)` : ''} className={bloqueado} />
                )}
                {odElegida && <p className="mt-1 text-xs text-muted-foreground">La OP se liga a la OD{odElegida.numero} ya pistoleada en Canal Fría; no se abre una nueva.</p>}
              </Campo>
            ) : (
              <>
                <Campo etiqueta="Orden de traslado de M.P. (postas) a sala" htmlFor="op-ot">
                  <Input id="op-ot" readOnly tabIndex={-1} value={candidatos.data ? `OT${candidatos.data.siguiente.traslado} · se abre al guardar` : ''} className={bloqueado} />
                </Campo>
                <Campo etiqueta="Tipo de acondicionamiento" htmlFor="op-proceso">
                  <Select id="op-proceso" value={proceso} onChange={(e) => setProceso(e.target.value as Proceso)}>
                    {PROCESOS_OC.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </Campo>
              </>
            )}

            <Campo etiqueta="Estado" htmlFor="op-estado">
              <Select id="op-estado" value={estado} onChange={(e) => setEstado(e.target.value as Estado)} title={puedeCerrar ? undefined : 'Registrar órdenes cerradas requiere el permiso "cerrar" de este módulo'}>
                {ESTADOS.map((o) => (
                  <option key={o.value} value={o.value} disabled={o.value === 'inactivo' && !puedeCerrar}>
                    {o.label} · {o.descripcion}
                    {o.value === 'inactivo' && !puedeCerrar ? ' (sin permiso)' : ''}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo etiqueta="Producto terminado" htmlFor="op-producto">
              <Input id="op-producto" readOnly tabIndex={-1} value="Postas de res" className={bloqueado} />
            </Campo>
            <Campo etiqueta="Motivo / observación (opcional, queda en la bitácora)" htmlFor="op-motivo" className="sm:col-span-2">
              <Input id="op-motivo" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: pedido especial del cliente para el sábado" />
            </Campo>

            {cliente && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {esDesposte
                  ? odElegida
                    ? `Al guardar se abre la ${nombreOrden('desposte', candidatos.data?.siguiente.desposte ?? 0)} ligada a la OD${odElegida.numero} de ${cliente.cliente}; la OP queda visible en Rotulado.`
                    : `Al guardar se abre la OD${siguienteOD ?? ''} de Canal Fría para ${cliente.cliente} y la ${nombreOrden('desposte', candidatos.data?.siguiente.desposte ?? 0)} ligada a ella. En Canal Fría pistolean las canales a esa OD; la OP ya queda visible en Rotulado.`
                  : `Al guardar se abre la OT${candidatos.data?.siguiente.traslado ?? ''} para ${cliente.cliente} y la ${nombreOrden('acondicionamiento', candidatos.data?.siguiente.acondicionamiento ?? 0)} ligada a ella. En la estación trasladan las postas a esa OT (Traslado ${proceso === 'inyectado' ? 'Inyectado' : 'Porcionado'}); al cerrarla, la OC aparece en Rotulado Acondicionamiento.`}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive sm:col-span-2">
                {error}
              </p>
            )}
            {confirmar && (
              <div role="alertdialog" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">
                <AlertTriangle className="size-5 shrink-0" />
                <p className="min-w-0 flex-1">{confirmar}</p>
                <Button type="button" size="sm" onClick={() => void guardar(undefined, true)} disabled={crear.isPending}>
                  <Check className="size-4" /> Sí, abrir otra
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setConfirmar(null)}>
                  Cancelar
                </Button>
              </div>
            )}

            <div className="flex items-center justify-center gap-3 sm:col-span-2">
              <Button type="submit" size="lg" disabled={!puedeGuardar} title="Guardar orden" className="h-14 w-14 p-0 [&_svg]:size-7">
                {crear.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
                <span className="sr-only">Guardar orden</span>
              </Button>
              {esDesposte && !odElegida && (
                <span role="status" title={siguienteOD ? `T: al guardar se abre automáticamente la OD${siguienteOD} de Canal Fría y la OP queda ligada a ella` : 'T: la orden de traslado de canales se abre automáticamente al guardar'} className="flex h-14 w-14 items-center justify-center rounded-md bg-red-600 text-2xl font-extrabold text-white shadow-sm">
                  T<span className="sr-only">Traslado de canales automático</span>
                </span>
              )}
            </div>
          </Card>

          <PanelContexto cliente={cliente?.cliente ?? null} servicio={servicio} ctx={ctx} cargando={contexto.isLoading} error={contexto.isError} />
        </form>
      )}

      {creadas.length > 0 && (
        <Card className="flex flex-col gap-2 border-primary/30 bg-primary/5 p-4">
          <h2 className="text-sm font-semibold">Registradas en esta sesión</h2>
          {creadas.map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-background/70 px-3 py-2 text-sm">
              <span className={cn('rounded px-1.5 py-0.5 text-xs font-semibold', SERVICIOS[o.servicio].clase)}>{SERVICIOS[o.servicio].label}</span>
              <p className="min-w-0 flex-1">
                <strong>{nombreOrden(o.servicio, o.numero)}</strong> · {o.cliente} · {SERVICIOS[o.servicio].traslado}
                {o.traslado}
                {o.trasladoNuevo ? ' nueva' : ''}
                {o.proceso ? ` · ${o.proceso}` : ''}
                {o.fecha ? ` · proceso ${fmtFecha(o.fecha)}` : ''} · {o.estado === 'activo' ? 'abierta' : 'registrada cerrada'}
              </p>
              <div className="flex items-center gap-1">
                <Link to={`/orden-produccion/listar/${o.servicio}/${o.id}`} title="Ficha" className={botonIcono}>
                  <FileText className="size-4" />
                </Link>
                <Link to={`${SERVICIOS[o.servicio].informe}/${o.id}`} title="Informe de producción" className={botonIcono}>
                  <History className="size-4" />
                </Link>
                <Link to={`/orden-produccion/editar/${o.servicio}/${o.id}`} title="Editar información" className={botonIcono}>
                  <SquarePen className="size-4" />
                </Link>
                <button type="button" onClick={() => void verPdf(o)} title="PDF de la orden de producción" className={botonIcono}>
                  <FileText className="size-4 text-red-700" />
                </button>
                <button type="button" onClick={() => void copiarWhatsApp(o)} title="Copiar texto para WhatsApp" className={botonIcono}>
                  {copiado === o.id ? <Copy className="size-4 text-emerald-600" /> : <MessageCircle className="size-4 text-emerald-700" />}
                </button>
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

/** Lo que hay que saber del cliente antes de abrirle la orden. */
function PanelContexto({ cliente, servicio, ctx, cargando, error }: { cliente: string | null; servicio: ServicioOP; ctx: ContextoOP | null; cargando: boolean; error: boolean }) {
  if (!cliente) {
    return (
      <Card className="flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
        Elige el cliente para ver sus canales en cava, postas, órdenes abiertas y los avisos antes de guardar.
      </Card>
    );
  }
  if (cargando && !ctx) {
    return (
      <Card className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" /> Cargando el contexto de {cliente}…
      </Card>
    );
  }
  if (error || !ctx) return <Card className="p-4 text-sm text-destructive">No se pudo cargar el contexto del cliente.</Card>;
  const esDesposte = servicio === 'desposte';
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div>
        <h2 className="font-semibold">{ctx.cliente.nombre}</h2>
        <p className="text-xs text-muted-foreground">
          {ctx.cliente.nit ?? 'SIN NIT'} · {ctx.cliente.tiendas} {ctx.cliente.tiendas === 1 ? 'tienda' : 'tiendas'} · {ctx.cliente.productos} PLU · {ctx.abiertas} {ctx.abiertas === 1 ? 'orden abierta' : 'órdenes abiertas'}
          {!ctx.cliente.activo && <span className="ml-1 font-semibold text-destructive">· INACTIVO</span>}
        </p>
      </div>

      {ctx.avisos.length > 0 && (
        <ul className="flex flex-col gap-1">
          {ctx.avisos.map((a, i) => (
            <li key={i} className={cn('flex items-start gap-2 rounded-md px-2 py-1.5 text-xs', a.grave ? 'bg-red-50 text-red-800' : a.confirmar ? 'bg-amber-50 text-amber-900' : 'bg-muted/60 text-foreground/80')}>
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{a.texto}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-2 text-sm">
        {esDesposte ? (
          <>
            <Dato etiqueta="Canales en cava" valor={ctx.canales.total ? `${ctx.canales.total} piezas` : '0'} detalle={ctx.canales.total ? `${fmtKg(ctx.canales.kg)} · ${ctx.canales.completas} enteras` : 'sin canales'} />
            <Dato etiqueta="Sacrificio en cava" valor={ctx.canales.sacrificioSugerido ? fmtFecha(ctx.canales.sacrificioSugerido) : '—'} detalle={ctx.canales.porCava.length ? `${ctx.canales.porCava.length} ${ctx.canales.porCava.length === 1 ? 'cava' : 'cavas'}` : ''} />
          </>
        ) : (
          <>
            <Dato etiqueta="Postas en inventario" valor={ctx.postas.canastillas ? `${ctx.postas.canastillas} canastillas` : '0'} detalle={ctx.postas.canastillas ? `${fmtKg(ctx.postas.kg)} · ${ctx.postas.productos} productos` : 'sin postas'} />
            <Dato etiqueta="OT abiertas" valor={String(ctx.otAbiertas.length)} detalle={ctx.otAbiertas.map((o) => `OT${o.numero} ${o.proceso}`).join(', ')} />
          </>
        )}
      </div>

      {esDesposte && ctx.canales.porCava.length > 0 && (
        <table className="w-full text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-medium">Cava</th>
              <th className="py-1 text-right font-medium">Piezas</th>
              <th className="py-1 text-right font-medium">Kg</th>
              <th className="py-1 text-right font-medium">Sacrificio</th>
            </tr>
          </thead>
          <tbody>
            {ctx.canales.porCava.map((c) => (
              <tr key={c.cava} className="border-t">
                <td className="py-1">{c.cava}</td>
                <td className="py-1 text-right tabular-nums">{c.piezas}</td>
                <td className="py-1 text-right tabular-nums">{c.kg.toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
                <td className="py-1 text-right tabular-nums">{c.sacrificioMin ? (c.sacrificioMin === c.sacrificioMax ? fmtFecha(c.sacrificioMin) : `${fmtFecha(c.sacrificioMin)} – ${fmtFecha(c.sacrificioMax!)}`) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {esDesposte && ctx.odAbiertas.length > 0 && (
        <p className="text-xs text-muted-foreground">
          OD abiertas en Canal Fría: {ctx.odAbiertas.map((o) => `OD${o.numero} (${o.canales} canales${o.ops ? '' : ', sin OP'})`).join(' · ')}
        </p>
      )}

      {ctx.hoy.length > 0 && (
        <div className="text-xs">
          <p className="mb-1 font-medium text-amber-800">Hoy ya tiene:</p>
          {ctx.hoy.map((o) => (
            <p key={o.id}>
              <Link to={`/orden-produccion/listar/${o.servicio}/${o.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                {nombreOrden(o.servicio, o.numero)}
              </Link>{' '}
              · {SERVICIOS[o.servicio].traslado}
              {o.traslado} · <ChipEstado estado={o.estadoReal} /> · {fmtKg(o.kgEtiquetado)}
            </p>
          ))}
        </div>
      )}

      {ctx.ultimas.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Últimas órdenes</p>
          <table className="w-full text-xs">
            <tbody>
              {ctx.ultimas.map((o) => (
                <tr key={o.id} className="border-t">
                  <td className="py-1">
                    <Link to={`/orden-produccion/listar/${o.servicio}/${o.id}`} className="font-semibold text-primary underline-offset-2 hover:underline">
                      {nombreOrden(o.servicio, o.numero)}
                    </Link>
                    {o.proceso ? <span className="text-muted-foreground"> · {o.proceso}</span> : null}
                  </td>
                  <td className="py-1 tabular-nums">{fmtFecha(o.fecha)}</td>
                  <td className="py-1">
                    <ChipEstado estado={o.estadoReal} />
                  </td>
                  <td className="py-1 text-right tabular-nums">{o.kgEntrada ? fmtKg(o.kgEntrada) : '—'}</td>
                  <td className="py-1 text-right tabular-nums">{o.rendimiento != null ? `${o.rendimiento} %` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Dato({ etiqueta, valor, detalle }: { etiqueta: string; valor: string; detalle?: string }) {
  return (
    <div className="rounded-md bg-muted/50 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{etiqueta}</p>
      <p className="font-semibold">{valor}</p>
      {detalle ? <p className="text-xs text-muted-foreground">{detalle}</p> : null}
    </div>
  );
}

function ChipEstado({ estado }: { estado: string }) {
  const e = ESTADO_REAL_OP[estado as EstadoRealOP];
  if (!e) return <span>{estado}</span>;
  return <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-semibold', e.clase)}>{e.texto}</span>;
}
