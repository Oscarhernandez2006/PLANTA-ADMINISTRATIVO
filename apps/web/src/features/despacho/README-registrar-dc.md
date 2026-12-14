# Registrar orden de despacho (08A · 08.2) · versión 2.0

Abre la orden de despacho (DC) como FrigoAPP: DC No., fechas, cliente, estado, más el tipo
(caliente / frío / posta) y el destino. En 2.0 la pantalla **sabe** del cliente antes de guardar
(abiertas, última, inventario listo, sin guía), evita duplicados, registra **en lote** una DC por
tienda, programa para mañana, propone el punto de envío a la estación y muestra en vivo lo
registrado hoy.

## Lo que ya está hecho

**1 · Contexto del cliente** (`GET /despacho/ordenes/contexto?clienteId&tipo`) — al elegir el
cliente: **órdenes abiertas** (tipo, destino, registros, hace cuánto, quién), **última** del tipo
(fecha, destino, empaques, kg, cuánto tardó el alistamiento), **listo para despachar** (posta:
canastillas cerradas sin despachar ni trasladar ni eliminar, por tienda y con aviso si hay de más
de 7 días; frío: canales en cava con la más vieja; caliente: lotes y animales del día) y
**alistadas sin guía** (7 días) con enlace a crear la guía.

**2 · Registro en lote** (`POST /despacho/ordenes/lote`, permiso `lote`) — en posta: lista de
tiendas con búsqueda, orden por uso reciente, marca "abierta" si ya tiene DC, botón **"Las de la
última jornada"** (ÉXITO abre 10–11 DC iguales por día); una DC por tienda en una transacción con
el mismo candado de numeración que la estación; resultado con todas las DC (enlace a cada ficha),
"Ver en la lista" y texto WhatsApp para la estación.

**3 · Fecha de proceso hoy / mañana** — botones Hoy / Mañana (permiso `programar`); la fecha de
registro siempre es hoy en hora de la planta (`plantToday`), sin el desfase que produce la
estación pasada la medianoche. Las programadas salen marcadas "mañana" en Registradas hoy.

**4 · Destino al registrar** — canales (caliente / frío): **punto de envío** del cliente
(opcional) con dirección; la DC guarda `punto_envio_id` y la **estación lo propone al cerrar**
(Operativo: `CierreDespachoDialog` recibe `puntoEnvioInicial`; sigue pudiendo cambiarlo). Posta:
tienda con chips de **recientes** (últimas usadas) y lista ordenada por uso.

**5 · Validaciones y avisos** — si ya hay una DC **abierta** del mismo cliente, tipo y tienda (de
cualquier fecha) el servidor responde `400 { codigo: 'DUPLICADA', duplicadas }` y la pantalla pide
confirmación explícita ("Crear de todas formas"); el aviso también se ve antes de guardar. Punto
de envío solo en canales y tienda solo en posta, ambos del cliente y activos. Permisos nuevos en
Configuración → Permisos para `/despacho/registrar`: `lote`, `programar`.

**6 · Repetir y atajos** — **"Igual a la última (DCn)"** copia tipo y tienda de la última del
cliente; **"Otra igual"** en el resultado y en la ficha de Listar (`/despacho/registrar?como=<id>`)
precarga tipo, cliente y tienda.

**7 · Registradas hoy** (`GET /despacho/ordenes/hoy`) — panel en vivo (15 s) con las DC
registradas hoy o para hoy: tipo, cliente · destino, hora y quién (regla fantasma), registrado y
kg, **estado real** (sin registros / en alistamiento / alistada / alistada sin guía) y avisos; para
ver que la estación las tomó.

## Datos que motivaron el cambio (oct–dic 2026, 51 DC)

- ÉXITO: una DC por tienda (10 el 07/12, 11 el 10/12); 30 de 46 DC posta con tienda; 56 tiendas.
- 24 de 51 DC registradas entre 0:00 y 4:00; 12 con fecha de registro desfasada.
- DC53/DC54 y DC48/DC49 abiertas el mismo día para el mismo cliente/tipo; DC9 y DC50 vacías días.
- Estado inactivo: 0 usos. Puntos de envío (3, Santacruz) solo se elegían al cerrar.

## API

- `GET /despacho/ordenes/candidatos` → `fecha`, `manana`, `siguiente`, `clientes[]` con `tiendas`
  (`dcs`, `ultima`) y `puntosEnvio`.
- `GET /despacho/ordenes/contexto?clienteId&tipo` → `abiertas`, `ultima`, `recientes`,
  `tiendasUltimaJornada`, `inventario { posta, frio, caliente }`, `sinGuia`.
- `POST /despacho/ordenes` body `{ tipo, clienteId, tiendaId?, puntoEnvioId?, status?,
  processDate?: 'hoy'|'manana', confirmado? }`.
- `POST /despacho/ordenes/lote` body `{ clienteId, tiendaIds[], processDate?, confirmado? }`.
- `GET /despacho/ordenes/hoy` → `filas[]` con `estadoReal`, `avisos`, `tiempos`, `programada`.

Sin migración (`punto_envio_id` ya existía). Operativo: solo el valor inicial del punto de envío al
cerrar (`despacho-canales-api.ts`, `components.tsx`, `DespachoLogisticaPage.tsx`,
`TrasladoPage.tsx`).

## Pendientes / ideas

- Corregir en la estación la fecha de registro cuando se crea la DC pasada la medianoche.
- Anular desde aquí una DC vacía recién creada por error (hoy: inactivarla en Editar).
