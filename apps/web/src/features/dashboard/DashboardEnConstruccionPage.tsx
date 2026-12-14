import { Construction } from 'lucide-react';

/* Inicio: el tablero (1.0 jornada + 2.0 análisis) sigue en `DashboardPage.tsx` / `Dashboard2.tsx`
 * y en los endpoints /dashboard/*, pero por ahora la página de inicio muestra "en construcción"
 * mientras se define qué debe mostrar. Para volver a activarlo basta con montar <DashboardPage />
 * en la ruta índice de App.tsx. */

export function DashboardEnConstruccionPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <span className="flex size-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
        <Construction className="size-8" />
      </span>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Tablero en construcción</h1>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">Estamos rediseñando el inicio para que muestre lo que de verdad importa. Mientras tanto, los módulos funcionan normal desde el menú.</p>
      </div>
    </div>
  );
}
