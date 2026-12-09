# Imagen de la API (NestJS + Prisma) de SIGPRO Web (administrativo), para Dokploy o docker compose.
# Contexto de build: raíz del monorepo  ->  docker build -f Dockerfile .
# El frontend se construye aparte con Dockerfile.web.
FROM node:20-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Misma versión que declara package.json ("packageManager"): pnpm-workspace.yaml usa opciones
# de pnpm 11 (allowBuilds) para que Prisma y esbuild compilen sus binarios al instalar.
RUN npm install -g pnpm@11.25.0

WORKDIR /app

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json .npmrc tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/database/package.json packages/database/
COPY packages/shared/package.json packages/shared/

# Solo la API y sus dependencias de workspace (evita descargar Vite, React, etc.).
RUN pnpm install --frozen-lockfile --filter "@sigpro-web/api..."

COPY packages/database packages/database
COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @sigpro-web/database generate \
  && pnpm --filter @sigpro-web/shared build \
  && pnpm --filter @sigpro-web/api build

ENV NODE_ENV=production
ENV API_PORT=3002
EXPOSE 3002

# Dokploy/compose reinician el contenedor si /api/health deja de responder.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.API_PORT || 3002) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

WORKDIR /app/apps/api
CMD ["node", "dist/main.js"]