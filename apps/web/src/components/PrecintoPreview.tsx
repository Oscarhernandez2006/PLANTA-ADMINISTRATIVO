import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { cn } from '@/lib/utils';
import type { CanalPiezaTipo, CanalTipo } from '@/features/informes/api';

/* Réplica en pantalla del precinto que imprime Canal Caliente (misma distribución que el ZPL de
 * PLANTA: QR y código de barras a la izquierda, dos columnas de campos, recuadros PESO/TURNO y el
 * título del tipo de canal). Sirve para ver, desde la trazabilidad, exactamente qué lleva pegada
 * la canal en la cava. */

export interface DatosPrecinto {
  /** DD/MM/YYYY */
  fechaSacrificio: string;
  /** Referencia de la orden de beneficio. */
  lote: number;
  guia: string;
  expendio: string;
  cliente: string;
  tipoAnimal: string;
  /** Consecutivo diario del animal (igual que el turno). */
  ref: number;
  turno: number;
  pesoKg: number;
  canalTipo: CanalTipo;
  pieza: CanalPiezaTipo;
  /** Código impreso en el QR y el código de barras ({lote}-{turno}{1|2|3}{I|D}). */
  codigo: string;
}

export const tituloCanalTipo = (d: Pick<DatosPrecinto, 'canalTipo' | 'pieza'>) =>
  d.canalTipo === 'canal_completa' ? 'CANAL COMPLETA' : d.pieza === 'cizq' ? 'MEDIA CANAL CON COLA' : 'MEDIA CANAL SIN COLA';

function Qr({ valor }: { valor: string }) {
  const modulos = useMemo(() => {
    try {
      return QRCode.create(valor, { errorCorrectionLevel: 'M' }).modules;
    } catch {
      return null;
    }
  }, [valor]);
  if (!modulos) return null;
  const celdas = [];
  for (let r = 0; r < modulos.size; r++) for (let c = 0; c < modulos.size; c++) if (modulos.get(r, c)) celdas.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} />);
  return (
    <svg viewBox={`0 0 ${modulos.size} ${modulos.size}`} className="size-16 shrink-0" shapeRendering="crispEdges" aria-label={`QR ${valor}`}>
      {celdas}
    </svg>
  );
}

function Barras({ valor }: { valor: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      JsBarcode(ref.current, valor, { format: 'CODE128B', width: 2, height: 50, fontSize: 14, margin: 0, background: 'transparent' });
    } catch {
      ref.current.innerHTML = '';
    }
  }, [valor]);
  return <svg ref={ref} className="h-16 w-auto shrink-0" aria-label={`Código de barras ${valor}`} />;
}

function Campo({ label, valor, grande }: { label: string; valor: string; grande?: boolean }) {
  return (
    <div className={cn('flex gap-1 whitespace-nowrap leading-tight', grande ? 'text-[13px]' : 'text-[11px]')}>
      <span className="font-bold">{label}:</span>
      <span className="max-w-[11rem] truncate">{valor || '-'}</span>
    </div>
  );
}

function Recuadro({ valor, label }: { valor: string; label: string }) {
  return (
    <div className="flex size-[4.5rem] shrink-0 flex-col items-center justify-center rounded-[2px] border-[3px] border-black">
      <span className="text-2xl font-bold leading-none tabular-nums">{valor}</span>
      <span className="mt-1 text-[9px] font-bold">{label}</span>
    </div>
  );
}

/** Precinto a tamaño natural; `ajustar` lo reduce a escala para caber en el ancho disponible. */
export function PrecintoPreview({ datos, ajustar = true, className }: { datos: DatosPrecinto; ajustar?: boolean; className?: string }) {
  const palabras = tituloCanalTipo(datos).split(' ');
  const mitad = Math.ceil(palabras.length / 2);
  const contenedor = useRef<HTMLDivElement>(null);
  const etiqueta = useRef<HTMLDivElement>(null);
  const [escala, setEscala] = useState(1);
  useLayoutEffect(() => {
    if (!ajustar || !contenedor.current || !etiqueta.current) return;
    const el = contenedor.current;
    const calcular = () => setEscala(Math.min(1, el.clientWidth / (etiqueta.current?.scrollWidth ?? 1)));
    calcular();
    const ro = new ResizeObserver(calcular);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ajustar, datos]);
  return (
    <div ref={contenedor} className={cn('w-full overflow-hidden', className)}>
      <div ref={etiqueta} className="flex w-max items-center gap-4 rounded-md border border-zinc-300 bg-white px-4 py-2 font-sans text-black shadow-sm" style={ajustar ? { zoom: escala } : undefined}>
        <Qr valor={datos.codigo} />
        <Barras valor={datos.codigo} />
        <div className="flex flex-col gap-0.5">
          <Campo label="Fecha de Sacrificio" valor={datos.fechaSacrificio} />
          <Campo label="Lote" valor={`OB${datos.lote}`} />
          <Campo label="Guia" valor={datos.guia} />
          <Campo label="Expendio" valor={datos.expendio} />
          <Campo label="Cliente" valor={datos.cliente} />
        </div>
        <div className="flex flex-col gap-1">
          <Campo label="Tipo" valor={datos.tipoAnimal} grande />
          <Campo label="Ref" valor={String(datos.ref)} grande />
          <Campo label="Gancho" valor={String(datos.turno)} grande />
        </div>
        <Recuadro valor={datos.pesoKg.toFixed(0)} label="PESO (kg)" />
        <Recuadro valor={String(datos.turno)} label="TURNO" />
        <div className="whitespace-nowrap text-xl font-black leading-tight">
          <div>{palabras.slice(mitad).join(' ')}</div>
          <div>{palabras.slice(0, mitad).join(' ')}</div>
        </div>
      </div>
    </div>
  );
}
