import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, Beef, CheckSquare, ChevronLeft, ChevronRight, CircleX, ClipboardPaste, FileSpreadsheet, FileText, History, LoaderCircle, Printer, RotateCcw, Save, Search, SquarePen, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { PrecintosParaImprimir } from '@/features/informes/ConsultarAnimalExtras';
import type { DatosPrecinto } from '@/components/PrecintoPreview';
import { VistaHoja } from '@/features/informes/VistaHoja';
import { constructorHoja, escribirXlsx, type HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { cn } from '@/lib/utils';
import { usePuede } from '@/lib/permisos';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import type { CanalAnimalTipo, CanalPiezaTipo, CanalTipo } from '@/features/informes/api';
import { ListaOrdenesPage } from '@/features/ordenes-beneficio/EditarOrdenesPage';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADO_REAL, fechaHora, hora } from '@/features/ordenes-beneficio/estado-real';
import { pideConfirmacion, useCanalCalienteEdicion, useEditarCanalCaliente, type AnimalCanalEdicion, type AvisoCanal, type CambioAnimal, type CambioPieza, type CanalCalienteEdicion, type PiezaCanalEdicion, type RangosCanal } from './api';

/* Editar información canal caliente 2.0: lista de OB (compartida) y, al abrir una, la ficha con el
 * contexto del lote (kg pie / piel / canal, rendimiento, avisos) y todas sus canales en una tabla
 * editable tipo hoja de cálculo: especie, tipo de canal, cola, expendio, PEP, piel, pieza, PEC, PEF,
 * destino, bodega, cava y observación. Avisos al digitar, edición masiva, Excel con vista previa,
 * pegar desde Excel, atajos de teclado, reimpresión de precintos, motivo, confirmación de cambios
 * grandes, correcciones y bitácora. */

const ESPECIE: Record<CanalAnimalTipo, string> = { vaca: 'Vaca', novilla: 'Novilla', toro: 'Toro', novillo: 'Novillo', bufalo: 'Búfalo', bufala: 'Búfala' };
const CANAL_TIPO: Record<CanalTipo, string> = { canal_completa: 'Canal completa', media_canal: 'Media canal', media_canal_con_cola: 'Media canal con cola', media_canal_sin_cola: 'Media canal sin cola' };
const PIEZA: Record<CanalPiezaTipo, string> = { canal: 'Canal completa', cizq: 'Media izq.', cder: 'Media der.' };
const ACCION: Record<string, string> = { creada: 'Abierta', editada: 'Editada', planeada: 'Planeada', eliminada: 'Eliminada', movidos: 'Animales movidos', recibidos: 'Animales recibidos', canal_caliente: 'Canal caliente' };
const kgFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const esMedia = (t: CanalTipo | '' | null) => !!t && t !== 'canal_completa';
const piezasEsperadas = (t: CanalTipo | '' | null): CanalPiezaTipo[] => (t === 'canal_completa' ? ['canal'] : esMedia(t) ? ['cizq', 'cder'] : []);

/** Valores editables, en texto tal como están en las celdas. */
interface FilaPieza {
  pesoKg: string;
  pecfKg: string;
  pieza: CanalPiezaTipo;
  destino: string;
  /** Id de bodega del catálogo; '' sin bodega; '__actual__' = el texto actual no está en el catálogo. */
  bodegaId: string;
  cava: string;
  observaciones: string;
}
interface FilaAnimal {
  pepKg: string;
  pielKg: string;
  especie: CanalAnimalTipo | '';
  canalTipo: CanalTipo | '';
  conCola: '' | 'si' | 'no';
  expendio: string;
  piezas: Record<string, FilaPieza>;
  /** Piezas que faltaron pesar en planta y se digitan aquí (pieza → kg en texto). */
  nuevas: Partial<Record<CanalPiezaTipo, string>>;
}

const num = (n: number | null) => (n == null ? '' : String(n));
const filaDe = (a: AnimalCanalEdicion): FilaAnimal => ({
  pepKg: num(a.pepKg),
  pielKg: num(a.pielKg),
  especie: a.canalAnimalTipo ?? '',
  canalTipo: a.canalTipo ?? '',
  conCola: a.conCola == null ? '' : a.conCola ? 'si' : 'no',
  expendio: a.expendio ?? '',
  piezas: Object.fromEntries(a.piezas.map((p) => [p.id, { pesoKg: num(p.pesoKg), pecfKg: num(p.pecfKg), pieza: p.pieza, destino: p.destino ?? '', bodegaId: p.bodegaId ?? (p.bodega ? '__actual__' : ''), cava: p.cava ?? '', observaciones: p.observaciones ?? '' }])),
  nuevas: {},
});
const aNumero = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return s.trim() === '' || !Number.isFinite(n) ? null : n;
};

/** Cambios de un animal frente a lo cargado; null si no cambió nada o hay un número inválido. */
function cambiosDe(a: AnimalCanalEdicion, f: FilaAnimal): { cambio: CambioAnimal | null; invalido: boolean; celdas: number } {
  const o = filaDe(a);
  const c: CambioAnimal = { eventoId: a.eventoId };
  let invalido = false;
  let celdas = 0;
  const numero = (texto: string, orig: string, min: number) => {
    if (texto === orig) return undefined;
    const n = aNumero(texto);
    if (n == null || n < min) {
      invalido = true;
      return undefined;
    }
    celdas++;
    return n;
  };
  const pep = numero(f.pepKg, o.pepKg, 0.01);
  if (pep != null) c.pepKg = pep;
  const piel = numero(f.pielKg, o.pielKg, 0);
  if (piel != null) c.pielKg = piel;
  if (f.especie && f.especie !== o.especie) {
    c.canalAnimalTipo = f.especie;
    celdas++;
  }
  if (f.canalTipo && f.canalTipo !== o.canalTipo) {
    c.canalTipo = f.canalTipo;
    celdas++;
  }
  if (f.conCola && f.conCola !== o.conCola) {
    c.conCola = f.conCola === 'si';
    celdas++;
  }
  if (f.expendio !== o.expendio) {
    c.expendio = f.expendio;
    celdas++;
  }
  const piezas: CambioPieza[] = [];
  for (const p of a.piezas) {
    const v = f.piezas[p.id];
    const ov = o.piezas[p.id];
    if (!v || !ov) continue;
    const cp: CambioPieza = { id: p.id };
    const peso = numero(v.pesoKg, ov.pesoKg, 0.01);
    if (peso != null) cp.pesoKg = peso;
    const pecf = numero(v.pecfKg, ov.pecfKg, 0.01);
    if (pecf != null) cp.pecfKg = pecf;
    if (v.pieza !== ov.pieza) {
      cp.pieza = v.pieza;
      celdas++;
    }
    for (const k of ['destino', 'cava', 'observaciones'] as const) {
      if (v[k] !== ov[k]) {
        cp[k] = v[k];
        celdas++;
      }
    }
    if (v.bodegaId !== ov.bodegaId && v.bodegaId !== '__actual__') {
      cp.bodegaId = v.bodegaId;
      celdas++;
    }
    if (Object.keys(cp).length > 1) piezas.push(cp);
  }
  if (piezas.length) c.piezas = piezas;
  const nuevas: { pieza: CanalPiezaTipo; pesoKg: number }[] = [];
  for (const [pieza, texto] of Object.entries(f.nuevas) as [CanalPiezaTipo, string][]) {
    if (!texto?.trim()) continue;
    const n = aNumero(texto);
    if (n == null || n <= 0) invalido = true;
    else {
      nuevas.push({ pieza, pesoKg: n });
      celdas++;
    }
  }
  if (nuevas.length) c.piezasNuevas = nuevas;
  return { cambio: celdas && !invalido ? c : null, invalido, celdas };
}

/** Avisos con lo que hay digitado (misma regla que el servidor). */
function avisosDe(a: AnimalCanalEdicion, f: FilaAnimal, r: RangosCanal): AvisoCanal[] {
  const avisos: AvisoCanal[] = [];
  const pep = aNumero(f.pepKg);
  const piel = aNumero(f.pielKg);
  const piezas = [
    ...a.piezas.map((p) => ({ pieza: f.piezas[p.id]?.pieza ?? p.pieza, kg: aNumero(f.piezas[p.id]?.pesoKg ?? '') ?? 0 })),
    ...(Object.entries(f.nuevas) as [CanalPiezaTipo, string][]).filter(([, t]) => aNumero(t ?? '') != null).map(([pieza, t]) => ({ pieza, kg: aNumero(t)! })),
  ];
  const canalKg = piezas.reduce((s, p) => s + p.kg, 0);
  const esperadas = piezasEsperadas(f.canalTipo);
  const faltan = esperadas.filter((pz) => !piezas.some((p) => p.pieza === pz));
  if (piezas.length && !f.canalTipo) avisos.push({ texto: 'Tiene piezas pesadas pero no tiene tipo de canal.', grave: true });
  if (faltan.length) avisos.push({ texto: `Falta pesar ${faltan.map((x) => PIEZA[x].toLowerCase()).join(' y ')}.`, grave: true });
  if (piezas.length && !f.especie) avisos.push({ texto: 'Sin especie (vaca, novillo…).', grave: false });
  if (pep != null && (pep < r.pepKg.min || pep > r.pepKg.max)) avisos.push({ texto: `PEP ${kgFmt.format(pep)} kg fuera de lo normal (${r.pepKg.min}–${r.pepKg.max}).`, grave: false });
  if (piezas.length && !faltan.length && (canalKg < r.canalKg.min || canalKg > r.canalKg.max)) avisos.push({ texto: `Canal ${kgFmt.format(canalKg)} kg fuera de lo normal (${r.canalKg.min}–${r.canalKg.max}).`, grave: false });
  if (pep && piezas.length && !faltan.length) {
    const rend = (canalKg / pep) * 100;
    if (rend < r.rendimiento.min || rend > r.rendimiento.max) avisos.push({ texto: `Rendimiento ${rend.toFixed(1)} % fuera de lo normal (${r.rendimiento.min}–${r.rendimiento.max} %).`, grave: rend < 35 || rend > 70 });
  }
  if (pep && piel) {
    const pct = (piel / pep) * 100;
    if (pct < r.pielPct.min || pct > r.pielPct.max) avisos.push({ texto: `Piel ${pct.toFixed(1)} % del PEP fuera de lo normal (${r.pielPct.min}–${r.pielPct.max} %).`, grave: false });
  }
  return avisos;
}

export function CanalCalienteListaPage() {
  return <ListaOrdenesPage modulo="Editar información canal caliente" titulo="Lista de órdenes de beneficio" icono={Beef} ruta="/recibo-materia-prima/editar-canal-caliente" para="canal" />;
}

/* ------------------------------------ Ficha ------------------------------------ */

export function EditarCanalCalientePage() {
  const { id } = useParams();
  const { user } = useAuth();
  const puede = usePuede('/recibo-materia-prima/editar-canal-caliente');
  const { data, isLoading, isError } = useCanalCalienteEdicion(id);
  const editar = useEditarCanalCaliente(id);
  const [filas, setFilas] = useState<Record<string, FilaAnimal>>({});
  const [motivo, setMotivo] = useState('');
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [masivo, setMasivo] = useState(false);
  const [pegar, setPegar] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [soloAvisos, setSoloAvisos] = useState(false);
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; hoja: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const tabla = useRef<HTMLTableElement>(null);

  const reiniciar = useCallback((d: CanalCalienteEdicion) => setFilas(Object.fromEntries(d.animales.map((a) => [a.eventoId, filaDe(a)]))), []);
  useEffect(() => {
    if (data) reiniciar(data);
  }, [data, reiniciar]);

  const resumen = useMemo(() => {
    if (!data) return { cambios: [] as CambioAnimal[], invalidos: 0, celdas: 0, avisos: new Map<string, AvisoCanal[]>() };
    let invalidos = 0;
    let celdas = 0;
    const cambios: CambioAnimal[] = [];
    const avisos = new Map<string, AvisoCanal[]>();
    for (const a of data.animales) {
      const f = filas[a.eventoId];
      if (!f) continue;
      const r = cambiosDe(a, f);
      if (r.invalido) invalidos++;
      if (r.cambio) cambios.push(r.cambio);
      celdas += r.celdas;
      avisos.set(a.eventoId, avisosDe(a, f, data.rangos));
    }
    return { cambios, invalidos, celdas, avisos };
  }, [data, filas]);

  const setAnimal = (eventoId: string, parche: Partial<FilaAnimal>) => setFilas((f) => ({ ...f, [eventoId]: { ...f[eventoId], ...parche } }));
  const setPieza = (eventoId: string, piezaId: string, parche: Partial<FilaPieza>) => setFilas((f) => ({ ...f, [eventoId]: { ...f[eventoId], piezas: { ...f[eventoId].piezas, [piezaId]: { ...f[eventoId].piezas[piezaId], ...parche } } } }));
  const setNueva = (eventoId: string, pieza: CanalPiezaTipo, texto: string) => setFilas((f) => ({ ...f, [eventoId]: { ...f[eventoId], nuevas: { ...f[eventoId].nuevas, [pieza]: texto } } }));
  const deshacer = () => {
    if (data) reiniciar(data);
    setMotivo('');
  };

  const guardar = async (confirmado = false) => {
    if (!resumen.cambios.length || resumen.invalidos) return;
    setError(null);
    setMensaje(null);
    setConfirmar(null);
    try {
      const r = await editar.mutateAsync({ animales: resumen.cambios, motivo: motivo.trim() || undefined, confirmado });
      const extra = [r.historico.length ? `histórico recalculado (${r.historico.join(', ')})` : '', r.tbbs.length ? `remisión TBB${r.tbbs.join(', TBB')}` : ''].filter(Boolean).join(' · ');
      setMensaje(`OB${r.reference}: ${r.cambios === 1 ? '1 cambio guardado' : `${r.cambios} cambios guardados`}${extra ? ` · ${extra}` : ''}.`);
      setMotivo('');
      setSeleccion(new Set());
    } catch (err) {
      const c = pideConfirmacion(err);
      if (c) setConfirmar(c);
      else setError(mensajeError(err, 'No se pudieron guardar los cambios.'));
    }
  };

  // Atajos: ↑ ↓ y Enter se mueven por la misma columna; como una hoja de cálculo.
  const alTeclear = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key) || !tabla.current) return;
    const actual = e.currentTarget;
    const col = actual.dataset.col;
    if (!col || actual.tagName === 'SELECT') return;
    const celdas = [...tabla.current.querySelectorAll<HTMLElement>(`[data-col="${col}"]`)].filter((x) => !(x as HTMLInputElement).disabled);
    const i = celdas.indexOf(actual);
    const destino = celdas[e.key === 'ArrowUp' ? i - 1 : i + 1];
    if (destino) {
      e.preventDefault();
      destino.focus();
      if (destino instanceof HTMLInputElement) destino.select();
    }
  };

  const animalesVisibles = useMemo(() => {
    if (!data) return [];
    const q = busqueda.trim().toUpperCase();
    return data.animales.filter((a) => {
      if (soloAvisos && !(resumen.avisos.get(a.eventoId)?.length ?? 0)) return false;
      if (!q) return true;
      return String(a.sequence) === q || String(a.turno) === q || a.codigo.includes(q) || a.piezas.some((p) => p.precinto.toUpperCase().includes(q)) || (filas[a.eventoId]?.especie ?? '').toUpperCase().includes(q);
    });
  }, [data, busqueda, soloAvisos, resumen.avisos, filas]);

  const toggleSel = (eventoId: string) =>
    setSeleccion((s) => {
      const n = new Set(s);
      if (n.has(eventoId)) n.delete(eventoId);
      else n.add(eventoId);
      return n;
    });
  const todosSel = animalesVisibles.length > 0 && animalesVisibles.every((a) => seleccion.has(a.eventoId));
  const toggleTodos = () => setSeleccion(todosSel ? new Set() : new Set(animalesVisibles.map((a) => a.eventoId)));

  const aplicarMasivo = (campo: 'especie' | 'canalTipo' | 'conCola' | 'expendio' | 'destino' | 'bodegaId' | 'cava', valor: string) => {
    const ids = seleccion.size ? [...seleccion] : animalesVisibles.map((a) => a.eventoId);
    setFilas((f) => {
      const n = { ...f };
      for (const id of ids) {
        const fila = n[id];
        if (!fila) continue;
        if (campo === 'especie' || campo === 'canalTipo' || campo === 'conCola' || campo === 'expendio') n[id] = { ...fila, [campo]: valor } as FilaAnimal;
        else n[id] = { ...fila, piezas: Object.fromEntries(Object.entries(fila.piezas).map(([pid, p]) => [pid, { ...p, [campo]: valor }])) };
      }
      return n;
    });
    setMasivo(false);
  };

  const aplicarPegado = (cambios: { eventoId: string; parche?: Partial<FilaAnimal>; piezas?: { id: string; parche: Partial<FilaPieza> }[] }[]) => {
    setFilas((f) => {
      const n = { ...f };
      for (const c of cambios) {
        const fila = n[c.eventoId];
        if (!fila) continue;
        const piezas = { ...fila.piezas };
        for (const p of c.piezas ?? []) piezas[p.id] = { ...piezas[p.id], ...p.parche };
        n[c.eventoId] = { ...fila, ...c.parche, piezas };
      }
      return n;
    });
    setPegar(false);
  };

  const cerrarDocumento = () => {
    setDocumento((d) => {
      if (d) URL.revokeObjectURL(d.url);
      return null;
    });
    setGenerando(false);
  };
  const exportar = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const cols = 17;
      const { filas: hf, fila, vacia, lbl, pie } = constructorHoja(cols);
      fila({ valor: '', span: 2, rowSpan: 4, logo: true }, { valor: 'AGROPECUARIA SANTA CRUZ LTDA', span: cols - 4, bold: true }, { valor: '', span: 2, rowSpan: 4 });
      fila({ valor: 'NIT. 830.505.537-2', span: cols - 4, bold: true });
      fila({ valor: 'KM 3 VÍA ORIENTAL TEL. 3766701', span: cols - 4, bold: true });
      fila({ valor: 'MALAMBO - ATLÁNTICO', span: cols - 4, bold: true });
      fila(lbl(`CANAL CALIENTE · OB${data.reference}`, { span: cols, size: 14 }));
      fila(lbl('FECHA', { span: 2 }), { valor: fmtFecha(data.date), span: 2 }, lbl('CLIENTE', { span: 2 }), { valor: data.cliente, span: 5, align: 'left' }, lbl('GUÍA', { span: 2 }), { valor: data.guias.join(' / '), span: 4 });
      vacia();
      fila(...['No.', 'CÓDIGO', 'TURNO', 'ESPECIE', 'TIPO CANAL', 'COLA', 'PEP (kg)', 'PIEL (kg)', 'PIEZA', 'PRECINTO', 'PEC (kg)', 'PEF (kg)', 'DESTINO', 'BODEGA', 'CAVA', 'OBSERVACIÓN', 'RND %'].map((h) => lbl(h)));
      for (const a of data.animales) {
        const piezas: (PiezaCanalEdicion | null)[] = a.piezas.length ? a.piezas : [null];
        piezas.forEach((p) => fila({ valor: a.sequence }, { valor: a.codigo }, { valor: a.turno }, { valor: a.canalAnimalTipo ? ESPECIE[a.canalAnimalTipo] : '—' }, { valor: a.canalTipo ? CANAL_TIPO[a.canalTipo] : '—' }, { valor: a.conCola == null ? '—' : a.conCola ? 'Con cola' : 'Sin cola' }, { valor: a.pepKg, fmt: '#,##0.0' }, { valor: a.pielKg, fmt: '#,##0.0' }, { valor: p ? PIEZA[p.pieza] : 'Sin pesar' }, { valor: p?.precinto ?? '—' }, { valor: p?.pesoKg ?? null, fmt: '#,##0.0' }, { valor: p?.pecfKg ?? null, fmt: '#,##0.0' }, { valor: p?.destino ?? '—' }, { valor: p?.bodega ?? '—', align: 'left' }, { valor: p?.cava ?? '—' }, { valor: p?.observaciones ?? '', align: 'left' }, { valor: a.rendimiento, fmt: '0.0' }));
      }
      fila(lbl(`TOTALES · ${data.animales.length} ANIMALES`, { span: 6, align: 'right' }), { valor: data.kgPie, fmt: '#,##0.0', bold: true }, { valor: data.kgPiel, fmt: '#,##0.0', bold: true }, { valor: '', span: 2 }, { valor: data.canal.kg, fmt: '#,##0.0', bold: true }, { valor: '', span: 5 }, { valor: data.rendimiento, fmt: '0.0', bold: true });
      pie(user?.fullName ?? '');
      const hoja: HojaSacrificio = { nombre: `canal-caliente-OB${data.reference}.xlsx`, anchos: [5, 10, 6, 10, 20, 9, 9, 9, 14, 11, 9, 9, 14, 28, 14, 30, 7], filas: hf, horizontal: true, pestana: `OB${data.reference}` };
      const r = await escribirXlsx(hoja);
      setDocumento({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `Canal caliente OB${data.reference} · Excel` });
    } finally {
      setGenerando(false);
    }
  };

  const precintos = useMemo<DatosPrecinto[]>(() => {
    if (!data) return [];
    const [y, m, d] = data.date.split('-');
    const ids = seleccion.size ? seleccion : new Set(data.animales.map((a) => a.eventoId));
    return data.animales
      .filter((a) => ids.has(a.eventoId) && a.canalTipo)
      .flatMap((a) => a.piezas.map((p) => ({ fechaSacrificio: `${d}/${m}/${y}`, lote: data.reference, guia: data.guias.join(', ') || '—', expendio: a.expendio ?? '', cliente: data.cliente, tipoAnimal: a.canalAnimalTipo ? ESPECIE[a.canalAnimalTipo].toUpperCase() : '—', ref: a.turno, turno: a.turno, pesoKg: p.pesoKg, canalTipo: a.canalTipo!, pieza: p.pieza, codigo: p.precinto })));
  }, [data, seleccion]);
  const imprimirPrecintos = () => {
    document.body.classList.add('imprimir-precinto');
    const limpiar = () => {
      document.body.classList.remove('imprimir-precinto');
      window.removeEventListener('afterprint', limpiar);
    };
    window.addEventListener('afterprint', limpiar);
    setTimeout(() => window.print(), 50);
  };

  const celda = 'h-8 w-full rounded-md border border-input bg-card px-2 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';
  const cambiada = 'border-primary bg-primary/5';
  const bodegasPorCliente = useMemo(() => {
    const m = new Map<string, { id: string; nombre: string; code: number }[]>();
    for (const b of data?.opciones.bodegas ?? []) m.set(b.cliente, [...(m.get(b.cliente) ?? []), b]);
    return [...m.entries()];
  }, [data]);

  let filaVisual = 0;

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={documento} cargando={generando} titulo={documento?.titulo ?? 'Generando Excel…'} contenido={documento ? <VistaHoja hoja={documento.hoja} /> : undefined} onCerrar={cerrarDocumento} />
      <PrecintosParaImprimir datos={precintos} />
      <Cabecera data={data ?? null} />

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}

      {data && (
        <>
          <Ficha data={data} avisosAhora={[...resumen.avisos.values()].reduce((s, a) => s + a.length, 0)} />

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="No., turno, código, precinto…" className={cn(celda, 'w-56 pl-8')} aria-label="Buscar animal" />
              </div>
              <label className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={soloAvisos} onChange={(e) => setSoloAvisos(e.target.checked)} /> Solo con avisos
              </label>
              <span className="text-xs text-muted-foreground">
                {seleccion.size ? `${seleccion.size} seleccionados` : `${animalesVisibles.length} animales`}
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <Button type="button" variant="outline" size="sm" onClick={() => setMasivo(true)} title="Cambiar especie, destino, bodega o cava a varios animales de una vez">
                  <Wand2 /> Aplicar a {seleccion.size ? 'seleccionados' : 'todos'}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setPegar(true)} title="Pegar columnas copiadas de Excel (No. y PEC, PEP, piel…)">
                  <ClipboardPaste /> Pegar desde Excel
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => void exportar()} disabled={generando}>
                  <FileSpreadsheet /> Excel
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={imprimirPrecintos} disabled={!precintos.length} title={seleccion.size ? 'Reimprime los precintos de los seleccionados' : 'Reimprime todos los precintos de la OB'}>
                  <Printer /> Precintos
                </Button>
              </div>
            </div>
            {data.animales.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted-foreground">Esta orden aún no tiene animales sacrificados; no hay canales que editar.</p>
            ) : (
              <div className="scrollbar-app overflow-x-auto">
                <table ref={tabla} className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
                      <th>
                        <input type="checkbox" checked={todosSel} onChange={toggleTodos} aria-label="Seleccionar todos" />
                      </th>
                      <th>No.</th>
                      <th>Código</th>
                      <th>Turno</th>
                      <th>Especie</th>
                      <th>Tipo canal</th>
                      <th>Cola</th>
                      <th className="w-24">PEP (kg)</th>
                      <th className="w-24">Piel (kg)</th>
                      <th>Pieza</th>
                      <th className="w-24">PEC (kg)</th>
                      <th className="w-28">PEF (kg)</th>
                      <th className="w-36">Destino</th>
                      <th className="w-48">Bodega</th>
                      <th className="w-32">Cava</th>
                      <th className="w-36">Expendio</th>
                      <th className="min-w-44">Observación</th>
                      <th>Rend.</th>
                      <th>Avisos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {animalesVisibles.map((a) => {
                      const f = filas[a.eventoId];
                      if (!f) return null;
                      const o = filaDe(a);
                      const avisos = resumen.avisos.get(a.eventoId) ?? [];
                      const faltantes = piezasEsperadas(f.canalTipo).filter((pz) => !a.piezas.some((p) => (f.piezas[p.id]?.pieza ?? p.pieza) === pz));
                      const filasPiezas: ({ tipo: 'pieza'; p: PiezaCanalEdicion } | { tipo: 'nueva'; pieza: CanalPiezaTipo } | { tipo: 'vacia' })[] = [...a.piezas.map((p) => ({ tipo: 'pieza' as const, p })), ...faltantes.map((pieza) => ({ tipo: 'nueva' as const, pieza }))];
                      if (!filasPiezas.length) filasPiezas.push({ tipo: 'vacia' });
                      const span = filasPiezas.length;
                      const pep = aNumero(f.pepKg);
                      const canalKg = a.piezas.reduce((s, p) => s + (aNumero(f.piezas[p.id]?.pesoKg ?? '') ?? 0), 0) + Object.values(f.nuevas).reduce((s, t) => s + (aNumero(t ?? '') ?? 0), 0);
                      const rend = pep && canalKg ? (canalKg / pep) * 100 : null;
                      const sel = seleccion.has(a.eventoId);
                      return filasPiezas.map((fp, k) => {
                        const r = filaVisual++;
                        return (
                          <tr key={fp.tipo === 'pieza' ? fp.p.id : `${a.eventoId}-${fp.tipo}-${k}`} data-row={r} className={cn('[&>td]:px-2 [&>td]:py-1.5 [&>td]:align-middle', k > 0 && 'border-t-0', sel && 'bg-primary/5')}>
                            {k === 0 && (
                              <>
                                <td rowSpan={span}>
                                  <input type="checkbox" checked={sel} onChange={() => toggleSel(a.eventoId)} aria-label={`Seleccionar animal ${a.sequence}`} />
                                </td>
                                <td rowSpan={span} className="tabular-nums font-semibold">
                                  {a.sequence}
                                </td>
                                <td rowSpan={span} className="font-mono text-xs">
                                  <Link to={`/recibo-materia-prima/consultar-animal?codigo=${a.codigo}`} className="hover:underline" title="Trazabilidad del animal">
                                    {a.codigo}
                                  </Link>
                                </td>
                                <td rowSpan={span} className="tabular-nums">
                                  {a.turno}
                                </td>
                                <td rowSpan={span}>
                                  <select value={f.especie} onChange={(e) => setAnimal(a.eventoId, { especie: e.target.value as CanalAnimalTipo | '' })} data-col="especie" className={cn(celda, 'w-28', f.especie !== o.especie && cambiada)} aria-label={`Especie animal ${a.sequence}`}>
                                    {!f.especie && <option value="">—</option>}
                                    {data.opciones.especies.map((t) => (
                                      <option key={t} value={t}>
                                        {ESPECIE[t]}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td rowSpan={span}>
                                  <select value={f.canalTipo} onChange={(e) => setAnimal(a.eventoId, { canalTipo: e.target.value as CanalTipo | '', nuevas: {} })} disabled={a.piezas.some((p) => p.despachada)} title={a.piezas.some((p) => p.despachada) ? 'Tiene piezas despachadas' : 'Canal completa o media canal'} className={cn(celda, 'w-40', f.canalTipo !== o.canalTipo && cambiada)} aria-label={`Tipo de canal animal ${a.sequence}`}>
                                    {!f.canalTipo && <option value="">—</option>}
                                    {data.opciones.canalTipos.map((t) => (
                                      <option key={t} value={t}>
                                        {CANAL_TIPO[t]}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td rowSpan={span}>
                                  <select value={f.conCola} onChange={(e) => setAnimal(a.eventoId, { conCola: e.target.value as FilaAnimal['conCola'] })} disabled={!esMedia(f.canalTipo)} className={cn(celda, 'w-24', f.conCola !== o.conCola && cambiada)} aria-label={`Cola animal ${a.sequence}`}>
                                    <option value="">—</option>
                                    <option value="si">Con cola</option>
                                    <option value="no">Sin cola</option>
                                  </select>
                                </td>
                                <td rowSpan={span}>
                                  <input value={f.pepKg} onChange={(e) => setAnimal(a.eventoId, { pepKg: e.target.value })} onKeyDown={alTeclear} data-col="pep" inputMode="decimal" disabled={!a.pieId} title={a.pieId ? (a.promediado ? 'Pesado por lote (promediado)' : undefined) : 'Sin registro en Peso en Pie'} className={cn(celda, 'text-right', f.pepKg !== o.pepKg && cambiada)} aria-label={`PEP animal ${a.sequence}`} />
                                </td>
                                <td rowSpan={span}>
                                  <input value={f.pielKg} onChange={(e) => setAnimal(a.eventoId, { pielKg: e.target.value })} onKeyDown={alTeclear} data-col="piel" inputMode="decimal" className={cn(celda, 'text-right', f.pielKg !== o.pielKg && cambiada)} aria-label={`Piel animal ${a.sequence}`} />
                                </td>
                              </>
                            )}
                            {fp.tipo === 'pieza' ? (
                              (() => {
                                const p = fp.p;
                                const v = f.piezas[p.id];
                                const ov = o.piezas[p.id];
                                const bloqueada = p.despachada;
                                const bodegaActual = v.bodegaId === '__actual__';
                                return (
                                  <>
                                    <td className="whitespace-nowrap text-xs">
                                      {esMedia(f.canalTipo) && !bloqueada ? (
                                        <select value={v.pieza} onChange={(e) => setPieza(a.eventoId, p.id, { pieza: e.target.value as CanalPiezaTipo })} className={cn(celda, 'w-28', v.pieza !== ov.pieza && cambiada)} aria-label={`Pieza animal ${a.sequence}`} title="CIZQ ↔ CDER; si la otra mitad ya está pesada se intercambian">
                                          <option value="cizq">Media izq.</option>
                                          <option value="cder">Media der.</option>
                                        </select>
                                      ) : (
                                        <span title={p.precinto}>{PIEZA[v.pieza]}</span>
                                      )}
                                      <div className="font-mono text-[10px] text-muted-foreground">{p.precinto}</div>
                                    </td>
                                    <td>
                                      <input value={v.pesoKg} onChange={(e) => setPieza(a.eventoId, p.id, { pesoKg: e.target.value })} onKeyDown={alTeclear} data-col="pec" inputMode="decimal" disabled={bloqueada} title={bloqueada ? `Ya salió en ${p.ordenDespacho}; el peso en caliente no se cambia` : undefined} className={cn(celda, 'text-right', v.pesoKg !== ov.pesoKg && cambiada)} aria-label={`PEC ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                    </td>
                                    <td>
                                      <input value={v.pecfKg} onChange={(e) => setPieza(a.eventoId, p.id, { pecfKg: e.target.value })} onKeyDown={alTeclear} data-col="pef" inputMode="decimal" disabled={!p.despachada || !puede('editar')} placeholder={p.despachada ? '' : 'Sin despachar'} title={p.despachada ? (puede('editar') ? `Peso de despacho en ${p.ordenDespacho} (exige motivo)` : 'No tienes permiso para corregir piezas despachadas') : 'Se toma al despachar la pieza'} className={cn(celda, 'text-right', v.pecfKg !== ov.pecfKg && cambiada)} aria-label={`PEF ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                    </td>
                                    <td>
                                      <input value={v.destino} onChange={(e) => setPieza(a.eventoId, p.id, { destino: e.target.value.toUpperCase() })} onKeyDown={alTeclear} data-col="destino" list="cc-destinos" className={cn(celda, v.destino !== ov.destino && cambiada)} aria-label={`Destino ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                    </td>
                                    <td>
                                      <select value={v.bodegaId} onChange={(e) => setPieza(a.eventoId, p.id, { bodegaId: e.target.value })} disabled={bloqueada} title={bloqueada ? 'Pieza despachada' : 'Cambiar de bodega genera una remisión TBB'} className={cn(celda, v.bodegaId !== ov.bodegaId && cambiada)} aria-label={`Bodega ${PIEZA[p.pieza]} animal ${a.sequence}`}>
                                        <option value="">— sin bodega —</option>
                                        {bodegaActual && <option value="__actual__">{p.bodega} (no está en el catálogo)</option>}
                                        {bodegasPorCliente.map(([cliente, bs]) => (
                                          <optgroup key={cliente} label={cliente}>
                                            {bs.map((b) => (
                                              <option key={b.id} value={b.id}>
                                                {b.code} · {b.nombre}
                                              </option>
                                            ))}
                                          </optgroup>
                                        ))}
                                      </select>
                                    </td>
                                    <td>
                                      <select value={v.cava} onChange={(e) => setPieza(a.eventoId, p.id, { cava: e.target.value })} disabled={bloqueada} title={bloqueada ? 'Pieza despachada' : 'Cambiar de cava deja un traslado'} className={cn(celda, v.cava !== ov.cava && cambiada)} aria-label={`Cava ${PIEZA[p.pieza]} animal ${a.sequence}`}>
                                        <option value="">—</option>
                                        {!data.opciones.cavas.includes(v.cava) && v.cava && <option value={v.cava}>{v.cava}</option>}
                                        {data.opciones.cavas.map((c) => (
                                          <option key={c} value={c}>
                                            {c}
                                          </option>
                                        ))}
                                      </select>
                                    </td>
                                    {k === 0 && (
                                      <td rowSpan={span}>
                                        <input value={f.expendio} onChange={(e) => setAnimal(a.eventoId, { expendio: e.target.value.toUpperCase() })} onKeyDown={alTeclear} data-col="expendio" list="cc-expendios" className={cn(celda, f.expendio !== o.expendio && cambiada)} aria-label={`Expendio animal ${a.sequence}`} />
                                      </td>
                                    )}
                                    <td>
                                      <input value={v.observaciones} onChange={(e) => setPieza(a.eventoId, p.id, { observaciones: e.target.value })} onKeyDown={alTeclear} data-col="obs" className={cn(celda, v.observaciones !== ov.observaciones && cambiada)} aria-label={`Observación ${PIEZA[p.pieza]} animal ${a.sequence}`} />
                                    </td>
                                  </>
                                );
                              })()
                            ) : fp.tipo === 'nueva' ? (
                              <>
                                <td className="whitespace-nowrap text-xs text-amber-800">{PIEZA[fp.pieza]} · sin pesar</td>
                                <td>
                                  <input value={f.nuevas[fp.pieza] ?? ''} onChange={(e) => setNueva(a.eventoId, fp.pieza, e.target.value)} onKeyDown={alTeclear} data-col="pec" inputMode="decimal" placeholder="kg" title="Digita el peso de la pieza que faltó pesar en planta" className={cn(celda, 'text-right border-amber-400', (f.nuevas[fp.pieza] ?? '') !== '' && cambiada)} aria-label={`Peso nueva ${PIEZA[fp.pieza]} animal ${a.sequence}`} />
                                </td>
                                <td colSpan={k === 0 ? 6 : 5} className="text-xs text-muted-foreground">
                                  Se crea con el turno, bodega y cava de la otra pieza.
                                </td>
                              </>
                            ) : (
                              <td colSpan={8} className="text-xs text-muted-foreground">
                                Canal sin pesar en Canal Caliente{f.canalTipo ? '' : ' · elige el tipo de canal para poder digitar sus piezas'}.
                              </td>
                            )}
                            {k === 0 && (
                              <>
                                <td rowSpan={span} className={cn('tabular-nums text-xs', rend != null && (rend < data.rangos.rendimiento.min || rend > data.rangos.rendimiento.max) && 'font-semibold text-amber-800')}>
                                  {rend == null ? '—' : `${rend.toFixed(1)} %`}
                                </td>
                                <td rowSpan={span}>
                                  {avisos.length > 0 && (
                                    <span title={avisos.map((x) => x.texto).join('\n')} className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', avisos.some((x) => x.grave) ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')}>
                                      <AlertTriangle className="size-3" /> {avisos.length}
                                    </span>
                                  )}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      });
                    })}
                  </tbody>
                </table>
                <datalist id="cc-destinos">
                  {data.opciones.destinos.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
                <datalist id="cc-expendios">
                  {data.opciones.expendios.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
            )}
          </Card>

          <Card className="flex flex-col gap-3 p-4">
            <label className="text-xs text-muted-foreground">
              Motivo del cambio (obligatorio para cambios mayores al {data.rangos.cambioGrandePct} % y para piezas despachadas; queda en la bitácora)
              <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej. la báscula marcó mal, se digitó al revés…" className={cn(celda, 'mt-1')} aria-label="Motivo del cambio" />
            </label>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button type="button" variant="outline" onClick={deshacer} disabled={!resumen.celdas && !resumen.invalidos}>
                <RotateCcw /> Deshacer
              </Button>
              <Button type="button" size="lg" onClick={() => void guardar()} disabled={!resumen.cambios.length || resumen.invalidos > 0 || editar.isPending} className="h-12 px-6">
                {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
                {resumen.celdas ? `Guardar ${fmtEntero(resumen.celdas)} ${resumen.celdas === 1 ? 'cambio' : 'cambios'}` : 'Guardar'}
              </Button>
            </div>
            {data.cerradaCanal && resumen.celdas > 0 && <p className="text-center text-xs text-amber-800">Esta OB ya está cerrada en Canal Caliente: al guardar se pedirá confirmación.</p>}
            {resumen.invalidos > 0 && <p className="text-center text-xs text-destructive">Hay valores no numéricos o fuera de rango; corrígelos para poder guardar.</p>}
            {error && (
              <p role="alert" className="text-center text-sm text-destructive">
                {error}
              </p>
            )}
            {mensaje && (
              <p role="status" className="text-center text-sm font-medium text-primary">
                {mensaje}
              </p>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Correcciones data={data} />
            <Bitacora data={data} />
          </div>
        </>
      )}

      {confirmar && (
        <Dialogo titulo="Confirmar cambios" onCerrar={() => setConfirmar(null)}>
          <p className="text-sm">{confirmar}</p>
          {!motivo.trim() && <p className="mt-2 text-xs text-amber-800">Escribe el motivo antes de confirmar.</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmar(null)}>
              Cancelar
            </Button>
            <Button type="button" onClick={() => void guardar(true)} disabled={editar.isPending}>
              <CheckSquare /> Confirmar y guardar
            </Button>
          </div>
        </Dialogo>
      )}
      {masivo && data && <Masivo data={data} n={seleccion.size || animalesVisibles.length} bodegasPorCliente={bodegasPorCliente} onAplicar={aplicarMasivo} onCerrar={() => setMasivo(false)} />}
      {pegar && data && <PegarExcel data={data} filas={filas} onAplicar={aplicarPegado} onCerrar={() => setPegar(false)} />}
    </div>
  );
}

/* ---------------------------------- Partes ---------------------------------- */

function Cabecera({ data }: { data: CanalCalienteEdicion | null }) {
  const estado = data ? ESTADO_REAL[data.estadoReal] : null;
  return (
    <header className="flex flex-wrap items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
        <Beef className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted-foreground">
          <Link to="/recibo-materia-prima/editar-canal-caliente" className="hover:underline">
            Editar información canal caliente
          </Link>
        </p>
        <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
          {data ? `OB${data.reference}` : 'Orden'}
          {estado && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', estado.clase)}>{estado.texto}</span>}
          {data && (
            <span className="text-base font-normal text-muted-foreground">
              {data.cliente} · {fmtFecha(data.date)}
            </span>
          )}
        </h1>
      </div>
      {data && (
        <div role="toolbar" className="flex flex-wrap items-center gap-1">
          <Link to={data.anterior ? `/recibo-materia-prima/editar-canal-caliente/${data.anterior.id}` : '#'} aria-disabled={!data.anterior} title={data.anterior ? `OB${data.anterior.reference}` : 'No hay anterior'} className={cn(botonIcono, !data.anterior && 'pointer-events-none opacity-30')}>
            <ChevronLeft className="size-5" />
          </Link>
          <Link to={data.siguiente ? `/recibo-materia-prima/editar-canal-caliente/${data.siguiente.id}` : '#'} aria-disabled={!data.siguiente} title={data.siguiente ? `OB${data.siguiente.reference}` : 'No hay siguiente'} className={cn(botonIcono, !data.siguiente && 'pointer-events-none opacity-30')}>
            <ChevronRight className="size-5" />
          </Link>
          <span className="mx-1 h-6 w-px bg-border" />
          <Link to={`/recibo-materia-prima/informe-sacrificio/${data.reference}`} title="Informe de sacrificio" className={botonIcono}>
            <FileText className="size-5" />
          </Link>
          <Link to={`/recibo-materia-prima/editar/${data.id}`} title="Editar información de la orden" className={botonIcono}>
            <SquarePen className="size-5" />
          </Link>
          <Link to={`/recibo-materia-prima/consultar-animal?codigo=OB${data.reference}`} title="Animales de la OB en Consultar por número de animal" className={botonIcono}>
            <Search className="size-5" />
          </Link>
          <Link to="/recibo-materia-prima/editar-canal-caliente" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
            <CircleX className="size-6" />
          </Link>
        </div>
      )}
    </header>
  );
}

function Ficha({ data, avisosAhora }: { data: CanalCalienteEdicion; avisosAhora: number }) {
  const Dato = ({ titulo, valor, sub, destacado }: { titulo: string; valor: string; sub?: string; destacado?: boolean }) => (
    <div className="rounded-lg border border-border px-3 py-2">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</div>
      <div className={cn('mt-0.5 text-lg font-bold tabular-nums', destacado && 'text-primary')}>{valor}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
  const kgCanal = data.canal.kg;
  return (
    <Card className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-7">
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
          Box {hora(data.box.primera)} – {hora(data.box.ultima)} · canal {data.canal.cerradaAt ? `cerrada ${hora(data.canal.cerradaAt)}` : data.canal.n ? 'en proceso' : 'pendiente'}
        </div>
      </div>
      <Dato titulo="Animales" valor={`${data.canal.n}/${data.animalCount}`} sub={`${data.piezas.total} piezas · ${data.piezas.despachadas} despachadas`} />
      <Dato titulo="Kg pie" valor={data.kgPie ? kgFmt.format(data.kgPie) : '—'} sub={data.kgPie && data.animalCount ? `prom. ${kgFmt.format(data.kgPie / data.animalCount)} kg` : undefined} />
      <Dato titulo="Kg piel" valor={data.kgPiel ? kgFmt.format(data.kgPiel) : '—'} sub={data.kgPiel && data.kgPie ? `${((data.kgPiel / data.kgPie) * 100).toFixed(1)} % del pie` : undefined} />
      <Dato titulo="Kg canal" valor={kgCanal ? kgFmt.format(kgCanal) : '—'} sub={kgCanal && data.canal.n ? `prom. ${kgFmt.format(kgCanal / data.canal.n)} kg` : undefined} />
      <div className="rounded-lg border border-border px-3 py-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Rendimiento</div>
        <div className="mt-0.5 text-lg font-bold tabular-nums text-primary">{data.rendimiento == null ? '—' : `${data.rendimiento.toFixed(1)} %`}</div>
        <div className={cn('text-[11px]', avisosAhora ? 'font-semibold text-amber-800' : 'text-muted-foreground')}>{avisosAhora ? `${avisosAhora} ${avisosAhora === 1 ? 'aviso' : 'avisos'}` : 'sin avisos'}</div>
      </div>
    </Card>
  );
}

function Correcciones({ data }: { data: CanalCalienteEdicion }) {
  const [todas, setTodas] = useState(false);
  const lista = todas ? data.correcciones : data.correcciones.slice(0, 12);
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <SquarePen className="size-4 text-primary" /> Correcciones <span className="text-xs font-normal text-muted-foreground">({data.correcciones.length})</span>
      </h2>
      {!data.correcciones.length ? (
        <p className="mt-2 text-xs text-muted-foreground">Ninguna canal de esta orden ha sido corregida.</p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-border text-xs">
            {lista.map((c, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5">
                <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{fechaHora(c.fecha)}</span>
                <span className="font-medium">{c.usuario}</span>
                <span className="rounded bg-muted px-1.5 text-[10px] font-semibold uppercase">animal {c.animal}</span>
                <span>
                  {c.que}: {c.antes ?? '—'} → <b>{c.despues ?? '—'}</b>
                </span>
                {c.motivo && <span className="basis-full pl-[6.5rem] italic text-muted-foreground">“{c.motivo}”</span>}
              </li>
            ))}
          </ul>
          {data.correcciones.length > 12 && (
            <button type="button" onClick={() => setTodas((t) => !t)} className="mt-2 text-xs text-primary hover:underline">
              {todas ? 'Ver menos' : `Ver las ${data.correcciones.length}`}
            </button>
          )}
        </>
      )}
    </Card>
  );
}

function Bitacora({ data }: { data: CanalCalienteEdicion }) {
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <History className="size-4 text-primary" /> Bitácora de la orden
      </h2>
      {!data.bitacora.length ? (
        <p className="mt-2 text-xs text-muted-foreground">Sin anotaciones (la orden se abrió antes de que existiera la bitácora).</p>
      ) : (
        <ul className="mt-2 divide-y divide-border text-xs">
          {data.bitacora.map((e) => (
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

function Dialogo({ titulo, children, onCerrar, ancho = 'max-w-md' }: { titulo: string; children: React.ReactNode; onCerrar: () => void; ancho?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCerrar]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div role="dialog" aria-modal aria-label={titulo} className={cn('w-full rounded-xl border border-border bg-card p-5 shadow-xl', ancho)}>
        <h2 className="mb-3 text-base font-semibold">{titulo}</h2>
        {children}
      </div>
    </div>
  );
}

function Masivo({ data, n, bodegasPorCliente, onAplicar, onCerrar }: { data: CanalCalienteEdicion; n: number; bodegasPorCliente: [string, { id: string; nombre: string; code: number }[]][]; onAplicar: (campo: 'especie' | 'canalTipo' | 'conCola' | 'expendio' | 'destino' | 'bodegaId' | 'cava', valor: string) => void; onCerrar: () => void }) {
  const [campo, setCampo] = useState<'especie' | 'canalTipo' | 'conCola' | 'expendio' | 'destino' | 'bodegaId' | 'cava'>('especie');
  const [valor, setValor] = useState('');
  const sel = 'h-9 w-full rounded-md border border-input bg-card px-2 text-sm';
  return (
    <Dialogo titulo={`Aplicar a ${n} ${n === 1 ? 'animal' : 'animales'}`} onCerrar={onCerrar}>
      <div className="grid gap-3">
        <label className="text-xs text-muted-foreground">
          Campo
          <select
            value={campo}
            onChange={(e) => {
              setCampo(e.target.value as typeof campo);
              setValor('');
            }}
            className={cn(sel, 'mt-1')}
          >
            <option value="especie">Especie</option>
            <option value="canalTipo">Tipo de canal</option>
            <option value="conCola">Con / sin cola</option>
            <option value="expendio">Expendio</option>
            <option value="destino">Destino (todas las piezas)</option>
            <option value="bodegaId">Bodega (todas las piezas)</option>
            <option value="cava">Cava (todas las piezas)</option>
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          Valor
          {campo === 'especie' ? (
            <select value={valor} onChange={(e) => setValor(e.target.value)} className={cn(sel, 'mt-1')}>
              <option value="">—</option>
              {data.opciones.especies.map((t) => (
                <option key={t} value={t}>
                  {ESPECIE[t]}
                </option>
              ))}
            </select>
          ) : campo === 'canalTipo' ? (
            <select value={valor} onChange={(e) => setValor(e.target.value)} className={cn(sel, 'mt-1')}>
              <option value="">—</option>
              {data.opciones.canalTipos.map((t) => (
                <option key={t} value={t}>
                  {CANAL_TIPO[t]}
                </option>
              ))}
            </select>
          ) : campo === 'conCola' ? (
            <select value={valor} onChange={(e) => setValor(e.target.value)} className={cn(sel, 'mt-1')}>
              <option value="">—</option>
              <option value="si">Con cola</option>
              <option value="no">Sin cola</option>
            </select>
          ) : campo === 'bodegaId' ? (
            <select value={valor} onChange={(e) => setValor(e.target.value)} className={cn(sel, 'mt-1')}>
              <option value="">— sin bodega —</option>
              {bodegasPorCliente.map(([cliente, bs]) => (
                <optgroup key={cliente} label={cliente}>
                  {bs.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.nombre}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          ) : campo === 'cava' ? (
            <select value={valor} onChange={(e) => setValor(e.target.value)} className={cn(sel, 'mt-1')}>
              <option value="">—</option>
              {data.opciones.cavas.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : (
            <input value={valor} onChange={(e) => setValor(e.target.value.toUpperCase())} list={campo === 'destino' ? 'cc-destinos' : 'cc-expendios'} className={cn(sel, 'mt-1')} autoFocus />
          )}
        </label>
        <p className="text-xs text-muted-foreground">Solo cambia las celdas en pantalla; nada se guarda hasta que pulses “Guardar”. Las piezas despachadas no se tocan al guardar.</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => onAplicar(campo, valor)} disabled={!valor && campo !== 'expendio' && campo !== 'destino'}>
            <Wand2 /> Aplicar
          </Button>
        </div>
      </div>
    </Dialogo>
  );
}

/** Pegar columnas de Excel: "No. ⇥ PEC" o con encabezado (No./TURNO/CÓDIGO, PEP, PIEL, PEC, PEF, PIEZA, DESTINO, CAVA, OBSERVACIÓN). */
function PegarExcel({ data, filas, onAplicar, onCerrar }: { data: CanalCalienteEdicion; filas: Record<string, FilaAnimal>; onAplicar: (cambios: { eventoId: string; parche?: Partial<FilaAnimal>; piezas?: { id: string; parche: Partial<FilaPieza> }[] }[]) => void; onCerrar: () => void }) {
  const [texto, setTexto] = useState('');
  const [clave, setClave] = useState<'no' | 'turno' | 'codigo'>('no');
  const analisis = useMemo(() => {
    const lineas = texto.split(/\r?\n/).map((l) => l.split(/\t|;/).map((c) => c.trim())).filter((l) => l.some(Boolean));
    if (!lineas.length) return { cambios: [], avisos: [] as string[], vista: [] as { animal: number; que: string; antes: string; despues: string }[] };
    const norm = (s: string) => s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]/g, '');
    const COLS: Record<string, 'pepKg' | 'pielKg' | 'pesoKg' | 'pecfKg' | 'pieza' | 'destino' | 'cava' | 'observaciones' | 'clave'> = { NO: 'clave', N: 'clave', TURNO: 'clave', CODIGO: 'clave', PEP: 'pepKg', PEPKG: 'pepKg', PIEL: 'pielKg', PIELKG: 'pielKg', PEC: 'pesoKg', PECKG: 'pesoKg', PEF: 'pecfKg', PEFKG: 'pecfKg', PIEZA: 'pieza', DESTINO: 'destino', CAVA: 'cava', OBSERVACION: 'observaciones' };
    let mapa: (keyof typeof COLS extends string ? (typeof COLS)[string] | null : never)[];
    let cuerpo = lineas;
    const primera = lineas[0];
    const conEncabezado = primera.some((c) => COLS[norm(c)] && !/^\d/.test(c));
    if (conEncabezado) {
      mapa = primera.map((c) => COLS[norm(c)] ?? null);
      cuerpo = lineas.slice(1);
    } else {
      mapa = ['clave', 'pesoKg'];
    }
    const idxClave = mapa.indexOf('clave');
    const idxPieza = mapa.indexOf('pieza');
    const avisos: string[] = [];
    const vista: { animal: number; que: string; antes: string; despues: string }[] = [];
    const cambios = new Map<string, { eventoId: string; parche: Partial<FilaAnimal>; piezas: Map<string, Partial<FilaPieza>> }>();
    for (const l of cuerpo) {
      const k = (l[idxClave] ?? '').toUpperCase();
      const a = data.animales.find((x) => (clave === 'no' ? String(x.sequence) === k : clave === 'turno' ? String(x.turno) === k : x.codigo === k));
      if (!a) {
        avisos.push(`No encontré el animal "${k}".`);
        continue;
      }
      const f = filas[a.eventoId];
      const c = cambios.get(a.eventoId) ?? { eventoId: a.eventoId, parche: {} as Partial<FilaAnimal>, piezas: new Map<string, Partial<FilaPieza>>() };
      mapa.forEach((campo, i) => {
        if (!campo || campo === 'clave' || campo === 'pieza') return;
        const v = l[i] ?? '';
        if (!v) return;
        if (campo === 'pepKg' || campo === 'pielKg') {
          if (aNumero(v) == null) return avisos.push(`Animal ${a.sequence}: "${v}" no es un número.`);
          if (v !== f[campo]) {
            c.parche[campo] = v;
            vista.push({ animal: a.sequence, que: campo === 'pepKg' ? 'PEP' : 'Piel', antes: f[campo] || '—', despues: v });
          }
          return;
        }
        const piezaTxt = idxPieza >= 0 ? norm(l[idxPieza] ?? '') : '';
        const candidatas = a.piezas.filter((p) => !piezaTxt || norm(PIEZA[p.pieza]).startsWith(piezaTxt.slice(0, 6)) || p.pieza.toUpperCase() === piezaTxt);
        const p = candidatas.length === 1 ? candidatas[0] : a.piezas.length === 1 ? a.piezas[0] : null;
        if (!p) return avisos.push(`Animal ${a.sequence}: tiene ${a.piezas.length} piezas; indica la columna PIEZA.`);
        if ((campo === 'pesoKg' || campo === 'pecfKg') && aNumero(v) == null) return avisos.push(`Animal ${a.sequence}: "${v}" no es un número.`);
        if (campo === 'pecfKg' && !p.despachada) return avisos.push(`Animal ${a.sequence}: la pieza no está despachada; el PEF no se puede digitar.`);
        if (campo === 'pesoKg' && p.despachada) return avisos.push(`Animal ${a.sequence}: la pieza ya se despachó; el PEC no se cambia.`);
        const actual = f.piezas[p.id];
        const nuevo = campo === 'destino' || campo === 'cava' ? v.toUpperCase() : v;
        if (actual[campo] !== nuevo) {
          c.piezas.set(p.id, { ...(c.piezas.get(p.id) ?? {}), [campo]: nuevo });
          vista.push({ animal: a.sequence, que: `${{ pesoKg: 'PEC', pecfKg: 'PEF', destino: 'Destino', cava: 'Cava', observaciones: 'Observación' }[campo]} ${PIEZA[p.pieza]}`, antes: actual[campo] || '—', despues: nuevo });
        }
      });
      cambios.set(a.eventoId, c);
    }
    return { cambios: [...cambios.values()].map((c) => ({ eventoId: c.eventoId, parche: c.parche, piezas: [...c.piezas.entries()].map(([id, parche]) => ({ id, parche })) })), avisos, vista };
  }, [texto, clave, data, filas]);
  return (
    <Dialogo titulo="Pegar desde Excel" onCerrar={onCerrar} ancho="max-w-2xl">
      <p className="text-xs text-muted-foreground">Copia en Excel la columna del número del animal y la del valor (por defecto No. y PEC) y pégalas aquí. Si la primera fila trae encabezados (PEP, PIEL, PEC, PEF, PIEZA, DESTINO, CAVA, OBSERVACIÓN) se reconocen solos.</p>
      <div className="mt-2 flex items-center gap-2 text-xs">
        <span>La primera columna es</span>
        <select value={clave} onChange={(e) => setClave(e.target.value as typeof clave)} className="h-7 rounded-md border border-input bg-card px-1">
          <option value="no">No. en la orden</option>
          <option value="turno">Turno del día</option>
          <option value="codigo">Código del animal</option>
        </select>
      </div>
      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={6} placeholder={'1\t252.2\n2\t271.2\n3\t279.2'} className="mt-2 w-full rounded-md border border-input bg-card p-2 font-mono text-xs" autoFocus />
      {analisis.avisos.length > 0 && (
        <ul className="mt-2 max-h-24 overflow-auto text-xs text-amber-800">
          {analisis.avisos.map((a, i) => (
            <li key={i}>· {a}</li>
          ))}
        </ul>
      )}
      {analisis.vista.length > 0 && (
        <div className="mt-2 max-h-48 overflow-auto rounded-md border border-border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left">
              <tr className="[&>th]:px-2 [&>th]:py-1">
                <th>Animal</th>
                <th>Campo</th>
                <th>Antes</th>
                <th>Después</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {analisis.vista.map((v, i) => (
                <tr key={i} className="[&>td]:px-2 [&>td]:py-1 tabular-nums">
                  <td>{v.animal}</td>
                  <td>{v.que}</td>
                  <td className="text-muted-foreground">{v.antes}</td>
                  <td className="font-semibold">{v.despues}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">{analisis.vista.length ? `${analisis.vista.length} celdas cambiarían` : texto ? 'Nada que cambiar' : ''}</span>
        <Button type="button" variant="outline" onClick={onCerrar}>
          Cancelar
        </Button>
        <Button type="button" onClick={() => onAplicar(analisis.cambios)} disabled={!analisis.vista.length}>
          <ClipboardPaste /> Llevar a la tabla
        </Button>
      </div>
    </Dialogo>
  );
}
