# Guías de movilización · Editar guía (02.3) · versión 2.0

Lista de las guías que entran por Peso en Camión y la ficha de cada una con todo su recorrido en
planta (báscula en pie → orden → Box / Pieles / Canal), lo que se puede corregir y la guía ICA
escaneada como adjunto.

## Lo que ya está hecho

**1 · Lista 2.0** (`GuiasPage.tsx` → `ListaGuiasPage`, `GET /edicion/guias`)
- Filtros rápidos (Hoy, Ayer, Esta semana, Este mes, rango), búsqueda en el resultado (guía,
  BC, cliente, proveedor, finca, placa, conductor, OB), orden por columna, chips por **estado real**
  con conteo.
- Columnas: BC · guía, llegada, cliente, proveedor · finca, placa · conductor, declarados,
  neto camión, recorrido (mini barras **báscula / orden / box · pieles · canal**), diferencia
  camión vs báscula, OB(s), avisos, estado real. Totales al pie, tarjetas en el celular.
- Exportar a Excel con **vista previa** antes de descargar (`VisorPdf`).
- `?guia=26B2029…` abre esa guía directamente (`GET /edicion/guias/por-numero/:guia`).

**2 · Ficha completa** (`EditarGuiaPage`, `GET /edicion/guias/:id`)
- Cabecera: número, estado real, BC y lote, **anterior / siguiente**, ir a Consultar por número de
  animal con la guía, cerrar.
- Tarjetas: **Camión** (cliente, proveedor · finca, llegada, placa, conductor, quién la registró,
  entrada − salida = neto, promedio), **Báscula en pie** (pesados / declarados, horas, corral),
  **Orden** (OB a la que entró), **Box · Pieles · Canal** y **Camión vs báscula** (kg pie,
  promedio, diferencia en kg y % del neto).
- **Animales de la guía** (desplegable): turno, código, tipo, corral, PEP, OB, Box, piel, canal.
- **Bitácora** al pie (`GET /edicion/guias/:id/bitacora`, tabla `peso_camion_bitacora`; la
  entrada "Registrada" se sintetiza del registro de Peso en Camión).

**3 · Campos editables** (`PATCH /edicion/guias/:id`)
- Cliente, proveedor, procedencia (catálogos), estado, **placa**, **conductor**, **animales
  declarados**, **referencia de lote**, **fecha de expedición y vencimiento de la guía ICA**,
  observaciones y motivo opcional. Cliente / proveedor / finca / placa / conductor se copian a los
  registros de Peso en Pie de la misma guía. Cada cambio queda en la bitácora con antes → después.
- Si la guía ya está en una OB se pide confirmación.

**4 · Estado real** derivado de la planta: En báscula · Pesada sin orden · Parcial · En orden ·
En sacrificio · Cerrada (todas las OB con canal caliente cerrada y todos los animales con canal).

**5 · Avisos** (en lista y ficha): declarados ≠ pesados, camión vs báscula > 2 % (> 5 % grave),
pesada por lote, número de guía repetido, misma placa dos veces el mismo día, animales pesados
esperando OB > 4 h (> 24 h grave), guía abierta en báscula > 24 h, cliente / proveedor / finca
fuera del catálogo.

**6 · Fantasma**: los movimientos de usuarios con rol desarrollador no aparecen en bitácora ni en
"quién" (ver `common/fantasma.ts`).

**7a · Validación de la guía ICA** (sin conexión con el ICA, ver pendientes)
- Formato `AA` + letra de especie + 12–17 dígitos (`FORMATO_GUIA_ICA`), año de la guía vs año de
  llegada, **vencida** al llegar (grave), sin fecha de expedición y sin guía escaneada. Estos dos
  últimos solo se marcan para llegadas desde el **13/12/2026** (`CONTROL_DOCUMENTAL_DESDE`), para
  no llenar de avisos las guías anteriores al control.

**7b · Escáner de documentos dentro de SIGPRO** (`components/EscanerDocumento.tsx`)
- Desde el celular (cámara) o el computador (archivo): detección automática de los bordes de la
  hoja (umbral de Otsu + contorno), **4 esquinas arrastrables**, enderezado por perspectiva
  (homografía con muestreo bilineal), filtros **Documento / Gris / Color**, girar, varias
  páginas, PDF A4 con **vista previa** y botón "Guardar en la guía". Todo en el navegador.
- **Adjuntos** (`peso_camion_adjunto`, `GET/POST /edicion/guias/:id/adjuntos`,
  `GET /edicion/guias/adjuntos/:adjuntoId/archivo`, `DELETE …/adjuntos/:adjuntoId`): también se
  puede subir un PDF o una foto ya tomada. Se guardan en disco en `ADJUNTOS_DIR`
  (por defecto `<cwd>/adjuntos`), máximo 15 MB; el `base64` y el `nombre` llevan `@Matches` para
  que `MayusculasPipe` no los altere.
- Ver el adjunto en el `VisorPdf` (el navegador lo trae con el token), eliminar (borrado lógico),
  queda en la bitácora.

## Base de datos
- `20261219000000_peso_camion_bitacora` (tabla `peso_camion_bitacora`).
- `20261220000000_guia_ica_adjuntos` (`peso_camion.guia_expedicion`, `guia_vence`; tabla
  `peso_camion_adjunto`).
- Ambas aplicadas en producción con `prisma db execute`; el esquema va en los dos repos.

## Despliegue
- `sigprowebapi`: variable `ADJUNTOS_DIR` apuntando a un **volumen persistente** en Dokploy (si no,
  los PDF se pierden al redesplegar). El cuerpo JSON acepta 20 MB (PDF en base64).
- `sigproweb`: solo redeploy.

## Pendientes
- Validación en línea de la guía con el ICA / SIGMA (hoy solo formato y fechas).
- Capturar fecha de expedición y vencimiento en la estación de Peso en Camión (hoy se digitan aquí).
- Escanear la guía desde la misma estación (Electron) en el momento del recibo.
- OCR para leer el número y las fechas de la guía desde la foto.
- Guardar los adjuntos en MinIO / S3 en lugar del disco del contenedor.
