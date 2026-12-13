# Etiquetas por vencer (07.4) · versión 2.0

Inventario de postas en planta (sin despachar ni en OT) vencido o que vence dentro de N días. En
2.0 deja de ser una lista plana: muestra tramos, agrupa por producto y canastilla (así se mueve el
inventario), saca a la luz lo que no se veía (sin fecha, fecha ≠ regla), controla FEFO, proyecta
por día, permite eliminar desde la lista y se exporta.

## Lo que ya está hecho

**1 · Tramos y agrupación** — tarjetas **vencidas · vencen hoy · 1–3 · 4–7 · 8–15 · > 15 días**
(piezas, kg, canastillas) que filtran al tocarlas; vista **agrupada producto → canastilla**
(plegable: canastilla, bodega, lote · cliente, piezas, kg, vence, códigos) o **pieza por pieza**;
filtros **bodega, conservación, tipo (OP/OC), solo retoma, solo pendientes**, búsqueda en el
resultado; orden FEFO; rango por defecto 15 días.

**2 · Lo que no se veía** — pestañas **Sin fecha** (piezas en inventario sin fecha de
vencimiento: 49 al estrenar), **Fecha ≠ regla** (la etiqueta no cuadra con empaque + días de
conservación del producto para ese cliente; muestra "según la regla"), marcas **pendiente**
(sin canastilla cerrada: no cuenta en inventario) y **retoma** (bodega 17) en cada fila.

**3 · Vida útil y FEFO** — barra de **% de vida consumida** y edad por pieza; pestaña **FEFO**:
**FEFO roto** por producto (en 15 días salió producto con vencimiento posterior al de piezas que
siguen en inventario: TIRATIRA MALAYA, CHOCOZUELA, COSTILLA ESPECIAL CONG al estrenar) y
**Salieron justas** (despachadas en 30 días ya vencidas o con ≤ 2 días: 21).

**4 · Acciones** — casillas por pieza, por canastilla y por producto; **Eliminar N** abre el PIN
con **motivo obligatorio** (eliminación 2.0: queda quién pidió, qué supervisor autorizó e
impacto; `POST /embalaje/etiquetas/eliminar-piezas`). Cada código abre la hoja de vida.

**5 · Proyección** — kg y piezas que vencen **por día** dentro del rango, con los productos de cada
día, por cliente si se filtró.

**6 · Salidas** — **Excel** (pieza por pieza, hoja horizontal), **PDF** (por producto y
canastilla, con tramos arriba), **texto WhatsApp** (vencidas y ≤ 3 días por producto, con
canastillas y bodega, más avisos de sin fecha y FEFO) y **enlace** con los filtros en la URL
(`?dias=&cliente=&tramo=&bodega=&conservacion=&tipo=&vista=&pestana=`).

**7 · Alertas** — el inicio trae `vencimientos` (`EtiquetasService.resumenVencimientos`) y una
**alerta** (crítica si hay vencidas, atención si solo hay ≤ 3 días) con enlace al módulo; pestaña
**Por cliente** con piezas, kg, vencidas, ≤ 3 días y bodegas para avisarle a cada uno (tocar el
cliente filtra la lista). Refresco cada 2 min.

## Reglas del API (`etiquetas.service.ts → porVencer`)

- Inventario = no eliminada y ni la pieza ni su canastilla en `dispatch_product_item` ni en
  `transfer_order_item`. Trae en una sola consulta por tabla lo que vence dentro del rango, lo que
  no tiene fecha y lo que no cuadra con la regla (`cliente_producto.refrigerado_dias /
  congelado_dias`).
- `tramo`: sin_fecha · vencida · hoy · d1_3 · d4_7 · d8_15 · mas. `vidaPct` = edad / (vencimiento −
  empaque). `pendiente` = sin canastilla o canastilla abierta.
- FEFO roto: por producto, `min(vencimiento)` del inventario en canastilla cerrada <
  `min(vencimiento)` de lo despachado en 15 días.
- `resumenVencimientos(plantId)` (sin permiso de módulo) alimenta la alerta del inicio; la alerta
  gana el campo opcional `ruta`.

## Pendientes / ideas

- Mover a retoma desde aquí (hoy: enlace a la hoja de vida y TBB en Inventario).
- Aviso por WhatsApp automático a cada cliente (hoy se copia el texto).
