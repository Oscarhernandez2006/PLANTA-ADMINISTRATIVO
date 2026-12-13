# Registrar orden de ingreso de M.P. (02.1) · versión 2.0

Misma orden de FrigoAPP (OB No., proceso y fechas los pone el sistema; se elige cliente, guía,
cantidad y estado), más todo lo que el que abre las órdenes necesita ver y hacer sin salir de la
pantalla.

## Lo que ya está hecho

**1 · Bandeja de guías esperando orden** (`GET /ordenes-beneficio/candidatos`, enriquecido)
- Cada guía cerrada en Peso en Pie con animales sin orden: cliente, proveedor, finca, guía, cuántos
  animales (y de cuántos), tipos, kg en pie y promedio, corral, placa, si se pesó **por lote**
  (promediado), rendimiento esperado del proveedor (120 días del histórico) y **cuánto lleva
  esperando** desde la báscula (verde < 4 h, ámbar ≥ 4 h, rojo ≥ 24 h).
- Toque en la guía → llena el formulario. Se refresca sola cada 30 s.

**2 · Abrir varias de una vez** (`POST /ordenes-beneficio/lote`)
- Casilla en cada guía y botón **"Abrir N órdenes"**: una OB por guía, consecutivas, en el orden
  en que se marcaron. Si una falla, se abren las demás y se informa cuál no.
- **Partir en lotes**: con una guía elegida, "Partir en lotes de N" (N se recuerda; por defecto 15)
  muestra las partes (p. ej. 45 → 15 + 15 + 15) y el guardar abre esas órdenes seguidas.

**3 · Órdenes del día** (`GET /ordenes-beneficio/dia?fecha=`)
- Las OB de la jornada (5 a. m. → 5 a. m.) y las de los últimos 7 días que siguen abiertas sin
  cerrar Canal Caliente (en ámbar). Por orden: cliente, proveedor, finca, guía, corral, animales
  por tipo, kg pie, avance en **Box** (n/total y hora primera–última), **Pieles** (n/total,
  cerrada a qué hora), **Canal caliente** (n/total, kg, cerrada), rendimiento cuando está completa,
  quién la abrió y a qué hora. Resumen de la jornada arriba.
- Accesos: informe de sacrificio, orden de ingreso en PDF, bitácora, editar información y eliminar.

**4 · Avisos antes de guardar** (no bloquean)
- Guía pesada otro día, pesada por lote (peso promediado), animales sin corral, cliente sin tarifa
  en la hoja TARIFAS, cantidad menor a la disponible. Con el rendimiento histórico del proveedor
  se muestran los **kg canal esperados** de la orden.

**5 · Corregir lo que se abre mal**
- **Eliminar OB** sin animales sacrificados (`DELETE /ordenes-beneficio/:id`, acción **eliminar**
  del módulo en Configuración → Permisos): pide motivo, libera los animales para otra orden, borra
  la fila del histórico si la hubiera; el consecutivo no se reutiliza.
- **Bitácora** por orden (`orden_beneficio_bitacora`, `GET …/:id/bitacora`): abierta, editada,
  planeada, animales movidos/recibidos, eliminada; con usuario, fecha, detalle y motivo.

**6 · Comodidades**
- Enter guarda y deja el cursor en Cliente para la siguiente; la bandeja y las órdenes del día se
  actualizan solas (y al guardar).
- **Orden de ingreso en PDF** (`orden-ingreso-pdf.ts`): OB, fechas, cliente, guía, proveedor,
  finca, placa, corral, posición y corral de salida, animales por tipo, kg y promedio, tarifa,
  observaciones y firmas (abrió / corrales / box). Sale de las recién creadas (una página por OB)
  o desde cada fila de las órdenes del día.
- Diseño en dos columnas que se apila en tablet.

**7 · Planeación del sacrificio** (`PATCH /ordenes-beneficio/planear`; columnas `orden_dia` y
`corral_salida` en `orden_beneficio`)
- En Órdenes del día: flechas para subir/bajar (renumeran 1…n las de la jornada), "Numerar en
  este orden" y el **corral de salida** editable en la fila.
- El **Box** (SIGPRO Operativo → Sacrificio) ordena las órdenes por esa posición dentro de cada
  estado, muestra la posición como insignia ámbar junto al OB y "Sale por corral X" en lista y
  tarjetas.

## Pendientes
- Ver en la bandeja también las guías **abiertas** en Peso en Pie (todavía pesando) como "en
  báscula", para anticipar el día.
- Orden de ingreso: envío directo por WhatsApp/correo desde el servidor (hoy se descarga el PDF).
- Que al cerrar Peso en Pie / asignar animales a una orden se vuelva a sincronizar el histórico
  (hoy, si la OB se cierra en Canal Caliente antes, el PEP queda vacío en el histórico).
- Plan del día en el Box también para Pieles y Canal Caliente (hoy solo lo muestra el Box).
