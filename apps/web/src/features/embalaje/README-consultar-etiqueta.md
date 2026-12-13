# Consultar etiqueta (07.2) · versión 2.0

La hoja de vida de una etiqueta (pieza de desposte o de acondicionamiento, o canastilla): qué es,
dónde está, de qué animal salió, por dónde pasó y quién la tocó. En 2.0 se puede encontrar sin el
código, dice la verdad sobre su situación, registra reimpresiones y eliminaciones completas
(motivo + supervisor), permite deshacer, compara con sus hermanas y se exporta.

## Lo que ya está hecho

**1 · Búsqueda 2.0** (`GET /embalaje/etiquetas/buscar-avanzado`, botón ⚙ en la cabecera): por
**orden** (OP11 / OC16), **producto** (código o nombre), **tienda**, **fecha de empaque**,
**número de canastilla** y **precinto del animal** (21-301 → todas las piezas que salieron de esa
canal, por posición de desposte); se combinan y devuelve hasta 300 piezas con su estado. El campo
de código también acepta un precinto. **Recientes** (últimas 10 consultadas, `localStorage`).
**Cámara** (`components/ui/escaner-camara.tsx`): lee el QR o el código de barras de la etiqueta
(los dos llevan el mismo código) con la cámara del celular o portátil, en cualquier navegador:
`BarcodeDetector` nativo donde existe (Chrome / Edge / Android) y **ZXing** (`@zxing/browser`,
cargado solo al abrir la cámara) en iPhone / Safari / Firefox. Cambio de cámara si hay varias.
Requiere https (o localhost): si no, el diálogo lo dice.

**2 · Estado real completo** (`estado` + `situacion` en la trazabilidad): además de disponible /
en proceso / transformada / en despacho / despachada / eliminada, ahora **pendiente** (sin
canastilla o canastilla abierta: no cuenta en inventario), **retoma** (bodega 17), **vencida** /
vence en N días, **bodega actual**, **en pre-orden en curso**, **inventarios físicos** (OI N.º,
punteada o no), **reimpresa N veces**, **no impresa**, **reprocesada**. Chips bajo el código y
columna Estado en la búsqueda sin código.

**3 · Hoja de vida completa + regla fantasma**: reimpresiones de **acondicionamiento** (tabla nueva
`acondicionamiento_reimpresion`; la estación la escribe desde Reimpresión y Embalaje de
acondicionamiento, pieza y canastilla, vía el mismo `POST /production-orders/reimpresiones`),
reimpresiones de **canastilla** de desposte, **inventarios físicos** (OI) en el historial,
canastilla con tara/bruto/quién la cerró. Todos los nombres pasan por `nombreVisible` y los pasos
del desarrollador se ocultan (antes salían con nombre crudo, incluidas 11 eliminaciones).

**4 · Eliminación 2.0** (tabla `etiqueta_eliminacion`): **motivo obligatorio** (≥ 5 letras) y
registro de **quién pidió** y **qué supervisor autorizó** con su PIN, más el **impacto** ("la
canastilla 3 pasa de 10 a 9 piezas (12.55 → 11.35 kg); el rendimiento de la OP11 pasa de 101.06 %
a 101.05 %") que se muestra antes de confirmar. **Eliminar varias piezas** de la canastilla por
selección (`POST /embalaje/etiquetas/eliminar-piezas`), no solo una o todas. **Restaurar**
(`POST /embalaje/etiquetas/:id/restaurar`, permiso `deshacer`, motivo): la pieza vuelve al
inventario y la canastilla cerrada recupera unds/neto/bruto, mientras la canastilla no haya salido
(despacho u OT). La hoja de una eliminada muestra motivo, quién pidió, quién autorizó e impacto
(las anteriores a la 2.0 dicen "sin motivo registrado").

**5 · Canastilla 2.0**: tarjeta de la canastilla de la pieza (piezas en inventario vs cerrada con,
neto / tara / bruto, tienda, cerrada cuándo y por quién, salida) con enlace a todas sus piezas;
**pieza anterior / siguiente** (N / total) junto al código para recorrer las hermanas.

**6 · Hermanas y anomalías**: sección plegable con las piezas del mismo producto en la orden
(código, neto, % vs promedio, canastilla, canal de origen, estado) y avisos en la cabecera:
**peso atípico** (> ±40 % del promedio, grave > ±80 %), **vencimiento inconsistente** con la
conservación del producto para el cliente (`refrigeradoDias / congeladoDias` desde el empaque),
**no impresa**, **reimpresa más de una vez**, **tienda distinta a la de su canastilla**.

**7 · Salidas**: **PDF "Hoja de vida de la etiqueta"** (`etiqueta-hoja-vida-pdf.ts`: identidad,
avisos, animal(es) de origen con precintos, órdenes, despacho/guía, historial; vista previa con
`VisorPdf`), **texto WhatsApp** y **enlace directo** (`?codigo=…&id=…`) para compartir.

## Reglas del API (`etiquetas.service.ts`)

- `buscar` (por código) sigue igual; `buscarAvanzado` arma la consulta con `Prisma.sql` por tabla
  (desposte / acondicionamiento) y, con precinto, resuelve el animal → OP(s) → `canalDeEtiquetas`.
- `trazabilidad` devuelve además `situacion`, `hermanas`, `anomalias`, `impacto`, `eliminacion`
  y `restaurable`; `etiqueta.canastilla` trae tara/bruto/unds/cerradaPor/tienda/salida.
- `eliminar`, `eliminarCanastilla`, `eliminarPiezas` → `verificarPinSupervisor` devuelve el id del
  supervisor, que queda como `autorizo_id`; `solicito_id` es el usuario de la sesión.
- `restaurar` exige permiso `deshacer` y marca la fila de `etiqueta_eliminacion` como restaurada.
- Migración `20261224000000_consultar_etiqueta_2` (ambos repos).

## Pendientes / ideas

- Enlace a la etiqueta desde los informes de embalaje de la OP/OC (hoy solo desde Pendientes).
