# Etiquetas pendientes (07.5) · versión 2.0

Paquetes impresos que no quedaron en una canastilla cerrada (sueltos o en canastilla abierta): no
cuentan en inventario, no se despachan y no dejan cerrar la orden. En 2.0 la pantalla dice **por
qué** quedaron así y **qué hacer**, resuelve desde aquí (cerrar canastilla, reabrir orden, eliminar
con motivo), limpia las canastillas vacías, muestra el histórico y avisa en el inicio.

## Lo que ya está hecho

**1 · Diagnóstico y qué hacer** — por orden: abierta / **cerrada con pendientes** (grave), piezas,
kg, sueltas, canastillas abiertas, **edad** de la más vieja, estaciones y operarios (regla
fantasma), y una **sugerencia** (reabrir la orden, cerrar la canastilla, eliminar). Por canastilla
abierta: piezas **N / capacidad** (unds por caja del cliente), última actividad y su sugerencia
("ya tiene 12 de 12: ciérrala"). Por pieza: dónde está (suelta / canastilla N abierta), impresa o
no, estación · operario, hace cuánto. Las órdenes graves salen desplegadas.

**2 · Resolver desde aquí** — **Cerrar canastilla** (`POST …/pendientes/canastillas/:id/cerrar`,
permiso `cerrar` + PIN): misma fórmula de la estación (unds, neto, tara de sus piezas, bruto,
diseño 2); sus piezas pasan a contar en inventario. **Reabrir en Editar**: enlace a Editar OP 2.0
(reabrir con motivo) cuando la orden está cerrada con sueltas.

**3 · Eliminación 2.0** — una, marcadas o toda la orden con **PIN + motivo**; queda quién pidió,
qué supervisor autorizó e impacto "pendiente (sin canastilla cerrada)" en `etiqueta_eliminacion`
(restaurable desde Consultar etiqueta).

**4 · Regla fantasma y hoja de vida** — nombres con `nombreVisible` (el desarrollador no aparece ni
en el histórico), cada código abre su hoja de vida, cada orden abre Editar.

**5 · Canastillas abiertas vacías** — pestaña con las que no tienen piezas ni historia (22 al
estrenar), orden, producto, estación, creada hace N; **Borrar** una o todas las de más de 1 día
(`POST …/pendientes/canastillas/limpiar`, permiso `eliminar` + PIN). Con etiquetas (aunque
eliminadas), inventario, OT o despacho no se borran.

**6 · Alerta e histórico** — el inicio recibe `pendientesEtiquetas` (`resumenPendientes`) y una
alerta (crítica si hay pendientes en órdenes cerradas, atención si la más vieja pasa de 12 h) con
enlace. Pestaña **Histórico 30 días**: eliminadas cuando aún no estaban en canastilla cerrada,
por orden / estación / operario, con motivo (las de 2.0).

**7 · Salidas y cierre coherente** — Excel, PDF y resumen WhatsApp; refresco automático cada
minuto. **Cierre coherente**: la estación (`cerrar` de OP y de OC en el Operativo) y Editar 2.0
(`validarCierre`) ahora también rechazan cerrar la orden con **piezas sueltas**, no solo con
canastillas abiertas (la OC3 se cerró con 14 sueltas · 303 kg porque solo se revisaban las
canastillas).

## Permisos (Configuración → Permisos · `/embalaje/etiquetas-pendientes`)

- `eliminar`: eliminar pendientes y borrar canastillas vacías.
- `cerrar`: cerrar canastillas abiertas con piezas.

## Pendientes / ideas

- Encajar sueltas en una canastilla nueva desde el administrativo (hoy solo en la estación).
