import type { PrismaClient } from '@prisma/client';

/**
 * Cómo ve el cliente cada producto: su PLU (`cliente_producto.plu`) y su nombre (`ref_plu_sku`).
 * Las etiquetas ZPL y los informes del cliente imprimen estos datos; si el cliente no los tiene
 * definidos se usan el código y el nombre globales del producto (Agropecuaria Santacruz: PLU = código).
 */
export interface ProductoBase {
  id: string;
  codigo: string;
  nombre: string;
}

export interface VistaProducto {
  codigo: string;
  nombre: string;
}

export type VistaCliente = (p: ProductoBase) => VistaProducto;

type Db = Pick<PrismaClient, 'clienteProducto'>;

export const vistaGlobal: VistaCliente = (p) => ({ codigo: p.codigo, nombre: p.nombre });

export function aplicarVista(
  p: ProductoBase,
  cp: { plu: string | null; refPluSku: string | null } | undefined,
): VistaProducto {
  return {
    codigo: cp?.plu?.trim() || p.codigo,
    nombre: cp?.refPluSku?.trim() || p.nombre,
  };
}

/** Resuelve de una vez la vista de un cliente para varios productos. */
export async function vistaProductosCliente(
  db: Db,
  clienteId: string | null | undefined,
  productIds: Iterable<string>,
): Promise<VistaCliente> {
  const ids = [...new Set(productIds)];
  if (!clienteId || !ids.length) return vistaGlobal;
  const filas = await db.clienteProducto.findMany({
    where: { clienteId, productId: { in: ids } },
    select: { productId: true, plu: true, refPluSku: true },
  });
  const porProducto = new Map(filas.map((f) => [f.productId, f]));
  return (p) => aplicarVista(p, porProducto.get(p.id));
}

/** Vista por cliente cuando las filas vienen de clientes distintos (p. ej. inventarios). */
export async function vistaPorCliente(
  db: Db,
  pares: Iterable<{ clienteId: string | null | undefined; productId: string }>,
): Promise<(clienteId: string | null | undefined, p: ProductoBase) => VistaProducto> {
  const porCliente = new Map<string, Set<string>>();
  for (const { clienteId, productId } of pares) {
    if (!clienteId) continue;
    let s = porCliente.get(clienteId);
    if (!s) porCliente.set(clienteId, (s = new Set()));
    s.add(productId);
  }
  if (!porCliente.size) return (_c, p) => vistaGlobal(p);
  const filas = await db.clienteProducto.findMany({
    where: { OR: [...porCliente].map(([clienteId, ids]) => ({ clienteId, productId: { in: [...ids] } })) },
    select: { clienteId: true, productId: true, plu: true, refPluSku: true },
  });
  const mapa = new Map(filas.map((f) => [`${f.clienteId}|${f.productId}`, f]));
  return (clienteId, p) => aplicarVista(p, clienteId ? mapa.get(`${clienteId}|${p.id}`) : undefined);
}
