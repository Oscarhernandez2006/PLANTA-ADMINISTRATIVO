import {
  Beef,
  Scale,
  ScanBarcode,
  Snowflake,
  ThermometerSnowflake,
  ThermometerSun,
  Truck,
  Weight,
} from 'lucide-react';
import type { NavGroup } from '@/components/layout/nav-config';
import type { Accion } from '@/lib/permisos';

/*
 * Módulos del operativo de estaciones (SIGPRO Operativo) para asignarlos desde Configuración →
 * Permisos del web. Las rutas y las acciones son las mismas de
 * SIGPRO-OPERATIVO/apps/web/src/components/layout/nav-config.tsx y lib/permisos.ts: la clave de
 * permiso que se guarda en AppUser.modulos es la ruta. Un usuario sin ninguno de estos módulos
 * no puede ingresar al Operativo (y sin módulos administrativos no ingresa al web).
 */

export const GRUPOS_OPERATIVOS: NavGroup[] = [
  {
    title: 'Beneficio',
    items: [
      { to: '/peso-en-camion', label: 'Báscula camionera', icon: Truck, disponible: true },
      { to: '/peso-en-pie', label: 'Báscula en pie', icon: Weight, disponible: true },
      { to: '/sacrificio', label: 'Sacrificio', icon: Beef, disponible: true },
      { to: '/pieles', label: 'Pieles', icon: Scale, disponible: true },
      { to: '/canal-caliente', label: 'Canal caliente', icon: ThermometerSun, disponible: true },
    ],
  },
  {
    title: 'Desposte',
    items: [
      { to: '/rotulado-desposte', label: 'Etiquetado desposte', icon: ScanBarcode, disponible: true },
      { to: '/rotulado-acondicionamiento', label: 'Etiquetado acondicionamiento', icon: ScanBarcode, disponible: true },
    ],
  },
  {
    title: 'Logística',
    items: [
      { to: '/canal-fria', label: 'Canal fría', icon: Snowflake, disponible: true },
      { to: '/traslado', label: 'Traslado porcionado', icon: Truck, disponible: true },
      { to: '/traslado-inyectado', label: 'Traslado inyectado', icon: Truck, disponible: true },
      { to: '/despacho-caliente', label: 'Despacho caliente', icon: ThermometerSun, disponible: true },
      { to: '/despacho-frio', label: 'Despacho frío', icon: ThermometerSnowflake, disponible: true },
      { to: '/despacho-posta', label: 'Despacho posta', icon: Beef, disponible: true },
    ],
  },
];

export const MODULOS_OPERATIVOS = GRUPOS_OPERATIVOS.flatMap((g) => g.items.map((i) => i.to));

/** Acciones de cada módulo operativo (mismas claves que SIGPRO Operativo). */
export const ACCIONES_OPERATIVAS: Record<string, { accion: Accion; label: string }[]> = {
  '/peso-en-camion': [
    { accion: 'editar', label: 'Editar guía' },
    { accion: 'eliminar', label: 'Eliminar guía' },
    { accion: 'cerrar', label: 'Cerrar guía' },
  ],
  '/peso-en-pie': [
    { accion: 'editar', label: 'Editar pesaje' },
    { accion: 'eliminar', label: 'Eliminar pesaje' },
    { accion: 'cerrar', label: 'Cerrar guía' },
  ],
  '/sacrificio': [
    { accion: 'deshacer', label: 'Deshacer animal' },
    { accion: 'cerrar', label: 'Cerrar orden' },
  ],
  '/pieles': [
    { accion: 'editar', label: 'Editar peso de piel' },
    { accion: 'cerrar', label: 'Cerrar lote' },
  ],
  '/canal-caliente': [
    { accion: 'editar', label: 'Editar pieza' },
    { accion: 'reimprimir', label: 'Reimprimir precintos' },
    { accion: 'cerrar', label: 'Cerrar lote' },
  ],
  '/rotulado-desposte': [
    { accion: 'eliminar', label: 'Borrar etiqueta' },
    { accion: 'reimprimir', label: 'Reimprimir etiquetas' },
    { accion: 'cerrar', label: 'Cerrar orden de producción' },
  ],
  '/rotulado-acondicionamiento': [
    { accion: 'eliminar', label: 'Borrar etiqueta' },
    { accion: 'reimprimir', label: 'Reimprimir etiquetas' },
    { accion: 'cerrar', label: 'Cerrar orden de acondicionamiento' },
  ],
  '/canal-fria': [
    { accion: 'eliminar', label: 'Quitar canal del despacho' },
    { accion: 'cerrar', label: 'Cerrar orden' },
  ],
  '/despacho-caliente': [
    { accion: 'eliminar', label: 'Quitar del despacho' },
    { accion: 'cerrar', label: 'Cerrar despacho' },
  ],
  '/despacho-frio': [
    { accion: 'eliminar', label: 'Quitar del despacho' },
    { accion: 'cerrar', label: 'Cerrar despacho' },
  ],
  '/despacho-posta': [
    { accion: 'eliminar', label: 'Quitar del despacho' },
    { accion: 'cerrar', label: 'Cerrar despacho' },
  ],
};
