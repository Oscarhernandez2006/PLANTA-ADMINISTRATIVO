import { useLayoutEffect, useRef, useState } from 'react';
import logoUrl from '@/assets/logo-santacruz.png';
import { cn } from '@/lib/utils';
import { decimalesDe, type CeldaHoja, type HojaSacrificio } from './sacrificio-excel';

/* Vista previa en pantalla de una hoja de Excel generada en el navegador: dibuja la misma
 * cuadrícula (combinaciones, fondos de encabezado, negrillas y alineación) que tendrá el archivo.
 * Si la hoja es más ancha que el visor se reduce a escala para que se vea completa. */

const ANCHO_CARACTER = 6.4;

function texto(c: CeldaHoja) {
  if (c.valor == null) return '—';
  if (typeof c.valor === 'number' && c.fmt) {
    const dec = decimalesDe(c.fmt);
    return c.valor.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  return String(c.valor);
}

export function VistaHoja({ hoja }: { hoja: HojaSacrificio }) {
  const anchoTotal = hoja.anchos.reduce((s, w) => s + w, 0) * ANCHO_CARACTER;
  const contenedor = useRef<HTMLDivElement>(null);
  const [escala, setEscala] = useState(1);
  useLayoutEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    const ajustar = () => setEscala(Math.min(1, (el.clientWidth - 32) / anchoTotal));
    ajustar();
    const ro = new ResizeObserver(ajustar);
    ro.observe(el);
    return () => ro.disconnect();
  }, [anchoTotal]);
  return (
    <div ref={contenedor} className="h-full overflow-auto p-4 sm:p-6">
      <table className="mx-auto border-collapse bg-white text-[11px] text-[#111] shadow-sm" style={{ width: anchoTotal, tableLayout: 'fixed', zoom: escala }}>
        <colgroup>
          {hoja.anchos.map((w, i) => (
            <col key={i} style={{ width: w * ANCHO_CARACTER }} />
          ))}
        </colgroup>
        <tbody>
          {hoja.filas.map((celdas, i) => (
            <tr key={i} className="h-5" style={{ height: Math.max(0, ...celdas.map((c) => (c.alto ? c.alto * 1.33 : 0))) || undefined }}>
              {celdas.length === 0 && <td colSpan={hoja.anchos.length} />}
              {celdas.map((c) => (
                <td
                  key={c.col}
                  colSpan={c.span}
                  rowSpan={c.rowSpan}
                  className={cn(
                    'whitespace-pre-line px-1 py-0.5 align-middle leading-tight',
                    !c.sinBorde && 'border border-[#1f2937]',
                    c.label && 'bg-[#f3f4f6] font-bold',
                    c.bold && 'font-bold',
                    c.align === 'left' ? 'text-left' : c.align === 'right' ? 'text-right' : 'text-center',
                  )}
                  style={c.size ? { fontSize: `${c.size + 2}px` } : undefined}
                >
                  {c.logo ? <img src={logoUrl} alt="Agropecuaria Santa Cruz" className="mx-auto h-14 object-contain" /> : texto(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
