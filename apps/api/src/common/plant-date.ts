/** Zona horaria de la planta (Colombia, UTC-5). */
export const PLANT_TIME_ZONE = 'America/Bogota';

/**
 * Hora del día (0-23) en la que se reinician los consecutivos/turnos de
 * beneficio (5:00 a. m.). Solo aplica a la numeración: un animal tumbado a
 * la 1:00 a. m. sigue el turno de la jornada anterior. Las fechas con que se
 * guardan y se muestran los datos son las del calendario.
 */
export const PLANT_DAY_CUTOFF_HOUR = 5;

const fechaBogota = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: PLANT_TIME_ZONE }).format(d);

/** Fecha de hoy (YYYY-MM-DD) en el calendario de la planta (America/Bogota). */
export function plantToday(): string {
  return fechaBogota(new Date());
}

/**
 * Jornada (YYYY-MM-DD) a la que pertenece un instante para efectos de
 * numeración: corre de 5:00 a. m. a 5:00 a. m. del día siguiente. Úsese solo
 * para turnos/consecutivos; para fechas de registro, `plantToday()`.
 */
export function jornadaDe(d: Date = new Date()): string {
  return fechaBogota(new Date(d.getTime() - PLANT_DAY_CUTOFF_HOUR * 60 * 60 * 1000));
}

/**
 * Normaliza una fecha de negocio a la medianoche UTC de ese día calendario.
 * Sin argumento usa el día actual de la planta (America/Bogota).
 */
export function plantDateOnly(value?: string): Date {
  const str = value ?? plantToday();
  const d = new Date(`${str}T00:00:00.000Z`);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}
