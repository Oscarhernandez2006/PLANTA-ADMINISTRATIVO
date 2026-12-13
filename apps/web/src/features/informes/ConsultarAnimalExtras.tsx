import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Camera, Check, ClipboardList, Link2, LoaderCircle, MessageCircle, Printer, Trophy, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { VistaHoja } from './VistaHoja';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import { PrecintoPreview, type DatosPrecinto } from '@/components/PrecintoPreview';
import type { CompaneroAnimal, FilaAnimalLista, FilaLote, Posicion, TrazabilidadAnimal } from './api';
import { useEnlaceAnimal, useLoteAnimales } from './api';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from './sacrificio-excel';

/* Piezas 2.0 de Consultar por número de animal: escáner con cámara, recientes, lista de animales
 * (búsqueda por OB/guía/BP), compañeros de orden, avisos, semáforo y posición, acciones
 * (WhatsApp, enlace público, reimprimir precinto), consulta por lote y productos del desposte. */

const fmtKg = (n: number | null | undefined, dec = 1) => (n == null ? '—' : `${n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`);
const fmtPct = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(1)} %`);
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
export const RECIENTES_KEY = 'sigpro.consultar-animal.recientes';

export function leerRecientes(): string[] {
  try {
    const r = JSON.parse(localStorage.getItem(RECIENTES_KEY) ?? '[]');
    return Array.isArray(r) ? r.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}
export function guardarReciente(c: string) {
  const lista = [c, ...leerRecientes().filter((x) => x !== c)].slice(0, 8);
  localStorage.setItem(RECIENTES_KEY, JSON.stringify(lista));
  return lista;
}

/* ---------------------------------- Escáner ---------------------------------- */

type Detector = { detect: (src: ImageBitmapSource) => Promise<{ rawValue: string }[]> };
const tieneDetector = () => typeof window !== 'undefined' && 'BarcodeDetector' in window;

export function BotonEscanear({ onLeido }: { onLeido: (texto: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!abierto) return;
    let stream: MediaStream | null = null;
    let vivo = true;
    let timer: number | undefined;
    (async () => {
      try {
        if (!tieneDetector()) throw new Error('Este navegador no tiene lector de códigos; usa Chrome en Android o escribe el código.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!vivo || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector({ formats: ['qr_code', 'code_128'] });
        const leer = async () => {
          if (!vivo || !video.current) return;
          try {
            const codigos = await detector.detect(video.current);
            const v = codigos[0]?.rawValue?.trim();
            if (v) {
              onLeido(v.toUpperCase());
              setAbierto(false);
              return;
            }
          } catch {
            /* sigue intentando */
          }
          timer = window.setTimeout(leer, 250);
        };
        void leer();
      } catch (e) {
        setError((e as Error).message || 'No se pudo abrir la cámara.');
      }
    })();
    return () => {
      vivo = false;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [abierto, onLeido]);
  return (
    <>
      <Button type="button" variant="outline" className="h-9" onClick={() => { setError(null); setAbierto(true); }} title="Escanear el QR o el código de barras del precinto con la cámara">
        <Camera /> Escanear
      </Button>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3" onMouseDown={(e) => e.target === e.currentTarget && setAbierto(false)}>
          <div role="dialog" aria-modal className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-xl">
            <div className="flex items-center justify-between px-4 py-2">
              <h2 className="text-sm font-semibold">Apunta al QR o al código de barras del precinto</h2>
              <button type="button" onClick={() => setAbierto(false)} className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Cerrar">
                <X className="size-4" />
              </button>
            </div>
            {error ? <p className="px-4 pb-4 text-sm text-destructive">{error}</p> : <video ref={video} className="aspect-[4/3] w-full bg-black" muted playsInline />}
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------------------------- Lista de animales ---------------------------------- */

export function ListaAnimales({ titulo, animales, onCerrar }: { titulo: string; animales: FilaAnimalLista[]; onCerrar: () => void }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Users className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">{titulo}</h2>
        <span className="text-xs text-muted-foreground">{animales.length} animales · toca uno para ver su trazabilidad</span>
        <button type="button" onClick={onCerrar} className="ml-auto rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Cerrar lista">
          <X className="size-4" />
        </button>
      </div>
      <TablaAnimales filas={animales} />
    </Card>
  );
}

function TablaAnimales({ filas, actual }: { filas: (FilaAnimalLista | CompaneroAnimal)[]; actual?: string }) {
  return (
    <div className="scrollbar-app max-h-96 overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted/80 text-center text-xs text-muted-foreground backdrop-blur">
          <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
            <th>Turno</th>
            <th>Código</th>
            <th>Tipo</th>
            <th>PEP (kg)</th>
            <th>PEC (kg)</th>
            <th>Piel (kg)</th>
            <th>Rnd.</th>
            <th>Situación</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((f) => {
            const esActual = 'actual' in f ? f.actual : f.codigo === actual;
            return (
              <tr key={f.codigo} className={cn('text-center tabular-nums hover:bg-accent/60 [&>td]:px-2 [&>td]:py-1.5', esActual && 'bg-primary/10 font-semibold')}>
                <td className="font-semibold">{f.turno}</td>
                <td>
                  <Link to={`/recibo-materia-prima/consultar-animal?codigo=${f.codigo}`} className="font-mono text-primary underline-offset-2 hover:underline">
                    {f.codigo}
                  </Link>
                  {'ob' in f && <span className="ml-1 text-[10px] text-muted-foreground">OB{f.ob}</span>}
                </td>
                <td className="text-xs">{f.tipo ?? '—'}</td>
                <td>{f.pepKg == null ? '—' : f.pepKg.toFixed(1)}</td>
                <td>{f.pecKg == null ? '—' : f.pecKg.toFixed(1)}</td>
                <td>{f.pielKg == null ? '—' : f.pielKg.toFixed(1)}</td>
                <td>
                  <SemaforoRnd v={f.rendimiento} />
                </td>
                <td className="whitespace-nowrap text-xs">{f.situacion}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function SemaforoRnd({ v, ref: referencia }: { v: number | null; ref?: number | null }) {
  if (v == null) return <span className="text-muted-foreground">—</span>;
  const d = referencia != null ? v - referencia : null;
  const clase = d != null ? (Math.abs(d) <= 1.5 ? 'bg-emerald-100 text-emerald-800' : Math.abs(d) <= 3 ? 'bg-amber-100 text-amber-900' : 'bg-red-100 text-red-800') : v < 40 || v > 70 ? 'bg-red-100 text-red-800' : v < 45 || v > 62 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800';
  return (
    <span className={cn('inline-block min-w-14 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums', clase)} title={d != null ? `${d >= 0 ? '+' : ''}${d.toFixed(1)} pts frente a la referencia` : undefined}>
      {v.toFixed(1)} %
    </span>
  );
}

/* ---------------------------------- Compañeros ---------------------------------- */

export function Companeros({ t }: { t: TrazabilidadAnimal }) {
  const [abierto, setAbierto] = useState(true);
  const pos = t.ranking.rendimiento;
  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left hover:bg-accent/40">
        <Users className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">Animales de la OB{t.orden.reference}</h2>
        <span className="text-xs text-muted-foreground">
          {t.companeros.length} animales
          {pos && (
            <>
              {' · '}este es el <b className="text-foreground">{pos.posicion}.º</b> mejor rendimiento de {pos.de}
            </>
          )}
          {' · '}← → para moverse
        </span>
        <span className="ml-auto text-xs text-primary">{abierto ? 'Ocultar' : 'Ver'}</span>
      </button>
      {abierto && <TablaAnimales filas={t.companeros} actual={t.codigo} />}
    </Card>
  );
}

/* ---------------------------------- Avisos ---------------------------------- */

export function Avisos({ avisos }: { avisos: { texto: string; grave: boolean }[] }) {
  if (!avisos.length) {
    return (
      <Card className="flex items-center gap-2 border-emerald-200 bg-emerald-50/60 px-4 py-2.5 text-sm text-emerald-900">
        <Check className="size-4" /> Trazabilidad sin novedades: tiempos normales, sin correcciones ni pasos sin registro.
      </Card>
    );
  }
  return (
    <Card className="border-amber-200 bg-amber-50/60 px-4 py-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-900">
        <AlertTriangle className="size-4" /> {avisos.length} {avisos.length === 1 ? 'aviso' : 'avisos'} de trazabilidad
      </h2>
      <ul className="mt-1.5 space-y-1 text-sm">
        {avisos.map((a) => (
          <li key={a.texto} className={cn('flex items-start gap-2', a.grave ? 'text-red-800' : 'text-amber-900')}>
            <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', a.grave ? 'bg-red-600' : 'bg-amber-500')} />
            {a.texto}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---------------------------------- Posición y proveedor ---------------------------------- */

export function PosicionTexto({ p, mejor = 'mayor' }: { p: Posicion | null; mejor?: 'mayor' | 'menor' }) {
  if (!p) return null;
  const pct = Math.round(((p.de - p.posicion) / Math.max(1, p.de - 1)) * 100);
  return (
    <span className="text-xs text-muted-foreground">
      {p.posicion}.º de {p.de} {mejor === 'mayor' ? '(de mayor a menor)' : ''} · percentil {pct}
    </span>
  );
}

export function ProveedorRef({ t }: { t: TrazabilidadAnimal }) {
  const p = t.proveedor;
  if (!p) return null;
  const d = t.resumen.rendimiento != null && p.rendimiento != null ? t.resumen.rendimiento - p.rendimiento : null;
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        <Trophy className="size-3.5 text-amber-500" />
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Proveedor · {p.nombre}</span>
      </div>
      {p.rendimiento == null ? (
        <p className="text-xs text-muted-foreground">Sin histórico en los últimos 120 días.</p>
      ) : (
        <p className="mt-0.5">
          Rendimiento histórico <b>{fmtPct(p.rendimiento)}</b> <span className="text-xs text-muted-foreground">({p.reses} reses · {p.lotes} lotes · 120 días)</span>
          {d != null && <span className={cn('ml-2 text-xs font-semibold', Math.abs(d) <= 1.5 ? 'text-emerald-700' : Math.abs(d) <= 3 ? 'text-amber-700' : 'text-red-700')}>{`${d >= 0 ? '+' : ''}${d.toFixed(1)} pts este animal`}</span>}
        </p>
      )}
    </div>
  );
}

/* ---------------------------------- Acciones: WhatsApp, enlace, precinto ---------------------------------- */

export function textoWhatsApp(t: TrazabilidadAnimal) {
  const r = t.resumen;
  const lineas = [
    `*Trazabilidad animal ${t.codigo}*`,
    `OB${t.orden.reference} · ${fmtFecha(t.orden.date)} · ${t.orden.cliente}`,
    [t.identidad.tipo, t.identidad.turno != null ? `turno ${t.identidad.turno}` : null, t.identidad.guia ? `guía ${t.identidad.guia}` : null].filter(Boolean).join(' · '),
    [t.identidad.proveedor, t.identidad.procedencia].filter(Boolean).join(' · '),
    `Pie ${fmtKg(r.pepKg)} · Canal ${fmtKg(r.pecKg)} · Piel ${fmtKg(r.pielKg)} · Rend. ${fmtPct(r.rendimiento)}`,
    ...t.piezas.map((p) => `${p.nombre}: ${p.precinto} · ${fmtKg(p.pesoKg)} · ${p.situacion}`),
    `Situación: ${t.identidad.situacion}`,
  ].filter(Boolean);
  return lineas.join('\n');
}

export function Acciones({ t }: { t: TrazabilidadAnimal }) {
  const enlace = useEnlaceAnimal();
  const [copiado, setCopiado] = useState<string | null>(null);
  const copiar = async (texto: string, que: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(que);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };
  const generarEnlace = async () => {
    const r = await enlace.mutateAsync(t.codigo);
    await copiar(`${window.location.origin}/t/${r.token}`, 'enlace');
  };
  const imprimirPrecinto = () => {
    document.body.classList.add('imprimir-precinto');
    const limpiar = () => {
      document.body.classList.remove('imprimir-precinto');
      window.removeEventListener('afterprint', limpiar);
    };
    window.addEventListener('afterprint', limpiar);
    setTimeout(() => window.print(), 50);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button type="button" variant="outline" size="sm" onClick={() => void copiar(textoWhatsApp(t), 'whatsapp')} title="Copia un resumen listo para pegar en WhatsApp">
        {copiado === 'whatsapp' ? <Check /> : <MessageCircle />} {copiado === 'whatsapp' ? 'Copiado' : 'Resumen WhatsApp'}
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => void generarEnlace()} disabled={enlace.isPending} title="Enlace público de 30 días para que el cliente vea la trazabilidad sin usuario">
        {enlace.isPending ? <LoaderCircle className="animate-spin" /> : copiado === 'enlace' ? <Check /> : <Link2 />} {copiado === 'enlace' ? 'Enlace copiado' : 'Enlace para el cliente'}
      </Button>
      {t.piezas.length > 0 && (
        <Button type="button" variant="outline" size="sm" onClick={imprimirPrecinto} title="Imprime los precintos a tamaño real (impresora normal)">
          <Printer /> Reimprimir precinto
        </Button>
      )}
    </div>
  );
}

/** Precintos a tamaño real que solo se ven al imprimir (body.imprimir-precinto). */
export function PrecintosParaImprimir({ datos }: { datos: DatosPrecinto[] }) {
  return (
    <div id="precinto-print" className="hidden">
      {datos.map((d) => (
        <div key={d.codigo} className="mb-4 break-inside-avoid">
          <PrecintoPreview datos={d} ajustar={false} />
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------- Consulta por lote ---------------------------------- */

export function ConsultaLote({ onCerrar }: { onCerrar: () => void }) {
  const lote = useLoteAnimales();
  const { user } = useAuth();
  const [texto, setTexto] = useState('');
  const codigos = useMemo(() => [...new Set(texto.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))], [texto]);
  const filas = lote.data?.filas ?? [];
  const ok = filas.filter((f): f is Extract<FilaLote, { error: null }> => f.error === null);
  // Excel con vista previa en el visor, como todos los documentos.
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarDocumento = () => {
    setDocumento((d) => {
      if (d) URL.revokeObjectURL(d.url);
      return null;
    });
    setGenerando(false);
  };
  useEffect(() => () => cerrarDocumento(), []);
  const exportar = async () => {
    setGenerando(true);
    const cols = 11;
    const { filas: hojaFilas, fila, vacia, lbl, pie } = constructorHoja(cols);
    fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
    fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
    fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
    fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
    fila(lbl('CONSULTA DE ANIMALES POR LOTE', { span: cols, size: 14 }));
    fila(lbl('CONSULTADOS', { span: 2 }), { valor: filas.length, span: 2 }, lbl('ENCONTRADOS', { span: 2 }), { valor: ok.length, span: 2 }, lbl('FECHA', { span: 1 }), { valor: fmtFecha(new Date().toISOString().slice(0, 10)), span: 2 });
    vacia();
    fila(...['ENTRADA', 'CÓDIGO', 'OB', 'FECHA', 'CLIENTE', 'TURNO', 'TIPO', 'PEP(kg)', 'PEC(kg)', 'RND(%)', 'SITUACIÓN / ERROR'].map((h) => lbl(h)));
    for (const f of filas) {
      if (f.error !== null) fila({ valor: f.entrada }, { valor: '—' }, { valor: null }, { valor: '—' }, { valor: '—' }, { valor: null }, { valor: '—' }, { valor: null }, { valor: null }, { valor: null }, { valor: f.error, align: 'left' });
      else fila({ valor: f.entrada }, { valor: f.codigo }, { valor: f.ob }, { valor: fmtFecha(f.fecha) }, { valor: f.cliente, align: 'left' }, { valor: f.turno }, { valor: f.tipo ?? '—' }, { valor: f.pepKg, fmt: '#,##0.0' }, { valor: f.pecKg, fmt: '#,##0.0' }, { valor: f.rendimiento, fmt: '#,##0.0' }, { valor: f.situacion, align: 'left' });
    }
    pie(user?.fullName ?? '');
    const hoja: HojaSacrificio = { nombre: `consulta-animales-${new Date().toISOString().slice(0, 10)}.xlsx`, anchos: [14, 12, 7, 11, 30, 7, 10, 9, 9, 8, 40], filas: hojaFilas, horizontal: true, pestana: 'Consulta' };
    try {
      const r = await escribirXlsx(hoja);
      setDocumento({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `Consulta por lote · ${ok.length} animales · Excel` });
    } finally {
      setGenerando(false);
    }
  };
  return (
    <Card className="p-4">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando Excel…'} contenido={documento ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <div className="flex items-center gap-2">
        <ClipboardList className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">Consulta por lote</h2>
        <span className="text-xs text-muted-foreground">pega varios códigos o precintos (uno por línea, coma o espacio) · máximo 200</span>
        <button type="button" onClick={onCerrar} className="ml-auto rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Cerrar">
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={5} placeholder={'26500138\n26500140\n21-292I'} className="min-h-24 flex-1 rounded-md border border-input bg-background px-3 py-2 font-mono text-sm" />
        <div className="flex flex-row gap-2 sm:flex-col">
          <Button type="button" onClick={() => void lote.mutate(codigos)} disabled={!codigos.length || lote.isPending}>
            {lote.isPending ? <LoaderCircle className="animate-spin" /> : <ClipboardList />} Consultar {codigos.length ? `(${codigos.length})` : ''}
          </Button>
          <Button type="button" variant="outline" onClick={() => void exportar()} disabled={!filas.length || generando} title="Excel con vista previa">
            {generando ? <LoaderCircle className="animate-spin" /> : <IconoArchivo letra="X" />} Excel
          </Button>
        </div>
      </div>
      {lote.isError && <p className="mt-2 text-sm text-destructive">No se pudo consultar el lote.</p>}
      {filas.length > 0 && (
        <>
          <p className="mt-3 text-xs text-muted-foreground">
            {ok.length} encontrados · {filas.length - ok.length} con error · {ok.filter((f) => f.situacion.startsWith('Despachada')).length} despachados · rendimiento promedio {fmtPct(ok.filter((f) => f.rendimiento != null).length ? ok.reduce((s, f) => s + (f.rendimiento ?? 0), 0) / ok.filter((f) => f.rendimiento != null).length : null)}
          </p>
          <div className="scrollbar-app mt-2 max-h-96 overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted/80 text-center text-xs text-muted-foreground backdrop-blur">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold">
                  <th>Entrada</th>
                  <th>Código</th>
                  <th>OB</th>
                  <th>Fecha</th>
                  <th>Cliente</th>
                  <th>Turno</th>
                  <th>PEP</th>
                  <th>PEC</th>
                  <th>Rnd.</th>
                  <th>Situación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f) => (
                  <tr key={f.entrada} className={cn('text-center tabular-nums [&>td]:px-2 [&>td]:py-1.5', f.error !== null && 'bg-red-50/60 text-red-800')}>
                    <td className="font-mono">{f.entrada}</td>
                    {f.error !== null ? (
                      <td colSpan={9} className="text-left text-xs">
                        {f.error}
                      </td>
                    ) : (
                      <>
                        <td>
                          <Link to={`/recibo-materia-prima/consultar-animal?codigo=${f.codigo}`} className="font-mono text-primary underline-offset-2 hover:underline">
                            {f.codigo}
                          </Link>
                        </td>
                        <td>OB{f.ob}</td>
                        <td className="whitespace-nowrap">{fmtFecha(f.fecha)}</td>
                        <td className="whitespace-normal text-left text-xs">{f.cliente}</td>
                        <td>{f.turno}</td>
                        <td>{f.pepKg == null ? '—' : f.pepKg.toFixed(1)}</td>
                        <td>{f.pecKg == null ? '—' : f.pecKg.toFixed(1)}</td>
                        <td>
                          <SemaforoRnd v={f.rendimiento} />
                        </td>
                        <td className="whitespace-nowrap text-xs">{f.situacion}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

/* ---------------------------------- Productos del desposte ---------------------------------- */

export function ProductosDesposte({ t }: { t: TrazabilidadAnimal }) {
  if (!t.productosDesposte.length) return null;
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-sm font-semibold">Productos del desposte</h2>
      <p className="mb-2 text-xs text-muted-foreground">De la orden de producción donde entró esta canal (el desposte no amarra cada etiqueta a una canal: son los productos de toda la OP).</p>
      <ul className="flex flex-col gap-3">
        {t.productosDesposte.map((op) => (
          <li key={op.op} className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
              <Link to={`/orden-produccion/informe-desposte`} className="font-semibold text-primary underline-offset-2 hover:underline">
                OP{op.op}
              </Link>
              <span className="text-xs text-muted-foreground">
                {op.fecha ? fmtFecha(op.fecha) : '—'} · {op.estado} · {op.etiquetas} etiquetas · {fmtKg(op.kg)}
              </span>
            </div>
            {op.productos.length > 0 && (
              <ul className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                {op.productos.slice(0, 12).map((p) => (
                  <li key={p.producto} className="rounded-full bg-muted px-2 py-0.5">
                    {p.producto} · {p.etiquetas} · {fmtKg(p.kg)}
                  </li>
                ))}
                {op.productos.length > 12 && <li className="text-muted-foreground">y {op.productos.length - 12} más</li>}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
