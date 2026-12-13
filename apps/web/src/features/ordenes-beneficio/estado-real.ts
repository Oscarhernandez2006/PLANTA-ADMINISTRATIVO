import type { EstadoReal } from './api';

/* Estado real de la orden según lo que pasó en planta (no el campo activo/inactivo/procesado). */

export const ESTADO_REAL: Record<EstadoReal, { texto: string; clase: string; punto: string }> = {
  programada: { texto: 'Programada', clase: 'bg-muted text-muted-foreground', punto: 'bg-slate-400' },
  en_box: { texto: 'En Box', clase: 'bg-sky-100 text-sky-800', punto: 'bg-sky-500' },
  en_pieles: { texto: 'En pieles', clase: 'bg-violet-100 text-violet-800', punto: 'bg-violet-500' },
  en_canal: { texto: 'En canal caliente', clase: 'bg-amber-100 text-amber-900', punto: 'bg-amber-500' },
  por_cerrar: { texto: 'Por cerrar en canal', clase: 'bg-amber-100 text-amber-900', punto: 'bg-amber-600' },
  cerrada: { texto: 'Cerrada', clase: 'bg-emerald-100 text-emerald-800', punto: 'bg-emerald-500' },
};

export const ORDEN_ESTADO_REAL: EstadoReal[] = ['programada', 'en_box', 'en_pieles', 'en_canal', 'por_cerrar', 'cerrada'];

export const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }) : '—');
export const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
