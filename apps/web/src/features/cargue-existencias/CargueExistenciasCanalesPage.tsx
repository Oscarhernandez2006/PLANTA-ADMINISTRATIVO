import { Fragment, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  PackagePlus,
  RefreshCw,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmarDialog } from '@/components/ui/confirmar-dialog';
import { Input, Label, Select } from '@/components/ui/input';
import { cn, plantToday } from '@/lib/utils';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { aBase64, leerReporteCanales, resumirCanales, type ReporteCargue } from './cargue-canales-parser';
import {
  descargarArchivoCargue,
  useCrearCargue,
  useDetalleCargue,
  useHistorialCargues,
  useOpcionesCargue,
  validarBarcodes,
  type CargueHecho,
} from './api';

/* 02. Recibo de materia prima → Cargue de existencias canales: ingresa al inventario las canales
 * del reporte de otro software (Excel de FrigoAPP). Se elige el cliente dueño, la bodega y la cava;
 * se adjunta el Excel (se lee y se muestra antes de cargar) y el PDF de soporte. Cada cargue queda
 * con su consecutivo CE y su recibo RC; las canales se pistolean con su barcode original. */

const kg = (n: number) => n.toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');
const fechaHora = (iso: string) =>
  new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const soloDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

function Campo({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label className="text-xs font-semibold text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function ArchivoInput({ accept, archivo, onArchivo, icono: Icono, texto }: { accept: string; archivo: File | null; onArchivo: (f: File | null) => void; icono: typeof Upload; texto: string }) {
  return (
    <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-input bg-card px-3 text-sm hover:bg-muted/40">
      <Icono className="size-4 shrink-0 text-primary" />
      <span className={cn('truncate', !archivo && 'text-muted-foreground')}>{archivo ? archivo.name : texto}</span>
      <input
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          onArchivo(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />
    </label>
  );
}

export function CargueExistenciasCanalesPage() {
  const opciones = useOpcionesCargue();
  const crear = useCrearCargue();
  const [clienteId, setClienteId] = useState('');
  const [bodegaId, setBodegaId] = useState('');
  const [cava, setCava] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [excel, setExcel] = useState<File | null>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [reporte, setReporte] = useState<ReporteCargue | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [duplicados, setDuplicados] = useState<{ barcode: string; orden: string }[]>([]);
  const [confirmar, setConfirmar] = useState(false);
  const [hecho, setHecho] = useState<CargueHecho | null>(null);

  const clientes = useMemo(() => opciones.data?.clientes ?? [], [opciones.data]);
  const cliente = clientes.find((c) => c.id === clienteId) ?? null;
  const bodegas = cliente?.bodegas ?? [];

  const elegirCliente = (id: string) => {
    setClienteId(id);
    const c = clientes.find((x) => x.id === id);
    setBodegaId(c?.bodegas.find((b) => b.nombre === c.concepto)?.id ?? c?.bodegas[0]?.id ?? '');
  };

  async function elegirExcel(file: File | null) {
    setExcel(file);
    setReporte(null);
    setDuplicados([]);
    setErrorArchivo(null);
    setHecho(null);
    if (!file) return;
    setLeyendo(true);
    try {
      const r = await leerReporteCanales(file);
      if (!r.filas.length) throw new Error('El archivo no tiene canales para cargar.');
      setReporte(r);
      setDuplicados(await validarBarcodes(r.filas.map((f) => f.barcode)));
    } catch (e) {
      setErrorArchivo(e instanceof Error && !('response' in e) ? e.message : mensajeError(e, 'No se pudo leer el archivo.'));
    } finally {
      setLeyendo(false);
    }
  }

  const filas = useMemo(() => reporte?.filas ?? [], [reporte]);
  const totalKg = filas.reduce((s, f) => s + f.frioKg, 0);
  const resumen = useMemo(() => resumirCanales(filas), [filas]);
  const repetidos = useMemo(() => {
    const vistos = new Set<string>();
    const rep = new Set<string>();
    for (const f of filas) (vistos.has(f.barcode) ? rep : vistos).add(f.barcode);
    return rep;
  }, [filas]);
  const enInventario = new Set(duplicados.map((d) => d.barcode));
  const avisos: string[] = [];
  if (reporte) {
    if (reporte.totalPiezas != null && reporte.totalPiezas !== filas.length) avisos.push(`El reporte dice ${reporte.totalPiezas} piezas y se leyeron ${filas.length}.`);
    if (reporte.totalFrioKg != null && Math.abs(reporte.totalFrioKg - totalKg) > 0.5) avisos.push(`El reporte suma ${kg(reporte.totalFrioKg)} kg en frío y las filas leídas ${kg(totalKg)} kg.`);
    if (reporte.omitidas) avisos.push(`${reporte.omitidas} fila(s) sin barcode o sin peso no se cargarán.`);
    if (resumen.huerfanas.length) avisos.push(`Media(s) canal sin su pareja en el archivo: ${resumen.huerfanas.join(', ')}.`);
    const nitReporte = soloDigitos(reporte.cliente?.split('-')[0]);
    if (cliente?.nit && nitReporte && !soloDigitos(cliente.nit).startsWith(nitReporte.slice(0, 9)) && !nitReporte.startsWith(soloDigitos(cliente.nit).slice(0, 9))) {
      avisos.push(`El cliente del reporte (${reporte.cliente}) no coincide con el cliente elegido (${cliente.concepto}).`);
    }
  }
  const bloqueos: string[] = [];
  if (repetidos.size) bloqueos.push(`Barcodes repetidos en el archivo: ${[...repetidos].join(', ')}.`);
  if (duplicados.length) bloqueos.push(`${duplicados.length} canal(es) ya están en el inventario: ${duplicados.slice(0, 8).map((d) => `${d.barcode} (${d.orden})`).join(', ')}${duplicados.length > 8 ? '…' : ''}.`);

  const cavaNum = Number(cava);
  const listo = !!cliente && !!bodegaId && cava.trim() !== '' && Number.isInteger(cavaNum) && cavaNum >= 0 && !!reporte && filas.length > 0 && !!pdf && !bloqueos.length && !leyendo;

  async function cargar(): Promise<string | null> {
    if (!listo || !excel || !pdf || !reporte) return 'Completa los datos del cargue.';
    try {
      const r = await crear.mutateAsync({
        clienteId,
        bodegaId,
        cava: cavaNum,
        numeroReporte: reporte.numero ?? undefined,
        fechaReporte: reporte.fecha ?? undefined,
        observaciones: observaciones.trim() || undefined,
        filas,
        excel: { nombre: excel.name, base64: await aBase64(excel) },
        pdf: { nombre: pdf.name, base64: await aBase64(pdf) },
      });
      setHecho(r);
      setExcel(null);
      setPdf(null);
      setReporte(null);
      setDuplicados([]);
      setObservaciones('');
      return null;
    } catch (e) {
      return mensajeError(e, 'No se pudo hacer el cargue.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <PackagePlus className="size-6 text-primary" /> Cargue de existencias canales
          </h1>
          <p className="text-sm text-muted-foreground">
            Ingresa al inventario las canales del reporte de otro software (Excel de FrigoAPP). Quedan en la bodega elegida y se pistolean con su barcode original.
          </p>
        </div>
        {opciones.data && (
          <span className="rounded-lg bg-primary/10 px-3 py-1.5 text-sm font-bold text-primary">Próximo: CE{opciones.data.siguiente}</span>
        )}
      </div>

      {hecho && (
        <Card className="flex items-start gap-3 border-emerald-300 bg-emerald-50 p-4 text-emerald-900">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
          <div className="text-sm">
            <p className="font-semibold">
              Cargue CE{hecho.ceNumber} registrado (recibo RC{hecho.rcNumber}).
            </p>
            <p>
              {hecho.canales.toLocaleString('es-CO')} canales ({hecho.piezas} piezas) · {kg(hecho.pesoKg)} kg ingresaron a {hecho.cliente} · bodega {hecho.bodega}.
            </p>
          </div>
        </Card>
      )}

      <Card className="space-y-4 p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Campo label="Cliente dueño del inventario *" className="xl:col-span-2">
            <Combobox
              options={clientes.map((c) => ({ value: c.id, label: `${c.concepto}${c.nit ? ` · NIT ${c.nit}` : ''}` }))}
              value={clienteId}
              onChange={elegirCliente}
              placeholder={opciones.isLoading ? 'Cargando clientes…' : 'Buscar cliente…'}
            />
          </Campo>
          <Campo label="Bodega de ingreso *">
            <Select value={bodegaId} onChange={(e) => setBodegaId(e.target.value)} disabled={!cliente}>
              <option value="">{cliente ? (bodegas.length ? 'Elige la bodega' : 'El cliente no tiene bodegas activas') : 'Primero elige el cliente'}</option>
              {bodegas.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nombre}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo label="Cava *">
            <Select value={cava} onChange={(e) => setCava(e.target.value)}>
              <option value="">Elige la cava</option>
              {(opciones.data?.cavas ?? []).map((n) => (
                <option key={n} value={String(n)}>
                  CAVA {n}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo label="Reporte de canales (Excel) *" className="xl:col-span-2">
            <ArchivoInput accept=".xls,.xlsx,.html,.htm" archivo={excel} onArchivo={(f) => void elegirExcel(f)} icono={FileSpreadsheet} texto="Adjuntar el .xls / .xlsx del reporte" />
          </Campo>
          <Campo label="Soporte en PDF *" className="xl:col-span-2">
            <ArchivoInput accept="application/pdf,.pdf" archivo={pdf} onArchivo={setPdf} icono={FileText} texto="Adjuntar el PDF del reporte" />
          </Campo>
          <Campo label="Observaciones" className="md:col-span-2 xl:col-span-4">
            <Input value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={500} placeholder="Opcional" />
          </Campo>
        </div>

        {leyendo && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> Leyendo el archivo…
          </p>
        )}
        {errorArchivo && (
          <p className="flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {errorArchivo}
          </p>
        )}

        {reporte && (
          <div className="space-y-3">
            <div className="grid gap-2 rounded-lg border border-border bg-muted/20 p-3 text-sm sm:grid-cols-2 xl:grid-cols-5">
              <div><span className="text-muted-foreground">Reporte:</span> <b>{reporte.numero ? `No. ${reporte.numero}` : '—'}</b></div>
              <div><span className="text-muted-foreground">Fecha:</span> <b>{fecha(reporte.fecha)}</b></div>
              <div className="xl:col-span-2"><span className="text-muted-foreground">Cliente del reporte:</span> <b>{reporte.cliente ?? '—'}</b></div>
              <div><span className="text-muted-foreground">Operario:</span> <b>{reporte.operario ?? '—'}</b></div>
              <div className="sm:col-span-2 xl:col-span-5 text-base">
                <b>{resumen.canales.toLocaleString('es-CO')}</b> canales ({resumen.piezas} piezas) · <b>{kg(totalKg)}</b> kg en frío
                <span className="block text-xs text-muted-foreground">
                  {resumen.completas} canal(es) completa(s){resumen.animalesEnMedias ? ` · ${resumen.animalesEnMedias} canal(es) en medias (${resumen.animalesEnMedias * 2} medias)` : ''}. Cada pieza queda con su barcode para pistolearla.
                </span>
              </div>
            </div>
            {[...bloqueos.map((t) => ({ t, grave: true })), ...avisos.map((t) => ({ t, grave: false }))].map(({ t, grave }) => (
              <p key={t} className={cn('flex items-start gap-2 rounded-md px-3 py-2 text-sm', grave ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-900')}>
                <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {t}
              </p>
            ))}
            <div className="scrollbar-app max-h-[420px] overflow-auto rounded-lg border border-border">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    {['No.', 'Canal', 'Lote', 'Fecha', 'Código', 'Turno', 'Género', 'Barcode', 'Tipo', 'Caliente (kg)', 'Frío (kg)'].map((h) => (
                      <th key={h} className={cn('px-2 py-2 font-semibold', /kg/.test(h) && 'text-right')}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filas.map((f) => {
                    const mal = enInventario.has(f.barcode) || repetidos.has(f.barcode);
                    return (
                      <tr key={f.n} className={cn(mal && 'bg-red-50 text-red-800')}>
                        <td className="px-2 py-1.5 tabular-nums">{f.n}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap tabular-nums">
                          {resumen.porFila.get(f.n)?.canal ?? '—'}
                          {resumen.porFila.get(f.n)?.parte && (
                            <span className="ml-1 rounded bg-muted px-1 text-[11px] text-muted-foreground">media {resumen.porFila.get(f.n)?.parte}</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5">{f.lote}</td>
                        <td className="px-2 py-1.5">{fecha(f.fecha)}</td>
                        <td className="px-2 py-1.5">{f.codigo}</td>
                        <td className="px-2 py-1.5">{f.turno}</td>
                        <td className="px-2 py-1.5">{f.genero}</td>
                        <td className="px-2 py-1.5 font-mono font-semibold">{f.barcode}</td>
                        <td className="px-2 py-1.5">{f.tipo}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{kg(f.calienteKg)}</td>
                        <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{kg(f.frioKg)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {!pdf && reporte && <span className="text-xs text-muted-foreground">Falta adjuntar el PDF de soporte.</span>}
          <Button onClick={() => setConfirmar(true)} disabled={!listo}>
            <Upload className="size-4" />
            Cargar al inventario
          </Button>
        </div>
      </Card>

      <ConfirmarDialog
        abierto={confirmar}
        titulo={`Cargar CE${opciones.data?.siguiente ?? ''} al inventario`}
        descripcion={
          <span>
            Ingresarán <b>{resumen.canales.toLocaleString('es-CO')}</b> canales en <b>{resumen.piezas}</b> piezas (<b>{kg(totalKg)}</b> kg) de <b>{cliente?.concepto}</b> a la bodega{' '}
            <b>{bodegas.find((b) => b.id === bodegaId)?.nombre}</b>, <b>CAVA {cava}</b>
            {reporte?.numero ? `, del reporte No. ${reporte.numero}` : ''}. Quedan disponibles de inmediato para despacho.
          </span>
        }
        accion="Cargar"
        onCerrar={() => setConfirmar(false)}
        onConfirmar={cargar}
      />

      <Historial />
    </div>
  );
}

function Historial() {
  const hoy = plantToday();
  const [desde, setDesde] = useState(`${hoy.slice(0, 7)}-01`);
  const [hasta, setHasta] = useState(hoy);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [descargando, setDescargando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const historial = useHistorialCargues(desde, hasta);
  const filas = historial.data?.filas ?? [];

  async function descargar(id: string, tipo: 'excel' | 'pdf', nombre: string) {
    setDescargando(`${id}-${tipo}`);
    setError(null);
    try {
      await descargarArchivoCargue(id, tipo, nombre);
    } catch (e) {
      setError(mensajeError(e, 'No se pudo descargar el archivo.'));
    } finally {
      setDescargando(null);
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Trazabilidad de cargues</h2>
          <p className="text-xs text-muted-foreground">Cada cargue con su consecutivo, quién lo hizo, el Excel y el PDF de soporte y el estado de cada canal.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Campo label="Desde"><Input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} /></Campo>
          <Campo label="Hasta"><Input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} /></Campo>
          <Button variant="outline" onClick={() => void historial.refetch()} disabled={historial.isFetching}>
            {historial.isFetching ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          </Button>
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="scrollbar-app overflow-auto rounded-lg border border-border">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="w-8 px-2 py-2" />
              {['Cargue', 'Fecha', 'Cliente / bodega', 'Reporte', 'Canales (piezas)', 'Kg', 'Piezas en inventario', 'Usuario', 'Soportes'].map((h) => (
                <th key={h} className="px-2 py-2 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {historial.isLoading ? (
              <tr><td colSpan={10} className="px-2 py-6 text-center text-muted-foreground">Cargando…</td></tr>
            ) : !filas.length ? (
              <tr><td colSpan={10} className="px-2 py-6 text-center text-muted-foreground">No hay cargues en el rango.</td></tr>
            ) : (
              filas.map((f) => (
                <Fragment key={f.id}>
                  <tr className="cursor-pointer hover:bg-muted/30" onClick={() => setAbierto(abierto === f.id ? null : f.id)}>
                    <td className="px-2 py-2">{abierto === f.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</td>
                    <td className="px-2 py-2">
                      <b>CE{f.ceNumber}</b>
                      <span className="block text-xs text-muted-foreground">RC{f.rcNumber} · CAVA {f.cava}</span>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{fechaHora(f.creadoAt)}</td>
                    <td className="px-2 py-2">
                      {f.cliente}
                      <span className="block text-xs text-muted-foreground">{f.bodega}</span>
                    </td>
                    <td className="px-2 py-2">
                      {f.numeroReporte ? `No. ${f.numeroReporte}` : '—'}
                      <span className="block text-xs text-muted-foreground">{fecha(f.fechaReporte)}</span>
                    </td>
                    <td className="px-2 py-2 tabular-nums">
                      {f.canales.toLocaleString('es-CO')} <span className="text-xs text-muted-foreground">({f.piezas})</span>
                    </td>
                    <td className="px-2 py-2 tabular-nums">{kg(f.pesoKg)}</td>
                    <td className="px-2 py-2 tabular-nums">
                      {f.enInventario}
                      {f.salidas > 0 && <span className="block text-xs text-muted-foreground">{f.salidas} despachada(s)</span>}
                    </td>
                    <td className="px-2 py-2">{f.usuario}</td>
                    <td className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
                      <div className="flex gap-1">
                        <Button variant="outline" className="h-8 px-2 text-xs" onClick={() => void descargar(f.id, 'excel', f.archivo)} disabled={descargando === `${f.id}-excel`}>
                          {descargando === `${f.id}-excel` ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileSpreadsheet className="size-3.5" />} Excel
                        </Button>
                        <Button variant="outline" className="h-8 px-2 text-xs" onClick={() => void descargar(f.id, 'pdf', `CE${f.ceNumber}.pdf`)} disabled={descargando === `${f.id}-pdf`}>
                          {descargando === `${f.id}-pdf` ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />} PDF
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {abierto === f.id && (
                    <tr>
                      <td colSpan={10} className="bg-muted/20 px-3 py-3">
                        {f.observaciones && <p className="mb-2 text-xs"><b>Observaciones:</b> {f.observaciones}</p>}
                        <DetalleCargue id={f.id} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function DetalleCargue({ id }: { id: string }) {
  const { data = [], isLoading, isError } = useDetalleCargue(id);
  const grupos = useMemo(() => resumirCanales(data.map((p) => ({ n: p.n, lote: p.lote, codigo: p.codigoAnimal, barcode: p.barcode ?? String(p.n), tipo: p.tipo }))), [data]);
  if (isLoading) return <p className="text-sm text-muted-foreground">Cargando canales…</p>;
  if (isError) return <p className="text-sm text-destructive">No se pudo cargar el detalle.</p>;
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-muted-foreground">
        <tr>
          {['No.', 'Canal', 'Barcode', 'Tipo', 'Lote', 'Código animal', 'Sacrificio', 'Kg', 'Estado'].map((h) => (
            <th key={h} className="px-2 py-1 font-semibold">{h}</th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {data.map((p) => (
          <tr key={p.n}>
            <td className="px-2 py-1 tabular-nums">{p.n}</td>
            <td className="px-2 py-1 whitespace-nowrap tabular-nums">
              {grupos.porFila.get(p.n)?.canal ?? '—'}
              {grupos.porFila.get(p.n)?.parte && <span className="ml-1 text-muted-foreground">media {grupos.porFila.get(p.n)?.parte}</span>}
            </td>
            <td className="px-2 py-1 font-mono font-semibold">{p.barcode}</td>
            <td className="px-2 py-1">{p.tipo}</td>
            <td className="px-2 py-1">{p.lote}</td>
            <td className="px-2 py-1">{p.codigoAnimal}</td>
            <td className="px-2 py-1">{fecha(p.fechaSacrificio)}</td>
            <td className="px-2 py-1 tabular-nums">{kg(p.kg)}{p.despachoKg != null && <span className="text-muted-foreground"> → {kg(p.despachoKg)}</span>}</td>
            <td className={cn('px-2 py-1', p.salida ? 'text-muted-foreground' : 'font-semibold text-emerald-700')}>{p.estado}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
