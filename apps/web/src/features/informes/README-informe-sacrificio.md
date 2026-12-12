# Informe de sacrificio · módulo 02.0 (Recibo de materia prima)

Alcance: desde el peso en pie en corrales hasta Canal Caliente. **La información de frío (merma,
despacho de canales, días en cava) no va en este módulo**: vive en Despacho → Informes → Canal fría.

## Versión 2.0 · lo que ya está hecho

**Lista de órdenes** (`InformeSacrificioPage.tsx`, API `GET /informes/sacrificio`)

- Panel del periodo: reses sacrificadas, total peso canal, rendimiento promedio y peso promedio en
  pie, cada uno con la variación contra el periodo anterior de la misma duración (`anterior` en la
  respuesta del API).
- Gráfica de rendimiento por día (línea) con las reses por día (barras) y la franja de ±1.5 puntos
  alrededor del promedio del periodo.
- Ranking de proveedores y fincas por rendimiento, con reses, peso promedio en pie y canal.
- Semáforo del rendimiento de cada orden contra el **histórico del proveedor** (sus órdenes de los
  120 días anteriores al rango, `referenciaProveedor`): verde ±1.5 puntos, ámbar hasta ±3, rojo más
  allá. Sin histórico se usa el rango 52–60 %.
- Avisos por orden: reses sin sacrificar, pieles sin pesar, canales sin pesar, orden abierta hace
  más de 24 h y **digitación posterior** (5 o más reses tumbadas o canales pesadas en menos de 20 s
  por res: el rendimiento por animal es estimado).
- Filtros rápidos (Hoy, Ayer, Esta semana, Este mes, Mes anterior); el último filtro se recuerda en
  el navegador (`localStorage` → `sigpro.informe-sacrificio.filtro`).
- Búsqueda dentro del resultado por OB, guía, proveedor, finca o cliente; un código de animal de 8
  dígitos ofrece el enlace a su trazabilidad.
- Orden por columna (clic en el encabezado), texto completo sin recortar, columnas centradas.
- Exportación de la lista a Excel y PDF (con el resumen del periodo y el ranking), con vista previa
  (`sacrificio-lista-export.ts`).
- Vista en tarjetas para el celular (menos de `md`).

**Detalle de la orden** (`InformeSacrificioDetallePage.tsx`, API `GET /informes/sacrificio/:ob`)

- Filas en el orden de sacrificio (turno del Box); sin columna "No.".
- Ficha de la remesa: peso en pie promedio ± desviación, canal promedio, rendimiento, piel (% del
  pie y kg por res), machos/hembras y distribución de pesos en pie (histograma de 25 kg).
- Comparación con las últimas 5 remesas del mismo proveedor (`historicoProveedor`): rendimiento,
  peso en pie, canal y piel, con la lista de esas OB.
- Ruta por animal: Pie → Box (turno y hora) → Piel → Canal (precinto y piezas), con lo que falta
  tachado; el código del animal enlaza a Consultar animal (trazabilidad completa).
- **Informe para el proveedor** en PDF (`informe-proveedor-export.ts`, icono del apretón de manos):
  datos de la remesa, resumen, comparación con sus remesas anteriores y detalle por animal, listo
  para enviar por WhatsApp.

## Pendientes

### Liquidación integrada
- Cruzar las tarifas del cliente (`tarifa_proceso`: por kg canal, por cabeza, piel, etc.) con cada
  orden y con el rango: **valor del servicio de beneficio** por orden y total del periodo.
- Mostrarlo como tarjeta en el panel y como columna en la lista; incluirlo en el PDF para el
  proveedor y en el Excel de la lista cuando el cliente lo autorice.
- Definir con contabilidad qué conceptos aplican a beneficio (hoy las tarifas cargadas son de
  desposte, empaque, porcionado y servicios).

### Calidad de dato y confianza
- Guardar en la OB si el turno vino del **Box en vivo** o de **digitación posterior** (hoy se
  deduce por los tiempos entre toques; conviene dejarlo registrado al cerrar la orden).
- Índice de confianza del rendimiento individual por orden (medido / estimado), visible en la
  lista, el detalle y los PDF.
- Historial de ediciones visible en el detalle: pieles (`piel_edicion`) y canales
  (`canal_pieza_edicion`), con quién, cuándo y peso anterior → nuevo.
- Marca de "digitada después" editable por el supervisor (confirmar o descartar el aviso
  automático).

### Otros
- Comparación del ranking de proveedores contra el periodo anterior (quién subió o bajó).
- Alertas por correo/WhatsApp cuando una orden queda abierta más de 24 h o con pieles/canales sin
  pesar.
- Guardar filtros favoritos por usuario (hoy solo se recuerda el último, por navegador).

### Excluido por decisión (va en Despacho → Informes → Canal fría)
- Merma en frío, columna "Despachado" (canales que ya salieron por OD/DC) y días en cava.
