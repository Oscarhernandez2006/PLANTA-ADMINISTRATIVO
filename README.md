# SIGPRO Web

Parte **administrativa** de SIGPRO, como aplicación web. Nace de separar PLANTA en dos:

- **SIGPRO Operativo** (repo `SIGPRO-OPERATIVO`): los procesos que se hacen en las estaciones
  (báscula, sacrificio, canal caliente, etiquetado, despachos…), app de escritorio con Electron.
- **SIGPRO Web (este repo)**: consultas, órdenes, inventarios, informes, talleres, clientes,
  usuarios y permisos. Lo que hoy está en PLANTA, migrado aquí con un diseño nuevo.

Los tres (PLANTA, Operativo y Web) comparten la **misma base de datos**.

## Estructura

Misma base que PLANTA y SIGPRO Operativo (pnpm monorepo):

| Paquete | Qué es |
| --- | --- |
| `apps/api` | NestJS + Prisma, prefijo `/api`. Base: auth, usuarios, permisos, health, `dashboard` (resumen de la jornada) e `informes` (02.0 Informe sacrificio). |
| `apps/web` | React/Vite. Base: login (copiado de SIGPRO Operativo), shell (barra blanca con menú principal, marca y engranaje), el tablero de la jornada por proceso y `features/informes` (02.0 Informe sacrificio). Los tokens de diseño viven en `src/styles/tema.css`. |
| `packages/database` | Schema Prisma y migraciones (copia del de PLANTA: la BD es compartida). |
| `packages/shared` | Enums/tipos compartidos entre API y web. |
| `deploy/` | `nginx.conf` del contenedor web (sirve la SPA y reenvía `/api`). |

## Puesta en marcha

```bash
pnpm install
cp .env.example .env        # DATABASE_URL apunta a la misma BD que PLANTA
pnpm db:generate
pnpm --filter @sigpro-web/shared build
pnpm dev:api                # http://localhost:3002/api
pnpm dev:web                # http://localhost:5175
```

Puertos distintos a PLANTA (3000 / 5173) y a SIGPRO Operativo (3001 / 5174) para poder tener
los tres corriendo a la vez mientras dura la migración.

## Diseño

Todo el UI usa las variables de `apps/web/src/styles/tema.css` (colores, radios, tipografía)
a través de las utilidades de Tailwind v4 (`bg-primary`, `text-muted-foreground`, `rounded-lg`…).

- **Barra superior** blanca: icono de tres líneas a la izquierda (solo icono, sin contorno) que
  abre el **menú principal**, marca SIGPRO centrada y engranaje a la derecha con usuario,
  Configuración y cerrar sesión. El menú principal (`menuPrincipal` en
  `components/layout/nav-config.tsx`) tiene los mismos grupos numerados que FrigoAPP (02 Recibo de
  materia prima, 04 Orden de producción, 07 Embalaje, 07B Logística,
  08A Despacho, 08B Inventario; el grupo 08C Canastillas de FrigoAPP no se usa en el web); al tocar un grupo el panel se desliza a una
  segunda vista con flecha para volver y la lista de submódulos (código + nombre, filtrados por
  permiso; los pendientes de construir se ven atenuados). "02. Recibo de materia prima" ya tiene
  sus 23 submódulos registrados con los códigos de FrigoAPP; los demás grupos están por definir.
  `navGroups` sigue siendo el registro de módulos/rutas que usa Permisos.
- **02.0 Informe sacrificio** (`/recibo-materia-prima/informe-sacrificio`, API
  `GET /api/informes/sacrificio?desde&hasta&cliente`): lista de órdenes de sacrificio como en
  FrigoAPP (rango de fechas + cliente → tabla), con OS, fecha de proceso, cliente, proveedor,
  procedencia, guía, animales, sacrificados, canales, kg en pie, kg canal, rendimiento y estado,
  más totales al pie. Al tocar un OB se abre el detalle (`/informe-sacrificio/:ob`, API
  `GET /api/informes/sacrificio/:ob`): una fila por animal con proveedor, finca, tipo, PEP, turno,
  PEC, piel, rendimiento, expendio y hora de sacrificio, totales de la orden, y la barra de
  archivos de FrigoAPP: el icono **PDF** abre el *Reporte beneficio de animales* con el mismo
  generador de PLANTA (`features/informes/sacrificio-export.ts`: jsPDF + autotable; encabezado de
  la empresa, guías con NIT/RSPP, detalle por animal con código de báscula en pie AASSTTTT, gancho,
  PEP/PEC/PECF/piel, logística, conteo por sexo/tipo y totales). El
  primer icono **P** abre la vista previa del *Reporte beneficio de animales · medias canales*
  (`sacrificio-medias-export.ts`): una fila por animal con las piezas apiladas en la misma fila
  (barcode del precinto, tipo, pieza, PEC y destino), totales y recuadro de observaciones. El
  icono **X** genera el mismo reporte en Excel (`sacrificio-excel.ts`): se arma como un modelo de
  hoja (`hojaSacrificio`: celdas con combinaciones, fondos y formatos) que dibuja la vista previa
  (`VistaHoja.tsx`) y escribe el `.xlsx` con ExcelJS, con las columnas del Excel de FrigoAPP
  (guía, hora, ref., tipo, código, turno, PEP/PEC/piel, RND, observación, ubicación, destino).
  La segunda **P** es el reporte de medias canales en Excel (`hojaSacrificioMedias`, mismo
  archivo): idéntico al PDF de medias canales, con las piezas apiladas dentro de la celda
  (saltos de línea y separador de guiones), totales y recuadro de observaciones. La **W** abre el
  *Reporte beneficio de animales · logística* en PDF (`sacrificio-logistica-export.ts`): como el
  de beneficio pero con PEF (peso en frío) en vez de piel, RND en frío y la logística completa de
  cada canal (observación, ubicación, destino y **OD**, la orden OD/DC en la que salió); va en A4
  horizontal para que no se corte ninguna columna como pasa en FrigoAPP. La tercera **P** es el
  *Reporte beneficio de animales detallado* en Excel (`hojaSacrificioDetallado`): destino, hora,
  tipo, código, turno, PEC/PEF, merma kg y %, observación, ubicación y OD, con totales de peso
  caliente/frío, merma y promedio de merma. El icono de **gráfica** es la versión completa del
  mismo detallado (`hojaSacrificioDetallado(d, operario, true)`): agrega PIEL(kg) al pesaje (en
  FrigoAPP esa columna sale rotulada "CABEZA" pero trae la piel) y, en logística, ORDEN y el
  CLIENTE al que se despachó la canal ("SIN DESPACHAR" si aún no sale). El API expone
  `ordenDespacho` y `clienteDespacho` por animal (OD/DC y cliente de la pieza despachada). Los
  generadores de PDF comparten `iniciarPdf()` (encabezado de la empresa, estilos base y pie) de
  `sacrificio-export.ts`; la vista previa de las hojas (`VistaHoja.tsx`) se reduce a escala
  cuando la hoja es más ancha que el visor.
  Todos los archivos se muestran primero en el visor (`components/ui/visor-pdf.tsx`, que incrusta
  el PDF o recibe un `contenido` propio) y desde ahí se descargan. El endpoint exige el permiso
  del módulo (`asegurarModulo`).
- **02.1 Registrar** (`/recibo-materia-prima/registrar`, `features/ordenes-beneficio`): abre
  órdenes de beneficio con la pantalla de FrigoAPP ("Registrar orden de ingreso de M.P."). OB No.,
  proceso y las dos fechas los fija el sistema (consecutivo global de planta y la **jornada** de
  beneficio: de 5:00 a. m. a 5:00 a. m., porque de la fecha de la OB cuelga el turno de sus
  animales; es la única fecha que no es de calendario) y van
  bloqueados pero con el aspecto normal del campo (`readOnly`, no `disabled`). A diferencia de
  FrigoAPP, una OB nace de una guía: al elegir el cliente se listan sus guías cerradas en Peso en
  Pie con animales sin orden y cuántos entran (por defecto todos; se amarran en orden de pesaje con
  `ordenBeneficioId` + `ordenSequence`). API `modules/ordenes-beneficio`: `GET candidatos`,
  `GET siguiente` y `POST /api/ordenes-beneficio`, con la misma transacción y bloqueo
  `pg_advisory_xact_lock(plant:ob)` que PLANTA, para que ambas apps numeren igual. Al guardar se
  confirma la OB abierta con enlace a su informe.
- **02.2 Editar información** (`/recibo-materia-prima/editar` y `/editar/:id`): lista de órdenes
  por rango de fecha de proceso (mes en curso por defecto) y, al tocar una, la pantalla de edición
  de FrigoAPP. Se pueden cambiar **cliente**, **estado** (activo = guía abierta, inactivo = guía
  cerrada) y **guía de movilización**; OB, servicio y fechas van bloqueados. Al cambiar la guía (o
  el cliente, pues la guía debe ser suya en Peso en Camión) se **liberan los animales de la guía
  anterior** (`ordenBeneficioId`/`ordenSequence` a null, vuelven a estar disponibles) y se amarran
  todos los disponibles de la nueva. Si la orden ya tiene animales sacrificados o está procesada,
  solo se puede cambiar el estado (`editableGuia = false`). API: `GET /api/ordenes-beneficio`,
  `GET :id` (incluye `opciones` de cliente/guía contando los animales de la propia orden como
  disponibles) y `PATCH :id`, todo bajo el mismo bloqueo por planta.
- **Mover animales** (`/recibo-materia-prima/mover-animales` y `/mover-animales/:id`,
  `features/ordenes-beneficio/MoverAnimalesPage.tsx`): misma lista de OB (`ListaOrdenesPage`,
  compartida con Editar, titulada "Lista de órdenes de beneficio"; el endpoint recibe `para=mover` para exigir el permiso de este módulo) y,
  al entrar, la pantalla de FrigoAPP: OB No. bloqueado, **Animales** (buscador con el código de
  cada animal aún sin sacrificar, más "Mover todos") y **OB destino** (buscador de órdenes abiertas
  de ±7 días por número o cliente). Solo se mueven animales sin evento de Sacrificio; el API
  (`mover-animales.service.ts`, `GET/POST /api/ordenes-beneficio/:id/mover`) los pasa al final de
  la numeración del destino, renumera los restantes del origen detrás de los ya sacrificados,
  ajusta `animalCount` y las guías de ambas órdenes, todo bajo el bloqueo por planta.
- **Editar guía** (`/recibo-materia-prima/editar-guia` y `/editar-guia/:id`,
  `features/edicion/GuiasPage.tsx`; absorbe "Editar nota guía" de FrigoAPP): lista de guías de
  Peso en Camión por rango de fecha y, al abrir una, la pantalla de FrigoAPP con la **guía
  bloqueada** y editables **cliente**, **procedencia**, **proveedor** (buscadores sobre los
  catálogos), **estado** (activo = abierta en Peso en Pie, inactivo = cerrada → `pieStatus`) y
  **observaciones**. API `modules/edicion` (`guias.service.ts`, `GET/PATCH /api/edicion/guias/:id`):
  valida contra los catálogos y copia cliente/procedencia/proveedor a los animales de Peso en Pie
  de esa guía (los llevan desnormalizados); el cliente de la OB se cambia en Editar información.
- **Editar información canal caliente** (`/recibo-materia-prima/editar-canal-caliente` y
  `/editar-canal-caliente/:id`, `features/edicion/CanalCalientePage.tsx`; absorbe de FrigoAPP:
  cambiar PEP, piel, PEC, PEF, destino, especies, bodega y observación): misma lista de OB
  (`para=canal`) y, al abrir una, **todas las canales de la orden en una tabla editable** (una
  fila por pieza; especie/PEP/piel por animal; PEC, PEF, destino, bodega, cava y observación por
  pieza, con sugerencias de valores ya usados). Las celdas cambiadas se resaltan, "Guardar N
  cambios" envía solo lo que cambió y "Deshacer" restaura. El PEF solo se edita si la pieza ya
  salió en una OD/DC (es el peso de despacho). API `canal-caliente-edicion.service.ts`
  (`GET/PATCH /api/edicion/canal-caliente/:id`): escribe en Peso en Pie, el evento y las piezas,
  y deja rastro en `piel_edicion` / `canal_pieza_edicion` como PLANTA. No existe "observación de
  piel" en la base, por eso ese módulo de FrigoAPP no tiene equivalente; "Reiniciar turno" tampoco
  aplica (el turno se calcula por orden y secuencia).
- **04. Orden de producción → 01.6 Informe desposte** (`/orden-produccion/informe-desposte`,
  `features/informes/InformeDespostePage.tsx`): "Lista de órdenes de producción (desposte) y
  traslado de M.P. (canales) a sala" de FrigoAPP. Rango de fechas (mes en curso) + cliente →
  tabla con los tres iconos de archivos por orden (informe de producción, detalle de embalaje y
  detalle de embalaje x tiendas), consecutivo **OPn-ODn**, cliente,
  producto, OP, OD (la orden de traslado a sala que se pistolea en Canal Fría), fecha de proceso
  de la OP y **estado con candado** (cerrada / activa), más canales y kg que entraron (ítems de la
  OD + canales de recibo externo) y etiquetas. API `GET /api/informes/desposte`
  (`InformesService.desposte`). El icono de la hoja (y el consecutivo) abre el **Informe de
  producción** de la OP (`/informe-desposte/:id`, `InformeDesposteDetallePage.tsx`, API
  `GET /api/informes/desposte/:id`): cliente y producto terminado, consecutivo, fechas de
  sacrificio de las canales, fecha de ingreso, lote y estado; la **orden de traslado de M.P. a
  sala** (canales por tipo con código 10001/10002/10003, piezas y kg; **su título se toca** y abre
  `/informe-desposte/:id/traslado` (`TrasladoCanalesPage.tsx`): la OD canal por canal con el
  mismo diseño y reportes PDF/Excel del detalle de Canal Fría —barcode/precinto, lote, sacrificio,
  animal, turno, género, cava, caliente, frío, merma, operario—, API
  `GET /api/despacho/informes/canales/traslado-op/:opId`, misma forma que una DC) y la **orden de producción
  (pesaje y etiquetado)** por producto: canastillas **cerradas**, unidades (etiquetas: empaques al
  vacío o canastillas a granel), kg y % sobre los kg de entrada, con totales y **merma** (kg
  etiquetados − kg de entrada). Barra con **clip**, **PDF** y **Excel**: el PDF y el Excel son el
  *REPORTE DESPOSTE ORDEN/LOTE* de FrigoAPP con nuestro diseño (`informe-produccion-export.ts`:
  NIT/cliente/estado, fec. sacrificio/fec. desposte/ref., las dos tablas, totales con merma y
  recuadro de observaciones; ambos se previsualizan en el visor). El **clip** abre la
  **Preparación: canales por tienda** (`PreparacionTiendas.tsx`), lo mismo que hace PLANTA antes
  de rotular: reparte las canales de la OD entre las tiendas del cliente (medias izq+der del mismo
  animal = una canal; la suma no supera el total; una tienda con etiquetas impresas no se quita;
  orden cerrada = solo lectura). API `modules/produccion` (`preparacion.service.ts`,
  `GET/POST /api/ordenes-produccion/:id/preparacion`, `DELETE .../:filaId`) sobre
  `production_order_tienda`, con el mismo bloqueo `prep:<opId>` que PLANTA; usa
  `common/canales-traslado.ts` (copiado de PLANTA) para contar canales. La **primera etiqueta**
  de cada fila abre el **Informe detallado de embalaje** (`/informe-desposte/:id/embalaje`,
  `InformeEmbalajePage.tsx`, API `GET /api/informes/desposte/:id/embalaje`, que devuelve el
  informe de producción más las etiquetas): una fila por etiqueta
  impresa en el orden de impresión — No., barcode, código, producto, unds, peso neto, operario
  (documento - nombre), tienda, canastilla (gris si sigue abierta) y hora — con totales abajo
  (unds, kg, etiquetas), filtro por producto y búsqueda por barcode/operario/tienda/canastilla.
  PDF y Excel = *REPORTE DESPOSTE ORDEN/LOTE* **detallado** de FrigoAPP con nuestro diseño
  (`informe-embalaje-export.ts`): mismo encabezado y traslado de M.P. del Informe de producción,
  la orden de producción fila por etiqueta (cabecera repetida por página) y el bloque TOTALES
  (UNIDADES = etiquetas, EMPAQUES = suma de unds, TOTAL kg, MERMAS) con observaciones.
  La **segunda etiqueta** abre el **Informe detallado de embalaje x tiendas**
  (`/informe-desposte/:id/embalaje-tiendas`, `InformeEmbalajeTiendasPage` en el mismo archivo,
  mismo endpoint, que además devuelve `tiendas` con las canales repartidas en la preparación):
  las mismas etiquetas seccionadas por tienda —cabecera "Tienda código | nombre" con canales
  asignadas, etiquetas y kg; numeración desde 01 en cada tienda como FrigoAPP; subtotal por
  tienda; clic en la cabecera deja solo esa tienda— y resumen Tiendas / Canales repartidas /
  Unidades / Total kg + bloque de totales con mermas. PDF y Excel *REPORTE DESPOSTE X TIENDAS*
  (`generarInformeEmbalajeTiendasPdf/Excel`): una tabla por tienda con subtotal y TOTALES
  (tiendas, unidades, mermas, empaques, kg).
- **04. Orden de producción → 01.6 Informe acondicionamiento**
  (`/orden-produccion/informe-acondicionamiento`): la **misma vista y los mismos informes** del
  Informe desposte, pero para las órdenes de acondicionamiento (**OC**) con su orden de traslado
  de M.P. (**postas**) a sala (**OT**). Las páginas, hooks y exportadores del desposte están
  parametrizados por `tipo` (`features/informes/tipo-informe.ts`: ruta, títulos, prefijos
  OP/OC y OD/OT, materia prima, nombre del reporte y si hay preparación de tiendas); el API
  devuelve las mismas formas con `tipo: 'acondicionamiento'` y `op` = OC, `od` = OT
  (`modules/informes/informe-acondicionamiento.service.ts`, rutas
  `GET /api/informes/acondicionamiento[/:id[/embalaje]]`). Diferencias: la entrada es
  `transfer_order_item` (unds y neto por producto), la salida `acondicionamiento_etiqueta` /
  `acondicionamiento_canastilla`, el producto terminado dice INYECTADAS o PORCIONADAS según el
  proceso, la fecha de sacrificio sale de las etiquetas de desposte que entraron por la OT, y no
  hay clip ni "canales repartidas" porque la tienda se escoge etiqueta por etiqueta. Los reportes
  se titulan *REPORTE ACONDICIONAMIENTO …* con "FEC. ACONDICIONAMIENTO".
  Los demás submódulos del grupo (Registrar, Editar información) están en el menú por construir.
- **04. Orden de producción → 04.1 Listar** (`/orden-produccion/listar`,
  `features/ordenes-produccion/ListarOrdenesPage.tsx`): la "Lista de órdenes de producción" de
  FrigoAPP en una sola tabla con las **OP de desposte y las OC de acondicionamiento** (rango de
  fechas, servicio y cliente): Orden No. (OP/OC), servicio (y proceso inyectado/porcionado),
  cliente, orden de traslado de M.P. (OD canales / OT postas), piezas de M.P., etiquetas, fecha de
  proceso y estado con candado. Al tocar una orden se abre su **ficha** en solo lectura
  (`/listar/:servicio/:id`, `FichaOrdenPage.tsx`): número, servicio, fec. de registro y de
  proceso, cliente con NIT, traslado de M.P. y referencia OPn-ODn (la "ficha desposte" de
  FrigoAPP), estado con quién y cuándo la cerró, etiquetas impresas (y tiendas preparadas en
  desposte), quién la registró, y un botón al Informe de producción. API
  `modules/produccion/ordenes-produccion.service.ts`: `GET /api/ordenes-produccion` y
  `GET /api/ordenes-produccion/ficha/:servicio/:id`. Las órdenes se abren y cierran en la
  estación (SIGPRO Operativo), por eso aquí no se editan.
- **04. Orden de producción → 04.2 Registrar** (`/orden-produccion/registrar`,
  `features/ordenes-produccion/RegistrarOrdenPage.tsx`): la pantalla "REGISTRAR O.P." de
  FrigoAPP (Orden No. bloqueado con el siguiente consecutivo, Proceso desposte/acondicionamiento,
  fec. de sacrificio, fec. de proceso **bloqueada en hoy**, cliente, producto
  terminado bloqueado en "Postas de res",
  estado activo = abierta / inactivo = cerrada) con lo que SIGPRO necesita por debajo:
  **desposte** → se escoge la **OD** que armó Canal Fría (cliente y fecha de sacrificio salen de
  ella; regla de PLANTA: OD activa o cerrada sin OP); **acondicionamiento** → se escoge el
  **cliente** y al guardar, en una sola transacción, se abre la **OT** (traslado de postas a sala)
  de ese cliente y la **OC** ligada a ella, con tipo porcionado/inyectado. La OT guarda el mismo
  tipo (`transfer_order.proceso`) y por eso sale en la estación en **Traslado Porcionado**
  (arrume pesado como Despacho Posta) o en **Traslado Inyectado** (solo se pistolean las
  etiquetas); al cambiar el tipo en Editar información, la OT cambia con la OC. Misma numeración y
  bloqueos `pg_advisory_xact_lock(<plant>:op|oc|ot)` que PLANTA. La OP aparece de inmediato en
  Rotulado; la **OC solo aparece en Rotulado Acondicionamiento cuando la OT se cierre** (en la
  estación o desde el administrativo): para eso SIGPRO Operativo y PLANTA listan las OC de la
  estación con `GET /conditioning-orders?status=activo&paraRotulado=true`, que exige OT
  `facturado`. Listar y la ficha marcan "OT abierta" mientras tanto. No existe el botón "enviar"
  de FrigoAPP. API: `GET /api/ordenes-produccion/candidatos` (OD disponibles, clientes activos y
  próximos OP/OC/OT) y `POST /api/ordenes-produccion` (`CrearOrdenProduccionDto`).
- **04. Orden de producción → 04.5 Editar información** (`/orden-produccion/editar`,
  `features/ordenes-produccion/EditarOrdenPage.tsx`; la lista es la misma de Listar con permiso
  de editar): la pantalla "EDITAR INFORMACIÓN" de FrigoAPP sin el campo animales. Reglas:
  **servicio** y **origen** (OD de Canal Fría en desposte —cambia el cliente con ella—, cliente
  en acondicionamiento) solo mientras la orden **no tenga movimientos** (etiquetas/canastillas y,
  en acondicionamiento, productos trasladados a la OT); **estado**
  (activo = abierta, inactivo = cerrada; en OP deja `cerradaAt/cerradaById` como el cierre con
  PIN) y **tipo** (porcionado/inyectado) siempre; la **fecha de proceso nunca** (queda la del día
  en que se creó y solo se muestra). Cambiar el servicio anula la orden
  (`deletedAt`) y abre la del otro servicio con la misma fecha y estado (OP→OC crea OT+OC;
  OC→OP exige elegir la OD y anula la OT si quedó sin uso). En acondicionamiento el botón
  **OT abierta / OT cerrada** cambia el estado de la OT: cerrarla hace que la OC aparezca en
  Rotulado Acondicionamiento; reabrirla la oculta y solo sirve para **agregar** productos: la
  estación (SIGPRO Operativo y PLANTA, `TransferOrderService.quitar`) ya no deja quitar productos
  de una OT cuya OC tiene etiquetas. API: `GET /api/ordenes-produccion/editar`,
  `GET/PATCH /api/ordenes-produccion/editar/:servicio/:id` (`EditarOrdenProduccionDto`).
- **07. Embalaje → 07.2 Consultar etiqueta** (`/embalaje/consultar-etiqueta?codigo=&id=`,
  `features/embalaje/ConsultarEtiquetaPage.tsx`): el buscador por código de barras de FrigoAPP,
  pero al pistolear se muestra la **etiqueta tal como se imprimió** (`components/EtiquetaPreview.tsx`
  dibuja con `etiqueta-desposte-geometria.ts`, copia de la geometría ZPL de la estación: si cambia
  el diseño allá hay que copiarlo acá) y **toda la trazabilidad del modal de la estación**, en
  página y solo lectura, organizada como **hoja de vida por fases**: *Beneficio* (el animal de
  origen —la canal exacta cuando el producto tiene "piezas por canal"; con flechas se recorren
  los demás animales del lote— con sus datos de camión, báscula, sacrificio, pieles, canal
  caliente, cava, TBB y OD a desposte, tomados de `GET /api/informes/animal/:precinto`),
  *Desposte* (OP/OD, etiquetado con todos sus datos, cierre de canastilla y de OP, reimpresiones),
  *Acondicionamiento* (OT con sus productos trasladados, OC, etiquetado, o el traslado a proceso
  de una pieza de desposte), *Logística y despacho* (TBB, registro en despacho con pesos, cliente
  y destino, pesaje del arrume, pre-orden, cierre con guía y remisión, o "pendiente" si sigue en
  inventario) y *Situación actual* (estado: disponible / en proceso / transformada / en despacho
  / despachada / eliminada). Debajo, el **lote de canales** de la OD: tabla con las canales de
  origen resaltadas y los **precintos** del animal elegido (`PrecintoPreview`); cada precinto
  abre *Consultar por número de animal*. Si el código es de
  una canastilla se listan sus piezas para elegir una. API
  `apps/api/src/modules/embalaje/etiquetas.service.ts`: `GET /api/embalaje/etiquetas/buscar?codigo=`
  y `GET /api/embalaje/etiquetas/:id/trazabilidad` (port de `trazabilidadEtiqueta` de la estación,
  más `precinto` por pieza, `bodega` y `estado`). Permiso `/embalaje/consultar-etiqueta`.
  **07.3 Borrar etiqueta** vive en la misma pantalla: botón "Eliminar del inventario" (acción
  `eliminar` del módulo, Configuración → Permisos) que pide el **PIN de un supervisor** y llama
  `DELETE /api/embalaje/etiquetas/:id`. Mismas reglas de la estación: no si está en un despacho,
  trasladada a proceso o alistada en una pre-orden; la canastilla cerrada queda con las piezas y
  el peso restantes. La etiqueta **no se borra**: queda `deletedAt/deletedById`, sale del
  inventario y al consultarla aparece marcada como eliminada con toda su hoja de vida.
- **07. Embalaje → 07.4 Etiquetas por vencer** (`/embalaje/etiquetas-por-vencer`,
  `features/embalaje/EtiquetasPorVencerPage.tsx`): tabla de las etiquetas **en inventario** (no
  eliminadas, sin despachar ni trasladar a proceso; desposte y acondicionamiento) vencidas
  (**fila roja**) o que vencen dentro de los próximos N días (**fila amarilla**, 3 por defecto),
  con filtro de días y cliente, totales (etiquetas, vencidas, por vencer, kg), y código,
  producto, lote OP/OC, cliente, tienda, bodega, pieza/canastilla, neto, fechas y "vence
  hoy / faltan N días / vencida hace N días". El código abre la hoja de vida. API
  `GET /api/embalaje/etiquetas/por-vencer?dias=&cliente=`. Permiso `/embalaje/etiquetas-por-vencer`.
- **07. Embalaje → 07.5 Etiquetas pendientes** (`/embalaje/etiquetas-pendientes`,
  `features/embalaje/EtiquetasPendientesPage.tsx`): paquetes impresos que **no quedaron en una
  canastilla cerrada** (sueltos o en canastilla abierta), agrupados por OP/OC con cliente, estado,
  unds, kg, sueltas y canastillas abiertas; cada fila con código (o "sin barcode"), pieza,
  producto, tienda, empaque, neto, canastilla, estación, impresa, operario y hora. No cuentan en
  inventario, no se despachan y no dejan cerrar la orden: se eliminan **una a una, las marcadas o
  todas las de la orden** con PIN de supervisor (quedan marcadas; la hoja de vida se conserva).
  API `GET /api/embalaje/etiquetas/pendientes`, `POST /pendientes/eliminar {ids, pin}`. Permiso
  `/embalaje/etiquetas-pendientes` (acción `eliminar`).
- **Inventario = canastillas cerradas** (`apps/api/src/modules/inventario/existencias.ts`): en
  todos los niveles del inventario (por cliente y por bodega, informes PDF/Excel, traslado entre
  bodegas) una etiqueta solo cuenta si está en una **canastilla cerrada** que no ha salido por
  despacho ni traslado a proceso; el nivel 4 es una fila por canastilla (barcode de la
  canastilla). En **Consultar etiqueta**, pistolear un paquete muestra su canastilla completa con
  ese paquete preseleccionado (igual que pistolear la canastilla). **Re-acondicionamiento**: un
  paquete o canastilla cerrada de acondicionamiento también se puede pistolear a una OT en la
  estación (`transfer_order_item.acond_etiqueta_id / acond_canastilla_id`, migración
  `20261212060000`); mientras esté en la OT sale del inventario y no se despacha, igual que las de
  desposte, y la nueva OC conserva su fecha de sacrificio.
- **Código de barras de etiquetas** (estación, `apps/api/src/common/codigo-barras.ts` del
  Operativo): las etiquetas nuevas llevan `OP{orden}{estación}{n}` (p. ej. `OP4130004` = OP41,
  estación 3, n.º 4; `OC…` en acondicionamiento). Cada orden y estación lleva **dos contadores
  independientes** (no se intercalan): piezas/paquetes desde `0001` (hasta 4999) y canastillas
  desde `5001` (p. ej. `OP4135001`), sin letra (tabla `codigo_barras_secuencia_orden`, clase `P` /
  `C`; migraciones `20261212050000` y `20261216000000`), sin importar el producto. Las etiquetas
  impresas antes con la serie compartida siguen siendo válidas.
  Se siguen leyendo en todas las pantallas (`ES_CODIGO_ETIQUETA`) los formatos anteriores: las
  canastillas con letra (`OP41C0003`, versiones 1.1.6–1.1.14) y los 8 dígitos.
- **08A. Despacho → 08.1 Listar / 08.2 Registrar / 08.3 Editar información**
  (`/despacho/listar[/:id]`, `/despacho/registrar`, `/despacho/editar[/:id]`,
  `features/despacho/ListarDCPage.tsx`, `DetalleDCPage.tsx`, `RegistrarDCPage.tsx`,
  `EditarDCPage.tsx`, `ordenes-api.ts`): las **órdenes de despacho (DC)** que la estación llena
  y cierra. Misma tabla y reglas que PLANTA `canal-dispatch-order` (una sola numeración DC para
  caliente, frío y posta; candado por planta). *Listar* es la lista de FrigoAPP (OD No., cliente,
  fecha, estado) más el **tipo de despacho**, destino (tienda / punto de envío), empaques, kg y
  guía, con filtro por fecha, cliente y tipo; la ficha muestra tipo, fechas, cliente, destino,
  lo registrado, las remisiones con su guía (o "Sin guía · agrégala") y las pre-órdenes en
  alistamiento, y enlaza al informe del tipo. En las órdenes de canales alistadas se puede ver y
  descargar la remisión PDF, con especie por lote; especies diferentes se consolidan por separado
  y una especie desconocida se muestra como «—». *Registrar* pide el tipo de despacho (caliente /
  frío / posta), el cliente y, en posta, la tienda opcional (despacho directo a una tienda; sin
  tienda la estación alista por pre-órdenes); fechas de registro y de proceso = hoy, bloqueadas.
  *Editar información*: tipo, cliente y tienda solo mientras la estación no haya registrado
  nada; estado **activa** (se muestra en la estación) / **inactiva** (no se muestra) mientras
  no esté **alistada**. Alistada = `facturado`: la estación cerró la orden y generó la remisión;
  desde el web no se pone ni se quita (solo lectura). API `ordenes-despacho.service.ts`:
  `GET/POST /api/despacho/ordenes`, `GET /candidatos`, `GET /editar[/:id]`, `PATCH /editar/:id`,
  `GET /:id`, `GET /:id/remision-canales`. Permisos `/despacho/listar`, `/despacho/registrar`, `/despacho/editar`.
- **08A. Despacho → 01.7D Guías de transporte** (`/despacho/guias-transporte`,
  `features/despacho/GuiasTransportePage.tsx`, `guia-transporte-pdf.ts`): la lista de guías de
  FrigoAPP (imprimir, guía, fecha, destino, despacho) con vehículo, conductor y quién la registró,
  por fecha de la guía y búsqueda (guía, DC, placa, conductor, cliente). **Agregar guía** (modal)
  es donde se relaciona la guía con la remisión: pide la **orden de despacho alistada sin guía**
  (combobox) y, si el despacho posta va por tiendas, las tiendas (remisiones DC#-GUÍA-T##) que
  van en ese camión; más tipo de vehículo (con los ya usados), placa, conductor, cédula y
  observación. El código es INVIMA-consecutivo-año (p. ej. 466BD-4-26), vuelve a 1 cada año y
  se asigna al guardar (mismo candado que la estación). **Eliminar** pide PIN de supervisor
  (acción `eliminar` del módulo): la guía queda marcada (`deletedAt`), su consecutivo no se
  reutiliza y la remisión queda libre para asociarle otra. **Imprimir** genera la guía de
  movilización (mismo formato que imprime la estación: autorización sanitaria, destino,
  condiciones de producto por lote y especie en canales, vehículo, responsables), una hoja por remisión. API
  `guias-transporte.service.ts`: `GET/POST /api/despacho/guias-transporte`, `GET /candidatos`,
  `GET /:id`, `GET /:id/documento`, `DELETE /:id {pin}`. Permiso `/despacho/guias-transporte`.
- **08A. Despacho → 01.7 Informes → Informe canales** (canal caliente y canal fría en un solo
  módulo, con selector Caliente | Frío: `/despacho/informe-canales/caliente[/:id]`,
  `/despacho/informe-canales/frio[/:id]`; las rutas anteriores `/despacho/informe-canal-caliente`
  y `/despacho/informe-canal-fria` redirigen aquí,
  `features/despacho/`): la "Lista de órdenes de despacho" de FrigoAPP para las DC de canales
  (DC No., cliente, destino —punto de envío o tienda—, tipo, fecha de proceso, piezas, kg
  caliente/frío, guía, estado) por rango de fecha y cliente. La ficha de la DC muestra la vista
  de FrigoAPP (No., barcode = precinto, código 10001/10002/10003, producto, kg) ampliada con lote
  OB, fecha de sacrificio, código del animal (AASSTTTT), turno, género (sexo de báscula / tipo de
  canal), cava de origen, peso en frío (de despacho), merma kg y % y operario; el precinto abre
  *Consultar por número de animal*. Informes de la barra: **Reporte traslado de canales**
  (PDF y Excel: sacrificio, pieza, pesaje caliente/frío, merma, totales) y **Reporte despacho de
  canales a cliente** (PDF: solo peso en caliente), en `informe-canales-export.ts`. Los íconos de
  impresora y el último Excel de FrigoAPP no se migran (no se usaban). API
  `apps/api/src/modules/despacho/informes-canales.service.ts`:
  `GET /api/despacho/informes/canales?tipo=caliente|frio&desde&hasta&cliente` y
  `GET /api/despacho/informes/canales/:id` (el código del animal y el sexo salen de
  `InformesService.detalleOrden`, que ahora también devuelve `sexo`). Permiso único
  `/despacho/informe-canales` (la migración `20270104000000_informe_canales_unificado` se lo da a
  quien tenía `/despacho/informe-canal-caliente` o `/despacho/informe-canal-fria`).
- **08A. Despacho → 01.7 Informes → Productos** (`/despacho/informe-productos[/:id]`,
  `features/despacho/InformeProductosPage.tsx`, `InformeProductosDetallePage.tsx`): las DC de
  posta (productos empacados: canastillas de desposte, etiquetas de acondicionamiento y etiquetas
  sueltas). La lista muestra DC No., cliente, destino (punto de envío o tienda), referencia
  (OC de la pre-orden), fecha de proceso, empaques, unds., kg, guía y estado. La ficha trae la
  vista de FrigoAPP (No., barcode, código, producto, unds., kg) ampliada con tipo de empaque,
  referencia, tienda, lote, peso de etiqueta (en ámbar si difiere del despachado) y operario; el
  barcode abre *Consultar etiqueta*. Debajo, el **consolidado por producto** (empaques, unds.,
  promedio, kg y desglose por referencia). Informes (`despacho-posta-export.ts`): **Reporte
  despacho de posta (cortes) a cliente** (PDF y Excel: consolidado + EMPAQUES/TOTAL + DETALLES),
  la variante **POR REF.** (PDF con subfilas `REF.: n` por producto) y el **Excel detallado**
  (una fila por empaque con su referencia). El 2.º ícono y la impresora de FrigoAPP no se migran.
  API `informes-productos.service.ts`: `GET /api/despacho/informes/productos?desde&hasta&cliente`
  y `GET /api/despacho/informes/productos/:id`. Permiso `/despacho/informe-productos`.
- **08B. Inventario → 01.8.1 General productos** (`/inventario/general-productos[/:clienteId[/:codigo[/:orden]]]`,
  `features/inventario/GeneralProductosPage.tsx`, `api.ts`, `inventario-producto-export.ts`): la
  "Existencias (productos) x cliente" de FrigoAPP en cuatro niveles que se abren con el filtro de
  cada fila: clientes (productos, piezas, kg) → productos del cliente (bodegas, órdenes, piezas,
  kg, próximo vencimiento con kg vencidos/por vencer) → órdenes OP/OC/RP del producto (piezas, kg,
  fechas de sacrificio/producción/vencimiento, días y estado verde/ámbar/rojo) → empaques
  (barcode → *Consultar etiqueta*, canastilla, bodega, kg, vencimiento). Misma regla de
  existencia que la estación (PLANTA `inventarios.generalProductos*`): etiquetas de desposte y
  acondicionamiento en una bodega que no han salido (ni su canastilla) por despacho o traslado, y
  recibos en posta cerrados sin despachar; el dueño es el cliente de la bodega. En el nivel de
  órdenes salen el PDF y el Excel **Reporte de inventario por producto** (código, categoría,
  producto; inventario orden por orden; totales; observaciones), para el cliente consultado
  (FrigoAPP lo sacaba mezclando todos los clientes). Se refresca solo cada 30 s. API
  `apps/api/src/modules/inventario/general-productos.service.ts`:
  `GET /api/inventario/general-productos[/:clienteId[/:codigo[/:orden]]]`. Permiso
  `/inventario/general-productos`. "Cargar existencias" de FrigoAPP no se migra.
  - **Por bodega ("B")** (`/inventario/general-productos/bodegas[/:bodegaId[/:codigo[/:orden]]]`,
    `GeneralBodegasPage.tsx`, `inventario-bodega-export.ts`): botón **B** junto a Actualizar
    (y el ícono de personas para volver por cliente). Mismas existencias por bodega → productos
    de la bodega → órdenes (con **Desposte** = cliente de la orden y REF.) → **canastillas**
    (código QR, etiquetas, piezas, kg; las etiquetas a granel salen en una fila aparte, no
    trasladable; cada registro de un **recibo en posta** — p. ej. las canastillas cargadas de
    FrigoAPP — es una canastilla con su rótulo FrigoAPP o `RPn-NN` y sí se traslada: su bodega
    actual queda en `posta_receipt_item.bodega_id`, nula = la de su recibo). En el nivel de productos están los tres informes **Reporte de
    inventario por bodega**: PDF por orden (subtotal por producto, días y estado en color), Excel
    por orden y Excel por canastilla (`XC`). En el nivel de canastillas, el ícono ⇄ abre el
    **traslado entre bodegas** (modal): una canastilla o todas, bodega destino "cliente - bodega"
    de cualquier cliente, observaciones; se mueven las canastillas completas (se avisa si llevan
    otros productos), queda la remisión **TBB** y, si la bodega es de otro cliente, la existencia
    cambia de dueño (misma regla que la estación, PLANTA `bodega-transfer`). Acción `editar` del
    módulo. API `general-bodegas.service.ts`:
    `GET /api/inventario/general-bodegas[/:bodegaId[/:codigo[/:orden]]]`, `GET /destinos`,
    `POST /traslado {origenBodegaId, destinoBodegaId, canastillas[{id,tipo}], observaciones}`.
- **08B. Inventario → 01.8.1 General canales** (`/inventario/general-canales/:modo[/:id[/:codigo[/:orden]]]`,
  `modo` = `cliente` | `bodega`; `features/inventario/GeneralCanalesPage.tsx`, `canales-api.ts`,
  `inventario-canales-export.ts`): lo mismo que General productos pero para las canales en
  cavas/bodegas, con la vista por cliente y la vista por bodega (botón **B** / personas) y cuatro
  niveles: grupo (kg) → tipo de pieza (10001 canal completa, 10002 media con cola, 10003 media SR,
  RC recibidas) → órdenes OB/RC (sacrificio para, cavas o bodegas, unidades, kg, fecha de
  sacrificio, **días desde el sacrificio** y estado: fresca ≤3 d, revisar ≤7 d, antigua) →
  piezas (precinto → *Consultar animal*, turno, especie, bodega · cava, kg). La especie se toma
  de la clasificación registrada en canal caliente; si no está disponible se muestra «—».
  Informes **PDF y Excel
  "Reporte de inventario de canales"** (No., orden, código, pieza, unidades, kg, fecha de
  sacrificio, días, estado; totales órdenes/unidades/kg) en el nivel de piezas de ambos modos.
  En el modo bodega, el ⇄ del nivel 4 traslada piezas (una o todas las de la orden) a una bodega
  de cualquier cliente con remisión TBB tipo `canales` (acción `editar`). Misma regla que la
  estación (PLANTA `canales-bodega.service`): la canal propia está en la bodega de su nombre y su
  dueño es el cliente de su último traslado o el de su OB; la recibida está en `bodegaId` o en la
  bodega de su recibo cerrado; no cuentan las que salieron a proceso o despacho. Si una bodega
  tiene el mismo nombre en dos clientes, esas canales quedan "sin ubicar" y se avisa. API
  `general-canales.service.ts`: `GET /api/inventario/general-canales/:modo[/:id[/:codigo[/:orden]]]`,
  `POST /traslado {origenBodegaId, destinoBodegaId, piezas[{id,tipo}], observaciones}`. Permiso
  `/inventario/general-canales`.
- **08B. Inventario → 01.8 Bodegas** (`/inventario/bodegas`, `features/inventario/BodegasPage.tsx`):
  la "Lista de bodegas" de FrigoAPP organizada **por cliente**: filtro por cliente, código,
  bodega, cliente dueño, lo que tiene en existencia (empaques → General productos por bodega,
  canales → General canales por bodega), estado y fecha. **Nueva bodega** (modal): cliente,
  código (se propone el siguiente libre, único en planta) y nombre (único por cliente). **Editar**
  (lápiz): nombre y estado activa/inactiva; el cliente no se cambia (lo que hay adentro es de él).
  Como la estación ubica las canales por el **nombre** de la bodega (`canal_pieza.bodega`), al
  renombrar se actualizan en la misma transacción las canales de ese cliente que están en ella
  (el servicio de la estación no lo hacía). API `bodegas.service.ts`:
  `GET /api/inventario/bodegas?cliente=`, `POST /api/inventario/bodegas`,
  `PATCH /api/inventario/bodegas/:id`. Permiso `/inventario/bodegas`.
- **08B. Inventario → Punteo por lote: Listar / Registrar / Editar información**
  (`/inventario/punteo-lote/{listar[/:id],registrar,editar[/:id]}`; mismas páginas de 07B
  Logística en `features/logistica/*` con `variante="op"`, más `RegistrarPunteoLotePage.tsx`):
  la misma orden de inventario (OI) pero **por lote** (`inventory_order.production_order_id`):
  se escoge una OP de desposte cerrada que aún tenga canastillas en inventario y la OI congela
  esas canastillas estén en la bodega que estén; la terminal puntea todo lo que salió del lote.
  Sin punteos se puede cambiar el lote; cada OP solo puede tener una OI abierta. API
  `inventario/punteo-lote` (`PunteoLoteController`, mismo `LogisticaService` con `tipo='op'`;
  `GET candidatos` = OPs cerradas con inventario). Permisos `/inventario/punteo-lote/listar`,
  `/registrar`, `/editar`. La lista de 07B Logística solo muestra las OI por bodega.
- **Configuración (la tuerca)**: panel lateral derecho como el de FrigoAPP (`CajonConfiguracion`
  en `AppShell.tsx`), con los módulos numerados de `configuracionItems` (09 Usuarios, 09 Permisos,
  10 Proveedores / Clientes, 12 Categorías, 13 Productos, 16 Piezas desposte, 16 Conservación;
  todos migrados; los que se agreguen con `disponible: false` salen atenuados con "Pronto"), el usuario en sesión con Salir y el pie. El grupo
  08C Canastillas de FrigoAPP no se usa en el web.
- **Configuración → 09. Usuarios** (`/configuracion/usuarios`, `features/configuracion/UsuariosPage.tsx`):
  la "Lista de usuarios" de FrigoAPP (C.C./NIT, usuario, perfil, estado) con **buscador** por
  cédula, nombre o perfil, el último ingreso y cuántos módulos operativos/administrativos tiene
  (enlace a Permisos). **Registrar usuario** y **Editar información** van en un modal con los
  campos que usa SIGPRO: perfil (rol), cédula, nombre, PIN (en editar solo si se marca "Cambiar
  el PIN", así "Cambiar contraseña" de FrigoAPP queda dentro de Editar) y estado. No se pide
  celular. Un usuario nuevo no tiene módulos: hay que asignárselos en Permisos. API ya existente
  `GET/POST /api/usuarios`, `PATCH /api/usuarios/:id`. Permiso `/configuracion/usuarios`.
- **Configuración → 09. Permisos ("Asignar módulos")** (`/configuracion/permisos[?usuario=]`,
  `features/configuracion/PermisosPage.tsx`): el árbol de permisos de PLANTA (marcar el módulo
  da todas sus acciones; con **+** se le quitan acciones puntuales), con **Acceso total** y
  **Autorizador de operaciones**, y dos secciones: **Operativos** (SIGPRO Operativo, rutas y
  acciones en `lib/modulos-operativos.ts`, iguales a las del Operativo) y **Administrativos**
  (SIGPRO Web, `navGroups` + Configuración, acciones en `lib/permisos.ts`). Las claves de la
  app PLANTA escritorio que un usuario ya tenga en `modulos` no se muestran ni se tocan.
  Todas las claves se guardan en el mismo `AppUser.modulos`. Regla de ingreso:
  sin módulos operativos no se entra al Operativo; **sin módulos administrativos no se entra al
  web** (`apps/api/src/common/auth/modulos-administrativos.ts`, debe mantenerse igual a
  `navGroups`; se valida en el login). Al guardar se avisa si el usuario quedó sin acceso a
  alguno de los dos sistemas. API ya existente `GET /api/permisos/usuarios`,
  `PATCH /api/permisos/usuarios/:id`. Permiso `/configuracion/permisos`.
- **Configuración → 10. Proveedores / Clientes** (`/configuracion/clientes`, `features/clientes/`,
  API `apps/api/src/modules/clientes/`): los submódulos Listar / Registrar / Editar información
  de FrigoAPP en una sola vista con tres pestañas: **Clientes**, **Tiendas** (15. Tiendas) y
  **Puntos de envío** (las "Sedes" de FrigoAPP: a quién se le envía el despacho; la guía de
  transporte sale con sus datos). Clientes: lista (código, NIT/CC, cliente, ciudad, teléfono,
  cuántas tiendas/puntos/bodegas, estado) con buscador y filtro de estado; la fila abre la
  **ficha** (`/configuracion/clientes/:id`) con los datos de contacto, sus tiendas, puntos de
  envío y bodegas (alta y edición ahí mismo) y el resumen de registros asociados. Registrar /
  Editar en modal con los campos de FrigoAPP (NIT/CC, razón social, dirección, teléfono, ciudad,
  contacto, correo, celular; estado solo al editar). Reglas iguales a la estación: razón social
  única en mayúsculas; el cliente nace con una **bodega con su nombre**; al renombrarlo el
  nombre nuevo queda en pesajes, órdenes de beneficio, la bodega homónima y las canales que lo
  tienen como dueño. **Eliminar**: sin órdenes, pesajes, inventario ni productos se borra (con
  sus tiendas, puntos y bodegas vacías); con registros solo se **inactiva**. Tiendas: código
  mostrado como `NIT-código` (se propone el siguiente consecutivo del cliente), nombre,
  dirección, ciudad; al cambiar el código se arrastran las remisiones por tienda; eliminar borra
  si no tiene etiquetas/canastillas/órdenes/despachos, si no inactiva. Puntos de envío: razón
  social (única por cliente), NIT, teléfono, dirección, municipio, departamento; eliminar borra
  si no tiene despachos, si no inactiva. Las confirmaciones usan `ConfirmarDialog`
  (`components/ui/confirmar-dialog.tsx`, Cancelar / acción, sin PIN). API
  `GET/POST /api/configuracion/clientes`, `GET/PATCH/DELETE /:id`,
  `GET/POST /tiendas`, `GET /tiendas/siguiente-codigo?cliente=`, `PATCH/DELETE /tiendas/:id`,
  `GET/POST /puntos-envio`, `PATCH/DELETE /puntos-envio/:id`. Permiso `/configuracion/clientes`
  (cubre las tres vistas y la ficha).
- **Configuración → 12. Categorías** (`/configuracion/categorias`,
  `features/configuracion/CategoriasPage.tsx`, API `apps/api/src/modules/categorias/`): la "Lista
  de categorías" de FrigoAPP (No., código, categoría) con buscador, cuántos productos tiene cada
  una y estado; Registrar / Editar en modal (código, categoría; estado al editar). **Nueva tabla
  `product_category`** (migración aditiva `20261212020000_product_category`, replicada en los tres
  repos y sembrada con las 10 categorías de FrigoAPP: 0, 10–18). `Product.categoria` sigue
  guardando el **nombre** (así lo comparan la estación y los informes), por eso al renombrar una
  categoría se actualiza el texto en sus productos. Código y nombre únicos por planta. Eliminar
  borra si no tiene productos; con productos la inactiva. La lista avisa de productos sin
  categoría o con una categoría no registrada. API `GET/POST /api/configuracion/categorias`,
  `PATCH/DELETE /:id`. Permiso `/configuracion/categorias`.
- **Configuración → 13. Productos** (`/configuracion/productos`,
  `features/configuracion/ProductosPage.tsx`, API `apps/api/src/modules/categorias/productos.controller.ts`):
  la "Lista de productos" de FrigoAPP (No., categoría, código, producto) con filtro por
  categoría, buscador, filtro de estado y cuántas etiquetas tiene cada uno. **Registrar**:
  categoría (de `product_category`, activas), código y producto; se **propone el siguiente código
  de la categoría** (mayor numérico con su prefijo + 1, p. ej. 15 → 15013; para "0 - PRODUCTO EN
  PROCESO" no se propone) y se puede escribir otro. **Editar**: categoría, producto y estado; el
  **código no se cambia** (va en los códigos de barras de las etiquetas, precios y reglas de
  corte). Código único por planta. Eliminar borra si el producto no tiene etiquetas, órdenes,
  precios ni clientes; con registros lo inactiva. API `GET/POST /api/configuracion/productos`,
  `GET /siguiente-codigo?categoria=<id>`, `PATCH/DELETE /:id`. Permiso `/configuracion/productos`.
  **Productos por cliente** (`?cliente=<id>`, combobox "Cliente" en los filtros): la lista pasa a
  ser los productos del cliente (`ClienteProducto`, los que la estación le deja etiquetar) con su
  **PLU** y **nombre para el cliente**. Esos dos datos son los que imprimen las etiquetas ZPL de
  desposte y acondicionamiento y los que muestran los informes del cliente (desposte/embalaje,
  acondicionamiento, despacho posta, inventario por bodega); vacíos ⇒ código y nombre globales
  (Agropecuaria Santacruz: PLU = código). Botones: **Agregar del catálogo** (marcar varios y
  escribir PLU/nombre), **Registrar producto** (lo crea y lo deja en el cliente con su PLU),
  lápiz (editar PLU/nombre) y desvincular (quitar del cliente). Un PLU es único dentro del
  cliente. Columna `cliente_producto.plu` (migración `20261212040000_cliente_producto_plu`, que
  además asignó a Santacruz los productos que no tenían cliente). El `ref_plu_sku` de FrigoAPP
  es el "nombre para el cliente". API `GET /clientes`, `GET/POST /clientes/:clienteId`,
  `PATCH/DELETE /clientes/:clienteId/:productId`; `POST /` acepta `clienteId`, `plu`,
  `nombreCliente`. Regla compartida en `common/producto-cliente.ts` (también en la API de la
  estación) y en los informes SQL como
  `coalesce(nullif(cp.plu,''), p.codigo)` / `coalesce(nullif(cp.ref_plu_sku,''), p.nombre)`.
- **Configuración → 16. Piezas desposte y 16. Conservación** (`/configuracion/piezas-desposte[/:clienteId]`,
  `/configuracion/conservacion[/:clienteId]`, `features/configuracion/ClienteProductoPage.tsx`, API
  `apps/api/src/modules/categorias/cliente-producto.controller.ts`): dos vistas de la misma
  asignación cliente ↔ producto (`ClienteProducto`, la que usa la estación para etiquetar). Nivel
  1: clientes activos con cuántos productos tienen (buscador y "solo con productos"; Conservación
  también cuenta los que tienen alerta). Nivel 2: productos del cliente con **Agregar**
  (producto de los que aún no tiene; el tipo MATERIA PRIMA / EN PROCESO / TERMINADO /
  SUBPRODUCTO se sugiere por la categoría y se puede cambiar), lápiz para editar (el producto no
  se cambia) y quitar (confirmación; las etiquetas ya impresas no cambian). **Piezas desposte**
  muestra/edita piezas por canal y unidades por caja; **Conservación** nombre para el cliente
  (el antiguo REF/PLU/SKU), PLU (solo lectura: se edita en 13. Productos), caducidad y
  temperatura en refrigerado y congelado, y marca en ámbar la alerta de la estación (refrigerado
  en 0 días o congelado menor que refrigerado). Agregar desde una vista deja los campos de la
  otra con sus valores por defecto; un botón pasa a la otra vista del mismo cliente. Basta tener
  cualquiera de los dos permisos. API `GET /api/configuracion/cliente-producto/clientes`,
  `GET/POST /clientes/:clienteId/productos`, `PATCH/DELETE /clientes/:clienteId/productos/:productId`.
- **07B. Logística → Listar / Registrar / Editar información** (`/logistica/listar[/:id]`,
  `/logistica/registrar`, `/logistica/editar[/:id]`, `features/logistica/`): las **órdenes de
  inventario (OI)** con que la terminal (app móvil) puntea la existencia. FrigoAPP las abría
  por OP; aquí se abren **por bodega**: en Registrar se escoge el cliente, luego una de sus
  bodegas (con canastillas y kg actuales y aviso si ya tiene una OI abierta) y el estado (activo =
  se muestra en la terminal, inactivo = no); la fecha de proceso es siempre hoy y no se
  edita después. Al guardar, la OI congela la
  foto de la bodega: sus **canastillas madre** cerradas sin despachar ni trasladar (rotulado y
  acondicionamiento) con etiquetas en esa bodega; solo puede haber una OI abierta por bodega
  (`pg_advisory_xact_lock`). En la terminal se pistolea la canastilla madre o cualquiera de sus
  empaques (la estación resuelve la madre, `canastillaMadre()` en PLANTA
  `inventory-order.service.ts`) y al cerrar queda `facturado`. Listar muestra OI No., fecha,
  bodega (o "Por orden OPn" en las anteriores), cliente, canastillas, avance de punteo y estado;
  la ficha es el inventario de FrigoAPP (producto, canastillas punteadas/total y las que
  salieron después, existencia, verificado y diferencia en kg) con desglose por canastilla al
  abrir una fila. Editar: estado siempre (una OI cerrada desde la terminal se puede
  volver a activar); la **bodega solo mientras no haya punteos** (al cambiarla la OI retoma la
  existencia de la bodega nueva); la fecha no se cambia. API `apps/api/src/modules/logistica/` →
  `/api/logistica/ordenes-inventario` (list, `candidatos`, POST, `editar[/:id]`, `:id`).
  Migración `20261212010000_inventory_order_bodega` (aditiva: `inventory_order.bodega_id`,
  `process_date`, `production_order_id` opcional; `inventory_order_item.acond_canastilla_id`),
  aplicada en los tres repos. Las OI por bodega exigen desplegar la API de PLANTA (estación) y
  publicar la app móvil actualizada.
- **Consultar por número de animal → trazabilidad** (`/recibo-materia-prima/consultar-animal`,
  `features/informes/ConsultarAnimalPage.tsx`): en el mismo campo se digita o pistolea el código
  AASSTTTT del tiquete de báscula en pie **o el precinto de la canal** (`lote-turno` + 1/2/3 + I/D,
  el "brazalete" que lleva la pieza; reemplaza al módulo Consultar brazalete de FrigoAPP), también
  por URL `?codigo=`, y se reconstruye la historia completa del
  animal. Cabecera de identidad (código, OB, turno/gancho, tipo y canal, guía, corral,
  procedencia/proveedor y la **situación actual** en una frase), flechas para pasar al animal
  anterior/siguiente de la misma OB, y botón **Ficha PDF** (`ficha-animal-export.ts`, se abre en
  el visor). Debajo, el **precinto impreso en Canal Caliente** de cada pieza
  (`components/PrecintoPreview.tsx`, réplica de la plantilla ZPL de PLANTA: QR y Code128 con el
  código del precinto, fecha, lote, guía, expendio, cliente, tipo/ref/gancho, recuadros PESO y
  TURNO y el título del tipo de canal; usa `jsbarcode` y `qrcode` y se reduce a escala para caber).
  Abajo, el **recorrido en planta** como línea de tiempo con hora y operario de cada
  paso —llegada en camión (guía, placa, conductor, neto), báscula en pie (peso, corral, BP,
  repesajes), sacrificio (box = caída del animal), pieles (con correcciones), canal
  caliente con cada **precinto** (`lote-turno` + 1/2/3 + I/D), traslados de cava, TBB,
  correcciones de pieza y despacho OD/DC (peso en frío, merma, desposte OP)—; los pasos sin fecha
  se marcan "Pendiente" o, si etapas posteriores ya ocurrieron, "Sin registro". Al lado, los
  **pesos del animal frente al promedio de su orden** (PEP, PEC, rendimiento, piel, PEF/merma),
  los **tiempos** entre etapas y las piezas con precinto, cava, destino y salida. API
  `GET /api/informes/animal/:codigo` (`trazabilidad.service.ts`): `ubicarAnimal` invierte el
  código —lunes de la semana ISO, órdenes de la semana acumulando `animalCount`— y luego cruza
  Peso en Camión, Peso en Pie, evento de sacrificio, piezas y sus relaciones; los operarios se
  resuelven en una sola consulta a `app_user`.
- **Inicio = tablero de la jornada** (`features/dashboard`), pensado para decidir, no solo contar.
  Arriba, la línea de proceso con la cifra del día **comparada con el promedio de los últimos
  30 días** y los **carruseles de alertas** en tres grupos: críticas, de atención, y para saber /
  va bien. Cada grupo muestra una alerta a la vez, pasa sola cada 5 s (se detiene con el mouse o
  el foco, y no avanza si el sistema pide menos movimiento), con flechas, puntos y teclado para
  recorrerlas; si un grupo está vacío lo dice. Las alertas las genera el servidor en
  `apps/api/src/modules/dashboard/alertas.ts`: un motor de reglas que analiza el resumen completo
  (línea lenta o rápida vs. 30 días, ciclo largo, pausas, lotes sin pesar, rendimiento en canal y
  por cliente, etiquetas eliminadas, desposte lento, estaciones desbalanceadas, OP con más kilos
  que canal o rendimiento < 60 %, cambio de mezcla, órdenes de despacho sin pistolear, tiempo
  por orden, canales viejas e inventario en cavas, traslados y órdenes atrasadas, estaciones sin
  reportar) y las ordena por nivel: crítica, atención, para saber, va bien. Agregar una alerta es
  añadir una función a `REGLAS`. Debajo, un bloque por proceso:
  - **Beneficio**: velocidad de la línea (canales/hora por hora activa), ciclo insensibilizado →
    pielado → canal pesada, cadencia, pausas de más de 20 min, animales por bloque de 15 min,
    lotes con tiempo por etapa, velocidad y ciclo de 30 días, rendimiento en canal (jornada,
    30 días, 12 meses), volumen diario, rendimiento por cliente y pesos promedio.
  - **Desposte**: kg/h por hora activa vs. 30 días, etiquetas/h, canales y kg que entraron,
    pausas de la sala, kg por bloque de 15 min apilados por estación, OP recientes (kg canal →
    kg etiquetado, horas de etiquetado, kg/h), mezcla por categoría (trasera, delantera,
    subproductos…) comparada con los 30 días, productividad por estación, productos con más
    kilos y velocidad por jornada.
  - **Despacho**: kg/h pistoleados vs. 30 días, minutos por orden cerrada, canastillas/h, kg por
    arrume, kg y canastillas por bloque de 15 min, órdenes de la jornada (inicio, fin, duración,
    estado), despachos por jornada en 30 días, canales en cavas y despachos por cliente.

  Cierra con pendientes y estaciones. La "hora activa" son los bloques de 15 min con actividad
  (× 0,25 h), porque los registros llegan en ráfagas y el tiempo del primero al último engaña.
  Datos de `GET /api/dashboard/resumen?fecha=YYYY-MM-DD` (día de calendario en Bogotá, 00:00 a
  24:00). Gráficas con Recharts usando las variables del tema.
- Los colores indican estado: verde = completo / bien, ámbar = abierto / atención, rojo solo para
  atrasos o problemas. Los módulos se identifican con los mismos iconos del Operativo.
- Tipografía: Montserrat (marca) para títulos y cifras; Inter para el resto.


- **T (traslado de canales) al registrar OP de desposte**: por defecto se escoge el cliente y al guardar se abre, en una transacción, la **OD de Canal Fría** del cliente (vacía, activa, siguiente consecutivo con lock `:od`) y la **OP** ligada a ella (lock `:op`); la OD aparece en Canal Fría del Operativo para pistolear las canales a sala y la OP en Rotulado. Alternativa: ligar la OP a una OD que Canal Fría ya armó (flujo anterior). `POST /api/ordenes-produccion` con `servicio: 'desposte'` y `clienteId` sin `trasladoId` dispara la T; la respuesta trae `trasladoNuevo: true`. `candidatos.siguiente.despacho` = próximo número de OD.
- **Fecha de sacrificio de la orden** (OP y OC): campo opcional en Registrar y Editar (columna echa_sacrificio, migración 20261212030000_op_fecha_sacrificio). Si se fija, la estación la imprime en las etiquetas que salgan de ahí en adelante (las ya impresas conservan la suya); vacía = la estación la calcula (desposte: canal más antigua de la OD; acondicionamiento: la más antigua de las postas que entraron). La API la expone en icha/editar y la acepta en POST /api/ordenes-produccion y PATCH /editar/:servicio/:id.

## Cómo migrar un módulo desde PLANTA

Para cada módulo administrativo (ej. Órdenes de Producción):

1. **API**: copiar `apps/api/src/modules/<modulo>` y los helpers de `apps/api/src/common` que
   use (p. ej. `canal-barcode.ts`, `plant-date.ts`), y registrarlo en `apps/api/src/app.module.ts`.
   Los helpers que ya estén en `common` no se vuelven a copiar: `common` aquí arranca mínimo
   (auth, pipes y `plant-date`).
2. **Web**: copiar `apps/web/src/features/<modulo>` y los componentes de `apps/web/src/components`
   que falten; agregar la ruta en `apps/web/src/App.tsx`.
3. **Menú y permisos**: agregar el grupo/ítem en `apps/web/src/components/layout/nav-config.tsx` y
   sus acciones en `ACCIONES_MODULO` de `apps/web/src/lib/permisos.ts` (cuando se cree), **con las
   mismas rutas y claves que en PLANTA** (`/orden-produccion`, `-/orden-produccion:anular`…): la
   ruta es la clave guardada en `AppUser.modulos`, así los permisos ya asignados siguen valiendo
   sin tocar la BD.
4. **Shared**: si el módulo usa enums de `packages/shared`, ya están (es copia completa).
5. Compilar: `pnpm --filter @sigpro-web/api build` y `pnpm --filter @sigpro-web/web build`.

## Despliegue

Repositorio de despliegue: `https://github.com/Oscarhernandez2006/PLANTA-ADMINISTRATIVO`.
Guía completa (Dokploy, docker compose, variables, migraciones) en [deploy/README.md](deploy/README.md).

Dos imágenes desde la raíz del repo:

- `Dockerfile` → API (`sigpro-web-api`, puerto 3002). Variables: `DATABASE_URL`, `JWT_SECRET`,
  `JWT_EXPIRES_IN` (y `CORS_ORIGIN` solo si la API se expone en otro dominio).
- `Dockerfile.web` → frontend con nginx (puerto 80). `deploy/nginx.conf.template` reenvía `/api`
  a `API_UPSTREAM` (variable de entorno, por defecto `http://sigpro-web-api:3002`). Deja
  `VITE_API_URL` vacío para que la web use el mismo origen.
- `docker-compose.prod.yml` levanta los dos en un servidor sin Dokploy.
- `.github/workflows/ci.yml` valida tipos y construye ambas imágenes en cada push.

## Base de datos

El schema y las migraciones se mantienen iguales en PLANTA, SIGPRO Operativo y este repo
(`packages/database/prisma`): cada cambio se replica en los tres, nunca por separado. La
BD de producción no tiene `_prisma_migrations`: no usar `prisma migrate deploy`; cada migración
nueva se aplica a mano con
`npx prisma db execute --file <migration.sql> --schema prisma/schema.prisma`.
