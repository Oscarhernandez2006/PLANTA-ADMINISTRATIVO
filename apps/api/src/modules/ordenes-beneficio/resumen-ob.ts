import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { idsFantasma, nombreVisible } from '../../common/fantasma';

/* Resumen operativo de una orden de beneficio (Registrar 2.0 y Editar 2.0): lo que lleva en Box,
 * Pieles y Canal Caliente, kg, rendimiento, quién la abrió y su planeación del día. Lo comparten
 * "Órdenes del día" (Registrar) y la lista de Editar / Mover animales / Editar canal caliente. */

const iso = (d: Date) => d.toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;

export const SELECT_RESUMEN_OB = {
  id: true,
  reference: true,
  date: true,
  cliente: true,
  guias: true,
  animalCount: true,
  status: true,
  ordenDia: true,
  corralSalida: true,
  observaciones: true,
  subproductoDestino: true,
  cabezasPatas: true,
  createdAt: true,
  createdById: true,
  pielesCerradaAt: true,
  canalCalienteCerradaAt: true,
  animales: { where: { deletedAt: null }, select: { proveedor: true, procedencia: true, corral: true, pesoTotalKg: true, tipoAnimal: true } },
  eventos: { select: { stunnedAt: true, pesoPielKg: true, canalPiezas: { select: { pesoKg: true } } } },
  bitacora: { select: { userId: true } },
} satisfies Prisma.OrdenBeneficioSelect;

type FilaOB = Prisma.OrdenBeneficioGetPayload<{ select: typeof SELECT_RESUMEN_OB }>;

/** Estado real de la orden según lo que pasó en planta (independiente del campo activo/inactivo/procesado). */
export type EstadoReal = 'programada' | 'en_box' | 'en_pieles' | 'en_canal' | 'por_cerrar' | 'cerrada';

export function resumirOrden(f: FilaOB, nombre: Map<string, string>, jornada?: string, ocultos: Set<string> = new Set()) {
  const unicos = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => x?.trim()).filter((x): x is string => !!x))];
  const tumbados = f.eventos.map((e) => e.stunnedAt.getTime());
  const conCanal = f.eventos.filter((e) => e.canalPiezas.length > 0);
  const kgCanal = f.eventos.reduce((s, e) => s + e.canalPiezas.reduce((t, p) => t + Number(p.pesoKg), 0), 0);
  const kgPie = f.animales.reduce((s, a) => s + Number(a.pesoTotalKg ?? 0), 0);
  const tipos = new Map<string, number>();
  for (const a of f.animales) {
    const t = a.tipoAnimal?.trim().toUpperCase() || 'SIN TIPO';
    tipos.set(t, (tipos.get(t) ?? 0) + 1);
  }
  const pieles = f.eventos.filter((e) => e.pesoPielKg != null).length;
  const completa = f.eventos.length >= f.animalCount && f.animalCount > 0;
  // 'por_cerrar': todo sacrificado y pesado en canal, pero el operario aún no cerró la orden en Canal Caliente.
  const estadoReal: EstadoReal = f.canalCalienteCerradaAt ? 'cerrada' : completa && conCanal.length >= f.animalCount ? 'por_cerrar' : conCanal.length > 0 ? 'en_canal' : pieles > 0 || f.pielesCerradaAt ? 'en_pieles' : f.eventos.length > 0 ? 'en_box' : 'programada';
  return {
    id: f.id,
    reference: f.reference,
    date: iso(f.date),
    deOtroDia: jornada ? iso(f.date) !== jornada : false,
    cliente: f.cliente,
    guias: f.guias,
    animalCount: f.animalCount,
    status: f.status,
    estadoReal,
    ordenDia: f.ordenDia,
    corralSalida: f.corralSalida,
    observaciones: f.observaciones,
    subproductoDestino: f.subproductoDestino,
    cabezasPatas: f.cabezasPatas,
    creadaAt: f.createdAt.toISOString(),
    creadaPor: nombre.get(f.createdById) ?? '—',
    proveedor: unicos(f.animales.map((a) => a.proveedor)).join(' / ') || null,
    procedencia: unicos(f.animales.map((a) => a.procedencia)).join(' / ') || null,
    corrales: unicos(f.animales.map((a) => a.corral)),
    tipos: [...tipos].map(([tipo, cantidad]) => ({ tipo, cantidad })).sort((a, b) => b.cantidad - a.cantidad),
    kgPie: r1(kgPie),
    box: { n: f.eventos.length, primera: tumbados.length ? new Date(Math.min(...tumbados)).toISOString() : null, ultima: tumbados.length ? new Date(Math.max(...tumbados)).toISOString() : null },
    pieles: { n: pieles, cerradaAt: f.pielesCerradaAt?.toISOString() ?? null },
    canal: { n: conCanal.length, kg: r1(kgCanal), cerradaAt: f.canalCalienteCerradaAt?.toISOString() ?? null },
    rendimiento: kgPie > 0 && completa && conCanal.length === f.eventos.length ? r1((kgCanal / kgPie) * 100) : null,
    bitacora: f.bitacora.filter((b) => !ocultos.has(b.userId)).length,
    eliminable: f.eventos.length === 0,
  };
}

export type ResumenOB = ReturnType<typeof resumirOrden>;

/** Consulta y resume las órdenes que cumplan `where`, con el nombre de quien las abrió. */
export async function resumirOrdenes(prisma: PrismaService, where: Prisma.OrdenBeneficioWhereInput, orderBy: Prisma.OrdenBeneficioOrderByWithRelationInput[], take: number, jornada?: string): Promise<ResumenOB[]> {
  const filas = await prisma.ordenBeneficio.findMany({ where, orderBy, select: SELECT_RESUMEN_OB, take });
  const ids = [...new Set(filas.flatMap((f) => [f.createdById, ...f.bitacora.map((b) => b.userId)]))];
  const usuarios = ids.length ? await prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, role: true } }) : [];
  const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
  const ocultos = idsFantasma(usuarios);
  return filas.map((f) => resumirOrden(f, nombre, jornada, ocultos));
}
