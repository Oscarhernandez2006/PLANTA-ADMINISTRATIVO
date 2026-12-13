# Listar órdenes de producción (04.1) · versión 2.0

Una sola lista con las OP (desposte) y las OC (acondicionamiento) y la ficha de cada orden. Es el
tablero operativo de producción: usa **los mismos cálculos de los informes 2.0** (una sola fuente
de verdad) y, con "Hoy", muestra el turno en curso. La misma lista sirve para 04.5 Editar
información (`para="editar"`).

## Lo que ya está hecho

**1 · Lista 2.0** (`ListarOrdenesPage.tsx`, `GET /ordenes-produccion`): el API reutiliza
`InformeDesposteService.listaInterna` + `InformeAcondicionamientoService.listaInterna` (sin exigir
el módulo de los informes) y devuelve filas homogéneas con servicio, proceso, **estado real, kg
entrada / etiquetados, rendimiento con rango por proceso, KPI (inyección / merma), tiempo · kg/h,
salida (despachadas / a proceso · reprocesadas / inventario), avisos, OT/OD abierta · inactiva ·
compartida**. Filtros rápidos, búsqueda (OP, OC, OD, OT, cliente), orden por columna, chips por
**servicio** y por **estado real** (con conteo), "solo con avisos", tarjetas en el celular,
refresco cada minuto, `?op=11` / `?oc=16` (`GET /ordenes-produccion/por-numero/:servicio/:n`).

**2 · Resumen del periodo**: órdenes (OP / OC), en proceso (+ programadas), sin cerrar, cerradas,
kg entrada → etiquetados (% y etiquetas), avisos (graves). Cambia con el chip de servicio.

**3 · Avisos y acciones rápidas**: chip de avisos por fila con el detalle al pasar el mouse; iconos
por fila: ficha, informe de producción, detalle de embalaje, embalaje x tiendas y OD canal por
canal (desposte), editar información.

**4 · Ficha 2.0** (`FichaOrdenPage.tsx`, `GET /ordenes-produccion/ficha/:servicio/:id`): los datos
de FrigoAPP (número, servicio, referencia, fechas de registro / proceso / sacrificio, cliente,
OT/OD con su estado, registrada por, estado y cierre, qué es editable) y debajo **el informe de
producción 2.0 completo** (`Cuerpo` compartido): avisos, tarjetas, OT y transformación en
acondicionamiento, producción, tiempos y personal, trazabilidad de salida y bitácora. Cabecera con
estado real, chips de servicio y proceso, **anterior / siguiente**, Editar, informe, embalaje, x
tiendas, OD canal por canal / OT empaque por empaque, Consultar animal (desposte) y WhatsApp.

**5 · Regla fantasma**: "registrada por" y "cerrada por" salen con `nombreVisible` (el detalle
viene del informe); las entradas de desarrolladores no aparecen en bitácora ni personal. Antes la
ficha mostraba `createdBy.fullName` crudo.

**6 · Listar ↔ Editar**: en Editar la lista agrega la columna **Editable** ("todo" sin movimientos
/ "estado · tipo" con movimientos) y `conMovimientos` viaja en la fila y la ficha. `paraEditar`
sigue funcionando sobre el nuevo detalle (`numeroTraslado`, `siguientes`).

**7 · Documentos**: **Excel** de la lista con vista previa, **PDF "Órdenes del día"** (A4
horizontal, resumen + tabla con columna "Cerró / firma" para imprimir en planta) y resumen
**WhatsApp** del periodo (totales, abiertas con lo que falta por cerrar y avisos graves).

## Notas
- `detalle` de Listar = informe 2.0 + campos de la orden. Como el informe trae `traslado` (tabla
  de la OT) y `siguiente` (orden siguiente), el número de la OT/OD va en `numeroTraslado` y los
  próximos consecutivos de Editar en `siguientes`.
- `InformesModule` exporta los dos servicios de informe y `ProduccionModule` lo importa.

## Pendientes
- Acciones desde la lista (cerrar OP/OC desde el administrativo) cuando se defina el permiso.
- Columnas configurables / guardar filtros por usuario.
- Tendencia por día en el resumen del periodo.
