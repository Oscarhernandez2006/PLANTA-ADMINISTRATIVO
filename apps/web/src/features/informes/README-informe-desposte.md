# Informe desposte (01.6) · versión 2.0

Lista de órdenes de producción (OP) con su orden de traslado de M.P. (canales) a sala, el informe
de producción de cada OP y el consolidado del periodo. Solo lectura: nada se edita aquí (las OP se
corrigen en 04.5 Editar información).

## Lo que ya está hecho

**1 · Lista 2.0** (`InformeDespostePage.tsx`, `GET /informes/desposte`)
- Filtros rápidos (Hoy, Ayer, Esta semana, Este mes, Mes anterior), búsqueda en el resultado
  (OP, OD, cliente, fecha), orden por columna, chips por **estado real** con conteo, "solo con
  avisos". Columnas: consecutivo, fecha, cliente (+ productos), canales, kg entrada, **kg
  etiquetados, rendimiento** (coloreado por rango), etiquetas, **tiempo (duración · kg/h)**,
  **salida** (barra trasladadas + despachadas / canastillas cerradas), **avisos**, estado.
  Totales al pie, tarjetas en el celular, se refresca cada minuto.
- **Excel** del periodo con vista previa (`VisorPdf`).
- `?op=11` abre esa OP (`GET /informes/desposte/por-numero/:op`).

**2 · Estado real + avance** (`InformeDesposteService.resumir`)
- `programada` (sin etiquetas) · `en_proceso` · `etiquetada` (sin cerrar y sin etiquetas hace
  > 2 h) · `cerrada` (cerrada por el supervisor o ya no activa).
- Canastillas cerradas, abiertas con producto, trasladadas a proceso (OT), despachadas (DC) y las
  que siguen en inventario.

**3 · Avisos** (`RANGOS_DESPOSTE`): OD sin canales (grave); rendimiento fuera de 92–105 % (aviso)
o de 85–110 % (grave: etiquetas duplicadas / canales que faltan); etiquetas eliminadas ≥ 5 % de
las impresas (≥ 15 % grave); etiquetas a retoma; sobrantes; canastillas con producto sin cerrar
(grave si la OP está cerrada); etiquetas a más de un día de la fecha de proceso; abierta sin
etiquetas nuevas > 24 h (> 72 h grave); programada para un día que pasó; sin preparación por
tiendas. En el detalle además: productos sin PLU del cliente, rendimiento a más de 5 puntos del
promedio del cliente, canales que entraron con peso caliente (sin repesar en frío).

**4 · Tiempos y personal** (`InformeDesposteDetallePage.tsx` → `Personal`)
- Inicio / fin / duración, kg por hora y etiquetas por hora de la OP; barras de kg por hora.
- Tabla por **estación** (etiquetas, canastillas, kg, % del total, inicio–fin, tiempo, kg/h) que
  se despliega por **operario** (regla fantasma: los desarrolladores no aparecen).

**5 · Rendimiento con sentido**
- La entrada usa el peso de Canal Fría (`despacho_kg`) cuando existe y avisa si alguna canal
  entró con el caliente; la OT muestra kg frío y kg caliente.
- **Comparativo con el cliente**: promedio de rendimiento global y por producto en las últimas
  10 OP cerradas del mismo cliente (`comparativo`, `produccion[].historico`), con la diferencia
  en puntos. **Unidades esperadas** = `piezasPorCanal` (Configuración → Piezas desposte) ×
  canales equivalentes de la OT, solo para empaque al vacío (a granel la unidad es la canastilla).
- Subtotales por **categoría** y por **empaque** (botón "Agrupar") y tabla ordenable.

**6 · Detalle con contexto**
- Cabecera: estado real, **anterior / siguiente OP**, ficha de la OP (Listar), Editar OP, la OT
  canal por canal, actualizar, preparación por tiendas, PDF, Excel, WhatsApp, cerrar.
- Tarjetas: entrada, salida etiquetada, rendimiento (vs promedio del cliente), tiempo, salida de
  sala (despachadas / a proceso / en inventario).
- **Trazabilidad de salida**: documentos (OT a proceso, DC de despacho con tienda/destino), bodega
  de destino al etiquetar, punteos (OI) y la preparación por tiendas.
- **Bitácora** reconstruida de los registros de la OP (OD a sala, registrada, preparación,
  primera/última etiqueta, eliminaciones por día y usuario, punteos, traslados, despachos,
  cierre) con regla fantasma.

**7 · Documentos**
- **7a** PDF y Excel del informe de producción (`informe-produccion-export.ts`) con inicio–fin,
  tiempo · kg/h, rendimiento vs promedio del cliente, unidades / esperadas, rnd · promedio por
  producto, tabla de tiempos y personal y avisos.
- **7b** **Consolidado del periodo** (pestaña "Consolidado", `GET /informes/desposte/consolidado`):
  totales vs el periodo anterior de igual duración (órdenes, canales, kg entrada, kg etiquetados,
  rendimiento, kg/h), por cliente (clic filtra las otras tablas), por producto (kg, rnd, kg del
  periodo anterior y variación) y las órdenes del periodo; Excel con vista previa.
- **7c** Botón **WhatsApp**: copia un resumen (entrada, salida, rendimiento, tiempo, salida de
  sala, 5 productos principales y avisos).

## Notas
- La misma vista sirve para **Informe acondicionamiento**: los campos 2.0 son opcionales en los
  tipos y solo se muestran cuando el API los trae (el servicio de acondicionamiento no cambió).
- `apps/api/src/modules/informes/informe-desposte.service.ts` es el servicio 2.0; el informe de
  embalaje (`desposteEmbalaje`) sigue sobre el detalle 1.0 de `informes.service.ts`.

## Pendientes
- Rangos de rendimiento por cliente/producto configurables (hoy son generales).
- Unidades esperadas por producto a granel (haría falta un "kg por canal" en Piezas desposte).
- Comparativo por categoría en el consolidado y gráfico de tendencia mensual.
- Bitácora propia de la OP (tabla) para registrar también cambios desde Editar información.
