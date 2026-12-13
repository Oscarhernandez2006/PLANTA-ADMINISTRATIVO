import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, FileUp, LoaderCircle, Plus, RotateCw, ScanLine, Trash2, Wand2, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { Button } from '@/components/ui/button';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';

/* Escáner de documentos dentro de SIGPRO (como CamScanner): foto con la cámara del celular o
 * archivo del computador → detección de bordes (auto + 4 esquinas arrastrables) → enderezado por
 * perspectiva → filtro (Documento / Gris / Color) → varias páginas → PDF A4 con vista previa.
 * Todo se hace en el navegador; el PDF se entrega en base64 para guardarlo como adjunto. */

type Punto = { x: number; y: number };
type Filtro = 'documento' | 'gris' | 'color';
interface Pagina {
  id: string;
  fuente: HTMLCanvasElement;
  esquinas: [Punto, Punto, Punto, Punto];
  filtro: Filtro;
  resultado: string | null;
}

const MAX_LADO = 1800;
const FILTROS: { clave: Filtro; texto: string }[] = [
  { clave: 'documento', texto: 'Documento' },
  { clave: 'gris', texto: 'Gris' },
  { clave: 'color', texto: 'Color' },
];

/* ---------------------------------- Imagen ---------------------------------- */

function cargarImagen(src: Blob | string): Promise<HTMLImageElement> {
  return new Promise((ok, err) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => err(new Error('No se pudo leer la imagen.'));
    img.src = typeof src === 'string' ? src : URL.createObjectURL(src);
  });
}

function aCanvas(img: CanvasImageSource, w: number, h: number) {
  const escala = Math.min(1, MAX_LADO / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * escala);
  c.height = Math.round(h * escala);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function rotar90(c: HTMLCanvasElement) {
  const r = document.createElement('canvas');
  r.width = c.height;
  r.height = c.width;
  const g = r.getContext('2d')!;
  g.translate(r.width / 2, r.height / 2);
  g.rotate(Math.PI / 2);
  g.drawImage(c, -c.width / 2, -c.height / 2);
  return r;
}

/** Detección automática del papel: el bloque más claro de la imagen y sus cuatro extremos. */
function detectarEsquinas(c: HTMLCanvasElement): [Punto, Punto, Punto, Punto] {
  const porDefecto: [Punto, Punto, Punto, Punto] = [
    { x: 0.04, y: 0.04 },
    { x: 0.96, y: 0.04 },
    { x: 0.96, y: 0.96 },
    { x: 0.04, y: 0.96 },
  ];
  const w = 240, h = Math.round((c.height / c.width) * 240);
  const m = document.createElement('canvas');
  m.width = w;
  m.height = h;
  const g = m.getContext('2d')!;
  g.drawImage(c, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < w * h; i++) {
    const l = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    lum[i] = l;
    hist[Math.round(l)]++;
  }
  // Umbral de Otsu: separa papel (claro) del fondo.
  const total = w * h;
  let suma = 0;
  for (let t = 0; t < 256; t++) suma += t * hist[t];
  let sumaB = 0, wB = 0, mejor = 0, umbral = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumaB += t * hist[t];
    const mB = sumaB / wB, mF = (suma - sumaB) / wF;
    const entre = wB * wF * (mB - mF) * (mB - mF);
    if (entre > mejor) {
      mejor = entre;
      umbral = t;
    }
  }
  // Máscara de papel: píxeles claros; se quitan los bordes de 1 px y los puntos aislados.
  const mask = new Uint8Array(w * h);
  let n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (lum[i] > umbral) {
        let vecinos = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (lum[i + dy * w + dx] > umbral) vecinos++;
        if (vecinos >= 7) {
          mask[i] = 1;
          n++;
        }
      }
    }
  if (n < total * 0.12 || n > total * 0.97) return porDefecto;
  // Extremos del papel: TL = min(x+y), TR = max(x−y), BR = max(x+y), BL = min(x−y).
  let tl = { s: Infinity, x: 0, y: 0 }, br = { s: -Infinity, x: 0, y: 0 }, tr = { s: -Infinity, x: 0, y: 0 }, bl = { s: Infinity, x: 0, y: 0 };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      const s = x + y, r = x - y;
      if (s < tl.s) tl = { s, x, y };
      if (s > br.s) br = { s, x, y };
      if (r > tr.s) tr = { s: r, x, y };
      if (r < bl.s) bl = { s: r, x, y };
    }
  const q: [Punto, Punto, Punto, Punto] = [
    { x: tl.x / w, y: tl.y / h },
    { x: tr.x / w, y: tr.y / h },
    { x: br.x / w, y: br.y / h },
    { x: bl.x / w, y: bl.y / h },
  ];
  const area = Math.abs((q[0].x * q[1].y - q[1].x * q[0].y) + (q[1].x * q[2].y - q[2].x * q[1].y) + (q[2].x * q[3].y - q[3].x * q[2].y) + (q[3].x * q[0].y - q[0].x * q[3].y)) / 2;
  return area < 0.2 ? porDefecto : q;
}

/** Homografía de 4 puntos (destino → origen) resuelta con eliminación de Gauss. */
function homografia(src: Punto[], dst: Punto[]) {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = dst[i], { x: u, y: v } = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const div = A[c][c] || 1e-9;
    for (let k = c; k <= n; k++) A[c][k] /= div;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const hm = A.map((row) => row[n]);
  return [hm[0], hm[1], hm[2], hm[3], hm[4], hm[5], hm[6], hm[7], 1];
}

function enderezar(fuente: HTMLCanvasElement, esq: Punto[]) {
  const W = fuente.width, H = fuente.height;
  const p = esq.map((e) => ({ x: e.x * W, y: e.y * H }));
  const dist = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y);
  const ancho = Math.round(Math.max(dist(p[0], p[1]), dist(p[3], p[2])));
  const alto = Math.round(Math.max(dist(p[0], p[3]), dist(p[1], p[2])));
  if (ancho < 20 || alto < 20) return fuente;
  const Hm = homografia(p, [
    { x: 0, y: 0 },
    { x: ancho, y: 0 },
    { x: ancho, y: alto },
    { x: 0, y: alto },
  ]);
  const src = fuente.getContext('2d')!.getImageData(0, 0, W, H).data;
  const out = document.createElement('canvas');
  out.width = ancho;
  out.height = alto;
  const g = out.getContext('2d')!;
  const img = g.createImageData(ancho, alto);
  const o = img.data;
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const den = Hm[6] * x + Hm[7] * y + 1;
      const sx = (Hm[0] * x + Hm[1] * y + Hm[2]) / den;
      const sy = (Hm[3] * x + Hm[4] * y + Hm[5]) / den;
      const i = (y * ancho + x) * 4;
      if (sx < 0 || sy < 0 || sx >= W - 1 || sy >= H - 1) {
        o[i] = o[i + 1] = o[i + 2] = 255;
        o[i + 3] = 255;
        continue;
      }
      // Interpolación bilineal.
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * W + x0) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
      for (let k = 0; k < 3; k++) {
        o[i + k] = src[i00 + k] * (1 - fx) * (1 - fy) + src[i10 + k] * fx * (1 - fy) + src[i01 + k] * (1 - fx) * fy + src[i11 + k] * fx * fy;
      }
      o[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return out;
}

/** Filtros: gris con contraste; documento = normaliza la iluminación (papel blanco, texto negro). */
function aplicarFiltro(c: HTMLCanvasElement, filtro: Filtro) {
  if (filtro === 'color') return c;
  const W = c.width, H = c.height;
  const g = c.getContext('2d')!;
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  let salida: Float32Array;
  if (filtro === 'gris') {
    let mn = 255, mx = 0;
    const paso = Math.max(1, Math.floor((W * H) / 200000));
    for (let i = 0; i < W * H; i += paso) {
      if (lum[i] < mn) mn = lum[i];
      if (lum[i] > mx) mx = lum[i];
    }
    const rango = Math.max(1, mx - mn);
    salida = lum.map((l) => ((l - mn) / rango) * 255);
  } else {
    // Fondo estimado con un desenfoque de caja grande sobre una versión reducida (iluminación).
    const f = 8, w2 = Math.ceil(W / f), h2 = Math.ceil(H / f);
    const peq = new Float32Array(w2 * h2);
    for (let y = 0; y < h2; y++)
      for (let x = 0; x < w2; x++) {
        let s = 0, n = 0;
        for (let yy = y * f; yy < Math.min(H, y * f + f); yy++) for (let xx = x * f; xx < Math.min(W, x * f + f); xx++) (s += lum[yy * W + xx]), n++;
        peq[y * w2 + x] = s / n;
      }
    const r = 3;
    const fondo = new Float32Array(w2 * h2);
    for (let y = 0; y < h2; y++)
      for (let x = 0; x < w2; x++) {
        let mx = 0;
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const yy = Math.min(h2 - 1, Math.max(0, y + dy)), xx = Math.min(w2 - 1, Math.max(0, x + dx));
            if (peq[yy * w2 + xx] > mx) mx = peq[yy * w2 + xx];
          }
        fondo[y * w2 + x] = mx;
      }
    salida = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const b = Math.max(40, fondo[((y / f) | 0) * w2 + ((x / f) | 0)]);
        const v = (lum[y * W + x] / b) * 255;
        // Curva: lo claro se va a blanco, el texto se oscurece.
        salida[y * W + x] = v > 215 ? 255 : v < 70 ? 0 : ((v - 70) / 145) ** 1.4 * 255;
      }
  }
  for (let i = 0; i < W * H; i++) {
    const v = Math.max(0, Math.min(255, salida[i]));
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function procesar(p: Pagina) {
  const recta = enderezar(p.fuente, p.esquinas);
  const copia = document.createElement('canvas');
  copia.width = recta.width;
  copia.height = recta.height;
  copia.getContext('2d')!.drawImage(recta, 0, 0);
  return aplicarFiltro(copia, p.filtro).toDataURL('image/jpeg', 0.82);
}

/* ---------------------------------- Componente ---------------------------------- */

export function EscanerDocumento({ abierto, titulo, nombreSugerido, onCerrar, onGuardar }: { abierto: boolean; titulo: string; nombreSugerido: string; onCerrar: () => void; onGuardar: (r: { base64: string; nombre: string; paginas: number }) => Promise<void> }) {
  const [paginas, setPaginas] = useState<Pagina[]>([]);
  const [actual, setActual] = useState(0);
  const [camara, setCamara] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [documento, setDocumento] = useState<(DocumentoPdf & { titulo: string; base64: string }) | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const archivo = useRef<HTMLInputElement>(null);
  const pagina = paginas[actual] ?? null;

  useEffect(() => {
    if (!abierto) {
      setPaginas([]);
      setActual(0);
      setCamara(false);
      setError(null);
      setDocumento(null);
    }
  }, [abierto]);

  // Cámara en vivo (getUserMedia); en el celular también sirve el botón de archivo con `capture`.
  useEffect(() => {
    if (!camara) return;
    let stream: MediaStream | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1920 } } });
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play();
        }
      } catch {
        setError('No se pudo abrir la cámara; usa "Subir foto".');
        setCamara(false);
      }
    })();
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [camara]);

  const agregar = useCallback((fuente: HTMLCanvasElement) => {
    const p: Pagina = { id: crypto.randomUUID(), fuente, esquinas: detectarEsquinas(fuente), filtro: 'documento', resultado: null };
    setPaginas((ps) => {
      setActual(ps.length);
      return [...ps, p];
    });
  }, []);
  const capturar = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    agregar(aCanvas(v, v.videoWidth, v.videoHeight));
    setCamara(false);
  };
  const subir = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    setOcupado('Leyendo…');
    try {
      for (const f of Array.from(files)) {
        if (!f.type.startsWith('image/')) {
          setError('Solo imágenes (JPG/PNG). Si ya tienes el PDF, súbelo con "Subir PDF".');
          continue;
        }
        const img = await cargarImagen(f);
        agregar(aCanvas(img, img.naturalWidth, img.naturalHeight));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(null);
      if (archivo.current) archivo.current.value = '';
    }
  };
  const actualizar = (cambio: Partial<Pagina>) => setPaginas((ps) => ps.map((p, i) => (i === actual ? { ...p, ...cambio, resultado: null } : p)));
  const quitar = () => {
    setPaginas((ps) => ps.filter((_, i) => i !== actual));
    setActual((i) => Math.max(0, i - 1));
  };

  // Vista previa procesada de la página actual (con pequeño retraso para no recalcular en cada arrastre).
  const [vista, setVista] = useState<string | null>(null);
  useEffect(() => {
    if (!pagina) {
      setVista(null);
      return;
    }
    const t = setTimeout(() => setVista(procesar(pagina)), 150);
    return () => clearTimeout(t);
  }, [pagina]);

  const generar = async () => {
    if (!paginas.length) return;
    setOcupado('Armando el PDF…');
    try {
      const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      paginas.forEach((p, i) => {
        const data = procesar(p);
        const img = document.createElement('img');
        img.src = data;
        const c = enderezar(p.fuente, p.esquinas);
        const ratio = c.width / c.height;
        const apaisada = ratio > 1.1;
        if (i > 0) doc.addPage('a4', apaisada ? 'landscape' : 'portrait');
        else if (apaisada) {
          doc.deletePage(1);
          doc.addPage('a4', 'landscape');
        }
        const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight();
        const margen = 6;
        let w = pw - margen * 2, h = w / ratio;
        if (h > ph - margen * 2) {
          h = ph - margen * 2;
          w = h * ratio;
        }
        doc.addImage(data, 'JPEG', (pw - w) / 2, (ph - h) / 2, w, h, undefined, 'FAST');
      });
      const base64 = doc.output('datauristring').split(',')[1];
      setDocumento({ url: URL.createObjectURL(doc.output('blob')), nombre: `${nombreSugerido}.pdf`, titulo: `${titulo} · ${paginas.length} ${paginas.length === 1 ? 'página' : 'páginas'}`, base64 });
    } finally {
      setOcupado(null);
    }
  };
  const guardar = async () => {
    if (!documento) return;
    setOcupado('Guardando…');
    try {
      await onGuardar({ base64: documento.base64, nombre: documento.nombre, paginas: paginas.length });
      URL.revokeObjectURL(documento.url);
      setDocumento(null);
      onCerrar();
    } catch (e) {
      setError((e as Error).message || 'No se pudo guardar.');
    } finally {
      setOcupado(null);
    }
  };

  if (!abierto) return null;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 text-white">
      <VisorPdf
        documento={documento}
        cargando={false}
        titulo={documento?.titulo ?? ''}
        onCerrar={() => {
          if (documento) URL.revokeObjectURL(documento.url);
          setDocumento(null);
        }}
        acciones={
          documento ? (
            <Button type="button" size="sm" onClick={() => void guardar()} disabled={!!ocupado}>
              {ocupado ? <LoaderCircle className="animate-spin" /> : <Check />} Guardar en la guía
            </Button>
          ) : undefined
        }
      />
      <div className="flex items-center gap-2 px-4 py-2">
        <ScanLine className="size-5" />
        <h2 className="text-sm font-semibold">{titulo}</h2>
        <span className="text-xs text-white/60">
          {paginas.length} {paginas.length === 1 ? 'página' : 'páginas'}
        </span>
        <button type="button" onClick={onCerrar} className="ml-auto rounded-md p-1.5 hover:bg-white/10" aria-label="Cerrar">
          <X className="size-5" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 px-3 pb-3 lg:flex-row">
        {/* Zona principal */}
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl bg-black">
          {camara ? (
            <>
              <video ref={video} className="max-h-full max-w-full" muted playsInline />
              <button type="button" onClick={capturar} className="absolute bottom-4 left-1/2 flex size-16 -translate-x-1/2 items-center justify-center rounded-full border-4 border-white bg-white/20 hover:bg-white/40" aria-label="Tomar foto">
                <span className="size-11 rounded-full bg-white" />
              </button>
            </>
          ) : pagina ? (
            <Ajuste pagina={pagina} onEsquinas={(esquinas) => actualizar({ esquinas })} />
          ) : (
            <div className="flex flex-col items-center gap-3 p-8 text-center text-sm text-white/80">
              <ScanLine className="size-10 text-white/60" />
              <p>Toma la foto de la guía con la cámara o sube una imagen. Después ajusta las esquinas, elige el filtro y agrega más páginas si hace falta.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" onClick={() => setCamara(true)}>
                  <Camera /> Cámara
                </Button>
                <Button type="button" variant="outline" className="bg-white text-foreground" onClick={() => archivo.current?.click()}>
                  <FileUp /> Subir foto
                </Button>
              </div>
            </div>
          )}
          {ocupado && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm">
              <LoaderCircle className="mr-2 size-5 animate-spin" /> {ocupado}
            </div>
          )}
        </div>

        {/* Lateral: resultado, filtros y páginas */}
        <div className="flex w-full shrink-0 flex-col gap-3 lg:w-72">
          {pagina && (
            <>
              <div className="rounded-xl bg-white/5 p-2">
                <p className="mb-1 text-[11px] uppercase tracking-wide text-white/60">Resultado</p>
                <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-md bg-white">{vista ? <img src={vista} alt="Página enderezada" className="max-h-full max-w-full object-contain" /> : <LoaderCircle className="size-5 animate-spin text-muted-foreground" />}</div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FILTROS.map((f) => (
                  <button key={f.clave} type="button" onClick={() => actualizar({ filtro: f.clave })} className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium', pagina.filtro === f.clave ? 'border-white bg-white text-slate-900' : 'border-white/30 text-white/80 hover:bg-white/10')}>
                    {f.texto}
                  </button>
                ))}
                <button type="button" onClick={() => actualizar({ esquinas: detectarEsquinas(pagina.fuente) })} className="rounded-full border border-white/30 px-2.5 py-0.5 text-xs text-white/80 hover:bg-white/10" title="Volver a detectar los bordes">
                  <Wand2 className="mr-1 inline size-3" /> Auto
                </button>
                <button type="button" onClick={() => { const f = rotar90(pagina.fuente); actualizar({ fuente: f, esquinas: detectarEsquinas(f) }); }} className="rounded-full border border-white/30 px-2.5 py-0.5 text-xs text-white/80 hover:bg-white/10" title="Girar 90°">
                  <RotateCw className="mr-1 inline size-3" /> Girar
                </button>
                <button type="button" onClick={quitar} className="rounded-full border border-red-400/60 px-2.5 py-0.5 text-xs text-red-200 hover:bg-red-500/20" title="Quitar esta página">
                  <Trash2 className="mr-1 inline size-3" /> Quitar
                </button>
              </div>
            </>
          )}
          {paginas.length > 0 && (
            <div className="scrollbar-app flex gap-2 overflow-x-auto lg:flex-wrap">
              {paginas.map((p, i) => (
                <button key={p.id} type="button" onClick={() => setActual(i)} className={cn('relative h-16 w-12 shrink-0 overflow-hidden rounded border-2 bg-white', i === actual ? 'border-amber-400' : 'border-white/20')} title={`Página ${i + 1}`}>
                  <Miniatura c={p.fuente} />
                  <span className="absolute bottom-0 right-0 rounded-tl bg-black/70 px-1 text-[10px]">{i + 1}</span>
                </button>
              ))}
              <button type="button" onClick={() => setCamara(true)} className="flex h-16 w-12 shrink-0 items-center justify-center rounded border-2 border-dashed border-white/30 text-white/70 hover:bg-white/10" title="Otra página con la cámara">
                <Plus className="size-5" />
              </button>
              <button type="button" onClick={() => archivo.current?.click()} className="flex h-16 w-12 shrink-0 items-center justify-center rounded border-2 border-dashed border-white/30 text-white/70 hover:bg-white/10" title="Otra página desde archivo">
                <FileUp className="size-5" />
              </button>
            </div>
          )}
          {error && <p className="text-sm text-red-300">{error}</p>}
          <div className="mt-auto flex gap-2">
            <Button type="button" variant="outline" className="flex-1 bg-white text-foreground" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="button" className="flex-1" onClick={() => void generar()} disabled={!paginas.length || !!ocupado}>
              <Check /> Generar PDF
            </Button>
          </div>
          <input ref={archivo} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void subir(e.target.files)} />
        </div>
      </div>
    </div>
  );
}

function Miniatura({ c }: { c: HTMLCanvasElement }) {
  const src = useMemo(() => {
    const m = document.createElement('canvas');
    const esc = 96 / Math.max(c.width, c.height);
    m.width = Math.max(1, Math.round(c.width * esc));
    m.height = Math.max(1, Math.round(c.height * esc));
    m.getContext('2d')!.drawImage(c, 0, 0, m.width, m.height);
    return m.toDataURL('image/jpeg', 0.6);
  }, [c]);
  return <img src={src} alt="" className="size-full object-cover" />;
}

/** Imagen con las 4 esquinas arrastrables (ratón o dedo). */
function Ajuste({ pagina, onEsquinas }: { pagina: Pagina; onEsquinas: (e: [Punto, Punto, Punto, Punto]) => void }) {
  const caja = useRef<HTMLDivElement>(null);
  const src = useMemo(() => pagina.fuente.toDataURL('image/jpeg', 0.7), [pagina.fuente]);
  const [arrastrando, setArrastrando] = useState<number | null>(null);
  const mover = (e: React.PointerEvent) => {
    if (arrastrando == null || !caja.current) return;
    const r = caja.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    const nuevas = pagina.esquinas.map((p, i) => (i === arrastrando ? { x, y } : p)) as [Punto, Punto, Punto, Punto];
    onEsquinas(nuevas);
  };
  const pts = pagina.esquinas;
  return (
    <div className="relative max-h-full max-w-full select-none" onPointerMove={mover} onPointerUp={() => setArrastrando(null)} onPointerLeave={() => setArrastrando(null)}>
      <div ref={caja} className="relative inline-block">
        <img src={src} alt="Foto" className="block max-h-[70vh] max-w-full" draggable={false} />
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1 1" preserveAspectRatio="none">
          <polygon points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(251,191,36,0.15)" stroke="#fbbf24" strokeWidth={0.004} vectorEffect="non-scaling-stroke" />
        </svg>
        {pts.map((p, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Esquina ${i + 1}`}
            onPointerDown={(e) => {
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
              setArrastrando(i);
            }}
            className="absolute size-9 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-amber-400 bg-amber-400/40 hover:bg-amber-400/70"
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
          />
        ))}
      </div>
    </div>
  );
}
