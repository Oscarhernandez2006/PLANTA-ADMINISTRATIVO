import {
  ArrowLeftRight,
  Beef,
  Boxes,
  Calculator,
  Factory,
  FileSignature,
  FileText,
  History,
  Layers,
  ListOrdered,
  Package,
  PackageOpen,
  PackagePlus,
  Pencil,
  Recycle,
  ScanBarcode,
  Search,
  ShieldCheck,
  Snowflake,
  SquarePen,
  Tags,
  Truck,
  UserCog,
  Users,
  Warehouse,
} from 'lucide-react';

export interface NavItem {
  /** Ruta del módulo. Es también la clave del permiso guardada en AppUser.modulos: la misma que usa PLANTA. */
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Código con el que la planta conoce el módulo en FrigoAPP ("02.0", "04.3D"…); se muestra delante del nombre. */
  codigo?: string;
  /** Ya migrado a SIGPRO Web. Los demás se muestran en el menú pero aún abren en PLANTA. */
  disponible?: boolean;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

/**
 * 02. Recibo de materia prima: los mismos submódulos, códigos y orden que tiene FrigoAPP.
 * Todos están pendientes de construir en SIGPRO Web; se van marcando `disponible` a medida que
 * se migran. Las rutas son también las claves de permiso.
 */
const reciboMateriaPrima: NavItem[] = [
  { codigo: '02.0', to: '/recibo-materia-prima/informe-sacrificio', label: 'Informe sacrificio', icon: FileText, disponible: true },
  { codigo: '02.0', to: '/recibo-materia-prima/consolidado-historico', label: 'Informe consolidado histórico', icon: History, disponible: true },
  { codigo: '02.1', to: '/recibo-materia-prima/registrar', label: 'Registrar', icon: Pencil, disponible: true },
  { codigo: '02.2', to: '/recibo-materia-prima/editar', label: 'Editar información', icon: SquarePen, disponible: true },
  { codigo: '04.4', to: '/recibo-materia-prima/consultar-animal', label: 'Consultar por número de animal', icon: Search, disponible: true },
  { codigo: '04.4', to: '/recibo-materia-prima/mover-animales', label: 'Mover animales', icon: ArrowLeftRight, disponible: true },
  { codigo: '04.3D', to: '/recibo-materia-prima/editar-guia', label: 'Editar guía', icon: FileSignature, disponible: true },
  { codigo: '05.2', to: '/recibo-materia-prima/editar-canal-caliente', label: 'Editar información canal caliente', icon: Beef, disponible: true },
  { codigo: '02.3', to: '/recibo-materia-prima/cargue-existencias-canales', label: 'Cargue de existencias canales', icon: PackagePlus, disponible: true },
];

/** 04. Orden de producción: los submódulos de FrigoAPP (desposte y acondicionamiento). */
const ordenProduccion: NavItem[] = [
  { codigo: '01.6', to: '/orden-produccion/informe-desposte', label: 'Informe desposte', icon: FileText, disponible: true },
  { codigo: '01.6', to: '/orden-produccion/informe-acondicionamiento', label: 'Informe acondicionamiento', icon: FileText, disponible: true },
  { codigo: '04.1', to: '/orden-produccion/listar', label: 'Listar', icon: ListOrdered, disponible: true },
  { codigo: '04.2', to: '/orden-produccion/registrar', label: 'Registrar', icon: Pencil, disponible: true },
  { codigo: '04.5', to: '/orden-produccion/editar', label: 'Editar información', icon: SquarePen, disponible: true },
];

/** 07. Embalaje: etiquetas (consulta con trazabilidad completa). */
const embalaje: NavItem[] = [
  { codigo: '07.2', to: '/embalaje/consultar-etiqueta', label: 'Consultar etiqueta', icon: Search, disponible: true },
  { codigo: '07.4', to: '/embalaje/etiquetas-por-vencer', label: 'Etiquetas por vencer', icon: Recycle, disponible: true },
  { codigo: '07.5', to: '/embalaje/etiquetas-pendientes', label: 'Etiquetas pendientes', icon: PackageOpen, disponible: true },
];

/** 08A. Despacho: informes primero; luego órdenes de despacho (listar, registrar, editar) y guías. */
const despacho: NavItem[] = [
  { codigo: '01.7', to: '/despacho/informe-canal-caliente', label: 'Informe canal caliente', icon: FileText, disponible: true },
  { codigo: '01.7', to: '/despacho/informe-canal-fria', label: 'Informe canal fría', icon: FileText, disponible: true },
  { codigo: '01.7', to: '/despacho/informe-productos', label: 'Informe productos', icon: FileText, disponible: true },
  { codigo: '08.1', to: '/despacho/listar', label: 'Listar', icon: ListOrdered, disponible: true },
  { codigo: '08.2', to: '/despacho/registrar', label: 'Registrar', icon: Pencil, disponible: true },
  { codigo: '08.3', to: '/despacho/editar', label: 'Editar información', icon: SquarePen, disponible: true },
  { codigo: '01.7D', to: '/despacho/guias-transporte', label: 'Guías de transporte', icon: Truck, disponible: true },
];

/** 07B. Logística: órdenes de inventario (punteo por bodega desde la terminal). */
const logistica: NavItem[] = [
  { codigo: '07B.1', to: '/logistica/listar', label: 'Listar', icon: ListOrdered, disponible: true },
  { codigo: '07B.2', to: '/logistica/registrar', label: 'Registrar', icon: Pencil, disponible: true },
  { codigo: '07B.5', to: '/logistica/editar', label: 'Editar información', icon: SquarePen, disponible: true },
];

/** 08B. Inventario: existencias de productos por cliente → producto → orden → empaques, y punteo por lote (OI por OP). */
const inventario: NavItem[] = [
  { codigo: '01.8.1', to: '/inventario/general-productos', label: 'General productos', icon: Boxes, disponible: true },
  { codigo: '01.8.1', to: '/inventario/general-canales', label: 'General canales', icon: Beef, disponible: true },
  { codigo: '01.8', to: '/inventario/bodegas', label: 'Bodegas', icon: Warehouse, disponible: true },
  { codigo: '08B.1', to: '/inventario/punteo-lote/listar', label: 'Punteo por lote · Listar', icon: ListOrdered, disponible: true },
  { codigo: '08B.2', to: '/inventario/punteo-lote/registrar', label: 'Punteo por lote · Registrar', icon: Pencil, disponible: true },
  { codigo: '08B.5', to: '/inventario/punteo-lote/editar', label: 'Punteo por lote · Editar información', icon: SquarePen, disponible: true },
];

/** 08C. Liquidaciones: liquidación de la compra del ganado propio a partir de las órdenes de beneficio. */
const liquidaciones: NavItem[] = [{ codigo: '08C', to: '/liquidaciones', label: 'Liquidaciones', icon: Calculator, disponible: true }];

/**
 * Panel de configuración (la tuerca): va aparte del menú de módulos, con los módulos de FrigoAPP
 * que se van a migrar y su numeración. Los que aún no existen en SIGPRO Web se ven atenuados
 * ("Pronto"). Permisos es propio del web (en FrigoAPP va dentro de Usuarios).
 */
export const configuracionItems: NavItem[] = [
  { codigo: '09', to: '/configuracion/usuarios', label: 'Usuarios', icon: UserCog, disponible: true },
  { codigo: '09', to: '/configuracion/permisos', label: 'Permisos', icon: ShieldCheck, disponible: true },
  { codigo: '10', to: '/configuracion/clientes', label: 'Proveedores / Clientes', icon: Users, disponible: true },
  { codigo: '12', to: '/configuracion/categorias', label: 'Categorías', icon: Tags, disponible: true },
  { codigo: '13', to: '/configuracion/productos', label: 'Productos', icon: Package, disponible: true },
  { codigo: '16', to: '/configuracion/piezas-desposte', label: 'Piezas desposte', icon: Layers, disponible: true },
  { codigo: '16', to: '/configuracion/conservacion', label: 'Conservación', icon: Snowflake, disponible: true },
];

/**
 * Módulos del administrativo (SIGPRO Web), por grupo. Cada ruta es la clave de permiso que se
 * guarda en AppUser.modulos; es el registro que usa Configuración → Permisos (sección
 * "Administrativos") y con el que se resuelve el permiso de cada pantalla. Los módulos de
 * estación están en `lib/modulos-operativos.ts`. Debe coincidir con
 * apps/api/src/common/auth/modulos-administrativos.ts.
 */
export const navGroups: NavGroup[] = [
  { title: '02. Recibo de materia prima', items: reciboMateriaPrima },
  { title: '04. Orden de producción', items: ordenProduccion },
  { title: '07. Embalaje', items: embalaje },
  { title: '07B. Logística', items: logistica },
  { title: '08A. Despacho', items: despacho },
  { title: '08B. Inventario', items: inventario },
  { title: '08C. Liquidaciones', items: liquidaciones },
  { title: 'Configuración', items: configuracionItems },
];

export interface MenuGrupo {
  /** Código con el que se conoce el grupo en planta (viene de FrigoAPP): "02", "07B", "08A"… */
  codigo: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Submódulos del grupo. Deben ser rutas de `navGroups` para que apliquen los permisos. */
  items: NavItem[];
  /** Grupo de un solo módulo: al tocarlo abre la vista enseguida, sin pasar por la lista de submódulos. */
  directo?: boolean;
}

/**
 * Menú principal del administrativo (el de las tres líneas), con los mismos grupos y numeración
 * que usa la planta en FrigoAPP. Cada grupo se despliega para mostrar sus submódulos; los
 * submódulos de cada grupo están pendientes de definir.
 */
export const menuPrincipal: MenuGrupo[] = [
  { codigo: '02', title: 'Recibo de materia prima', icon: PackageOpen, items: reciboMateriaPrima },
  { codigo: '04', title: 'Orden de producción', icon: Factory, items: ordenProduccion },
  { codigo: '07', title: 'Embalaje', icon: ScanBarcode, items: embalaje },
  { codigo: '07B', title: 'Logística', icon: Boxes, items: logistica },
  { codigo: '08A', title: 'Despacho', icon: Truck, items: despacho },
  { codigo: '08B', title: 'Inventario', icon: Warehouse, items: inventario },
  { codigo: '08C', title: 'Liquidaciones', icon: Calculator, items: liquidaciones, directo: true },
];
