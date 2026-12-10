# SIGPRO Web desde fuera de la planta (Cloudflare Tunnel)

Hoy `sigpro.grupo-santacruz.com` resuelve a la IP privada del servidor (`192.168.1.249`), así que
solo se ve desde la LAN. Con un **túnel de Cloudflare** el servidor abre una conexión saliente
hacia Cloudflare y Cloudflare entrega las visitas de internet por ese túnel: no se abre ningún
puerto en el router, no hace falta IP pública fija y el HTTPS público lo pone Cloudflare.

```
internet ──https──▶ Cloudflare ──túnel──▶ cloudflared (servidor) ──http──▶ dokploy-traefik:80 ──▶ sigproweb
```

Solo se publica **SIGPRO Web** (`sigpro.grupo-santacruz.com`). La API de estaciones y terminales
(`operativo.grupo-santacruz.com`) y Dokploy se quedan en la LAN.

## 1. Crear el túnel (Cloudflare, 5 minutos)

1. <https://one.dash.cloudflare.com> → la cuenta de `grupo-santacruz.com` → **Networks → Tunnels →
   Create a tunnel → Cloudflared** → nombre `sigpro-planta` → Save.
2. En **Install and run a connector** elige *Docker* y copia **solo el token** (lo que va después
   de `--token`, empieza por `eyJ…`). No ejecutes el comando: lo corre Dokploy.
3. Pestaña **Public Hostname → Add a public hostname**:
   - Subdomain `sigpro` · Domain `grupo-santacruz.com`
   - Service: Type **HTTP** · URL `dokploy-traefik:80`
   - *Additional application settings → HTTP Settings → HTTP Host Header*: `sigpro.grupo-santacruz.com`
   - Save hostname. Cloudflare crea/reemplaza el registro DNS `sigpro` como CNAME al túnel
     (**nube naranja**). Si avisa que ya existe el registro A `192.168.1.249`, acepta reemplazarlo.

## 2. Levantar cloudflared en Dokploy

1. Dokploy → proyecto *Planta de software* → **Create Service → Compose** → nombre `cloudflared`.
2. Provider: *Git* → repo `Oscarhernandez2006/PLANTA-ADMINISTRATIVO`, rama `main`,
   **Compose path** `ops/cloudflare-tunnel/docker-compose.yml`.
3. **Environment**: `TUNNEL_TOKEN=eyJ…` (el token del paso 1.2).
4. **Deploy**. En Cloudflare el túnel pasa a **Healthy** en menos de un minuto.

Alternativa sin Dokploy (SSH al servidor):

```bash
docker run -d --name sigpro-cloudflared --restart unless-stopped --network dokploy-network \
  cloudflare/cloudflared:latest tunnel --no-autoupdate run --token eyJ…
```

## 3. Dentro de la planta

Al cambiar el DNS a Cloudflare, los PCs de la planta también salen por internet para llegar a
`sigpro.grupo-santacruz.com` (funciona, pero da la vuelta). Para que sigan entrando directo:

- **Opción simple**: en el router/DNS interno de la planta (o en el `hosts` de los PCs que lo usan
  mucho) fijar `sigpro.grupo-santacruz.com → 192.168.1.249`. Traefik tiene el certificado Let's
  Encrypt del dominio, así que el candado sigue en verde.
- Si no se puede, no pasa nada: todo entra por el túnel.

`operativo.grupo-santacruz.com` no se toca: sigue como registro A a `192.168.1.249` (nube gris).

## 4. Quién puede entrar (recomendado)

Sin nada más, cualquiera en internet llega a la pantalla de ingreso de SIGPRO Web (que ya pide
cédula y PIN). Para añadir una segunda puerta:

Zero Trust → **Access → Applications → Add an application → Self-hosted** → dominio
`sigpro.grupo-santacruz.com` → política *Allow* con **Emails ending in** `@carnessantacruz.co` (o
la lista de correos concretos). Cloudflare pide un código al correo antes de mostrar SIGPRO; los
PCs de la planta que entran por la IP local no pasan por ahí.

## 5. Comprobar

- Desde el celular con datos (sin Wi-Fi de la planta): `https://sigpro.grupo-santacruz.com`.
- Estado del túnel: Zero Trust → Networks → Tunnels (*Healthy*) o `docker logs sigpro-cloudflared`.

## Qué queda igual

- Traefik, los certificados Let's Encrypt y las apps de Dokploy no cambian.
- La API de SIGPRO Web la sirve nginx desde el mismo origen (`/api`), así que el túnel también la
  cubre; no hay CORS que configurar.
- Las estaciones (SIGPRO Operativo) y las terminales siguen hablando con
  `operativo.grupo-santacruz.com` por la LAN.
