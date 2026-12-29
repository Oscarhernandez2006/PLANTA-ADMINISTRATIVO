# Despliegue de SIGPRO Web (administrativo)

Repositorio: `https://github.com/Oscarhernandez2006/PLANTA-ADMINISTRATIVO`.

## Acceso de la rama QA

El ingreso usa únicamente la cédula y el PIN de la aplicación. La web QA es accesible
por HTTPS desde internet y debe usar exclusivamente una base y credenciales de prueba.
La API permanece privada y recibe el JWT en `Authorization`. `/healthz` permite
comprobar el contenedor sin requerir credenciales.

SIGPRO Web son **dos contenedores** construidos desde la raíz del monorepo:

| Servicio | Dockerfile | Puerto | Qué es |
| --- | --- | --- | --- |
| `sigpro-web-api` | `Dockerfile` | 3002 | API NestJS + Prisma (`/api/...`, `/api/health`) |
| `sigpro-web` | `Dockerfile.web` | 80 | React/Vite compilado y servido por nginx; reenvía `/api` a la API |

La **base de datos no se despliega aquí**: es la de producción que ya usan PLANTA (escritorio) y
SIGPRO Operativo. La API solo necesita `DATABASE_URL` apuntando a ella.

## Variables de entorno

| Variable | Servicio | Valor |
| --- | --- | --- |
| `DATABASE_URL` | api | `postgresql://usuario:clave@HOST:5432/frigorifico?schema=public`. En Dokploy, `HOST` es el nombre del servicio de Postgres en la red de Dokploy. |
| `JWT_SECRET` | api | El **mismo** de PLANTA/Operativo si se quiere que los tokens sirvan entre sistemas; si no, `openssl rand -hex 48`. |
| `JWT_EXPIRES_IN` | api | `8h` |
| `SIGROUTE_API_TOKEN` | api | Token independiente de al menos 32 caracteres aleatorios; sin configurarlo la integración devuelve 503. |
| `SIESA_INVENTARIO_TOKEN` | api | Token de la API de inventario de SIESA (`apiconsulta.grupo-santacruz.com`) para *Liquidaciones → Cargar a SIESA*. Secreto; sin él solo se registra a mano el documento. |
| `SIESA_INVENTARIO_URL` | api | Opcional. Por defecto `https://apiconsulta.grupo-santacruz.com/inventario`. |
| `CORS_ORIGIN` | api | Vacío si la web llama a la API por el mismo origen (nginx). Si la API tiene su propio dominio: `https://sigpro.dominio.com`. |
| `API_PORT` | api | `3002` (ya viene en la imagen). |
| `API_UPSTREAM` | web | `http://sigpro-web-api:3002` (ya viene en la imagen). Cambiarlo si el servicio de la API se llama distinto. |
| `VITE_API_URL` | web (**build arg**) | Vacío (recomendado): la web usa `/api` del mismo origen. Solo se fija si la API vive en otro dominio. |

## Dokploy (recomendado, igual que PLANTA)

Crear **dos aplicaciones** en el mismo proyecto de Dokploy, las dos con el repositorio
`Oscarhernandez2006/PLANTA-ADMINISTRATIVO`, rama `main`, **Build Type: Dockerfile**:

1. **`sigpro-web-api`**
   - Dockerfile path: `Dockerfile` · Context: `.`
   - Environment: `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN=8h` (y `CORS_ORIGIN` solo si aplica).
   - No necesita dominio público (la web le habla por la red interna). Si se quiere exponer la
     API directa, dominio → puerto `3002`, path `/api`.
   - El nombre de la aplicación importa: nginx resuelve `sigpro-web-api`. Si se le pone otro
     nombre, fijar `API_UPSTREAM=http://<ese-nombre>:3002` en la aplicación web.
2. **`sigpro-web`**
   - Dockerfile path: `Dockerfile.web` · Context: `.`
   - Build args: `VITE_API_URL=` (vacío).
   - Environment: `API_UPSTREAM=http://sigpro-web-api:3002` (si la API se llama así, no hace falta).
   - Dominio: el público (p. ej. `sigpro.dominio.com`) → puerto `80`, HTTPS con Let's Encrypt.

Las dos aplicaciones deben estar en la misma red de Dokploy (`dokploy-network`, la de por
defecto) junto con el Postgres de producción. Deploy automático: activar el webhook de GitHub en
cada aplicación (o "Autodeploy") para que cada push a `main` reconstruya.

Comprobación tras el deploy:

```
curl -s https://sigpro.dominio.com/api/health
```

### Integración de órdenes de despacho

`GET /api/integraciones/v1/despachos` requiere `Authorization: Bearer <SIGROUTE_API_TOKEN>`.
Usar HTTPS, generar el token con `openssl rand -hex 32`, configurarlo como secreto en la API
y compartirlo por un canal seguro; no usar el JWT ni incluirlo en URLs o código.

Opcionalmente enviar **ambos** parámetros `desde` y `hasta` como ISO 8601 con zona horaria,
por ejemplo `desde=2026-12-10T23:00:00-05:00&hasta=2026-12-11T02:00:00-05:00`
(codificando el `+` si se usa una zona positiva). El filtro es por fecha y hora de creación:
inicio inclusivo, fin exclusivo; máximo 31 días. Sin parámetros usa el día calendario actual
de Bogotá. Órdenes anuladas se excluyen y se incluyen estados activos, inactivos y alistados.
La respuesta devuelve hasta 100 órdenes y `siguienteCursor`; para obtener la siguiente página
repetir el rango y enviar ese valor en `cursor`. Las listas de preórdenes contienen kilos
pedidos; los productos y canales despachados reflejan lo registrado, no kilos estimados.
Las órdenes nuevas pueden no tener aún productos o destino final. La API solo consulta datos;
la carga y el vínculo de clientes en SIGROUTE se implementarán allí posteriormente.

## docker compose (servidor sin Dokploy)

```
cp .env.example .env     # editar DATABASE_URL, JWT_SECRET, WEB_PORT
docker compose -f docker-compose.prod.yml --env-file .env up -d --build
```

La web queda en `http://servidor:WEB_PORT` (8080 por defecto) y proxya `/api` a la API en la red
`sigpro-web`. Poner Traefik/Caddy/nginx delante para HTTPS. Si Postgres corre en otro
contenedor del mismo host, conectar `sigpro-web-api` a esa red (`docker network connect <red>
sigpro-web-api`) y usar el nombre del contenedor en `DATABASE_URL`.

## Migraciones de base de datos (¡leer antes de desplegar!)

La base de producción **no tiene** la tabla `_prisma_migrations`: **nunca** ejecutar
`prisma migrate deploy` ni `migrate dev` contra ella (intentaría aplicar todas las migraciones
desde cero). Las imágenes no corren migraciones al arrancar. Cada migración nueva se aplica a
mano, solo con cambios aditivos, desde un equipo con acceso a la base:

```
cd packages/database
$env:DATABASE_URL = "postgresql://..."      # (PowerShell) o export DATABASE_URL=... en bash
npx prisma db execute --file prisma/migrations/<carpeta>/migration.sql --schema prisma/schema.prisma
```

Las migraciones de este repo se replican en PLANTA y SIGPRO Operativo (misma carpeta
`packages/database/prisma/migrations`) para que los tres esquemas coincidan.

## CI

`.github/workflows/ci.yml` corre en cada push/PR: instala dependencias, genera Prisma, hace
`tsc` de API y web, y **construye las dos imágenes Docker** (sin publicarlas). Si el workflow
está en verde, Dokploy va a poder construirlas.

## Copias de seguridad

La base la respalda el servidor Dokploy de PLANTA (`ops/` en el repo PLANTA: réplica en nube,
archivo WAL de 15 días y `restaurar-momento.sh`). SIGPRO Web no guarda archivos propios: todo
está en esa base.

## Acceso desde fuera de la planta

Ver `ops/cloudflare-tunnel/README.md`: un túnel de Cloudflare publica `sigpro.grupo-santacruz.com` en internet sin abrir puertos.
