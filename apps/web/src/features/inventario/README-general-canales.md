# Inventario · General canales (08B · 01.8.1) · versión 2.0

La "Existencias (canales)" de FrigoAPP, por cliente o por bodega, convertida en un inventario que
explica lo que hay en las cavas: cuántas piezas y kg (caliente y **frío estimado**), qué tan
viejas, en qué cava, de qué especie, para qué expendio, con qué marcas de calidad, cómo rotan, en
qué orden deben salir (FIFO), qué quedó sin ubicar, cómo se movieron (kardex) y cuánto había a una
fecha. Misma regla de existencia que la estación: la canal propia está en la bodega de su nombre
(dueño = cliente del último traslado o de la OB), la recibida en su bodega de recibo o TBB; nada
cuenta si ya salió a proceso (OD) o a despacho (DC).

## Lo que ya está hecho

**Conteo de piezas:** la media canal cuenta **0,5 pieza** (las dos medias de un animal son una
pieza): 5 medias = 2,5 piezas. Aplica a todos los conteos del módulo (tarjetas, tipos, órdenes,
cavas, especies, rotación, kardex, a una fecha, comparación) y a las canales recibidas cuyo
producto dice MEDIA.

**1 · Resumen que filtra, en los cuatro niveles y ambos modos** — `resumir()` devuelve piezas, kg,
kg frío estimado, canales equivalentes (media = 0,5), por tipo de pieza, beneficio / recibidas,
**antigüedad** (fresca ≤ 3 d · revisar 4–7 · antigua > 7 · sin fecha), edad prom./máx., por
**cava**, por **especie**, con **observaciones de calidad** (ABSCESO, AMARILLA, ANAMÚ…), por
**destino/expendio** y **comprometidas** (destino distinto del dueño actual: p. ej. canales de
Santacruz marcadas EXITO). En la web son tarjetas y chips que filtran la tabla (`?f=`), con búsqueda
(`?q=`) y enlace copiable.

**2 · Peso frío estimado** — la curva de merma por días en frío de la planta (la misma de Informe
canal fría) se movió a `despacho/curva-merma.ts` y se comparte; cada pieza, orden, tipo y total
trae `kgFrio` = peso caliente menos la merma esperada para los días que lleva en cava.

**3 · Rotación y cobertura** — `rotacion()` (SQL 7 días, por tipo de pieza): entradas (pesaje OB /
recibo RC), salidas **a proceso (OD → desposte)** y **por despacho (DC frío)**, última entrada y
salida, **cobertura** (días que alcanza la existencia al ritmo de salida), sin salida, y **FIFO
roto** (salieron piezas más nuevas dejando más viejas del mismo tipo y dueño en cava). Tarjetas en
nivel 3, columna "Rotación 7 d" y filtros en nivel 2.

**4 · Órdenes y piezas con contexto** — posición **FIFO** (sacrificio más antiguo primero) en
órdenes y piezas; órdenes de **otro cliente** (llegaron por TBB); por pieza: horas desde el pesaje,
destino/expendio (chip si es de otro expendio), observaciones, **media canal huérfana** (la otra
mitad salió a proceso / despacho, está en otra bodega o no se pesó), recorrido TBB; enlaces a
Editar canal caliente (OB) y Consultar animal (precinto).

**5 · Incidencias** — banda ámbar con: **piezas pesadas sin cava** (pesadas en Canal caliente, con
más de 6 h, nunca ubicadas ni despachadas: no están en ningún inventario; lista con enlace a
Editar canal caliente), ambiguas (bodega con nombre repetido), huérfanas, sin especie, sin fecha.
Dashboard: `inventarioCanales` + alertas `canales-sin-cava` (crítica si ≥ 1 día),
`canales-huerfanas`, `canales-ambiguas` (la de > 4 días ya existía: `canales-viejas`).

**6 · Kardex e inventario a una fecha** (`GET :modo/:id/kardex?codigo&dias`, `a-fecha?fecha`,
`comparar?a&b`) — movimientos: pesaje (OB), recibo (RC), a proceso (OD, con peso en frío),
despacho (DC frío), traslado de bodega (TBB) y cambio de cava, con gráfico diario de entradas /
salidas / saldo en piezas reconstruido hacia atrás (estimado) y enlaces. Existencia al cierre de
un día por tipo de pieza y comparación B − A (pestañas Kardex / A una fecha en nivel 2; Kardex del
tipo en nivel 3).

**7 · Traslado por selección, cambio de cava, exportación y WhatsApp** — checkboxes en nivel 4 de
**ambos modos** (permiso `editar`): **Trasladar** a otra bodega (una TBB por bodega de origen,
mismo endpoint) y **Cambiar de cava** (`POST cambio-cava`: cava de la lista de la planta + motivo
≥ 3 letras; actualiza `canal_pieza.cava` / `canal_receipt_item.cava` y deja la fila en
`canal_traslado`, que la estación no usaba; recibidas solo a cava numerada). PDF / Excel de **lo
que se ve** en los cuatro niveles, kardex y a-fecha (se conserva el reporte FrigoAPP del nivel 2:
botones RIC / RIX). WhatsApp: resumen de todos los clientes/bodegas (nivel 1) e "inventario de
canales" del grupo (nivel 2: totales, antigüedad, cavas, especies, rotación, incidencias, FIFO).

## Archivos

- API: `modules/inventario/general-canales.service.ts` (resumir, curva, huerfanas, rotacion,
  sinCava, grupos / productos / ordenes / piezas, kardex, aFecha, comparar, cambiarCava, trasladar,
  resumenInventarioCanales), `general-canales.controller.ts` (rutas kardex / a-fecha / comparar
  antes de `:modo/:id/:codigo`, `cambio-cava`), `despacho/curva-merma.ts` (compartida con
  `informes-canales.service.ts`), `dashboard/alertas.ts`, `dashboard.service.ts`, `inventario.module.ts`.
- Web: `features/inventario/canales-api.ts` (tipos 2.0, `useCanKardex`, `useCanAFecha`,
  `useCanComparar`, `useCambiarCava`), `GeneralCanalesPage.tsx`, `inventario-canales-export.ts`
  (tablas por nivel sobre `TablaExport` de productos, WhatsApp), `features/dashboard/api.ts`.

Sin migración. Sin cambios en el Operativo.

## Pendiente / ideas

- El dueño en kardex / a-fecha es el actual (los TBB entre clientes no se reconstruyen hacia atrás).
- `general-canales.service.spec.ts` no corre en Jest por la cadena de imports ESM de `@nestjs/jwt`
  (ya pasaba antes de 2.0); falta aislar `precintoDe` en un helper sin dependencias.
- Capacidad por cava (mín./máx. de la estación) para avisar cava llena / vacía.
