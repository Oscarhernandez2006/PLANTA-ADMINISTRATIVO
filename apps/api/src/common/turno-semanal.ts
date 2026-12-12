import type { Prisma } from '@prisma/client';

const DIA_MS = 86_400_000;

/**
 * Semana ISO (lunes a domingo) de una fecha de calendario (medianoche UTC).
 * `anio` es el año ISO de la semana: los últimos días de diciembre pueden
 * caer en la semana 1 del año siguiente.
 */
export function semanaIso(d: Date) {
  const dia = (d.getUTCDay() + 6) % 7; // 0 = lunes
  const lunes = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - dia * DIA_MS);
  const jueves = new Date(lunes.getTime() + 3 * DIA_MS);
  const anio = jueves.getUTCFullYear();
  const semana = Math.floor((jueves.getTime() - Date.UTC(anio, 0, 1)) / DIA_MS / 7) + 1;
  return { anio, semana, lunes, domingo: new Date(lunes.getTime() + 6 * DIA_MS) };
}

export const claveSemana = (d: Date) => semanaIso(d).lunes.toISOString().slice(0, 10);

/** Marca del animal: año (2 dígitos) + semana ISO (2) + número semanal del animal (4), ej. 26490046. */
export function codigoAnimal(date: Date, turno: number) {
  const { anio, semana } = semanaIso(date);
  return `${String(anio % 100).padStart(2, '0')}${String(semana).padStart(2, '0')}${String(turno).padStart(4, '0')}`;
}

type Db = Pick<Prisma.TransactionClient, 'ordenBeneficio'>;

/** Clave del día de calendario (YYYY-MM-DD). */
export const claveDia = (d: Date) => d.toISOString().slice(0, 10);

async function bases(db: Db, plantId: string, dates: Date[], semanal: boolean) {
  const base = new Map<string, number>();
  if (!dates.length) return base;
  const rangos = dates.map((d) => (semanal ? semanaIso(d) : { lunes: d, domingo: d }));
  const desde = new Date(Math.min(...rangos.map((s) => s.lunes.getTime())));
  const hasta = new Date(Math.max(...rangos.map((s) => s.domingo.getTime())));
  const all = await db.ordenBeneficio.findMany({
    where: { plantId, deletedAt: null, date: { gte: desde, lte: hasta } },
    orderBy: [{ date: 'asc' }, { reference: 'asc' }],
    select: { id: true, date: true, animalCount: true },
  });
  const acumulado = new Map<string, number>();
  for (const o of all) {
    const k = semanal ? claveSemana(o.date) : claveDia(o.date);
    const acc = acumulado.get(k) ?? 0;
    base.set(o.id, acc);
    acumulado.set(k, acc + o.animalCount);
  }
  return base;
}

/**
 * Base del turno (diario): para cada orden de beneficio devuelve cuántos
 * animales acumulan las órdenes previas del mismo día, ordenadas por
 * referencia. Turno = base + secuencia del animal; la serie vuelve a 1 cada día.
 */
export function consecutivoBasesDia(db: Db, plantId: string, dates: Date[]) {
  return bases(db, plantId, dates, false);
}

/**
 * Base del número semanal del animal (código AASSTTTT): acumulado de las
 * órdenes previas de la misma semana (lunes a domingo); vuelve a 1 cada lunes.
 */
export function consecutivoBasesSemana(db: Db, plantId: string, dates: Date[]) {
  return bases(db, plantId, dates, true);
}

/**
 * Turno diario de un animal: base del día (animales de las órdenes previas de ese día, por
 * referencia) + su número en la orden (No., orden de la báscula en pie), que es el orden en que
 * entran. No depende del orden en que se toquen las tarjetas en el Box; `turnoDia` guardado por
 * versiones anteriores (orden de toque) se ignora.
 */
export function turnoDiario(
  evento: { turnoDia?: number | null; sequence: number },
  baseDia: number | undefined,
) {
  return (baseDia ?? 0) + evento.sequence;
}
