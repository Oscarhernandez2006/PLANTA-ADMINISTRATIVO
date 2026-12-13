# Informe despacho productos (08A · Informes) · versión 2.0

La "Lista de órdenes de despacho" de FrigoAPP para productos empacados: DC de posta (canastillas,
etiquetas de desposte y acondicionamiento, posta recibida) y OT de materia prima a proceso, con su
detalle empaque por empaque. En 2.0 el informe **lee** la operación: estado real, avisos, control
de **arrumes** (báscula frente a etiquetas), **vencimiento al despachar**, origen de cada empaque,
tiempos de pistoleo, bitácora, consolidado del rango con **saldo por OP/OC** y alertas en el inicio.

## Lo que ya está hecho

**1 · Estado real, avisos y resumen** — `evaluar` deduce *abierta sin empaques*, *en pistoleo*,
*cerrada sin guía*, *cerrada*, *inactiva*. Avisos por orden: vacía > 6 h (grave > 48 h), en
pistoleo de un día anterior (grave), cerrada sin guía, empaques **vencidos** al despachar (grave) o
con ≤ 3 días de vida, empaques de una **OP/OC de otro cliente**, arrumes descuadrados, arrumes sin
pesar, más de 4 h entre registrar la orden y el primer empaque, neto distinto al de la etiqueta.
Tarjetas del rango que filtran (órdenes, empaques, abiertas, sin guía, vencimiento, arrumes), chips
Todas / Abiertas / Con aviso / Sin guía / Vencidos-justos / Arrumes descuadrados / Solo DC / Solo a
proceso y búsqueda libre (orden, cliente, tienda, guía, OP/OC).

**2 · Control de arrumes** — por estiba (`arrume`): empaques, unds, Σ neto, Σ taras, tara estiba →
**esperado**; báscula (`peso_bruto_kg`) → **diferencia kg y %**. Tolerancia: 1 kg o 1 % (grave:
10 kg o 5 %). Tabla en el detalle, diferencia total en la lista, aviso y alerta. Al estrenar: 36 de
161 arrumes fuera de tolerancia (DC53 arrume 1: +61 kg; DC47: −52 kg en 4 arrumes).

**3 · Trazabilidad por empaque** — origen **OP / OC / RC** con enlace al informe (desposte,
acondicionamiento), estación que lo empacó, fecha de empaque y días desde entonces, **vencimiento
y días de vida al despachar** (rojo vencido, ámbar ≤ 3), arrume, tienda, operario (regla fantasma),
aviso por empaque; barcode → hoja de vida (Consultar etiqueta).

**4 · Tiempos y personal** — primera y última lectura, minutos, empaques/h, **espera** creación →
primer empaque, operarios; tabla de personal (empaques, kg, horario) en el detalle.

**5 · Bitácora** — creada, primer/último empaque (operario, ritmo), **arrumes terminados** (cuándo,
quién, empaques, neto, báscula y diferencia), guía asignada, cierre (OT: quién).

**6 · Consolidado del rango** (`GET …/productos/consolidado`) — **saldo por orden de origen**
(OP/OC): producido (canastillas cerradas) vs despachado y trasladado en total → saldo en inventario
y % despachado (OP11 ÉXITO: 8.6 t producidas, 7 % despachado); por cliente, **por producto** (top
25 por kg), **por tienda** (ÉXITO) y por día. Con `detalle=1` devuelve además cada orden completa
(Excel por remisión / total, que se conservan).

**7 · Salidas y alertas** — listado en **Excel** (28 columnas: estado, origen, vencimiento,
arrumes, tiempos…) y **PDF**, resumen **WhatsApp** del listado y de cada orden; refresco automático
cada minuto; filtros en la URL. El inicio recibe `despachoProductos` (`resumenProductos`): DC
abiertas sin empaques, cerradas sin guía (7 días), arrumes descuadrados hoy, empaques vencidos
despachados hoy → alertas `dc-posta-vacia`, `dc-posta-sin-guia`, `arrume-descuadrado`,
`despacho-vencido` con enlace. Se conservan los 4 reportes del detalle (PDF, PDF por referencia,
Excel, Excel detallado).

## Datos que salieron al estrenar (oct–dic 2026)

- 29 de 46 DC cerradas **sin guía**; DC9 ÉXITO abierta vacía desde el 06/12.
- 5 empaques vencidos y 36 justos al despachar (promedio 1.7 días desde empaque, máximo 11).
- Pre-órdenes/pickings sin uso (0): la "referencia" solo aplica a OT (su OC).
- DC37/42/44/52/55 despachan producto de OP de otro cliente (Santacruz → AGROSAN): se muestra como
  aviso informativo, no grave.

## API

- `GET /despacho/informes/productos?desde&hasta&cliente` → `filas` (+ `estadoReal`, `avisos`,
  `tiempos`, `vencimiento`, `arrumes/arrumesFuera/arrumesDifKg`, `origenes`, `tiendas`, `ocs`,
  `operarios`, `guiaId`), `resumen`, `diasJustos`.
- `GET /despacho/informes/productos/:id` → detalle con `items` 2.0 (origen, fechas, diasVida,
  arrume, estación, avisos), `arrumes`, `estadoReal`, `avisos`, `tiempos`, `vencimiento`,
  `porTienda`, `porOrigen`, `porEstacion`, `personal`, `bitacora`, `remisiones`.
- `GET /despacho/informes/productos/consolidado?…&detalle=1` → `porCliente`, `porProducto`,
  `porTienda`, `porDia`, `saldoOP` (+ `ordenes` con detalle).
- `DespachoModule` exporta `InformesProductosService` para el dashboard.

Sin migración ni cambios en el Operativo.

## Pendientes / ideas

- Tolerancia de arrume configurable (hoy 1 kg / 1 % en `tolArrume`).
- Registrar la tara de la estiba en la estación (hoy casi siempre 0, lo que explica diferencias
  negativas de 1–2 kg).
- Asignar guía desde el informe cuando la DC quedó cerrada sin guía.
