# Editar información de la orden de producción (04.5) · versión 2.0

La pantalla con la que el administrativo corrige una OP (desposte) o una OC (acondicionamiento)
después de registrada: estado, fechas, tipo, OD / OT, cliente o servicio. En 2.0 deja de ser un
formulario que cambia campos a ciegas: aplica **las mismas reglas de la estación**, pide permiso
por acción, deja constancia con motivo y muestra el contexto (estado real, movimientos, avisos,
bitácora) antes de guardar. La lista de Editar permite cerrar varias órdenes de una vez.

## Lo que ya está hecho

**1 · Cerrar y reabrir como la estación.** Cerrar = `status facturado` + `cerradaAt / cerradaBy`
(igual que el cierre con PIN del supervisor) y exige **etiquetas** y **ninguna canastilla con
producto abierta**; si las hay, la pantalla las lista y deja marcar **"cerrar estas canastillas"**
(se cierran como en la estación: unds = piezas, neto = suma, tara = la de sus piezas, bruto,
diseño 2). Reabrir exige permiso, **motivo** y confirmación si ya salieron canastillas (despachadas
o a proceso). La OC ganó `cerrada_at / cerrada_by` (migración `20261223000000_conditioning_order_cierre`,
en ambos repos); la estación (`conditioning-order.service.ts → cerrar`) también las llena.
El estado 1.0 "inactivo" ya no se ofrece: Abierta / Cerrada.

**2 · Anular** (`POST /ordenes-produccion/editar/:servicio/:id/anular`, permiso `anular`, motivo
≥ 5 letras): solo sin etiquetas. OP: la OD queda libre o se anula si está vacía y no tiene otra
OP. OC: la OT se anula (con `motivo_anulacion`) si no tiene postas ni otras OC; si tiene postas,
aviso "devuélvelas en la estación". Sirve para OC2, OC6 y OD4.

**3 · Coherencia OC ↔ OT** (`coherencia` en `paraEditar`): **tipo distinto** (OC10/OT10, OC1/OT1)
→ casilla **"alinear la OT"** (`alinearOT`, con el mismo control de arrumes del cambio de tipo y
sin tocar OT compartidas); **OT compartida** (OC1 + OC2) → casilla **"abrir OT propia"**
(`otPropia`: solo sin etiquetas; nace vacía, activa, del mismo cliente y tipo); **OT inactiva con
OC abierta** (OC4/OT3) → aviso y cómo resolverlo con el estado de la OT.

**4 · Fechas.** Fecha de proceso editable **±1 día de la de registro** (`fechaProcesoMin / Max`);
con etiquetas exige el permiso `editar` y motivo. Fecha de sacrificio: al lado de la manual se
muestra la **calculada** de las canales / postas (`fechaSacrificioCalculada`) con botón "Usar";
en OP11 difieren (manual 07/12, calculada 06/12).

**5 · Panel de la orden** (`PanelOrden`): estado real, entrada → etiquetado, rendimiento con su
rango o KPI, canastillas cerradas / abiertas / despachadas / a proceso, avisos del informe 2.0 y
la **bitácora** (incluida la propia, con motivos). Antes de guardar, lista **"Al guardar:"** con lo
que va a pasar; los cambios delicados (reabrir, cambiar servicio, OT propia, mover fecha con
etiquetas) piden **"Confirmar y guardar"**. Las confirmaciones del servidor (`400 { confirmar }`)
se muestran en línea con "Sí, continuar".

**6 · Permisos por acción** en Configuración → Permisos del módulo `/orden-produccion/editar`:
`cerrar`, `reabrir`, `anular`, `editar`. El API los valida con `asegurarAccion`; la pantalla
deshabilita las opciones sin permiso y `paraEditar` devuelve `permisos` para no adivinar.

**7 · Lista de Editar** (`ListarOrdenesPage.tsx` con `para="editar"`): filtro **"Pendientes de
cierre"** (etiquetadas sin cerrar o en proceso de días anteriores, con conteo), chip **"N días"**
en abiertas ≥ 2 días, candado por fila para seleccionar, casilla "todas", y **"Cerrar N órdenes"**
→ `POST /ordenes-produccion/editar/cerrar-lote` (`items`, `cerrarCanastillas`, `motivo`): cada
orden se valida sola y las que no se pudieron cerrar quedan marcadas con su motivo. Las cerradas
muestran un candado abierto que lleva a Editar para reabrir (siempre con motivo).

## Reglas del API (`ordenes-produccion.service.ts`)

- `paraEditar` = ficha 2.0 + `movimientos` (etiquetas, canastillas, items OT, abiertas,
  despachadas, trasladadas), `canastillasAbiertas`, `coherencia`, `diasAbierta`, fechas
  calculadas, rango de fecha de proceso, `puedeAnular`, `permisos`.
- `editar`: `validarCierre` (permiso, etiquetas, canastillas → las cierra si `cerrarCanastillas`),
  `validarReapertura` (permiso, motivo, confirmación), `validarFechaProceso` (±1 día; con etiquetas
  permiso + motivo). Todo en una transacción con la fila de la OT bloqueada cuando se toca.
  Cada guardado deja una fila en `orden_produccion_bitacora` (`editada`, `cerrada`, `reabierta`,
  `anulada`) con el motivo.
- Los informes toman `cerradaAt / cerradaPor` de la OC y no duplican el cierre si ya hay fila
  propia `cerrada`.
- Regla fantasma: lo que escribe el desarrollador no aparece en bitácoras ni "cerrada por".

## Pendientes / ideas

- Reabrir desde la lista con motivo en línea (hoy lleva a Editar).
- Devolver postas de una OT desde el administrativo (hoy solo en la estación), para poder anular
  OC con OT cargada.
