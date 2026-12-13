import { CanalAnimalTipo, CanalPiezaTipo, CanalTipo, Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

/* Réplica de `HistoricoBeneficioSync.sincronizarOrden` de PLANTA: cuando desde el administrativo se
 * corrige un peso en pie, una piel, un peso de canal o la especie de un animal, la fila de la OB en
 * el Histórico (hoja BENEFICIO) se rehace con los mismos criterios de la estación, y lo que cambió
 * queda en `historico_beneficio_edicion` para que el consolidado lo muestre como corrección. */

type Db = PrismaService | Prisma.TransactionClient;

export function piezasEsperadas(tipo: CanalTipo | null): CanalPiezaTipo[] {
  if (tipo === CanalTipo.canal_completa) return [CanalPiezaTipo.canal];
  if (tipo === CanalTipo.media_canal || tipo === CanalTipo.media_canal_con_cola || tipo === CanalTipo.media_canal_sin_cola) return [CanalPiezaTipo.cizq, CanalPiezaTipo.cder];
  return [];
}

export function nombreTarifa(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[.,]/g, ' ')
    .replace(/\bS\s*A\s*S\b|\bSAS\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COLUMNA: Record<CanalAnimalTipo, 'novillo' | 'novilla' | 'vaca' | 'toro' | 'bufalo'> = { novillo: 'novillo', novilla: 'novilla', vaca: 'vaca', toro: 'toro', bufalo: 'bufalo', bufala: 'bufalo' };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Columnas del histórico que se comparan antes/después para dejar rastro. */
const SEGUIDAS = { novillo: 'novillo', novilla: 'novilla', vaca: 'vaca', toro: 'toro', bufalo: 'bufalo', pieles: 'pielKg', pesoPieKg: 'pepKg', pesoCalienteKg: 'pecKg' } as const;

/**
 * Crea/actualiza la fila de la orden si todos sus animales tienen las piezas esperadas; si dejó de
 * estar completa, la quita. Devuelve los campos que cambiaron (ya anotados en la tabla de ediciones).
 */
export async function sincronizarHistoricoOrden(db: Db, plantId: string, ordenBeneficioId: string, editedById: string, motivo?: string | null) {
  const orden = await db.ordenBeneficio.findFirst({ where: { id: ordenBeneficioId, plantId }, include: { eventos: { include: { canalPiezas: true }, orderBy: { sequence: 'asc' } } } });
  const completa =
    !!orden &&
    !orden.deletedAt &&
    orden.eventos.length > 0 &&
    orden.eventos.length >= orden.animalCount &&
    orden.eventos.every((e) => {
      const req = piezasEsperadas(e.canalTipo);
      return req.length > 0 && req.every((pz) => e.canalPiezas.some((p) => p.pieza === pz));
    });
  if (!orden || !completa) {
    await db.historicoBeneficio.deleteMany({ where: { ordenBeneficioId } });
    return [] as string[];
  }

  const guias = orden.guias.map((g) => g.trim()).filter(Boolean);
  const camiones = await db.pesoCamion.findMany({ where: { plantId, deletedAt: null, guia: { in: guias } }, orderBy: { reference: 'asc' } });

  let pesoPie = 0;
  if (guias.length === 1) {
    const [previas, animales] = await Promise.all([
      db.ordenBeneficio.aggregate({ _sum: { animalCount: true }, where: { plantId, deletedAt: null, date: orden.date, guias: { has: guias[0] }, reference: { lt: orden.reference } } }),
      db.pesoEnPie.findMany({ where: { plantId, deletedAt: null, guia: guias[0], OR: [{ date: orden.date }, { ordenBeneficioId: orden.id }] }, select: { reference: true, pesoTotalKg: true, ordenBeneficioId: true, ordenSequence: true } }),
    ]);
    const desfase = previas._sum.animalCount ?? 0;
    const explicitos = animales.filter((a) => a.ordenBeneficioId === orden.id);
    const porSeq = new Map(explicitos.map((a) => [a.ordenSequence, Number(a.pesoTotalKg ?? 0)]));
    const porRef = new Map(animales.map((a) => [a.reference, Number(a.pesoTotalKg ?? 0)]));
    for (const e of orden.eventos) pesoPie += explicitos.length ? (porSeq.get(e.sequence) ?? 0) : (porRef.get(desfase + e.sequence) ?? 0);
  } else if (guias.length > 1) {
    const asignados = await db.pesoEnPie.aggregate({ _sum: { pesoTotalKg: true }, _count: true, where: { plantId, deletedAt: null, ordenBeneficioId: orden.id } });
    const agg = asignados._count ? asignados : await db.pesoEnPie.aggregate({ _sum: { pesoTotalKg: true }, _count: true, where: { plantId, deletedAt: null, date: orden.date, guia: { in: guias } } });
    pesoPie = Number(agg._sum.pesoTotalKg ?? 0);
  }

  const reses = { novillo: 0, novilla: 0, vaca: 0, toro: 0, bufalo: 0 };
  let pieles = 0;
  let caliente = 0;
  for (const e of orden.eventos) {
    reses[e.canalAnimalTipo ? COLUMNA[e.canalAnimalTipo] : 'vaca']++;
    pieles += Number(e.pesoPielKg ?? 0);
    caliente += e.canalPiezas.reduce((s, p) => s + Number(p.pesoKg), 0);
  }
  const unico = (vals: (string | null)[]) => [...new Set(vals.map((v) => v?.trim()).filter(Boolean))].join(' / ') || null;
  const tarifas = await db.historicoTarifa.findMany({ where: { plantId } });
  const tarifa = tarifas.find((x) => nombreTarifa(x.cliente) === nombreTarifa(orden.cliente));

  const data = {
    plantId,
    fecha: orden.date,
    proveedor: unico(camiones.map((c) => c.proveedor)),
    firmador: orden.cliente,
    cliente: orden.cliente,
    granja: unico(camiones.map((c) => c.procedencia)),
    guiaIca: guias.join(' / ') || null,
    lote: orden.reference,
    ...reses,
    pieles: Math.round(pieles),
    pesoPieKg: pesoPie ? r2(pesoPie) : null,
    pesoCalienteKg: r2(caliente),
    tarifa: tarifa ? Number(tarifa.valorBase) : 0,
  };

  const previa = await db.historicoBeneficio.findUnique({ where: { ordenBeneficioId } });
  const fila = await db.historicoBeneficio.upsert({ where: { ordenBeneficioId }, create: { ...data, ordenBeneficioId, createdById: orden.createdById }, update: data });
  if (!previa) return [] as string[];

  const texto = (v: unknown) => (v == null ? null : String(Number(v)));
  const cambios: { campo: string; valorAnterior: string | null; valorNuevo: string | null }[] = [];
  for (const [col, campo] of Object.entries(SEGUIDAS) as [keyof typeof SEGUIDAS, string][]) {
    const antes = texto(previa[col]);
    const despues = texto(data[col]);
    if (antes !== despues) cambios.push({ campo, valorAnterior: antes, valorNuevo: despues });
  }
  if (cambios.length) await db.historicoBeneficioEdicion.createMany({ data: cambios.map((c) => ({ historicoId: fila.id, campo: c.campo, valorAnterior: c.valorAnterior, valorNuevo: c.valorNuevo, motivo: motivo?.trim() || 'Corrección desde Editar canal caliente', editedById })) });
  return cambios.map((c) => c.campo);
}
