# Editar información de la orden de despacho (08A · 08.3) · versión 2.0

La pantalla de FrigoAPP (tipo, cliente, tienda, estado) convertida en el lugar donde se **resuelve**
una DC: ficha con estado real y contenido, cada campo explica por qué está bloqueado, se puede
corregir fecha de proceso y destino, **cerrar (alistar)** una orden que la estación olvidó, **anular**
una vacía, **reabrir** con motivo, **crear la guía**, y todo queda en la bitácora. La lista
(compartida con Listar 2.0) suma selección y acciones en lote.

## Lo que ya está hecho

**1 · Ficha con contexto y reglas visibles** — encima del formulario va la ficha 2.0 (estado real,
avisos, contenido por tipo: canales / posta con arrumes). `paraEditar` devuelve `puedeCambiar*`,
`puedeAnular`, `puedeCerrar`, `arrumesAbiertos`, `preordenesIncompletas`, `sinPesoFrio` y
**`porque`**: el texto de por qué no se puede cambiar cada cosa (registros, alistada, guía, tipo).
Regla fantasma en quién registró / editó.

**2 · Anular** (`POST editar/:id/anular`, permiso `anular`, PIN + motivo) — solo sin registros ni
pre-órdenes y no alistada; queda `deleted_at` (el número no se reutiliza), aparece en "Anuladas" de
Listar y en la bitácora con el motivo. Al anular desde la ficha, la lista avisa (`?anulada=n`).

**3 · Fecha de proceso y destino** — mientras no esté alistada: fecha de proceso **ayer / hoy /
mañana** (`fechasPermitidas`, permiso `programar`; corrige desfasadas y programadas), **punto de
envío** en canales (la estación lo propone al cerrar) y **tienda** en posta aunque haya registros
si la orden no alista por pre-órdenes (aviso: toda la orden saldrá a esa tienda).

**4 · Cerrar (alistar) desde el administrativo** (`POST editar/:id/cerrar`, permiso `cerrar`,
PIN) — mismas reglas de la estación: activa y con registros, **sin arrumes abiertos**, pre-órdenes
incompletas solo con autorización (el PIN), **canales sin peso en frío** piden confirmación
(`codigo: 'SIN_PESO_FRIO'`), posta a tienda no admite otro destino, posta al cliente con
pre-órdenes → una remisión por tienda numerada. Pone `facturado`, `cerrada_at`, el punto de envío
elegido, y deja bitácora.

**5 · Guía desde Editar** — en alistadas sin guía, botón **Crear guía de transporte** con el mismo
diálogo de Guías (`AgregarGuiaDialog` exportado, orden preseleccionada; requiere el módulo de
guías). Reabrir **conserva la guía y el punto de envío**: la DC vuelve a la estación con ellos y al
volver a cerrarla la estación los propone (a menos que se elija o cree otra guía, u otro destino). Si una guía se elimina
(Guías de transporte) o se quita de la orden (Operativo), la bitácora de la DC guarda cuál era
(`guia_eliminada` / `guia_desasociada`).

**6 · Reabrir 2.0 y bitácora** — reabrir exige **motivo** (mín. 3 letras) y muestra el impacto;
toda acción (editada: tipo / cliente / tienda / punto / fecha / estado, reabierta, cerrada,
anulada) se guarda en `orden_produccion_bitacora` con `servicio = 'despacho'` (sin migración) y se
muestra en la línea de tiempo de la ficha (Listar) y en "Bitácora de la orden" (Editar), con el
motivo.

**7 · Acciones en lote desde la lista de Editar** — chips **Pendientes de cierre** (en alistamiento
de un día anterior) y **Vacías > 6 h**; casilla por orden abierta y "marcar todas"; botones
**Cerrar** (permiso `cerrar`) y **Anular vacías** (permiso `anular`) con un solo PIN y motivo
(`POST editar/cerrar-lote` / `editar/anular-lote`); resultado con las procesadas y los errores por
orden (arrumes abiertos, con registros, inactiva…).

## Permisos (Configuración → Permisos · `/despacho/editar`)

- `reabrir`: reabrir órdenes alistadas (conservan su guía de transporte y su punto de envío).
- `cerrar`: cerrar (alistar) sin pasar por la estación.
- `anular`: anular órdenes sin registros.
- `programar`: cambiar la fecha de proceso (ayer / hoy / mañana).

## API

- `GET /despacho/ordenes/editar/:id` → ficha 2.0 + `puedeCambiarCliente|Tienda|Fecha|Punto|Estado`,
  `puedeReabrir`, `puedeAnular`, `puedeCerrar`, `arrumesAbiertos`, `preordenesIncompletas`,
  `sinPesoFrio`, `remisionesConGuia`, `puntoEnvioId`, `porque`, `fechasPermitidas`, `hoy`,
  `clientes` (con tiendas y puntos de envío).
- `PATCH /despacho/ordenes/editar/:id` body `{ tipo?, clienteId?, tiendaId?, puntoEnvioId?,
  processDate?, status?, motivo? }` (reabrir = `status: 'activo'` en alistada, motivo obligatorio).
- `POST …/editar/:id/anular` `{ pin, motivo }` · `POST …/editar/:id/cerrar` `{ pin, motivo?,
  puntoEnvioId?, confirmarSinPesoFrio? }` · `POST …/editar/cerrar-lote` y `…/anular-lote`
  `{ ids[], pin, motivo? }` → `{ ok[], errores[] }`.

Sin migración ni cambios en el Operativo.

## Pendientes / ideas

- Quitar la guía desde Editar (hoy en Guías de transporte, permiso `eliminar`).
- Mover empaques entre dos DC abiertas del mismo cliente.
