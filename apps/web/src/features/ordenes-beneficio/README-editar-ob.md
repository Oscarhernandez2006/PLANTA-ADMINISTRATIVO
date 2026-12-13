# Editar informaciÃ³n (02.2) Â· versiÃ³n 2.0

Lista de Ã³rdenes de ingreso de M.P. (compartida con Mover animales y Editar canal caliente) y la
ficha de cada orden con todo lo que la OB guarda.

## Lo que ya estÃ¡ hecho

**1 Â· Lista 2.0** (`EditarOrdenesPage.tsx` â†’ `ListaOrdenesPage`, `GET /ordenes-beneficio`)
- Filtros rÃ¡pidos (Hoy, Ayer, Esta semana, Este mes), bÃºsqueda en el resultado (OB, cliente,
  proveedor, finca, guÃ­a, quiÃ©n la abriÃ³), orden por columna, chips por **estado real** con conteo.
- Columnas: OB (con la posiciÃ³n planeada del dÃ­a), fecha, cliente, proveedor Â· finca, guÃ­a,
  corral (y corral de salida), animales por tipo, kg pie, avance **Box / Pieles / Canal caliente**
  con horas, rendimiento, estado real + campo activo/inactivo/procesada, quiÃ©n y a quÃ© hora la
  abriÃ³. Totales al pie. Tarjetas en el celular. Se refresca cada minuto.
- `?ob=27` abre esa orden directamente (`GET /ordenes-beneficio/por-referencia/:ref`).

**2 Â· Ficha completa** (`EditarOrdenPage.tsx`, `GET /ordenes-beneficio/:id`)
- Cabecera: estado real, posiciÃ³n del dÃ­a, **anterior / siguiente OB**, Informe de sacrificio,
  Mover animales, Orden de ingreso PDF, Eliminar (si no tiene sacrificados y se tiene la acciÃ³n),
  cerrar.
- Lote (cliente, proveedor, finca, guÃ­a, corral, tipos, quiÃ©n la abriÃ³), avance por estaciÃ³n con
  horas/cierres, kg pie, kg canal y rendimiento.
- **Animales de la orden** (desplegable): No., cÃ³digo (enlace a trazabilidad), tipo, corral, PEP
  (â‰ˆ si fue promediado), turno, hora Box, piel, canal (tipo y piezas), PEC, rendimiento, estado.
- **BitÃ¡cora** al pie.

**3 Â· Campos editables** (`PATCH /ordenes-beneficio/:id`)
- Cliente y guÃ­a (solo sin sacrificados y no procesada), estado, **fecha** (solo sin sacrificados:
  de ella cuelga el turno), **cantidad dentro de la misma guÃ­a** (+ suma libres de la guÃ­a al final;
  âˆ’ devuelve los Ãºltimos no sacrificados y renumera), **observaciones**, **destino de
  subproductos** (empresa / firmante), **cabeza y patas**, **posiciÃ³n del dÃ­a** y **corral de
  salida**, motivo opcional. Todo queda en la bitÃ¡cora.

**4 Â· Cambio de guÃ­a / cliente con vista previa**
- Mensaje con lo que se libera y lo que entra (proveedor, finca, kg), los avisos de la guÃ­a nueva
  (pesada otro dÃ­a, por lote, sin corral, cliente sin tarifa, parcial) y diÃ¡logo de confirmaciÃ³n.
  TambiÃ©n confirma cambiar la cantidad, reabrir o cerrar en Box.

**5 Â· Estados coherentes**
- Estado real derivado de la planta: Programada Â· En Box Â· En pieles Â· En canal caliente Â· **Por
  cerrar en canal** (todo pesado, falta que el operario cierre) Â· Cerrada (`resumen-ob.ts`).
- "Cerrar en Box" exige que todos estÃ©n sacrificados; "Reabrir en Box" (procesada â†’ activa) exige
  la acciÃ³n **reabrir** del mÃ³dulo (ConfiguraciÃ³n â†’ Permisos).

**6 Â· Comodidades**: Enter guarda, contador de cambios por guardar, mensaje con el detalle de lo
guardado, flechas anterior/siguiente, diseÃ±o en dos columnas que se apila en tablet.

**7 Â· Estado automÃ¡tico** (SIGPRO Operativo): al **cerrar la orden en Canal Caliente** queda
`procesado` tambiÃ©n (deja de salir en el Box). Las OB24â€“26 que estaban cerradas en canal pero
"activas" se ajustaron con anotaciÃ³n en bitÃ¡cora.

## Pendientes
- Que Pieles tambiÃ©n marque algo en la OB al cerrar (hoy solo Canal Caliente cambia el estado).
- Editar varias Ã³rdenes a la vez (p. ej. subproductos de todo el dÃ­a).
- Que la lista permita exportar a Excel/PDF como los informes.
