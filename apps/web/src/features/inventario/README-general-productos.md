# Inventario · General productos (08B · 01.8.1) · versión 2.0

La consulta "Existencias (productos) x cliente" de FrigoAPP convertida en un inventario que
**explica** lo que hay: cuánto, dónde, qué tan viejo, qué se vence, qué no rota, en qué orden
debe salir (FEFO), cómo se movió (kardex), cuánto había a una fecha, y desde la última pantalla se
trasladan canastillas sin ir a Bodegas. Misma regla de existencia que la estación: etiquetas en
canastillas **cerradas** (y los ítems de recibo posta) que no han salido ni se han trasladado, en
una bodega; el dueño es el cliente de la bodega.

## Lo que ya está hecho

**1 · Resumen que filtra, en los cuatro niveles** — `resumir()` en el API devuelve para el
conjunto que se está viendo: kg, piezas, canastillas, bodegas, productos, kg por tipo (desposte /
acondicionamiento / recibo posta), **vencidas**, **por vencer (≤ 3 d)**, **sin fecha de
vencimiento**, **edad en bodega** (días desde el cierre de la canastilla o la fecha del recibo;
promedio ponderado por kg y máxima), **> 15 días**, tramos de edad (0–3 / 4–7 / 8–15 / > 15) y
próximo vencimiento. En la web son tarjetas y chips que **filtran la tabla** (`?f=`): vencidas,
por vencer, sin fecha, viejas, tipo, tramo de edad y bodega; más búsqueda (`?q=`) y enlace
copiable con los filtros.

**2 · Nivel clientes y productos con bodegas, edad y vencimiento** — cada cliente muestra sus
bodegas con kg (enlace a General bodegas), canastillas, kg vencidos / por vencer / sin fecha /
viejos y edad prom. / máx. Cada producto: kg por bodega (enlace a la bodega filtrada por
producto), canastillas, chips de vencimiento, barra de tramos de edad, y **avisos** (vencidas,
por vencer, sin fecha, viejas, sin salida, FEFO roto, canastillas abiertas).

**3 · Rotación y cobertura** — `rotacion()` (SQL por producto): kg y piezas **despachados en 7
días**, última salida, última entrada, **cobertura** (días que alcanza la existencia al ritmo de
los últimos 7 días), **sin salida en 7 días**, canastillas **abiertas** (aún no cuentan en
existencia; enlace a Etiquetas pendientes) y **FEFO roto** (canastillas que salieron en 7 días
dejando otras del mismo producto más próximas a vencer). En nivel 2 va en la columna "Rotación
7 d" y en los filtros; en nivel 3 es una tarjeta del producto.

**4 · Orden de salida FEFO** — en órdenes (nivel 3) y canastillas (nivel 4) la primera columna
es la posición FEFO (vence primero → 1). Las órdenes hechas para **otro cliente** que llegaron por
traslado se marcan (chip violeta, filtro). En nivel 4 cada canastilla trae cuándo **entró a
bodega**, su edad, y el **recorrido TBB** (remisiones de traslado por las que pasó).

**5 · Kardex** (`GET :clienteId/kardex?codigo&dias`, 7–90 días) — movimientos del cliente o de un
producto: **entradas** (canastillas cerradas de OP/OC), **despachos** (DC), **a proceso** (OT),
**eliminaciones** y **traslados** (TBB, no cambian el saldo del cliente salvo cambio de dueño),
con enlace a la OP / OC / DC. Gráfico por día (entradas, salidas y saldo) y totales. El **saldo
diario se reconstruye hacia atrás** desde la existencia actual: es estimado (los traslados entre
clientes y las entradas de posta no están en la serie), y así se avisa en pantalla y en el Excel.
La tabla muestra los últimos 300 movimientos; el gráfico y los totales los suman todos.

**6 · Inventario a una fecha y comparación** (`GET :clienteId/a-fecha?fecha`,
`GET :clienteId/comparar?a&b`) — existencia por producto al cierre (23:59 Bogotá) de un día,
reconstruida con lo que había entrado (canastillas cerradas, recibos) y no había salido
(despacho, proceso, eliminación) a esa hora. Comparar dos fechas da piezas y kg de cada una y la
**diferencia B − A** por producto. Pestaña "A una fecha" en nivel 2.

**7 · Traslado desde el nivel 4, exportación en todos los niveles y dashboard** — con permiso
`editar` del módulo se marcan canastillas (de una o varias bodegas de origen) y se trasladan a
cualquier bodega (una remisión TBB por bodega de origen; si el destino es de otro cliente la
existencia cambia de dueño), con el mismo endpoint de General bodegas. PDF / Excel de **lo que se
ve en pantalla** (con el filtro aplicado) en los cuatro niveles, en kardex y en a-una-fecha /
comparación; se mantienen el "Reporte de inventario por producto" de FrigoAPP (botones RIP /
RIX en nivel 3). Texto para **WhatsApp**: inventario de todos los clientes (nivel 1) e
"inventario del día" de un cliente (nivel 2: totales, alertas, en riesgo, sin salida, mayor
existencia). El dashboard recibe `inventarioProductos` y tres alertas: `inventario-vencido`
(crítica), `inventario-por-vencer` e `inventario-viejo`, con enlace a esta pantalla.

## Archivos

- API: `modules/inventario/general-productos.service.ts` (resumir, rotacion, fefo, clientes /
  productos / ordenes / empaques, kardex, aFecha, comparar, resumenInventarioProductos),
  `general-productos.controller.ts` (rutas kardex, a-fecha, comparar antes de `:clienteId/:codigo`),
  `existencias.ts` (`entradaAt`), `dashboard/alertas.ts`, `dashboard.service.ts`, `dashboard.module.ts`.
- Web: `features/inventario/api.ts` (tipos 2.0, `useInvKardex`, `useInvAFecha`, `useInvComparar`),
  `GeneralProductosPage.tsx`, `inventario-producto-export.ts` (`TablaExport`, `generarTablaPdf`,
  `generarTablaExcel`, `tabla*`, `textoWhatsApp*`), `features/dashboard/api.ts`.

Sin migración. Sin cambios en el Operativo.

## Pendiente / ideas

- Serie de saldo exacta (snapshot diario guardado por un job) en vez de reconstrucción.
- Cobertura por tienda / punto de venta cuando el despacho posta lleve destino en el ítem.
- Alertas por producto configurable (días por vencer y días "viejo" por categoría).
