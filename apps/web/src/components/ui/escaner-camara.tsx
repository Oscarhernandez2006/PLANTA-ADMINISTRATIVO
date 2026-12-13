import { useEffect, useRef, useState } from 'react';
import { Camera, CircleX, LoaderCircle, SwitchCamera } from 'lucide-react';
import { Button } from '@/components/ui/button';

/* Lector de códigos de barras / QR con la cámara del celular o del portátil, sin lector físico.
 * Funciona en cualquier navegador con cámara: usa la API nativa BarcodeDetector cuando existe
 * (Chrome / Edge / Android) y, si no (iPhone / Safari / Firefox), decodifica con ZXing. Requiere
 * HTTPS (o localhost), como cualquier acceso a la cámara. */

type Detector = { detect(src: ImageBitmapSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts?: { formats?: string[] }) => Detector;
const ctorDetector = () => (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector ?? null;

/** Hay cámara utilizable (API de medios disponible y contexto seguro). */
export const soportaEscaner = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && (window.isSecureContext || location.hostname === 'localhost');

export function EscanerCamara({ abierto, onCodigo, onCerrar, titulo = 'Apunta la cámara al código de barras o QR de la etiqueta' }: { abierto: boolean; onCodigo: (codigo: string) => void; onCerrar: () => void; titulo?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const [motor, setMotor] = useState<'nativo' | 'zxing' | null>(null);
  const [camaras, setCamaras] = useState<MediaDeviceInfo[]>([]);
  const [camaraIdx, setCamaraIdx] = useState(0);
  const onCodigoRef = useRef(onCodigo);
  onCodigoRef.current = onCodigo;

  useEffect(() => {
    if (!abierto) return;
    setError(null);
    setListo(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(window.isSecureContext ? 'Este navegador no permite usar la cámara.' : 'La cámara solo funciona con conexión segura (https). Abre SIGPRO por https o pistolea con el lector.');
      return;
    }
    let vivo = true;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let pararZxing: (() => void) | null = null;
    const entregar = (valor: string) => {
      if (!vivo) return;
      vivo = false;
      onCodigoRef.current(valor.trim());
    };
    (async () => {
      try {
        const v = video.current!;
        const dispositivos = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
        if (vivo) setCamaras(dispositivos);
        const elegida = dispositivos[camaraIdx]?.deviceId;
        // Primero la trasera (environment); si el usuario cambió de cámara, la elegida.
        const constraints: MediaStreamConstraints = { audio: false, video: elegida && camaraIdx > 0 ? { deviceId: { exact: elegida } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } };
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (!vivo) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        v.srcObject = stream;
        await v.play();
        if (!vivo) return;
        setListo(true);
        // Tras el permiso los nombres de las cámaras ya vienen con etiqueta.
        navigator.mediaDevices.enumerateDevices().then((ds) => vivo && setCamaras(ds.filter((d) => d.kind === 'videoinput'))).catch(() => undefined);

        const Ctor = ctorDetector();
        if (Ctor) {
          setMotor('nativo');
          const detector = new Ctor({ formats: ['code_128', 'code_39', 'qr_code', 'ean_13', 'ean_8', 'itf', 'data_matrix'] });
          const leer = async () => {
            if (!vivo) return;
            try {
              if (v.readyState >= 2) {
                const codigos = await detector.detect(v);
                const c = codigos.find((x) => x.rawValue?.trim());
                if (c) return entregar(c.rawValue);
              }
            } catch {
              /* un cuadro que no se pudo analizar: se sigue con el siguiente */
            }
            timer = window.setTimeout(() => void leer(), 150);
          };
          void leer();
          return;
        }
        // Respaldo: ZXing (iPhone / Safari / Firefox). Se carga solo cuando hace falta.
        setMotor('zxing');
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
        if (!vivo) return;
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.QR_CODE, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.ITF, BarcodeFormat.DATA_MATRIX]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const lector = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 });
        const control = await lector.decodeFromVideoElement(v, (resultado) => {
          const texto = resultado?.getText();
          if (texto?.trim()) entregar(texto);
        });
        pararZxing = () => control.stop();
        if (!vivo) pararZxing();
      } catch (e) {
        const nombre = (e as Error).name;
        setError(nombre === 'NotAllowedError' ? 'No diste permiso para usar la cámara. Actívalo en el navegador e inténtalo de nuevo.' : nombre === 'NotFoundError' ? 'No se encontró ninguna cámara en este equipo.' : 'No se pudo abrir la cámara.');
      }
    })();
    return () => {
      vivo = false;
      if (timer) window.clearTimeout(timer);
      pararZxing?.();
      stream?.getTracks().forEach((t) => t.stop());
      if (video.current) video.current.srcObject = null;
    };
  }, [abierto, camaraIdx]);

  if (!abierto) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div role="dialog" aria-modal aria-label="Escáner de códigos" className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-center gap-2 border-b px-4 py-2.5">
          <Camera className="size-5 text-primary" />
          <p className="min-w-0 flex-1 text-sm font-medium">{titulo}</p>
          {camaras.length > 1 && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setCamaraIdx((i) => (i + 1) % camaras.length)} title="Cambiar de cámara" aria-label="Cambiar de cámara">
              <SwitchCamera className="size-5" />
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={onCerrar} aria-label="Cerrar">
            <CircleX className="size-5" />
          </Button>
        </div>
        <div className="relative aspect-[4/3] bg-black">
          <video ref={video} className="size-full object-cover" muted playsInline autoPlay />
          {!error && !listo && (
            <div className="absolute inset-0 flex items-center justify-center text-white">
              <LoaderCircle className="size-8 animate-spin" />
            </div>
          )}
          {listo && !error && <div className="pointer-events-none absolute inset-x-[10%] top-1/2 h-28 -translate-y-1/2 rounded-md border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />}
          {error && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">{error}</p>}
        </div>
        <p className="px-4 py-2 text-xs text-muted-foreground">
          Acerca el código de barras o el QR hasta que quede dentro del recuadro; al leerlo se busca la etiqueta de una vez. Lee etiquetas de pieza, de canastilla y precintos.
          {motor === 'zxing' ? ' (lector ZXing)' : ''}
        </p>
      </div>
    </div>
  );
}
