/** Formatos numéricos del tablero (es-CO: punto de miles, coma decimal). */
const entero = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const unDecimal = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const fmtEntero = (n: number) => entero.format(n);

/** Kilos legibles: hasta 9.999 kg en kg; de ahí en adelante en toneladas con un decimal. */
export function fmtKg(kg: number): { valor: string; unidad: string } {
  if (kg >= 10_000) return { valor: unDecimal.format(kg / 1000), unidad: 't' };
  return { valor: entero.format(kg), unidad: 'kg' };
}

export const fmtKgTexto = (kg: number) => {
  const { valor, unidad } = fmtKg(kg);
  return `${valor} ${unidad}`;
};

/** "Martes, 8 de diciembre" para una fecha YYYY-MM-DD (sin corrimiento de zona horaria). */
export function fmtFechaLarga(fecha: string) {
  const [y, m, d] = fecha.split('-').map(Number);
  const texto = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export function sumarDias(fecha: string, dias: number) {
  const [y, m, d] = fecha.split('-').map(Number);
  const f = new Date(y, m - 1, d + dias);
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}

export const fmtHora = (iso: string) =>
  new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

export const fmtPct = (p: number | null | undefined, dec = 1) => (p == null ? '—' : `${p.toFixed(dec).replace('.', ',')} %`);

/** "8 dic" para etiquetas de eje. */
export function fmtDiaCorto(fecha: string) {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' }).format(new Date(y, m - 1, d)).replace('.', '');
}

/** "ene", "feb"… para una clave YYYY-MM. */
export function fmtMesCorto(mes: string) {
  const [y, m] = mes.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { month: 'short' }).format(new Date(y, m - 1, 1)).replace('.', '');
}

/** Variación porcentual de un valor contra su referencia (null si no hay referencia). */
export function variacion(valor: number, referencia: number): number | null {
  if (!referencia) return null;
  return ((valor - referencia) / referencia) * 100;
}

export const fmtHoras = (h: number | null) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1).replace('.', ',')} h`);

export const fmtMin = (m: number | null | undefined) => (m == null ? '—' : m >= 90 ? `${(m / 60).toFixed(1).replace('.', ',')} h` : `${Math.round(m)} min`);

export const fmtHoraLocal = (iso: string | null) => (iso ? new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso)) : '—');
