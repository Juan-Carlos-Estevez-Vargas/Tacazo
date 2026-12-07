# Imagen de la API o del servidor de partidas (el mismo Dockerfile para los dos):
#
#   docker build --build-arg SERVICIO=api -t tacazo-api .
#   docker build --build-arg SERVICIO=game-server -t tacazo-partidas .
#
# Las variables (DATABASE_URL, TACAZO_SECRETO, …) llegan al arrancar, nunca
# en la imagen. Ver docs/DESPLIEGUE.md.
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/game-server ./apps/game-server
RUN pnpm install --frozen-lockfile --filter @tacazo/api... --filter @tacazo/game-server...
RUN pnpm --filter @tacazo/core --filter @tacazo/api --filter @tacazo/game-server build
RUN pnpm install --frozen-lockfile --prod --filter @tacazo/api... --filter @tacazo/game-server...

FROM base
ARG SERVICIO=api
ENV NODE_ENV=production SERVICIO=${SERVICIO}
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/apps/${SERVICIO}
EXPOSE 3000 2567
CMD ["node", "dist/index.js"]
