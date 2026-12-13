# Editar información (02.2) · versión 2.0

Lista de órdenes de ingreso de M.P. (compartida con Mover animales y Editar canal caliente) y la
ficha de cada orden con todo lo que la OB guarda.

## Lo que ya está hecho

**1 · Lista 2.0** (`EditarOrdenesPage.tsx` → `ListaOrdenesPage`, `GET /ordenes-beneficio`)
- Filtros rápidos (Hoy, Ayer, Esta semana, Este mes), búsqueda en el resultado (OB, cliente,
  proveedor, finca, guía, quién la abrió), orden por columna, chips por **estado real** con conteo.
- Columnas: OB (con la posición planeada del día), fecha, cliente, proveedor · finca, guía,
  corral (y corral de salida), animales por tipo, kg pie, avance **Box / Pieles / Canal caliente**
  con horas, rendimiento, estado real + campo activo/inactivo/procesada, quién y a qué hora la
  abrió. Totales al pie. Tarjetas en el celular. Se refresca cada minuto.
- `?ob=27` abre esa orden directamente (`GET /ordenes-beneficio/por-referencia/:ref`).

**2 · Ficha completa** (`EditarOrdenPage.tsx`, `GET /ordenes-beneficio/:id`)
- Cabecera: estado real, posición del día, **anterior / siguiente OB**, Informe de sacrificio,
  Mover animales, Orden de ingreso PDF, Eliminar (si no tiene sacrificados y se tiene la acción),
  cerrar.
- Lote (cliente, proveedor, finca, guía, corral, tipos, quién la abrió), avance por estación con
  horas/cierres, kg pie, kg canal y rendimiento.
- **Animales de la orden** (desplegable): No., código (enlace a trazabilidad), tipo, corral, PEP
  (≈ si fue promediado), turno, hora Box, piel, canal (tipo y piezas), PEC, rendimiento, estado.
- **Bitácora** al pie.

**3 · Campos editables** (`PATCH /ordenes-beneficio/:id`)
- Cliente y guía (solo sin sacrificados y no procesada), estado, **fecha** (solo sin sacrificados:
  de ella cuelga el turno), **cantidad dentro de la misma guía** (+ suma libres de la guía al final;
  − devuelve los últimos no sacrificados y renumera), **observaciones**, **destino de
  subproductos** (empresa / firmante), **cabeza y patas**, **posición del día** y **corral de
  salida**, motivo opcional. Todo queda en la bitácora.

**4 · Cambio de guía / cliente con vista previa**
- Mensaje con lo que se libera y lo que entra (proveedor, finca, kg), los avisos de la guía nueva
  (pesada otro día, por lote, sin corral, cliente sin tarifa, parcial) y diálogo de confirmación.
  También confirma cambiar la cantidad, reabrir o cerrar en Box.

**5 · Estados coherentes**
- Estado real derivado de la planta: Programada · En Box · En pieles · En canal caliente · **Por
  cerrar en canal** (todo pesado, falta que el operario cierre) · Cerrada (`resumen-ob.ts`).
- "Cerrar en Box" exige que todos estén sacrificados; "Reabrir en Box" (procesada → activa) exige
  la acción **reabrir** del módulo (Configuración → Permisos).

**6 · Comodidades**: Enter guarda, contador de cambios por guardar, mensaje con el detalle de lo
guardado, flechas anterior/siguiente, diseño en dos columnas que se apila en tablet.

**7 · Estado automático** (SIGPRO Operativo): al **cerrar la orden en Canal Caliente** queda
`procesado` también (deja de salir en el Box). Las OB24–26 que estaban cerradas en canal pero
"activas" se ajustaron con anotación en bitácora.

## Pendientes
- Que Pieles también marque algo en la OB al cerrar (hoy solo Canal Caliente cambia el estado).
- Editar varias órdenes a la vez (p. ej. subproductos de todo el día).
- Que la lista permita exportar a Excel/PDF como los informes.
