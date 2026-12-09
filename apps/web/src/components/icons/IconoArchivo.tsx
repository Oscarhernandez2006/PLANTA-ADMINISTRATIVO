import { cn } from '@/lib/utils';

/**
 * Icono de archivo con una letra o sigla adentro (PDF, P, X, W…), como los de la barra de
 * informes de FrigoAPP. Trazo igual al de los iconos lucide (1.75 px, esquinas redondeadas).
 */
export function IconoArchivo({ letra, className }: { letra: string; className?: string }) {
  const corta = letra.length <= 1;
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={cn('size-6', className)}>
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
      <path d="M14 2v6h6" />
      <text x="12" y={corta ? 18 : 17.5} textAnchor="middle" fontSize={corta ? 9 : 5.2} fontWeight={700} fill="currentColor" stroke="none" fontFamily="Inter, system-ui, sans-serif">
        {letra}
      </text>
    </svg>
  );
}
