import { navGroups } from '@/components/layout/nav-config';
import { useAuth } from '@/features/auth/auth-context';

/** Lo mínimo del usuario que hace falta para evaluar permisos. */
export interface UsuarioPermisos {
  accesoTotal?: boolean;
  modulos?: string[];
}

/** Ruta de módulo (clave de permiso) a la que pertenece una URL, o null si no es un módulo del menú. */
export function moduloDeRuta(pathname: string): string | null {
  for (const g of navGroups) {
    for (const item of g.items) {
      if (pathname === item.to || pathname.startsWith(`${item.to}/`)) return item.to;
    }
  }
  return null;
}

/** ¿El usuario puede ver/usar el módulo? Las páginas fuera del menú (inicio) siempre se permiten. */
export function tieneModulo(user: UsuarioPermisos | null | undefined, modulo: string | null) {
  if (!modulo) return true;
  if (!user) return false;
  return !!user.accesoTotal || (user.modulos ?? []).includes(modulo);
}

export type Accion = 'editar' | 'eliminar' | 'deshacer' | 'cerrar' | 'anular' | 'reabrir' | 'reimprimir' | 'lote' | 'programar' | 'siesa';

/**
 * Acciones de cada módulo (Configuración → Permisos). Tener el módulo da todas sus acciones;
 * las quitadas se guardan en `modulos` como `-<ruta>:<accion>`. El servidor valida las mismas
 * claves (apps/api/src/common/auth/acciones.ts). Cada módulo que se migre desde PLANTA trae
 * aquí sus acciones con las mismas claves.
 */
export const ACCIONES_MODULO: Record<string, { accion: Accion; label: string }[]> = {
  '/embalaje/consultar-etiqueta': [
    { accion: 'eliminar', label: 'Eliminar etiquetas del inventario' },
    { accion: 'deshacer', label: 'Restaurar etiquetas eliminadas (deshacer)' },
  ],
  '/despacho/guias-transporte': [{ accion: 'eliminar', label: 'Eliminar guías de transporte' }],
  '/embalaje/etiquetas-pendientes': [
    { accion: 'eliminar', label: 'Eliminar etiquetas pendientes y limpiar canastillas vacías' },
    { accion: 'cerrar', label: 'Cerrar canastillas abiertas con piezas (como la estación)' },
  ],
  '/despacho/editar': [
    { accion: 'reabrir', label: 'Reabrir órdenes de despacho alistadas' },
    { accion: 'cerrar', label: 'Cerrar (alistar) órdenes de despacho sin pasar por la estación' },
    { accion: 'anular', label: 'Anular órdenes de despacho sin registros' },
    { accion: 'programar', label: 'Cambiar la fecha de proceso (ayer / hoy / mañana)' },
  ],
  '/despacho/registrar': [
    { accion: 'lote', label: 'Registrar varias órdenes de una vez (una por tienda)' },
    { accion: 'programar', label: 'Registrar órdenes para mañana' },
  ],
  '/inventario/general-productos': [{ accion: 'editar', label: 'Trasladar canastillas entre bodegas' }],
  '/inventario/general-canales': [{ accion: 'editar', label: 'Trasladar canales entre bodegas' }],
  '/liquidaciones': [
    { accion: 'editar', label: 'Crear liquidaciones, digitar pesos, precios y tarifas, y cambiar la configuración' },
    { accion: 'cerrar', label: 'Liquidar (congelar el resultado)' },
    { accion: 'reabrir', label: 'Reabrir liquidaciones liquidadas' },
    { accion: 'siesa', label: 'Cargar liquidaciones a SIESA' },
    { accion: 'eliminar', label: 'Eliminar liquidaciones pendientes' },
  ],
  '/recibo-materia-prima/consolidado-historico': [{ accion: 'editar', label: 'Corregir lotes del histórico (con historial)' }],
  '/recibo-materia-prima/registrar': [{ accion: 'eliminar', label: 'Eliminar órdenes sin animales sacrificados' }],
  '/recibo-materia-prima/editar': [{ accion: 'reabrir', label: 'Reabrir en Box órdenes ya procesadas' }],
  '/recibo-materia-prima/editar-canal-caliente': [{ accion: 'editar', label: 'Corregir el peso en frío de piezas ya despachadas' }],
  '/orden-produccion/registrar': [{ accion: 'cerrar', label: 'Registrar órdenes ya cerradas (sin pasar por la estación)' }],
  '/orden-produccion/editar': [
    { accion: 'cerrar', label: 'Cerrar órdenes de producción (como el supervisor en la estación)' },
    { accion: 'reabrir', label: 'Reabrir órdenes de producción cerradas' },
    { accion: 'anular', label: 'Anular órdenes sin etiquetas' },
    { accion: 'editar', label: 'Cambiar la fecha de proceso de órdenes con etiquetas' },
  ],
};

export const accionDenegada = (modulo: string, accion: Accion) => `-${modulo}:${accion}`;

export function tieneAccion(user: UsuarioPermisos | null | undefined, modulo: string, accion: Accion) {
  if (!user) return false;
  if (user.accesoTotal) return true;
  const modulos = user.modulos ?? [];
  return modulos.includes(modulo) && !modulos.includes(accionDenegada(modulo, accion));
}

/** Acciones del usuario actual en un módulo: `const puede = usePuede('/clientes'); puede('editar')`. */
export function usePuede(modulo: string) {
  const { user } = useAuth();
  return (accion: Accion) => tieneAccion(user, modulo, accion);
}

/** Módulos del menú a los que el usuario tiene acceso, agrupados (grupos vacíos se omiten). */
export function useModulosPermitidos() {
  const { user } = useAuth();
  return navGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => tieneModulo(user, i.to)) }))
    .filter((g) => g.items.length > 0);
}
