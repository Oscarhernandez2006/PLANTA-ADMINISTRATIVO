# Consultar por número de animal (trazabilidad) · versión 2.0

## Lo que ya está hecho

**1 · Buscador 2.0** (`GET /informes/animal-buscar?q=`)
- Acepta código del animal (`26500029`), precinto (`21-292I`), **OB + posición** (`OB28-3`),
  **OB + turno** (`OB28 T22`), **OB** sola (lista sus animales), **guía** de movilización (lista) y
  **BP** de báscula en pie (lista de su guía).
- **Escanear** con la cámara del celular/tablet (QR o código de barras del precinto; usa
  `BarcodeDetector`, disponible en Chrome Android). Recientes (últimos 8) en el navegador.

**2 · Compañeros de orden**: tabla de la OB con el animal resaltado (turno, PEP, PEC, piel,
rendimiento con semáforo, situación) y la posición del animal ("6.º mejor rendimiento de 15");
teclas ← → recorren la orden.

**3 · Contexto y semáforo**: rendimiento con semáforo contra el promedio de la orden; posición y
percentil de PEP, rendimiento y piel dentro de la orden; **histórico del proveedor** (120 días)
con la diferencia de este animal.

**4 · Avisos de trazabilidad** (los calcula el API): báscula→box > 24 h, box→canal > 90 min o
negativo, pasos **sin registro**, pesaje por lote, piel corregida, correcciones de canal,
rendimiento fuera de 45–62 %, piel fuera de 5–11 % del pie, media canal sin pareja, canal sin cava,
días en cava sin despachar (≥ 3 aviso, ≥ 7 grave), precinto repetido en la orden.

**5 · Documentos y compartir**
- **Resumen WhatsApp**: copia al portapapeles un texto listo con código, OB, origen, pesos,
  precintos y situación.
- **Enlace para el cliente** (`POST /informes/animal/:codigo/enlace` → `/t/<token>`): enlace
  firmado de 30 días que abre una vista pública reducida (`GET /publico/trazabilidad/:token`,
  sin sesión): animal, orden, origen, pesos, precintos y recorrido con fechas; sin operarios,
  placas, observaciones ni correcciones.
- **Reimprimir precinto**: imprime los precintos a tamaño real en una impresora normal (solo se
  imprime la etiqueta, `body.imprimir-precinto` en `index.css`).
- Ficha PDF (ya existía).

**6 · Consulta por lote** (`POST /informes/animal-lote`): pegar hasta 200 códigos/precintos →
tabla con OB, fecha, cliente, turno, pesos, rendimiento y situación de cada uno (errores en rojo),
resumen (encontrados, despachados, rendimiento promedio) y **Excel**.

**7 · Productos del desposte**: para las OP donde entró la canal, etiquetas y kg por producto
(el desposte amarra etiquetas a la OP, no a la canal: se indica en pantalla).

## Pendientes
- Amarrar cada etiqueta de desposte a la canal de origen en la estación (hoy solo a la OP).
- QR impreso en el precinto que lleve directamente al enlace público (requiere URL pública fija
  del administrativo y cambiar el ZPL de Canal Caliente).
- Guardar los enlaces públicos generados (quién, cuándo, para qué cliente) y poder revocarlos.
