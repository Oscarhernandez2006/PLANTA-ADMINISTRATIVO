import type { CanalPiezaTipo, CanalTipo } from '@prisma/client';

/** Código de barras del precinto: {lote}-{turno}{1 completa | 2 izq. | 3 der.}{I|D}. */
export function precintoDe(lote: number, turno: number, canalTipo: CanalTipo | null, pieza: CanalPiezaTipo) {
  const digito = canalTipo === 'canal_completa' ? 1 : pieza === 'cizq' ? 2 : 3;
  const lado = pieza === 'cizq' ? 'I' : pieza === 'cder' ? 'D' : '';
  return `${lote}-${turno}${digito}${lado}`;
}
