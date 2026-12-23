/**
 * Rutas (claves de permiso en AppUser.modulos) de los módulos del administrativo (SIGPRO Web).
 * Deben coincidir con `to` en apps/web/src/components/layout/nav-config.tsx (menú principal y
 * panel de configuración). Un usuario sin acceso a ninguno de ellos no puede iniciar sesión en
 * SIGPRO Web, igual que el Operativo exige algún módulo operativo.
 */
export const MODULOS_ADMINISTRATIVOS = [
  // 02. Recibo de materia prima
  '/recibo-materia-prima/informe-sacrificio',
  '/recibo-materia-prima/consolidado-historico',
  '/recibo-materia-prima/registrar',
  '/recibo-materia-prima/editar',
  '/recibo-materia-prima/consultar-animal',
  '/recibo-materia-prima/mover-animales',
  '/recibo-materia-prima/editar-guia',
  '/recibo-materia-prima/editar-canal-caliente',
  '/recibo-materia-prima/cargue-existencias-canales',
  // 04. Orden de producción
  '/orden-produccion/informe-desposte',
  '/orden-produccion/informe-acondicionamiento',
  '/orden-produccion/listar',
  '/orden-produccion/registrar',
  '/orden-produccion/editar',
  // 07. Embalaje
  '/embalaje/consultar-etiqueta',
  '/embalaje/etiquetas-por-vencer',
  '/embalaje/etiquetas-pendientes',
  // 07B. Logística
  '/logistica/listar',
  '/logistica/registrar',
  '/logistica/editar',
  // 08A. Despacho
  '/despacho/informe-canal-caliente',
  '/despacho/informe-canal-fria',
  '/despacho/informe-productos',
  '/despacho/listar',
  '/despacho/registrar',
  '/despacho/editar',
  '/despacho/guias-transporte',
  // 08B. Inventario
  '/inventario/general-productos',
  '/inventario/general-canales',
  '/inventario/bodegas',
  '/inventario/punteo-lote/listar',
  '/inventario/punteo-lote/registrar',
  '/inventario/punteo-lote/editar',
  // 08C. Liquidaciones
  '/liquidaciones',
  // Configuración
  '/configuracion/usuarios',
  '/configuracion/permisos',
  '/configuracion/clientes',
  '/configuracion/categorias',
  '/configuracion/productos',
  '/configuracion/piezas-desposte',
  '/configuracion/conservacion',
] as const;

export function tieneAlgunModuloAdministrativo(user: { accesoTotal: boolean; modulos: string[] }) {
  return user.accesoTotal || user.modulos.some((m) => (MODULOS_ADMINISTRATIVOS as readonly string[]).includes(m));
}

export const SIN_MODULOS_ADMINISTRATIVOS = 'Tu usuario no tiene acceso a ningún módulo del administrativo. Pide en Configuración → Permisos que te asignen los módulos que necesitas.';
