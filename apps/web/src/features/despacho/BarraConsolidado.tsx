import { useCallback, useEffect, useState } from 'react';
import { IconoArchivo } from '@/components/icons/IconoArchivo';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import { botonIcono } from '@/features/ordenes-beneficio/campos';
import type { HojaSacrificio } from '@/features/informes/sacrificio-excel';
import { VistaHoja } from '@/features/informes/VistaHoja';
import type { FiltroDC } from './api';

/* Barra de los consolidados de Despacho → Informes: icono X = Excel por remisión (cada orden por
 * separado con su total) e icono XT = Excel total (una sola tabla). Generan el archivo con TODAS las
 * órdenes del filtro aplicado, lo muestran en vista previa y dejan descargarlo. */

const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const botonBarra = (activo: boolean) => cn(botonIcono, !activo && 'cursor-default text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground/60');

export type ModoConsolidado = 'remision' | 'total';

export function BarraConsolidado({
  titulo,
  filtro,
  habilitado,
  generar,
}: {
  /** Nombre del reporte para el título de la vista previa y los tooltips. */
  titulo: string;
  filtro: FiltroDC;
  /** Hay órdenes en el filtro aplicado. */
  habilitado: boolean;
  /** Genera el .xlsx (URL de blob + hoja para la vista previa). */
  generar: (filtro: FiltroDC, operario: string, modo: ModoConsolidado) => Promise<{ url: string; nombre: string; hoja: HojaSacrificio }>;
}) {
  const { user } = useAuth();
  const [archivo, setArchivo] = useState<(DocumentoPdf & { titulo: string; hoja: HojaSacrificio }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cerrar = useCallback(() => {
    setArchivo((a) => {
      if (a) URL.revokeObjectURL(a.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrar(), [cerrar]);

  const correr = async (modo: ModoConsolidado) => {
    setGenerando(true);
    setError(null);
    try {
      const r = await generar(filtro, user?.fullName ?? '', modo);
      const rango = filtro.desde === filtro.hasta ? fmtFecha(filtro.desde) : `${fmtFecha(filtro.desde)} al ${fmtFecha(filtro.hasta)}`;
      setArchivo({ url: r.url, nombre: r.nombre, hoja: r.hoja, titulo: `${titulo} · ${modo === 'remision' ? 'Por remisión' : 'Informe total'} · ${rango}${filtro.cliente ? ` · ${filtro.cliente}` : ''}` });
    } catch {
      setError('No se pudo generar el informe. Revisa la conexión con el servidor y vuelve a intentar.');
    } finally {
      setGenerando(false);
    }
  };

  return (
    <>
      <VisorPdf documento={archivo} cargando={generando} titulo={archivo?.titulo ?? 'Generando informe…'} contenido={archivo ? <VistaHoja hoja={archivo.hoja} /> : undefined} onCerrar={cerrar} />
      <div role="toolbar" aria-label={`${titulo}: consolidados en Excel`} className="-mb-1.5 flex basis-full flex-wrap items-center gap-1 sm:-mb-1 sm:flex-1 sm:basis-auto">
        <button type="button" title={`${titulo} por remisión (Excel): cada orden del filtro por separado, con su total`} aria-label={`${titulo} por remisión en Excel`} onClick={() => void correr('remision')} disabled={!habilitado || generando} className={botonBarra(habilitado)}>
          <IconoArchivo letra="X" />
        </button>
        <button type="button" title={`${titulo}, informe total (Excel): todas las órdenes del filtro en una sola tabla`} aria-label={`${titulo} total en Excel`} onClick={() => void correr('total')} disabled={!habilitado || generando} className={botonBarra(habilitado)}>
          <IconoArchivo letra="XT" />
        </button>
        {error && <p className="basis-full text-xs text-destructive">{error}</p>}
      </div>
    </>
  );
}
