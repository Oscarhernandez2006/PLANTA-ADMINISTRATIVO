import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { LoaderCircle } from 'lucide-react';
import { AppShell } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './features/auth/auth-context';
import { LoginPage } from './features/auth/LoginPage';
import { WelcomeScreen } from './features/auth/WelcomeScreen';
import { DashboardEnConstruccionPage } from './features/dashboard/DashboardEnConstruccionPage';
import { InformeSacrificioPage } from './features/informes/InformeSacrificioPage';
import { InformeConsolidadoHistoricoPage } from './features/informes/InformeConsolidadoHistoricoPage';
import { InformeSacrificioDetallePage } from './features/informes/InformeSacrificioDetallePage';
import { ConsultarAnimalPage } from './features/informes/ConsultarAnimalPage';
import { InformeAcondicionamientoPage, InformeDespostePage } from './features/informes/InformeDespostePage';
import { InformeAcondicionamientoDetallePage, InformeDesposteDetallePage } from './features/informes/InformeDesposteDetallePage';
import { TrasladoCanalesPage } from './features/informes/TrasladoCanalesPage';
import { EditarOrdenesProduccionPage, ListarOrdenesProduccionPage } from './features/ordenes-produccion/ListarOrdenesPage';
import { EditarOrdenProduccionPage } from './features/ordenes-produccion/EditarOrdenPage';
import { EditarOIsPage, EditarPunteoLotesPage, ListarOIPage, ListarPunteoLotePage } from './features/logistica/ListarOIPage';
import { DetalleOIPage, DetallePunteoLotePage } from './features/logistica/DetalleOIPage';
import { RegistrarOIPage } from './features/logistica/RegistrarOIPage';
import { RegistrarPunteoLotePage } from './features/logistica/RegistrarPunteoLotePage';
import { EditarOIPage, EditarPunteoLotePage } from './features/logistica/EditarOIPage';
import { ConsultarEtiquetaPage } from './features/embalaje/ConsultarEtiquetaPage';
import { EtiquetasPorVencerPage } from './features/embalaje/EtiquetasPorVencerPage';
import { EtiquetasPendientesPage } from './features/embalaje/EtiquetasPendientesPage';
import { InformeCanalesPage, RedirigirInformeCanal } from './features/despacho/InformeCanalesPage';
import { InformeCanalesDetallePage } from './features/despacho/InformeCanalDetallePage';
import { InformeProductosPage } from './features/despacho/InformeProductosPage';
import { InformeProductosDetallePage } from './features/despacho/InformeProductosDetallePage';
import { EditarDCListaPage, ListarDCPage } from './features/despacho/ListarDCPage';
import { DetalleDCPage } from './features/despacho/DetalleDCPage';
import { RegistrarDCPage } from './features/despacho/RegistrarDCPage';
import { EditarDCPage } from './features/despacho/EditarDCPage';
import { GuiasTransportePage } from './features/despacho/GuiasTransportePage';
import { CargueExistenciasCanalesPage } from './features/cargue-existencias/CargueExistenciasCanalesPage';
import { GeneralProductosPage } from './features/inventario/GeneralProductosPage';
import { GeneralBodegasPage } from './features/inventario/GeneralBodegasPage';
import { GeneralCanalesBodegaPage, GeneralCanalesClientePage } from './features/inventario/GeneralCanalesPage';
import { BodegasPage } from './features/inventario/BodegasPage';
import { LiquidacionesPage } from './features/liquidaciones/LiquidacionesPage';
import { LiquidacionPage } from './features/liquidaciones/LiquidacionPage';
import { UsuariosPage } from './features/configuracion/UsuariosPage';
import { PermisosPage } from './features/configuracion/PermisosPage';
import { CategoriasPage } from './features/configuracion/CategoriasPage';
import { ProductosPage } from './features/configuracion/ProductosPage';
import { ConservacionClientesPage, ConservacionProductosPage, PiezasDesposteClientesPage, PiezasDesposteProductosPage } from './features/configuracion/ClienteProductoPage';
import { ClientesPage } from './features/clientes/ClientesPage';
import { ClienteDetallePage } from './features/clientes/ClienteDetallePage';
import { TiendasPage } from './features/clientes/TiendasPage';
import { PuntosEnvioPage } from './features/clientes/PuntosEnvioPage';
import { FichaOrdenProduccionPage } from './features/ordenes-produccion/FichaOrdenPage';
import { RegistrarOrdenProduccionPage } from './features/ordenes-produccion/RegistrarOrdenPage';
import { InformeEmbalajeAcondPage, InformeEmbalajePage, InformeEmbalajeTiendasAcondPage, InformeEmbalajeTiendasPage } from './features/informes/InformeEmbalajePage';
import { RegistrarOrdenPage } from './features/ordenes-beneficio/RegistrarOrdenPage';
import { EditarOrdenesPage } from './features/ordenes-beneficio/EditarOrdenesPage';
import { EditarOrdenPage } from './features/ordenes-beneficio/EditarOrdenPage';
import { MoverAnimalesListaPage, MoverAnimalesPage } from './features/ordenes-beneficio/MoverAnimalesPage';
import { EditarGuiaPage, GuiasPage } from './features/edicion/GuiasPage';
import { CanalCalienteListaPage, EditarCanalCalientePage } from './features/edicion/CanalCalientePage';
import { TrazabilidadPublicaPage } from './features/informes/TrazabilidadPublicaPage';

// Rutas del administrativo. Cada módulo que se migre desde PLANTA agrega aquí su ruta
// y su entrada en components/layout/nav-config.tsx.
const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <DashboardEnConstruccionPage /> },
      // 02. Recibo de materia prima
      { path: 'recibo-materia-prima/informe-sacrificio', element: <InformeSacrificioPage /> },
      { path: 'recibo-materia-prima/informe-sacrificio/:ob', element: <InformeSacrificioDetallePage /> },
      { path: 'recibo-materia-prima/consolidado-historico', element: <InformeConsolidadoHistoricoPage /> },
      { path: 'recibo-materia-prima/registrar', element: <RegistrarOrdenPage /> },
      { path: 'recibo-materia-prima/editar', element: <EditarOrdenesPage /> },
      { path: 'recibo-materia-prima/editar/:id', element: <EditarOrdenPage /> },
      { path: 'recibo-materia-prima/mover-animales', element: <MoverAnimalesListaPage /> },
      { path: 'recibo-materia-prima/mover-animales/:id', element: <MoverAnimalesPage /> },
      { path: 'recibo-materia-prima/editar-guia', element: <GuiasPage /> },
      { path: 'recibo-materia-prima/editar-guia/:id', element: <EditarGuiaPage /> },
      { path: 'recibo-materia-prima/editar-canal-caliente', element: <CanalCalienteListaPage /> },
      { path: 'recibo-materia-prima/editar-canal-caliente/:id', element: <EditarCanalCalientePage /> },
      { path: 'recibo-materia-prima/cargue-existencias-canales', element: <CargueExistenciasCanalesPage /> },
      { path: 'orden-produccion/informe-desposte', element: <InformeDespostePage /> },
      { path: 'orden-produccion/informe-desposte/:id', element: <InformeDesposteDetallePage /> },
      { path: 'orden-produccion/informe-desposte/:id/traslado', element: <TrasladoCanalesPage /> },
      { path: 'orden-produccion/informe-desposte/:id/embalaje', element: <InformeEmbalajePage /> },
      { path: 'orden-produccion/informe-desposte/:id/embalaje-tiendas', element: <InformeEmbalajeTiendasPage /> },
      { path: 'orden-produccion/informe-acondicionamiento', element: <InformeAcondicionamientoPage /> },
      { path: 'orden-produccion/informe-acondicionamiento/:id', element: <InformeAcondicionamientoDetallePage /> },
      { path: 'orden-produccion/informe-acondicionamiento/:id/embalaje', element: <InformeEmbalajeAcondPage /> },
      { path: 'orden-produccion/informe-acondicionamiento/:id/embalaje-tiendas', element: <InformeEmbalajeTiendasAcondPage /> },
      { path: 'orden-produccion/listar', element: <ListarOrdenesProduccionPage /> },
      { path: 'orden-produccion/listar/:servicio/:id', element: <FichaOrdenProduccionPage /> },
      { path: 'orden-produccion/registrar', element: <RegistrarOrdenProduccionPage /> },
      { path: 'orden-produccion/editar', element: <EditarOrdenesProduccionPage /> },
      { path: 'orden-produccion/editar/:servicio/:id', element: <EditarOrdenProduccionPage /> },
      { path: 'logistica/listar', element: <ListarOIPage /> },
      { path: 'logistica/listar/:id', element: <DetalleOIPage /> },
      { path: 'logistica/registrar', element: <RegistrarOIPage /> },
      { path: 'logistica/editar', element: <EditarOIsPage /> },
      { path: 'logistica/editar/:id', element: <EditarOIPage /> },
      { path: 'embalaje/consultar-etiqueta', element: <ConsultarEtiquetaPage /> },
      { path: 'embalaje/etiquetas-por-vencer', element: <EtiquetasPorVencerPage /> },
      { path: 'embalaje/etiquetas-pendientes', element: <EtiquetasPendientesPage /> },
      { path: 'despacho/informe-canales', element: <Navigate to="/despacho/informe-canales/caliente" replace /> },
      { path: 'despacho/informe-canales/:tipo', element: <InformeCanalesPage /> },
      { path: 'despacho/informe-canales/:tipo/:id', element: <InformeCanalesDetallePage /> },
      { path: 'despacho/informe-canal-caliente', element: <RedirigirInformeCanal tipo="caliente" /> },
      { path: 'despacho/informe-canal-caliente/:id', element: <RedirigirInformeCanal tipo="caliente" /> },
      { path: 'despacho/informe-canal-fria', element: <RedirigirInformeCanal tipo="frio" /> },
      { path: 'despacho/informe-canal-fria/:id', element: <RedirigirInformeCanal tipo="frio" /> },
      { path: 'despacho/informe-productos', element: <InformeProductosPage /> },
      { path: 'despacho/informe-productos/:id', element: <InformeProductosDetallePage /> },
      { path: 'despacho/listar', element: <ListarDCPage /> },
      { path: 'despacho/listar/:id', element: <DetalleDCPage /> },
      { path: 'despacho/registrar', element: <RegistrarDCPage /> },
      { path: 'despacho/editar', element: <EditarDCListaPage /> },
      { path: 'despacho/editar/:id', element: <EditarDCPage /> },
      { path: 'despacho/guias-transporte', element: <GuiasTransportePage /> },
      { path: 'inventario/general-productos', element: <GeneralProductosPage /> },
      { path: 'inventario/general-productos/bodegas', element: <GeneralBodegasPage /> },
      { path: 'inventario/general-productos/bodegas/:bodegaId', element: <GeneralBodegasPage /> },
      { path: 'inventario/general-productos/bodegas/:bodegaId/:codigo', element: <GeneralBodegasPage /> },
      { path: 'inventario/general-productos/bodegas/:bodegaId/:codigo/:orden', element: <GeneralBodegasPage /> },
      { path: 'inventario/general-canales', element: <Navigate to="/inventario/general-canales/cliente" replace /> },
      { path: 'liquidaciones', element: <LiquidacionesPage /> },
      { path: 'liquidaciones/:id', element: <LiquidacionPage /> },
      { path: 'inventario/general-canales/cliente', element: <GeneralCanalesClientePage /> },
      { path: 'inventario/general-canales/cliente/:id', element: <GeneralCanalesClientePage /> },
      { path: 'inventario/general-canales/cliente/:id/:codigo', element: <GeneralCanalesClientePage /> },
      { path: 'inventario/general-canales/cliente/:id/:codigo/:orden', element: <GeneralCanalesClientePage /> },
      { path: 'inventario/general-canales/bodega', element: <GeneralCanalesBodegaPage /> },
      { path: 'inventario/general-canales/bodega/:id', element: <GeneralCanalesBodegaPage /> },
      { path: 'inventario/general-canales/bodega/:id/:codigo', element: <GeneralCanalesBodegaPage /> },
      { path: 'inventario/general-canales/bodega/:id/:codigo/:orden', element: <GeneralCanalesBodegaPage /> },
      { path: 'inventario/bodegas', element: <BodegasPage /> },
      { path: 'inventario/punteo-lote/listar', element: <ListarPunteoLotePage /> },
      { path: 'inventario/punteo-lote/listar/:id', element: <DetallePunteoLotePage /> },
      { path: 'inventario/punteo-lote/registrar', element: <RegistrarPunteoLotePage /> },
      { path: 'inventario/punteo-lote/editar', element: <EditarPunteoLotesPage /> },
      { path: 'inventario/punteo-lote/editar/:id', element: <EditarPunteoLotePage /> },
      { path: 'configuracion/usuarios', element: <UsuariosPage /> },
      { path: 'configuracion/permisos', element: <PermisosPage /> },
      { path: 'configuracion/clientes', element: <ClientesPage /> },
      { path: 'configuracion/clientes/tiendas', element: <TiendasPage /> },
      { path: 'configuracion/clientes/puntos-envio', element: <PuntosEnvioPage /> },
      { path: 'configuracion/clientes/:id', element: <ClienteDetallePage /> },
      { path: 'configuracion/categorias', element: <CategoriasPage /> },
      { path: 'configuracion/productos', element: <ProductosPage /> },
      { path: 'configuracion/piezas-desposte', element: <PiezasDesposteClientesPage /> },
      { path: 'configuracion/piezas-desposte/:clienteId', element: <PiezasDesposteProductosPage /> },
      { path: 'configuracion/conservacion', element: <ConservacionClientesPage /> },
      { path: 'configuracion/conservacion/:clienteId', element: <ConservacionProductosPage /> },
      { path: 'inventario/general-productos/:clienteId', element: <GeneralProductosPage /> },
      { path: 'inventario/general-productos/:clienteId/:codigo', element: <GeneralProductosPage /> },
      { path: 'inventario/general-productos/:clienteId/:codigo/:orden', element: <GeneralProductosPage /> },
      { path: 'recibo-materia-prima/consultar-animal', element: <ConsultarAnimalPage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);

function Splash() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <LoaderCircle className="size-8 animate-spin text-muted-foreground" />
    </div>
  );
}

function Gate() {
  const { user, loading, showWelcome, dismissWelcome } = useAuth();
  // Enlace público de trazabilidad (/t/<token>): se ve sin iniciar sesión.
  const publico = /^\/t\/[^/]+/.exec(window.location.pathname);
  if (publico) return <TrazabilidadPublicaPage token={decodeURIComponent(window.location.pathname.slice(3))} />;
  if (loading) return <Splash />;
  if (!user) return <LoginPage />;
  if (showWelcome) return <WelcomeScreen onDone={dismissWelcome} />;
  return <RouterProvider router={router} />;
}

export function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
