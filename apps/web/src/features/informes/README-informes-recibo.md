# Informes de Recibo de materia prima (02.0): sacrificio y consolidado histórico

Dos módulos, cada uno con su versión 2.0 y sus pendientes.

---

# A · Informe de sacrificio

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

- Filas en el orden de sacrificio (turno del Box); sin columna "No."; el código del animal enlaza a
  Consultar animal (trazabilidad completa).
- Ficha de la remesa: peso en pie promedio ± desviación, canal promedio, rendimiento, piel (% del
  pie y kg por res), machos/hembras y distribución de pesos en pie (histograma de 25 kg).
- Comparación con las últimas 5 remesas del mismo proveedor (`historicoProveedor`): rendimiento,
  peso en pie, canal y piel, con la lista de esas OB.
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

---

# B · Informe consolidado histórico

Fuente: `historico_beneficio` (el Excel "BENEFICIO BOVINOS" de la planta cargado por años + las OB
de SIGPRO que terminan Canal Caliente, con `orden_beneficio_id`). Una fila por lote de sacrificio.
Hoy: 2026 completo (≈3.000 lotes, 42.500 reses, 25 firmadores, 376 proveedores, 301 municipios).

## Versión 2.0 · lo que ya está hecho

**API** (`consolidado-historico.service.ts`, `GET /informes/consolidado-historico`)

- Filtros: `desde`, `hasta`, `firmador`, `proveedor`, `cliente`, `municipio` (y las listas de
  opciones de cada uno).
- Por lote: reses por tipo, piel, PEP, PEC, promedio, **rendimiento**, OB de origen (`ob`) y número
  de correcciones (`ediciones`).
- `anterior`: periodo anterior de la misma duración; `anioAnterior`: mismo rango un año atrás;
  `anteriorPor`: reses y kg canal por firmador/proveedor/municipio del periodo anterior (ranking);
  `mensual`: serie por mes del año de `hasta` y del anterior; `proyeccion`: cierre del año al
  ritmo de los últimos 90 días con datos.
- `GET …/:id/ediciones` (historial) y `PATCH …/:id` (corrección): exige la acción **editar** del
  módulo (Configuración → Permisos → "Corregir lotes del histórico"); solo cambia los campos que
  difieren y deja una fila por campo en `historico_beneficio_edicion` (antes → después, motivo,
  usuario, fecha). Los lotes generados desde una OB no se editan aquí (se corrigen en la orden).

**Web** (`InformeConsolidadoHistoricoPage.tsx`, `consolidado-historico-calculos.ts`,
`EditarLoteDialog.tsx`, `consolidado-historico-export.ts`)

1. Panel del periodo: lotes, reses (con la mezcla por tipo), peso canal, promedio por res y
   rendimiento, cada uno con la variación contra el **periodo anterior** y contra el **mismo
   periodo del año anterior** (cuando haya datos cargados de ese año).
2. Gráficas: mensual del año (reses y rendimiento, con el año anterior al lado cuando exista),
   mezcla por tipo por mes, reses por día de la semana del periodo (con promedio por día).
3. Ranking de firmadores / proveedores / municipios: reses, participación, canal, promedio,
   rendimiento y variación de reses contra el periodo anterior; "nuevo" si no traía antes; lista de
   quienes traían en el periodo anterior y no en este. Clic en una fila filtra el informe.
4. Proyección de cierre del año (reses y kg canal) y comparación con el año anterior completo.
5. Calidad del dato: % de lotes sin avisos, conteo por tipo de aviso (sin PEP/PEC, rendimiento
   fuera de 45–62 %, promedio por res o piel por res fuera de lo normal, sin guía, guía repetida,
   proveedor escrito de varias formas) y la lista de nombres de proveedor parecidos (tildes,
   puntos, SAS/LTDA). Los mismos avisos salen por lote en la tabla.
6. Tabla: orden por columna, **agrupar** por firmador / mes / proveedor / cliente / municipio con
   subtotales y grupos contraíbles, búsqueda dentro del resultado, lote con enlace al Informe de
   sacrificio cuando viene de una OB, columna Rnd. con semáforo, lápiz para ver/corregir el lote
   (con el historial) y contador de correcciones.
7. Filtros rápidos (Este mes, Mes anterior, Últimos 3 meses, Este año, Año anterior); el último
   filtro se recuerda (`localStorage` → `sigpro.consolidado-historico.filtro`).
8. PDF y Excel de lo que se ve (filtrado y ordenado): resumen comparativo (periodo · anterior ·
   año anterior), top 10 de firmadores y el detalle con la columna RND.
9. Vista en tarjetas para el celular.

## Pendientes

### Liquidación / facturación del beneficio
- Cada lote tiene `tarifa` guardada (72 mil – 193 mil $/res): columna **Valor** = reses × tarifa,
  total del periodo y por firmador; tarifa promedio y lotes con tarifa fuera de lo normal.
- Estado de cuenta del firmador en PDF (lotes del mes con reses, kg y valor) para acompañar la
  factura.
- Cruzar con `historico_tarifa` / `historico_tarifa_subproducto` (cabezas, despojos, libros,
  pieles, sebo) cuando contabilidad defina qué conceptos se liquidan por aquí.

### Calidad del histórico (siguiente paso)
- Unificar proveedores desde la pantalla: elegir el nombre bueno del grupo de parecidos y
  renombrar todos los lotes (con historial). Hoy se corrigen uno por uno.
- Marcar un aviso como "revisado, está bien" para que no vuelva a salir (p. ej. guías repartidas
  en varios lotes a propósito).

### Comparativo anual
- Cargar el histórico de 2025 (y anteriores): el panel, la gráfica mensual, el ranking y la
  proyección ya comparan año contra año solos cuando existan esos lotes.
