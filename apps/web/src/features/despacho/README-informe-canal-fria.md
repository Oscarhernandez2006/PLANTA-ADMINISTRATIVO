# Informe despacho canal fría (08A · Informes) · versión 2.0

La "Lista de órdenes de despacho" de FrigoAPP para canales (DC frías y OD de canales a proceso)
con su detalle pieza por pieza. En 2.0 el informe **lee** la operación: estado real de cada orden,
merma **esperada** según los días en cava (curva histórica de la planta), avisos por orden y por
pieza, tiempos de pistoleo, lo que sigue en cava, consolidado por cliente / día / días en frío,
bitácora de la orden y alertas en el inicio. Canal caliente usa la misma pantalla (sin la parte
de frío).

## Lo que ya está hecho

**1 · Estado real y avisos** — `evaluarOrden` deduce: *abierta sin piezas*, *en pistoleo*,
*cerrada sin guía*, *cerrada*, *inactiva*. Avisos: abierta vacía > 6 h (grave > 48 h), en
pistoleo de un día anterior, cerrada sin guía, piezas sin peso en frío, pieza que pesó **más** en
frío que en caliente (báscula), merma fuera de tolerancia (±1.5 pt; grave ±3), canales con > 7
días. Tarjetas del rango (órdenes, piezas, merma, abiertas, con aviso, en cava) filtran la tabla;
chips Todas / Abiertas / Con aviso / Sin guía / Solo DC / Solo a proceso y búsqueda libre.

**2 · Merma esperada por días en frío** — `curvaMerma` promedia el histórico de la planta (DC
frías, OD a proceso y **canales recibidas** con peso en frío) por tramos 0–1 / 2 / 3–4 / 5–7 / > 7
días (si un tramo tiene < 10 piezas usa un valor por defecto). Cada orden y cada pieza muestran
**real / esperada** con color (verde dentro de tolerancia, ámbar fuera, rojo al doble). Días en
frío como FrigoAPP: días entre sacrificio y despacho menos uno.

**3 · Tiempos y personal** — primera y última pieza pistoleada, minutos, piezas/hora, operarios
(regla fantasma: el desarrollador no aparece). En el detalle: tabla de personal con piezas, kg y
horario.

**4 · Detalle 2.0** — cabecera con estado real, merma vs esperada, días en frío, pistoleo, ritmo,
personal, guía (enlace a Guías de transporte) y remisiones; avisos de la orden; por pieza: días,
merma real / esperada, aviso; resúmenes **por lote OB** (enlace al informe de sacrificio, fecha,
proveedor), **por cava** y **por tipo de pieza**; enlaces a la OP (OD a proceso), al animal
(precinto → Consultar animal) y a la OB.

**5 · Bitácora** — creada (quién, fecha de proceso), primera / última pieza (operario, ritmo),
**correcciones** de Editar canal caliente (`canal_pieza_edicion`: peso o pieza anterior → nueva,
quién), guía asignada, cierre. Orden descendente.

**6 · En cava y consolidado** — pestaña **En cava**: canales sin despachar hoy por cliente · cava
(piezas, completas, kg, sacrificio desde/hasta, días máx., > 4 días). Pestaña **Consolidado**
(`GET …/canales/consolidado`): merma real vs esperada **por días en frío** (barras), por cliente y
por día de proceso.

**7 · Salidas y alertas** — listado en **Excel** y **PDF** (estado, días, merma, esperada,
tiempos, guía, avisos; curva y en cava en el Excel), resumen **WhatsApp** del listado y de cada
orden; refresco automático cada minuto; filtros en la URL. El inicio recibe `canalFria`
(`resumenCanalFria`): DC abiertas sin piezas (> 6 h), cerradas sin guía (7 días) y merma anómala
hoy → alertas `dc-fria-vacia`, `dc-fria-sin-guia`, `dc-fria-merma` con enlace; la alerta
`canales-viejas` también enlaza aquí. Se conservan los consolidados Excel por remisión / total
(Control mermas y frío) y los reportes de traslado / despacho a cliente del detalle.

## API

- `GET /despacho/informes/canales?tipo=frio&desde&hasta&cliente` → `filas` (+ `estadoReal`,
  `avisos`, `mermaEsperada`, `diasFrioProm/Max`, `tiempos`, `operarios`, `recibidas`, `ops`,
  `guiaId`), `resumen`, `curva`, `tolerancia`, `enCava`.
- `GET /despacho/informes/canales/:id` y `…/traslado-op/:opId` → detalle con `estadoReal`,
  `avisos`, `tiempos`, `mermaEsperada`, `curva`, `porLote`, `porCava`, `porPieza`, `personal`,
  `bitacora`, `remisiones`.
- `GET /despacho/informes/canales/consolidado` → `ordenes`, `porCliente`, `porDia`,
  `mermaVsDias`, `curva`.
- `DespachoModule` exporta `InformesCanalesService` para el dashboard.

Sin migración ni cambios en el Operativo.

## Pendientes / ideas

- Tolerancia de merma configurable por cliente (hoy ±1.5 pt fija en `TOLERANCIA_MERMA`).
- Asignar guía desde el informe cuando la DC quedó cerrada sin guía.
