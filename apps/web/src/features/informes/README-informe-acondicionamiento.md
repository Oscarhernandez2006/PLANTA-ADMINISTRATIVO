# Informe acondicionamiento (01.6) · versión 2.0

Órdenes de acondicionamiento (OC) con su orden de traslado de M.P. (postas) a sala (OT). Comparte
las vistas con Informe desposte 2.0 (`InformeDespostePage.tsx`, `InformeDesposteDetallePage.tsx`,
`informe-produccion-export.ts`) y tiene su propio servicio
(`apps/api/src/modules/informes/informe-acondicionamiento.service.ts`). Solo lectura.

## Lo que ya está hecho

**1 · Lista 2.0**: filtros rápidos, búsqueda, orden por columna, chips por estado real, chips por
**proceso** (porcionado / inyectado) con filtro, "solo con avisos", columnas 2.0 (kg etiquetados,
rendimiento con el **KPI del proceso** debajo, tiempo · kg/h, salida, avisos), Excel con vista
previa, `?oc=16` (`GET /informes/acondicionamiento/por-numero/:oc`). Pestaña **Consolidado**.

**2 · Estado real + avance**: `programada` · `en_proceso` · `etiquetada` (sin cerrar y sin
etiquetas hace > 2 h) · `cerrada` (status ≠ activo; la OC no guarda `cerrada_at`). Avance de
salida: despachadas (DC), **reprocesadas** (canastillas que volvieron a una OT) y en inventario.

**3 · Avisos por proceso** (`RANGOS_ACOND`): porcionado normal 85–100 % (grave > 105 o, si está
cerrada, < 60); inyectado normal 100–120 % (grave > 130 o, cerrada, < 90). Si está activa y por
debajo del mínimo dice cuántos kg faltan por etiquetar (no grave). Además: OT sin empaques
(grave), **OT compartida con otra OC** (grave: la entrada se cuenta repetida), OT todavía
abierta, eliminadas ≥ 5 % (≥ 15 % grave), retomas, canastillas con producto sin cerrar (grave si
la OC está cerrada), **reproceso** (canastillas que volvieron a proceso), etiquetas a más de un
día de la fecha de proceso, abierta sin etiquetas nuevas > 24 h (> 72 h grave), programada para
un día que pasó. En el detalle además: productos sin PLU, desvío > 5 puntos vs el promedio del
cliente **del mismo proceso** (solo si está cerrada) y empaques de la entrada que vienen de otra OC.

**4 · Tiempos y personal**: inicio / fin / duración, kg/h, etiquetas/h, barras por hora, tabla por
estación desplegable por operario (regla fantasma).

**5 · Rendimiento con sentido**
- **KPI del proceso**: `% de inyección` (rendimiento − 100) en inyectado, `merma de porcionado`
  (100 − rendimiento) en porcionado. Solo se muestra cuando la salida ya es comparable (cerrada o
  por encima del mínimo) y no es físicamente imposible.
- **Comparativo con el cliente** por proceso: últimas 10 OC cerradas del mismo cliente y proceso,
  global y por producto.
- **Transformación entrada → salida por categoría**: kg que entraron y salieron por categoría de
  producto, con el % y los productos de cada lado (muestra el cambio de familia, p. ej.
  cogote → carne molida).
- Subtotales por categoría / empaque y tabla ordenable.

**6 · Detalle con contexto**
- Cabecera: estado real, chip del proceso, **anterior / siguiente OC**, ficha (Listar), Editar OC,
  actualizar, PDF, Excel, WhatsApp, cerrar.
- Tarjetas: entrada (empaques, **de qué OP/OC viene la M.P.**, OT compartida), salida, KPI del
  proceso (con rnd y promedio del cliente), tiempo, salida de sala.
- **Orden de traslado**: estado y cierre de la OT, origen de la materia prima, OC que la comparten,
  botón para verla empaque por empaque y **arrumes** (bruto − tara canastillas − tara estiba = neto)
  en porcionado.
- **Trazabilidad de salida**: DC de despacho con destino, OT de reproceso, bodegas de destino al
  etiquetar y punteos (OI).
- **Bitácora** reconstruida: OT creada, arrumes, OT cerrada, OC registrada, primera/última
  etiqueta, eliminaciones por día y usuario, punteos, reprocesos y despachos (regla fantasma).

**7 · Documentos**: PDF y Excel del informe con tiempos, personal, rnd · promedio y avisos (mismo
export del desposte); **Consolidado del periodo** (`GET /informes/acondicionamiento/consolidado`)
con totales vs periodo anterior, **tarjetas por proceso** (kg entrada / salida / inyección o
merma), por cliente y proceso, por producto y órdenes, con Excel; resumen **WhatsApp** con el KPI.

## Hallazgos con los datos actuales
- OC16 porcionado: 210 kg entraron y 440 kg salieron (209 %) → grave; OC2 y OC1 comparten la
  OT1 → grave; 9 OC siguen activas con la OT facturada y sin etiquetas hace días; OC4 reprocesó
  88 canastillas por la OT8.

## Pendientes
- `cerrada_at` / `cerrada_by` en la OC (hoy solo `status`).
- Relación producto a producto entrada → salida (hoy por categoría).
- Rangos por producto / cliente configurables.
- Consolidado con tendencia mensual por proceso.
