# Listar órdenes de despacho (08A · 08.1) · versión 2.0

La "Lista de órdenes de despacho" de FrigoAPP: todas las DC (canal caliente, canal fría y posta)
por rango de fecha de proceso, cliente y tipo, y la ficha de cada una. En 2.0 deja de ser un índice:
dice cómo va cada orden (estado real, avisos, tiempos), qué tiene dentro según el tipo, quién la
movió, cuándo, y explica los huecos del consecutivo (anuladas). La misma lista sirve a Editar
información (`/despacho/editar`).

## Lo que ya está hecho

**1 · Estado real, avisos y resumen** — `evaluarDC` deduce *abierta sin registros*, *en
alistamiento*, *alistada sin guía*, *alistada*, *inactiva*. Avisos: vacía > 6 h (grave > 48 h),
abierta con registros de un día anterior (grave), alistada sin guía, inactiva con registros,
**registro desfasado** (la estación la creó pasada la medianoche y guardó la fecha del día
anterior), más de 4 h entre registrar y la primera lectura, más de 24 h entre registrar y cerrar.
Tarjetas (órdenes por tipo, empaques·kg, abiertas, sin guía, con aviso, anuladas) que filtran, chips
(Todas / Abiertas / Sin guía / Con aviso / Registro desfasado) y búsqueda (DC, cliente, destino,
guía, placa, conductor, quién la registró). **Regla fantasma** en `creadaPor` y en el personal
(antes salía el desarrollador).

**2 · Ficha 2.0** — cabecera con estado real, guía (o "crear"), alistamiento (primera → última
lectura, duración, empaques/h), avisos; **contenido según el tipo**: canales (piezas, animales,
lotes OB con enlace, caliente/frío, merma %, sin peso en frío, recibidas) o posta (empaques, unds,
kg, productos, origen OP/OC/RC, **arrumes** con báscula vs esperado y diferencia); **línea de
tiempo** (registrada → primera/última lectura → arrumes → alistada → guía, con quién y cuánto);
personal de la estación; remisiones; enlaces al informe completo, editar y guías.

**3 · Anuladas y numeración** — pestaña **Anuladas** con las DC eliminadas del rango (tipo,
cliente, creada por/cuándo, anulada cuándo, registros que tenía) y `saltos`: números del
consecutivo que no están en el rango por tener otra fecha de proceso. Al estrenar: DC4, 6, 7 y 8
anuladas el 07/12 sin registros.

**4 · Vista por día** — pestaña **Por día**: por fecha de proceso órdenes, chips por tipo
(órdenes, empaques, kg), clientes, empaques, kg (barra), horario de la estación (primera y última
lectura), abiertas, sin guía, con aviso; "Ver órdenes" filtra la lista a ese día (y el WhatsApp
sale de ese día).

**5 · Guías desde la lista** — "Sin guía · crear" (lista y ficha) abre **Guías de transporte** con
la DC ya elegida (`/despacho/guias-transporte?dc=<id>`); la guía existente muestra la placa y lleva
a la guía (`?buscar=`).

**6 · Consolidado del rango** — tiempos promedio/máximo: alistamiento (primera → última lectura),
espera (registro → primera lectura), registro → cierre, cierre → guía; **cliente × tipo** (órdenes,
empaques, kg, sin guía, alistamiento promedio); **personal de la estación** (órdenes, empaques, kg
leídos). Al estrenar: alistamiento 1 h 23 prom. (máx. 23 h), espera 1 h 24 (máx. 22 h), registro →
cierre 2 h 50 (máx. 39 h).

**7 · Salidas y alertas** — listado en **Excel** (31 columnas: fechas, registrado por tipo,
tiempos, guía/placa/conductor, estado, avisos + hoja de anuladas) y **PDF**; WhatsApp "despacho del
día" (totales por tipo, abiertas, sin guía, graves) y de cada orden; refresco cada minuto; filtros,
pestaña y día en la URL. El inicio recibe `despachoHoy` (`resumenDespachoHoy`): órdenes por tipo,
abiertas, alistadas, sin guía, desfasadas, empaques y kg; la sección "Órdenes de despacho de la
jornada" muestra abiertas / sin guía / registro desfasado con enlace, y la alerta
`dc-registro-desfasado` avisa cuando hay DC de hoy con fecha de registro de ayer.

## Datos que salieron al estrenar (oct–dic 2026, 51 DC)

- 29 alistadas **sin guía**; DC9 (posta) vacía desde el 06/12 y DC50 (frío) vacía desde el 12/12.
- 12 DC con **registro desfasado**: la estación calcula la fecha de registro con otra zona horaria
  cuando se crea entre 00:00 y 01:00 (corregir en el Operativo).
- DC47: registrada 06:20, primera lectura 11:40 (espera 5 h 20).

## API

- `GET /despacho/ordenes?desde&hasta&cliente&tipo` (y `…/ordenes/editar`) → `filas` (+
  `estadoReal`, `avisos`, `tiempos`, `registroDesfasado`, `programada`, `unds`, `canales`,
  `productos`, `recibidas`, `arrumes`, `operarios`, `guiaPlaca`, `guiaConductor`, `creadaAt`),
  `resumen`, `porDia`, `porClienteTipo`, `tiempos`, `personal`, `anuladas`, `saltos`, `hoy`.
- `GET /despacho/ordenes/:id` → ficha con `estadoReal`, `avisos`, `tiempos`, `contenido`
  (`canales` / `productos` con `arrumes`), `personal`, `linea`, `guia`.
- `OrdenesDespachoService.resumenDespachoHoy(plantId)` para el dashboard (`DespachoModule` lo
  exporta).

Sin migración ni cambios en el Operativo. Registrar y Editar información no cambian de reglas.

## Pendientes / ideas

- Corregir en la estación la fecha de registro cuando se crea la DC pasada la medianoche.
- Anular una DC vacía desde el administrativo (hoy solo inactivarla en Editar).
