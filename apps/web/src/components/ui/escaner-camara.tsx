import { useEffect, useRef, useState } from 'react';
import { Camera, CircleX, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/* Lector de códigos de barras / QR con la cámara del celular o del portátil, sin lector físico.
 * Usa la API nativa BarcodeDetector (Chrome / Edge / Android); si el navegador no la trae, lo dice. */

type Detector = { detect(src: ImageBitmapSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts?: { formats?: string[] }) => Detector;
const ctorDetector = () => (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector ?? null;

export const soportaEscaner = () => !!ctorDetector() && !!navigator.mediaDevices?.getUserMedia;

export function EscanerCamara({ abierto, onCodigo, onCerrar, titulo = 'Apunta la cámara al código de barras o QR de la etiqueta' }: { abierto: boolean; onCodigo: (codigo: string) => void; onCerrar: () => void; titulo?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const onCodigoRef = useRef(onCodigo);
  onCodigoRef.current = onCodigo;

  useEffect(() => {
    if (!abierto) return;
    setError(null);
    setListo(false);
    const Ctor = ctorDetector();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) {
      setError('Este navegador no puede leer códigos con la cámara. Usa Chrome o Edge (en Android o Windows) o pistolea con el lector.');
      return;
    }
    let stream: MediaStream | null = null;
    let vivo = true;
    let timer: number | undefined;
    const detector = new Ctor({ formats: ['code_128', 'code_39', 'qr_code', 'ean_13', 'ean_8', 'itf', 'data_matrix'] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (!vivo) return;
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        setListo(true);
        const leer = async () => {
          if (!vivo) return;
          try {
            if (v.readyState >= 2) {
              const codigos = await detector.detect(v);
              const c = codigos.find((x) => x.rawValue?.trim());
              if (c) {
                vivo = false;
                onCodigoRef.current(c.rawValue.trim());
                return;
              }
            }
          } catch {
            /* un cuadro que no se pudo analizar: se sigue con el siguiente */
          }
          timer = window.setTimeout(() => void leer(), 180);
        };
        void leer();
      } catch (e) {
        setError((e as Error).name === 'NotAllowedError' ? 'No diste permiso para usar la cámara. Actívalo en el navegador e inténtalo de nuevo.' : 'No se pudo abrir la cámara.');
      }
    })();
    return () => {
      vivo = false;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [abierto]);

  if (!abierto) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div role="dialog" aria-modal aria-label="Escáner de códigos" className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-center gap-2 border-b px-4 py-2.5">
          <Camera className="size-5 text-primary" />
          <p className="min-w-0 flex-1 text-sm font-medium">{titulo}</p>
          <Button type="button" variant="ghost" size="sm" onClick={onCerrar} aria-label="Cerrar">
            <CircleX className="size-5" />
          </Button>
        </div>
        <div className="relative aspect-[4/3] bg-black">
          <video ref={video} className="size-full object-cover" muted playsInline />
          {!error && !listo && (
            <div className="absolute inset-0 flex items-center justify-center text-white">
              <LoaderCircle className="size-8 animate-spin" />
            </div>
          )}
          {listo && !error && <div className="pointer-events-none absolute inset-x-[12%] top-1/2 h-24 -translate-y-1/2 rounded-md border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />}
          {error && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">{error}</p>}
        </div>
        <p className="px-4 py-2 text-xs text-muted-foreground">Al leer el código se busca la etiqueta de una vez. Lee etiquetas de pieza, de canastilla y precintos.</p>
      </div>
    </div>
  );
}
