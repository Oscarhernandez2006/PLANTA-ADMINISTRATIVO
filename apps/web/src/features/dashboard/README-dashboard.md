# Dashboard (inicio) · versión 2.0

El tablero de jornada 1.0 (velocidad de línea, ciclos, estaciones, cavas, alertas) respondía "¿cómo
va hoy la planta?". El 2.0 suma lo que necesita quien dirige: **cómo voy** frente a ayer, a la
semana pasada y al promedio; **dónde se me va el kilo**; **cómo va la semana y el mes** y a dónde
llego; **qué viene mañana**; **qué tan disciplinada** está la operación; y **desde cuándo** está
cada alerta. Todo en bloques independientes que cargan en paralelo.

## Lo que ya está hecho

**1 · Resumen ejecutivo** (`GET /dashboard/ejecutivo?fecha&cliente`) — franja arriba del tablero
con semáforo (bien / atención / crítico) y sus razones; 7 KPI con **delta vs. ayer, vs. el mismo
día de la semana pasada y vs. el promedio de los días con actividad de los últimos 30**:
sacrificados, kg canal caliente, rendimiento en canal, kg desposte, rendimiento desposte, kg
despachados y merma en frío (con la esperada por la curva de la planta). Tarjetas de inventario
(producto en bodega, canales en cava con kg frío estimado, **kg en riesgo** = vencido + por vencer
+ canales > 7 d, canales sin cava), cadena del día y órdenes abiertas de otros días. En días sin
actividad no se muestran deltas (−100 %) sino "sin actividad".

**2 · Dónde se va el kilo** (`/dashboard/perdidas`) — cadena de la semana (pie → canal caliente →
canal fría pesada → entrada a desposte → etiquetado → despachado) con % por eslabón; **kilos
perdidos o en riesgo**: merma en frío por encima de la esperada, OP con rendimiento bajo (vs
promedio 30 d, kg faltantes), etiquetas eliminadas, producto vencido, canales antiguas; tendencia
30 días de rendimiento canal / desposte / merma con **banda normal** (media ± desviación) y días
fuera de rango; rendimiento por cliente (desviación vs la planta), peores y mejores lotes de la
semana (enlace a la OB), OP bajas (enlace al informe).

**3 · Semana y mes** (`/dashboard/tendencias`) — últimos 7 días vs los 7 anteriores; mes actual vs
anterior **al mismo día**; **proyección al cierre** al ritmo de los días hábiles (lun–sáb)
transcurridos, con el mes anterior completo de referencia; **carga típica por día de la semana**
(8 semanas) y "hoy vs un martes típico"; tabla de 12 meses (lotes, animales, kg pie, kg canal,
rendimiento, kg desposte, kg despachado).

**4 · Lo que viene** (`/dashboard/previsto`) — OB programadas para mañana y 3 días (animales,
guías), guías de recepción abiertas, DC programadas y **pendientes de alistar** (con días de
atraso), OP abiertas (sin arrancar), productos que **vencen en ≤ 3 días** y los que **se agotan**
(cobertura ≤ 3 d al ritmo de salida de 7 días), canales que pasan a antiguas mañana, **ocupación
de cavas** frente a la capacidad de la estación, estaciones apagadas.

**5 · Control y disciplina** (`/dashboard/control`) — 6 semanas de: correcciones de peso en canal
caliente y de pieles, etiquetas eliminadas (con kg), órdenes reabiertas (bitácora), anuladas (OP +
DC), DC con fecha de registro desfasada; tendencia (sube / baja / igual frente a las semanas
previas); "ahora mismo" (lotes sin cerrar, OP sin arrancar, canales sin cava, huérfanas); **quién
concentra las correcciones** (sin usuarios fantasma).

**6 · Alertas con memoria** — tabla nueva `dashboard_snapshot` (una fila por planta y día: alertas
+ KPI del día; la escribe el resumen de la jornada actual sin bloquear la respuesta).
`/dashboard/alertas-historia` devuelve por alerta **desde cuándo** y **N.º día seguido**,
recurrencia en 30 días, **resueltas desde ayer** y recurrentes; el carrusel muestra la insignia
("nueva hoy", "3.º día seguido", "recurrente") y bajo él la nota de resueltas / recurrentes.

**7 · Entrega** — 6 endpoints independientes (ejecutivo ≈ 2 s por los inventarios, tendencias
0.3 s, control 0.5 s, historia 0.1 s) con caché de 60 s en la web y refresco cada 2 min en la
jornada actual; **filtro por cliente** en la cabecera (aplica a ejecutivo, pérdidas y tendencias);
**parte del día** para WhatsApp, **PDF ejecutivo** de una página y enlace copiable; cada tarjeta
lleva al módulo con el filtro.

## Archivos

- API: `modules/dashboard/dashboard-analisis.service.ts` (serieDias, kpi, ejecutivo, perdidas,
  tendencias, previsto, control, guardarSnapshot, historiaAlertas), `dashboard.controller.ts`,
  `dashboard.module.ts`, `dashboard.service.ts` (guarda el snapshot), `despacho/curva-merma.ts`.
- Base de datos: `packages/database/prisma/migrations/20261225000000_dashboard_snapshot`
  (aplicada en prod como SQL directo; `schema.prisma` → `DashboardSnapshot`).
- Web: `features/dashboard/Dashboard2.tsx` (ResumenEjecutivo, SeccionPerdidas, SeccionTendencias,
  SeccionPrevisto, SeccionControl, HistoriaAlertasNota, textoParteDelDia), `api.ts` (tipos y hooks),
  `AlertasCarrusel.tsx` (insignias de historia), `DashboardPage.tsx` (filtro de cliente e integración).

Sin cambios en el Operativo.

## Notas

- El rendimiento de desposte se calcula por OP (kg etiquetados ÷ kg de canal que entró por la OD,
  incluidas canales recibidas), agrupado por fecha de proceso de la OP; ronda el 98 % porque todas
  las piezas se etiquetan (incluidos hueso y sebo).
- El promedio de 30 días excluye días sin actividad (domingos y festivos no bajan la base).
- La historia de alertas empieza a acumular desde hoy (primer snapshot); las insignias "N.º día
  seguido" y "recurrente" cobran sentido a partir de la semana.
- Pendiente: metas por indicador (configurables) y comparación "ayer a esta misma hora" usando los
  snapshots intradía.
