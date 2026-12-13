import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Beef, ChevronLeft, ChevronRight, CircleX, FileText, History, Info, LoaderCircle, Printer, Save, Scale, SquarePen, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, Select } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { mensajeError, useBitacoraOB, useEditarOB, useOrdenBeneficio, type AnimalOB, type EditarOBInput, type OrdenBeneficioDetalle, type OrdenBeneficioStatus, type SubproductoDestino } from './api';
import { avisosGuia, type GuiaConCliente } from './avisos-guia';
import { bloqueado, botonIcono, Campo, ESTADOS_OB } from './campos';
import { ESTADO_REAL, fechaHora, hora } from './estado-real';
import { datosDesdeDia, generarOrdenIngresoPdf } from './orden-ingreso-pdf';
import { EliminarDialog } from './RegistrarOrdenPage';

/* 02.2 Editar información 2.0 → una orden: ficha completa (avance por estación, kg, rendimiento,
 * quién la abrió), formulario con todo lo editable de la OB (cliente/guía solo sin sacrificados,
 * estado con reabrir/cerrar en Box, fecha, cantidad dentro de la misma guía, observaciones,
 * subproductos, cabeza y patas, posición y corral de salida), vista previa del impacto al cambiar
 * la guía, los animales de la orden, la bitácora y accesos a Informe / Mover animales / PDF /
 * Eliminar. Anterior y siguiente OB con las flechas. */

const kg = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const SUBPRODUCTOS: { value: SubproductoDestino; label: string }[] = [
  { value: 'empresa', label: 'Empresa · quedan como inventario de la planta' },
  { value: 'firmante', label: 'Firmante · se los lleva el cliente' },
];

interface Form {
  cliente: string;
  guia: string;
  estado: OrdenBeneficioStatus;
  fecha: string;
  cantidad: string;
  observaciones: string;
  subproductos: SubproductoDestino;
  cabezasPatas: boolean;
  ordenDia: string;
  corralSalida: string;
  motivo: string;
}
const aForm = (d: OrdenBeneficioDetalle): Form => ({ cliente: d.cliente, guia: d.guia ?? '', estado: d.status, fecha: d.date, cantidad: String(d.animalCount), observaciones: d.observaciones ?? '', subproductos: d.subproductoDestino, cabezasPatas: d.cabezasPatas, ordenDia: d.ordenDia == null ? '' : String(d.ordenDia), corralSalida: d.corralSalida ?? '', motivo: '' });

export function EditarOrdenPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, isLoading, isError } = useOrdenBeneficio(id);
  const editar = useEditarOB(id);
  const { user } = useAuth();
  const puedeRegistrar = usePuede('/recibo-materia-prima/registrar');
  const puedeEditar = usePuede('/recibo-materia-prima/editar');

  const [form, setForm] = useState<Form | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [eliminar, setEliminar] = useState(false);
  useEffect(() => {
    if (data) setForm(aForm(data));
    setError(null);
  }, [data]);

  // Opciones de cliente/guía (el cliente actual siempre se puede conservar).
  const opcionesCliente = useMemo(() => {
    const lista = (data?.opciones ?? []).map((c) => ({ value: c.cliente, label: `${c.cliente} · ${c.totalDisponibles} ${c.totalDisponibles === 1 ? 'animal' : 'animales'} disponibles` }));
    if (data && !lista.some((o) => o.value === data.cliente)) lista.unshift({ value: data.cliente, label: data.cliente });
    return lista;
  }, [data]);
  const clienteSel = useMemo(() => data?.opciones.find((c) => c.cliente === form?.cliente) ?? null, [data, form?.cliente]);
  const guiaSel = useMemo<GuiaConCliente | null>(() => {
    const g = clienteSel?.guias.find((x) => x.guia === form?.guia);
    return g && clienteSel ? { ...g, cliente: clienteSel.cliente, tarifa: clienteSel.tarifa, clave: `${clienteSel.cliente}|${g.guia}` } : null;
  }, [clienteSel, form?.guia]);

  if (!data || !form) {
    return (
      <div className="flex flex-col gap-5">
        <Cabecera data={null} />
        {isLoading && (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        )}
        {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}
      </div>
    );
  }

  const cambiaGuia = form.cliente !== data.cliente || form.guia !== (data.guia ?? '');
  const n = Number(form.cantidad);
  const minCantidad = cambiaGuia ? 1 : data.animalCount - data.devolvibles;
  const maxCantidad = cambiaGuia ? (guiaSel?.disponibles ?? 0) : data.animalCount + data.libresGuia;
  const cantidadValida = Number.isInteger(n) && n >= Math.max(1, minCantidad) && n <= maxCantidad;
  const cambiaCantidad = !cambiaGuia && n !== data.animalCount;
  const reabre = data.status === 'procesado' && form.estado === 'activo';
  const cierra = data.status !== 'procesado' && form.estado === 'procesado';
  const ordenDiaNum = form.ordenDia.trim() === '' ? null : Number(form.ordenDia);

  const cambios: EditarOBInput = {};
  if (cambiaGuia) {
    cambios.cliente = form.cliente;
    cambios.guia = form.guia;
    if (guiaSel && n < guiaSel.disponibles) cambios.animalCount = n;
  } else if (cambiaCantidad) cambios.animalCount = n;
  if (form.estado !== data.status) cambios.status = form.estado;
  if (form.fecha !== data.date) cambios.date = form.fecha;
  if ((form.observaciones.trim() || null) !== data.observaciones) cambios.observaciones = form.observaciones.trim() || null;
  // Destino de subproductos y cabeza y patas quedan "Próximamente" hasta que exista el módulo de subproductos: no se envían.
  if (ordenDiaNum !== data.ordenDia) cambios.ordenDia = ordenDiaNum;
  if ((form.corralSalida.trim().toUpperCase() || null) !== data.corralSalida) cambios.corralSalida = form.corralSalida.trim() || null;
  const nCambios = Object.keys(cambios).length;
  if (nCambios && form.motivo.trim()) cambios.motivo = form.motivo.trim();

  const bloqueaGuia = cambiaGuia && (!data.editableGuia || !guiaSel);
  const bloqueaFecha = form.fecha !== data.date && !data.editableFecha;
  const bloqueaReabrir = reabre && !puedeEditar('reabrir');
  const bloqueaCerrar = cierra && data.insensibilizados < data.animalCount;
  const puedeGuardar = nCambios > 0 && cantidadValida && !bloqueaGuia && !bloqueaFecha && !bloqueaReabrir && !bloqueaCerrar && !editar.isPending;
  const avisos = guiaSel && cambiaGuia ? avisosGuia(guiaSel, n, data.date) : [];

  const guardar = async () => {
    if (!puedeGuardar) return;
    setError(null);
    setMensaje(null);
    try {
      const r = await editar.mutateAsync(cambios);
      setMensaje(r.cambios.length ? `OB${r.reference} actualizada: ${r.cambios.join(' · ')}.` : 'Sin cambios.');
      setConfirmar(false);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la orden.'));
      setConfirmar(false);
    }
  };
  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    if (cambiaGuia || cambiaCantidad || reabre || cierra) setConfirmar(true);
    else void guardar();
  };
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const cambiarCliente = (v: string) => {
    const c = data.opciones.find((x) => x.cliente === v);
    const g = v === data.cliente ? (data.guia ?? '') : (c?.guias[0]?.guia ?? '');
    const gSel = c?.guias.find((x) => x.guia === g);
    setForm({ ...form, cliente: v, guia: g, cantidad: v === data.cliente ? String(data.animalCount) : String(gSel?.disponibles ?? '') });
  };
  const cambiarGuia = (g: string) => {
    const gSel = clienteSel?.guias.find((x) => x.guia === g);
    setForm({ ...form, guia: g, cantidad: g === data.guia && form.cliente === data.cliente ? String(data.animalCount) : String(gSel?.disponibles ?? '') });
  };

  const soloLectura = !data.editableGuia;

  return (
    <div className="flex flex-col gap-5">
      <Cabecera data={data} onEliminar={puedeRegistrar('eliminar') && data.eliminable ? () => setEliminar(true) : undefined} operario={user?.fullName ?? ''} />
      <EliminarDialog orden={eliminar ? data : null} onCerrar={() => setEliminar(false)} onEliminada={() => navigate('/recibo-materia-prima/editar')} />
      <Ficha data={data} />

      <form onSubmit={enviar} className="flex flex-col gap-5">
        <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:p-5">
          <Campo etiqueta="OB No." htmlFor="ob-numero">
            <Input id="ob-numero" readOnly tabIndex={-1} value={`OB${data.reference}`} className={cn(bloqueado, 'font-semibold text-primary')} />
          </Campo>
          <Campo etiqueta="Servicio" htmlFor="ob-servicio">
            <Input id="ob-servicio" readOnly tabIndex={-1} value="Sacrificio" className={bloqueado} />
          </Campo>
          <Campo etiqueta="Fec. de sacrificio / proceso" htmlFor="ob-fecha">
            {data.editableFecha ? <Input id="ob-fecha" type="date" value={form.fecha} onChange={(e) => set('fecha', e.target.value)} /> : <Input id="ob-fecha" type="date" readOnly tabIndex={-1} value={data.date} className={bloqueado} title="Ya tiene animales sacrificados: de la fecha cuelga el turno" />}
          </Campo>
          <Campo etiqueta="Estado" htmlFor="ob-estado">
            <Select id="ob-estado" value={form.estado} onChange={(e) => set('estado', e.target.value as OrdenBeneficioStatus)}>
              {ESTADOS_OB.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} · {o.descripcion}
                </option>
              ))}
              <option value="procesado">Procesada · cerrada en Box</option>
            </Select>
          </Campo>
          <Campo etiqueta="Cliente" htmlFor="ob-cliente">
            {soloLectura ? <Input id="ob-cliente" readOnly tabIndex={-1} value={data.cliente} className={bloqueado} /> : <Combobox id="ob-cliente" value={form.cliente} onChange={cambiarCliente} options={opcionesCliente} placeholder="Escribe para buscar el cliente" emptyText="Ningún cliente coincide" />}
          </Campo>
          <Campo etiqueta="Animales en la orden" htmlFor="ob-animales">
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="sm" className="h-9 w-9 p-0" onClick={() => set('cantidad', String(Math.max(minCantidad, n - 1)))} disabled={cambiaGuia ? !guiaSel || n <= 1 : n <= minCantidad} title={cambiaGuia ? 'Menos animales de la guía nueva' : data.devolvibles ? `Devolver a la guía (hasta ${data.devolvibles} que no se han sacrificado)` : 'Todos los animales ya están sacrificados'}>
                −
              </Button>
              <Input id="ob-animales" type="number" inputMode="numeric" min={Math.max(1, minCantidad)} max={maxCantidad} value={form.cantidad} onChange={(e) => set('cantidad', e.target.value)} disabled={cambiaGuia ? !guiaSel : minCantidad === maxCantidad} aria-invalid={!cantidadValida} className="text-center tabular-nums" />
              <Button type="button" variant="outline" size="sm" className="h-9 w-9 p-0" onClick={() => set('cantidad', String(Math.min(maxCantidad, n + 1)))} disabled={n >= maxCantidad} title={cambiaGuia ? 'Más animales de la guía nueva' : data.libresGuia ? `Sumar libres de la misma guía (hay ${data.libresGuia})` : 'La guía no tiene animales libres'}>
                +
              </Button>
            </div>
          </Campo>
          <Campo etiqueta="Guía de movilización" htmlFor="ob-guia">
            {soloLectura ? (
              <Input id="ob-guia" readOnly tabIndex={-1} value={data.guias.join(' / ') || '—'} className={bloqueado} />
            ) : (
              <Select id="ob-guia" value={form.guia} onChange={(e) => cambiarGuia(e.target.value)} disabled={!clienteSel}>
                {!clienteSel && <option value={form.guia}>{form.guia || 'Sin guía'}</option>}
                {clienteSel?.guias.map((g) => (
                  <option key={g.guia} value={g.guia}>
                    {g.guia} · {g.proveedor ?? '—'} · {g.disponibles} {g.disponibles === 1 ? 'animal' : 'animales'}
                    {g.guia === data.guia && form.cliente === data.cliente ? ' · actual' : ''}
                    {g.corrales.length ? ` · corral ${g.corrales.join(', ')}` : ''}
                  </option>
                ))}
              </Select>
            )}
          </Campo>
          <Campo etiqueta="Destino de subproductos" htmlFor="ob-subproductos">
            <div className="relative">
              <Select id="ob-subproductos" value={form.subproductos} disabled className="pr-28 opacity-70">
                {SUBPRODUCTOS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
              <Proximamente />
            </div>
          </Campo>
          <Campo etiqueta="Observaciones" htmlFor="ob-observaciones">
            <Input id="ob-observaciones" value={form.observaciones} onChange={(e) => set('observaciones', e.target.value)} placeholder="Lo que deba saber la planta de este lote" maxLength={500} />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Posición del día" htmlFor="ob-posicion">
              <Input id="ob-posicion" type="number" min={1} value={form.ordenDia} onChange={(e) => set('ordenDia', e.target.value)} placeholder="—" className="text-center" title="La ve el Box: orden previsto de sacrificio" />
            </Campo>
            <Campo etiqueta="Corral de salida" htmlFor="ob-corral-salida">
              <Input id="ob-corral-salida" value={form.corralSalida} onChange={(e) => set('corralSalida', e.target.value)} placeholder="—" className="text-center uppercase" maxLength={40} title="La ve el Box" />
            </Campo>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground sm:col-span-2" title="Se habilita cuando esté el módulo de subproductos">
            <input type="checkbox" checked={form.cabezasPatas} disabled className="size-4 accent-primary" />
            <span>
              <b>Cabeza y patas</b> · el Box imprime un tiquete por animal con su información y las 4 patas
            </span>
            <Proximamente estatico />
          </label>
          <Campo etiqueta="Motivo del cambio (opcional, queda en la bitácora)" htmlFor="ob-motivo" className="sm:col-span-2">
            <Input id="ob-motivo" value={form.motivo} onChange={(e) => set('motivo', e.target.value)} placeholder="Ej. el cliente pidió cambiar la guía" maxLength={300} />
          </Campo>

          {/* Avisos y bloqueos */}
          <ul className="space-y-1 text-xs sm:col-span-2">
            {soloLectura && (
              <Aviso nivel="info">
                {data.status === 'procesado' ? 'La orden está procesada (cerrada en Box): la guía y el cliente no se cambian; se puede reabrir, ajustar observaciones y planeación.' : `La orden ya tiene ${data.insensibilizados} ${data.insensibilizados === 1 ? 'animal sacrificado' : 'animales sacrificados'}: la guía, el cliente y la fecha no se cambian. Para devolver animales no sacrificados usa − en la cantidad o Mover animales.`}
              </Aviso>
            )}
            <Aviso nivel="info">Destino de subproductos y cabeza y patas se habilitan cuando esté el módulo de subproductos.</Aviso>
            {cambiaGuia && guiaSel && (
              <Aviso nivel="aviso">
                Al guardar se liberan los {data.animalCount} animales de la guía {data.guia} y la orden toma {n} de la guía {guiaSel.guia} ({guiaSel.proveedor ?? '—'} · {guiaSel.procedencia ?? '—'} · {kg.format(guiaSel.kgLibres)} kg){n < guiaSel.disponibles ? `; quedan ${guiaSel.disponibles - n} libres` : ''}.
              </Aviso>
            )}
            {cambiaGuia && !guiaSel && <Aviso nivel="error">Elige una guía del cliente con animales disponibles.</Aviso>}
            {avisos.map((a) => (
              <Aviso key={a.texto} nivel={a.nivel}>
                {a.texto}
              </Aviso>
            ))}
            {cambiaCantidad && n > data.animalCount && <Aviso nivel="info">Se suman {n - data.animalCount} animales libres de la guía {data.guia} al final de la orden.</Aviso>}
            {cambiaCantidad && n < data.animalCount && <Aviso nivel="aviso">Se devuelven a la guía los últimos {data.animalCount - n} animales no sacrificados; quedan disponibles para otra orden.</Aviso>}
            {!cantidadValida && form.cantidad !== '' && <Aviso nivel="error">La cantidad debe estar entre {Math.max(1, minCantidad)} y {maxCantidad}.</Aviso>}
            {reabre && (bloqueaReabrir ? <Aviso nivel="error">No tienes la acción "reabrir" de este módulo (Configuración → Permisos).</Aviso> : <Aviso nivel="aviso">Reabrir en Box: la orden vuelve a salir como pendiente en la estación.</Aviso>)}
            {cierra && (bloqueaCerrar ? <Aviso nivel="error">Faltan {data.animalCount - data.insensibilizados} animales por sacrificar; no se puede cerrar en Box.</Aviso> : <Aviso nivel="info">Cerrar en Box: la orden deja de salir en la estación.</Aviso>)}
            {bloqueaFecha && <Aviso nivel="error">La fecha no se cambia: la orden ya tiene animales sacrificados.</Aviso>}
          </ul>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
          {mensaje && (
            <p role="status" className="text-sm font-medium text-primary sm:col-span-2">
              {mensaje}
            </p>
          )}
        </Card>

        <div className="flex items-center justify-center gap-3">
          <Button type="submit" size="lg" disabled={!puedeGuardar} title="Guardar cambios (Enter)" className="h-14 w-14 p-0 [&_svg]:size-7">
            {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
            <span className="sr-only">Guardar cambios</span>
          </Button>
          <span className="text-sm text-muted-foreground">{nCambios ? `${nCambios} ${nCambios === 1 ? 'cambio' : 'cambios'} por guardar` : 'Sin cambios'}</span>
        </div>
      </form>

      {confirmar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !editar.isPending && setConfirmar(false)}>
          <div role="dialog" aria-modal className="w-full max-w-lg rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
            <h2 className="text-base font-semibold">Confirmar cambios en la OB{data.reference}</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {cambiaGuia && guiaSel && (
                <li>
                  Se liberan <b>{data.animalCount}</b> animales de la guía {data.guia} y entran <b>{n}</b> de la guía {guiaSel.guia} ({guiaSel.proveedor ?? '—'}).
                </li>
              )}
              {cambiaCantidad && <li>Animales: {data.animalCount} → {n}.</li>}
              {reabre && <li>La orden vuelve a quedar activa en el Box.</li>}
              {cierra && <li>La orden se cierra en Box (procesada).</li>}
              {avisos.filter((a) => a.nivel === 'aviso').map((a) => (
                <li key={a.texto} className="text-amber-800">
                  {a.texto}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">Queda en la bitácora con tu usuario{form.motivo.trim() ? ` y el motivo “${form.motivo.trim()}”` : ''}.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirmar(false)} disabled={editar.isPending}>
                Cancelar
              </Button>
              <Button type="button" onClick={() => void guardar()} disabled={editar.isPending}>
                {editar.isPending && <LoaderCircle className="animate-spin" />}
                Guardar
              </Button>
            </div>
          </div>
        </div>
      )}

      <Animales animales={data.animales} ordenId={data.id} />
      <Bitacora id={data.id} />
    </div>
  );
}

/* ---------------------------------- Piezas ---------------------------------- */

function Proximamente({ estatico = false }: { estatico?: boolean }) {
  return <span className={cn('rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900', !estatico && 'pointer-events-none absolute right-2 top-1/2 -translate-y-1/2')}>Próximamente</span>;
}

function Aviso({ nivel, children }: { nivel: 'info' | 'aviso' | 'error'; children: React.ReactNode }) {
  const Icono = nivel === 'info' ? Info : AlertTriangle;
  return (
    <li className={cn('flex items-start gap-1.5', nivel === 'error' ? 'text-destructive' : nivel === 'aviso' ? 'text-amber-800' : 'text-muted-foreground')}>
      <Icono className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </li>
  );
}

function Cabecera({ data, onEliminar, operario = '' }: { data: OrdenBeneficioDetalle | null; onEliminar?: () => void; operario?: string }) {
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrar = () => {
    setDocumento((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  };
  const imprimir = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const r = await generarOrdenIngresoPdf([datosDesdeDia(data)], operario);
      setDocumento({ url: URL.createObjectURL(r.doc.output('blob')), nombre: r.nombre, titulo: `Orden de ingreso OB${data.reference}` });
    } finally {
      setGenerando(false);
    }
  };
  const estado = data ? ESTADO_REAL[data.estadoReal] : null;
  return (
    <header className="flex flex-wrap items-center gap-3">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando…'} onCerrar={cerrar} />
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
        <SquarePen className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted-foreground">
          <Link to="/recibo-materia-prima/editar" className="hover:underline">
            Editar información
          </Link>
        </p>
        <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
          {data ? `OB${data.reference}` : 'Orden'}
          {estado && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', estado.clase)}>{estado.texto}</span>}
          {data?.ordenDia != null && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">{data.ordenDia}.º del día</span>}
        </h1>
      </div>
      {data && (
        <div role="toolbar" className="flex flex-wrap items-center gap-1">
          <Link to={data.anterior ? `/recibo-materia-prima/editar/${data.anterior.id}` : '#'} aria-disabled={!data.anterior} title={data.anterior ? `OB${data.anterior.reference}` : 'No hay anterior'} className={cn(botonIcono, !data.anterior && 'pointer-events-none opacity-30')}>
            <ChevronLeft className="size-5" />
          </Link>
          <Link to={data.siguiente ? `/recibo-materia-prima/editar/${data.siguiente.id}` : '#'} aria-disabled={!data.siguiente} title={data.siguiente ? `OB${data.siguiente.reference}` : 'No hay siguiente'} className={cn(botonIcono, !data.siguiente && 'pointer-events-none opacity-30')}>
            <ChevronRight className="size-5" />
          </Link>
          <span className="mx-1 h-6 w-px bg-border" />
          <Link to={`/recibo-materia-prima/informe-sacrificio/${data.reference}`} title="Informe de sacrificio" className={botonIcono}>
            <FileText className="size-5" />
          </Link>
          <Link to={`/recibo-materia-prima/mover-animales/${data.id}`} title="Mover animales" className={botonIcono}>
            <ArrowLeftRight className="size-5" />
          </Link>
          <button type="button" onClick={() => void imprimir()} title="Orden de ingreso (PDF)" className={botonIcono} disabled={generando}>
            <Printer className="size-5" />
          </button>
          {onEliminar && (
            <button type="button" onClick={onEliminar} title="Eliminar la orden (no tiene animales sacrificados)" className={cn(botonIcono, 'hover:bg-red-50 hover:text-red-700')}>
              <Trash2 className="size-5" />
            </button>
          )}
          <Link to="/recibo-materia-prima/editar" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
            <CircleX className="size-6" />
          </Link>
        </div>
      )}
    </header>
  );
}

function Ficha({ data }: { data: OrdenBeneficioDetalle }) {
  const Est = ({ titulo, n, sub, cerrada }: { titulo: string; n: number; sub: string; cerrada?: boolean }) => {
    const pct = data.animalCount ? Math.min(100, Math.round((n / data.animalCount) * 100)) : 0;
    return (
      <div className="rounded-lg border border-border px-3 py-2">
        <div className="flex items-baseline justify-between text-xs text-muted-foreground">
          <span className="font-semibold uppercase tracking-wide">{titulo}</span>
          <span className="tabular-nums">
            <b className="text-base text-foreground">{n}</b>/{data.animalCount}
          </span>
        </div>
        <div className="my-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className={cn('h-full rounded-full', cerrada ? 'bg-emerald-500' : pct === 100 ? 'bg-primary' : 'bg-primary/60')} style={{ width: `${pct}%` }} />
        </div>
        <div className="text-[11px] text-muted-foreground">{sub}</div>
      </div>
    );
  };
  return (
    <Card className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-6">
      <div className="xl:col-span-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Lote</div>
        <div className="mt-1 font-semibold">{data.cliente}</div>
        <div className="text-sm">
          {data.proveedor ?? '—'} · {data.procedencia ?? '—'}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
          <span>{data.guias.join(' / ')}</span>
          {data.corrales.length > 0 && <span>corral {data.corrales.join(', ')}</span>}
          <span>{data.tipos.map((t) => `${t.cantidad} ${t.tipo.toLowerCase()}`).join(' · ')}</span>
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          Abierta por <b className="text-foreground">{data.creadaPor}</b> · {fechaHora(data.creadaAt)}
        </div>
      </div>
      <Est titulo="Box" n={data.box.n} sub={data.box.n ? `${hora(data.box.primera)} – ${hora(data.box.ultima)}` : 'pendiente'} />
      <Est titulo="Pieles" n={data.pieles.n} sub={data.pieles.cerradaAt ? `cerrada ${hora(data.pieles.cerradaAt)}` : data.pieles.n ? 'en proceso' : 'pendiente'} cerrada={!!data.pieles.cerradaAt} />
      <Est titulo="Canal caliente" n={data.canal.n} sub={data.canal.cerradaAt ? `cerrada ${hora(data.canal.cerradaAt)}` : data.canal.n ? 'en proceso' : 'pendiente'} cerrada={!!data.canal.cerradaAt} />
      <div className="rounded-lg border border-border px-3 py-2">
        <div className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Scale className="size-3.5" /> Pesos
        </div>
        <div className="mt-1 text-sm tabular-nums">
          <div>
            pie <b>{data.kgPie ? kg.format(data.kgPie) : '—'}</b> kg
          </div>
          <div>
            canal <b>{data.canal.kg ? kg.format(data.canal.kg) : '—'}</b> kg
          </div>
          <div className="text-lg font-bold text-primary">{data.rendimiento == null ? '—' : `${data.rendimiento.toFixed(1)} %`}</div>
        </div>
      </div>
    </Card>
  );
}

function Animales({ animales, ordenId }: { animales: AnimalOB[]; ordenId: string }) {
  const [abierto, setAbierto] = useState(false);
  const sacrificados = animales.filter((a) => !a.movible).length;
  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-accent/40">
        <Beef className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">Animales de la orden</h2>
        <span className="text-xs text-muted-foreground">
          {animales.length} · {sacrificados} sacrificados · {animales.length - sacrificados} en corral
        </span>
        <span className="ml-auto text-xs text-primary">{abierto ? 'Ocultar' : 'Ver'}</span>
      </button>
      {abierto && (
        <div className="scrollbar-app overflow-x-auto border-t border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-center text-xs text-muted-foreground">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
                <th>No.</th>
                <th>Código</th>
                <th>Tipo</th>
                <th>Corral</th>
                <th>PEP (kg)</th>
                <th>Turno</th>
                <th>Box</th>
                <th>Piel (kg)</th>
                <th>Canal</th>
                <th>PEC (kg)</th>
                <th>Rnd.</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {animales.map((a) => {
                const rnd = a.pesoKg && a.canalKg ? (a.canalKg / a.pesoKg) * 100 : null;
                return (
                  <tr key={a.pieId} className={cn('text-center tabular-nums [&>td]:px-2 [&>td]:py-1.5', a.movible && 'text-muted-foreground')}>
                    <td className="font-semibold">{a.sequence ?? '—'}</td>
                    <td>{a.codigo ? <Link to={`/recibo-materia-prima/consultar-animal?codigo=${a.codigo}`} className="text-primary underline-offset-2 hover:underline">{a.codigo}</Link> : '—'}</td>
                    <td>{a.tipo ?? '—'}</td>
                    <td>{a.corral ?? '—'}</td>
                    <td title={a.promediado ? 'Peso promediado (pesaje por lote)' : undefined}>
                      {a.pesoKg == null ? '—' : n1.format(a.pesoKg)}
                      {a.promediado && <span className="ml-0.5 text-[10px] text-amber-700">≈</span>}
                    </td>
                    <td className="font-semibold">{a.turno ?? '—'}</td>
                    <td>{hora(a.stunnedAt)}</td>
                    <td>{a.pielKg == null ? '—' : n1.format(a.pielKg)}</td>
                    <td className="text-xs">{a.piezas ? `${a.canalTipo ?? ''} · ${a.piezas === 1 ? 'completa' : `${a.piezas} medias`}` : '—'}</td>
                    <td>{a.canalKg == null ? '—' : n1.format(a.canalKg)}</td>
                    <td className="font-semibold">{rnd == null ? '—' : rnd.toFixed(1)}</td>
                    <td>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', a.movible ? 'bg-muted text-muted-foreground' : a.canalKg ? 'bg-emerald-100 text-emerald-800' : a.pielKg != null ? 'bg-violet-100 text-violet-800' : 'bg-sky-100 text-sky-800')}>
                        {a.movible ? 'en corral' : a.canalKg ? 'canal pesada' : a.pielKg != null ? 'piel pesada' : 'sacrificado'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="px-4 py-2 text-[11px] text-muted-foreground">
            Para pasar animales a otra orden usa{' '}
            <Link to={`/recibo-materia-prima/mover-animales/${ordenId}`} className="text-primary underline-offset-2 hover:underline">
              Mover animales
            </Link>
            . ≈ peso promediado (la guía se pesó por lote).
          </p>
        </div>
      )}
    </Card>
  );
}

const ACCION: Record<string, string> = { creada: 'Abierta', editada: 'Editada', planeada: 'Planeada', eliminada: 'Eliminada', movidos: 'Animales movidos', recibidos: 'Animales recibidos' };

function Bitacora({ id }: { id: string }) {
  const bitacora = useBitacoraOB(id);
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <History className="size-4 text-primary" /> Bitácora
      </h2>
      {bitacora.isLoading ? (
        <p className="mt-2 text-xs text-muted-foreground">Cargando…</p>
      ) : !bitacora.data?.length ? (
        <p className="mt-2 text-xs text-muted-foreground">Sin anotaciones (la orden se abrió antes de que existiera la bitácora).</p>
      ) : (
        <ul className="mt-2 divide-y divide-border text-xs">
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
    </Card>
  );
}
