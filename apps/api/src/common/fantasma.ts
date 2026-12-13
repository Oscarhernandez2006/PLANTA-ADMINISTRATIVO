/* El rol desarrollador es mantenimiento del sistema: sus acciones quedan registradas, pero su
 * nombre no se muestra en bitácoras, historiales ni trazabilidad (aparece como "Sistema"). */

export const ROL_FANTASMA = 'desarrollador';

export const esFantasma = (u: { role?: string | null } | null | undefined) => u?.role === ROL_FANTASMA;

/** Nombre que se muestra para un usuario: "Sistema" si es desarrollador. */
export const nombreVisible = (u: { fullName: string; role?: string | null } | null | undefined, porDefecto = '—') => (!u ? porDefecto : esFantasma(u) ? 'Sistema' : u.fullName);
