# Registrar orden de producción (04.2) · versión 2.0

La pantalla con la que se abre el trabajo de la sala: una **OP** (desposte: la OD de Canal Fría se
abre junto con ella — la "T" de FrigoAPP, automática) o una **OC** (acondicionamiento: la OT de
Traslado Porcionado / Inyectado se abre junto con ella). En 2.0 deja de ser un formulario ciego:
muestra lo que hay para ese cliente antes de guardar, avisa, deja constancia y entrega lo que la
sala necesita (ficha, informe, PDF, WhatsApp).

## Lo que ya está hecho

**1 · Contexto del cliente** (`GET /ordenes-produccion/contexto/:clienteId?servicio=`,
`PanelContexto` en `RegistrarOrdenPage.tsx`): al elegir el cliente se ve NIT, tiendas, PLU,
órdenes abiertas y, según el servicio, **canales en cava** (piezas, kg, enteras, por cava con rango
de fecha de sacrificio) o **postas en inventario** (canastillas, kg, productos), OD / OT abiertas,
las órdenes **de hoy** y las **últimas 5** con estado real, kg de entrada y rendimiento (mismos
cálculos de los informes 2.0 vía `listaInterna`). La fecha de sacrificio más antigua en cava se
ofrece con un botón **"Usar dd/mm/aaaa"**.

**2 · Avisos antes de guardar**: cliente inactivo (grave; no deja guardar), **ya tiene orden hoy**
(se guarda, pero pide confirmación), sin tiendas (desposte), sin canales en cava / sin postas, OD
abiertas sin OP, OT abiertas, sin PLU configurados. El API devuelve `400 { confirmar: true }` cuando
hace falta confirmar; la pantalla muestra "Sí, abrir otra" y reenvía con `confirmado: true`.

**3 · OD existente o nueva** (desposte): si el cliente tiene OD activas / facturadas **sin OP** (las
`candidatos.desposte`, p. ej. la OD4 huérfana de ÉXITO) se puede ligar la OP a una de ellas en vez
de abrir otra; por defecto sigue la T (OD nueva). Sin OD candidatas el campo es solo lectura como
en 1.0.

**4 · Fecha de proceso hoy / mañana** (`processDate`): para el turno nocturno que arranca en la
noche y etiqueta de madrugada la orden queda con la fecha de mañana (como la OP1 del 02/12). El
API solo acepta hoy o mañana; la fecha de sacrificio no puede ser futura.

**5 · Permiso para registrar cerrada**: el estado "Inactivo · orden cerrada" exige la acción
`cerrar` del módulo `/orden-produccion/registrar` (Configuración → Permisos; en `permisos.ts` y
`asegurarAccion` en el API). Sin el permiso la opción sale deshabilitada.

**6 · Bitácora propia y motivo** (tabla `orden_produccion_bitacora`, migración
`20261222000000_orden_produccion_bitacora`, helper `common/op-bitacora.ts`): Registrar anota
`creada` (número, cliente, OD/OT nueva o existente, fecha de proceso, tipo, sacrificio manual,
"registrada cerrada") y Editar anota `editada` (qué cambió) o `anulada` + `creada` al cambiar de
servicio; ambos con el **motivo** opcional que escribe el usuario. La ficha y los informes la
mezclan con la bitácora reconstruida (si existe la fila `creada` propia, no se sintetiza) y
aplican la regla fantasma.

**7 · Salidas y productividad**: tarjeta "Registradas en esta sesión" con ficha, informe, editar,
**PDF "Orden de producción"** (`orden-produccion-pdf.ts`: datos de la orden, canales en cava o
postas, avisos, instrucción para la estación y firmas; vista previa con `VisorPdf`) y **texto para
WhatsApp**. **Repetir la última** (servicio, cliente y tipo; `localStorage`) y **modo lote**
(`POST /ordenes-produccion/lote`): varias filas (servicio, cliente, tipo, hoy / mañana), cada una
en su propia transacción; las que fallan se quedan en pantalla con su error.

**Extra · Aviso OC / OT de tipo distinto**: el informe de acondicionamiento marca grave cuando la
OC es inyectada pero su OT quedó en Traslado Porcionado (o al revés): la estación recibe las postas
por el módulo equivocado (casos reales: OC10/OT10 y OC1/OT1).

## Reglas del API (`ordenes-produccion.service.ts`)

- `crear` → `crearValidada` (fecha de proceso hoy/mañana, sacrificio no futura, permiso `cerrar`,
  confirmación mismo día) → `crearInterna` (la misma lógica 1.0: OD nueva con lock por consecutivo,
  OD existente, OT + OC) → bitácora `creada`.
- `crearLote` reutiliza `crearValidada` por fila y devuelve `{ creadas, errores[{fila, error}] }`.
- `contexto` solo lee: canales en cava = `canal_pieza` con cava, sin despacho (ni OD ni DC), dueño
  `coalesce(p.cliente, ob.cliente)`; postas = `rotulado_canastilla` cerradas sin OT ni DC de la OP del
  cliente.
- Todo lo que escribe el desarrollador queda oculto por la regla fantasma (como en las demás
  bitácoras).

## Pendientes / ideas

- Plantillas por cliente (tipo y fecha de sacrificio habituales) y recordatorio de órdenes que
  llevan días programadas sin etiquetar.
- Que la estación (Rotulado) muestre el motivo / observación de la orden.
