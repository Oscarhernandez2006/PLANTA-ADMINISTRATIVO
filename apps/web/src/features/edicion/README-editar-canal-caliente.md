# Editar información canal caliente (02.4) · versión 2.0

Lista de órdenes de beneficio (compartida con Editar información y Mover animales) y, al abrir
una, la ficha con el contexto del lote y todas sus canales en una tabla editable tipo hoja de
cálculo. Absorbe de FrigoAPP "cambiar PEP, piel, PEC, PEF, destino, especies, bodega y observación"
y lo amplía.

## Lo que ya está hecho

**1 · Ficha con contexto** (`CanalCalientePage.tsx` → `EditarCanalCalientePage`,
`GET /edicion/canal-caliente/:id`)
- Cabecera: estado real, **anterior / siguiente OB**, Informe de sacrificio, Editar información,
  Consultar por número de animal (toda la OB), cerrar.
- Tarjetas: lote (cliente, proveedor · finca, guía, corral, tipos, horas de Box y cierre de canal),
  **animales / piezas / despachadas, kg pie, kg piel (% del pie), kg canal (promedio),
  rendimiento** y cantidad de avisos (se recalculan al digitar).
- Por fila: rendimiento del animal y chip de **avisos** (`avisosAnimal` en el servidor y la misma
  regla en la página mientras se digita): rendimiento fuera de 45–62 % (grave < 35 o > 70),
  piel fuera de 5–12 % del PEP, PEP fuera de 200–900, canal fuera de 100–450, sin especie, sin
  tipo de canal, **piezas que faltan por pesar**. La tabla va ordenada por **turno** (es el número que identifica al animal en planta; no se usa la posición en la orden). Buscador (turno, código, precinto) y
  filtro "solo con avisos".

**2 · Edición completa de la canal** (`PATCH /edicion/canal-caliente/:id`)
- Por animal: especie, **tipo de canal** (completa ↔ media; con una sola pieza pesada se
  reconvierte, con dos medias no se vuelve completa, con despachadas no se toca), **con / sin
  cola**, **expendio**, PEP, piel.
- Por pieza: PEC, **pieza CIZQ ↔ CDER** (si la otra mitad ya está pesada se intercambian pasando
  por `canal` para no chocar con el índice único), PEF, destino, bodega, cava, observación.
- **Piezas que faltaron pesar en planta**: la fila aparece en ámbar y se digita el peso; se crea
  con el turno, bodega, cava y destino de la otra pieza.
- Precintos: código visible bajo cada pieza y botón **Precintos** que reimprime los de la OB o
  los seleccionados (`PrecintosParaImprimir`, misma plantilla que Canal Caliente).

**3 · Reglas de protección**
- Pieza **despachada**: PEC, pieza, tipo de canal, cava y bodega bloqueados (se muestra la OD/DC);
  **PEF** editable solo con la acción `editar` del módulo (Configuración → Permisos) y con motivo.
- Cambios de PEP / piel / PEC **mayores al 10 %** piden confirmación y motivo (el servidor
  responde `confirmar: true` y la página muestra el diálogo; se reenvía con `confirmado`).
- OB ya **cerrada en Canal Caliente**: también pide confirmación.
- La OB se bloquea (`FOR UPDATE`) mientras se guarda.

**4 · Bodega y cava con trazabilidad real**
- Cambiar **cava** crea `canal_traslado` (origen, destino, motivo, quién).
- Cambiar **bodega** (selector con las bodegas del catálogo agrupadas por cliente) genera una
  **remisión TBB tipo canales** entre la bodega de origen y la destino (una por par
  origen → destino), con el precinto, producto y kg de cada pieza; si la destino es de otro
  cliente la pieza cambia de dueño (`canal_pieza.cliente`). Si la bodega actual no está en el
  catálogo se muestra tal cual y solo se escribe la nueva.

**5 · Rastro y bitácora**
- Nueva tabla **`peso_en_pie_edicion`** (migración `20261221000000_peso_en_pie_edicion`, ya
  aplicada en producción) para el PEP: antes / después / motivo / quién.
- `piel_edicion` y `canal_pieza_edicion` solo se crean cuando cambia peso, pieza, especie,
  destino u observación (ya no por bodega/cava).
- Cada guardado anota en `orden_beneficio_bitacora` con acción `canal_caliente` y el detalle
  "Turno 37: PEC canal completa 264.4 kg → 268.0 kg · …" más el motivo.
- Ficha con **Correcciones** (PEP, piel, PEC, pieza, especie, destino, observación, cava; con
  regla fantasma) y **Bitácora de la orden** (viene dentro del detalle: no exige el módulo
  Registrar).
- Campo **motivo** general del guardado.

**6 · Histórico e informes al día**
- `common/historico-beneficio.ts` replica `HistoricoBeneficioSync.sincronizarOrden` de PLANTA:
  tras guardar, si cambió PEP, piel, PEC, especie, tipo de canal o se agregó una pieza, la fila de
  la OB en `historico_beneficio` se rehace y lo que cambió (reses, pieles, pesoPieKg,
  pesoCalienteKg) queda en `historico_beneficio_edicion`. El mensaje de guardado dice qué se
  recalculó. Consolidado, proveedor e informe de sacrificio quedan consistentes.

**7 · Productividad**
- **7a · Aplicar a seleccionados / todos**: especie, tipo de canal, cola, expendio, destino,
  bodega o cava a varios animales de una vez (solo en pantalla; se guarda con el botón).
- **7b · Excel con vista previa** (`VisorPdf` + `VistaHoja`) de toda la tabla, y **Pegar desde
  Excel**: se pegan columnas (por defecto Turno y PEC; con encabezado reconoce PEP, PIEL, PEC, PEF,
  PIEZA, DESTINO, CAVA, OBSERVACIÓN; la clave puede ser turno o código), se previsualizan los
  cambios y se llevan a la tabla.
- **7c · Atajos**: ↑ ↓ y Enter se mueven por la misma columna (PEP, piel, PEC, PEF, destino,
  expendio, observación), como en una hoja de cálculo.

## Pendientes
- Capacidad de cava (`CAVA_CAPACIDAD` de PLANTA está desactivada a pedido de planta); cuando se
  active, avisar aquí al mover a una cava llena.
- Cambiar el turno de una pieza (precinto) cuando quedó repetido.
- Deshacer una pieza (borrarla) desde el administrativo: hoy solo en PLANTA.
- Rangos de avisos por especie (hoy son generales).
