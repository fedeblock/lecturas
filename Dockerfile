FROM node:22-slim AS build
WORKDIR /app

# better-sqlite3 (usado por el sincronizador de Calibre para leer
# metadata.db) es un módulo nativo. Si prebuild-install no encuentra un
# binario ya compilado para esta plataforma (por ejemplo arm64), npm cae a
# compilarlo desde código fuente con node-gyp, que necesita python3, make y
# g++ — node:22-slim no los trae. Se instalan solo en esta etapa de build;
# la imagen final (FROM node:22-slim de abajo) no los lleva.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci
COPY . .

# `vite build` importa los módulos del servidor para el análisis de
# post-build de SvelteKit (detectar candidatos a prerenderizado), y
# src/lib/server/db/index.ts lanza en el nivel superior del módulo si
# DATABASE_URL no está definida. No hace falta una base de datos real
# durante el build — postgres() conecta de forma perezosa — así que un
# valor cualquiera alcanza para que el build no aborte. El valor real lo
# pone docker-compose.yml en tiempo de ejecución, en la imagen final.
RUN DATABASE_URL=postgres://build:build@localhost:5432/build npm run build \
  && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/package.json ./

# Scripts operativos que se ejecutan con `docker compose exec web node
# --experimental-strip-types scripts/...` — no forman parte del build de
# SvelteKit, así que hay que copiarlos a mano. Ambos son autocontenidos
# (solo importan paquetes de node_modules, nunca src/lib), así que no hace
# falta copiar nada más: un import relativo a src/ desde scripts/ fallaría
# en tiempo de ejecución (Node resuelve ES modules sin inferir extensión
# de archivo ni index de directorio, a diferencia de Vite/SvelteKit).
COPY --from=build /app/scripts/aplicar-migraciones.ts ./scripts/aplicar-migraciones.ts
COPY --from=build /app/scripts/crear-admin.ts ./scripts/crear-admin.ts

EXPOSE 3000
CMD ["node", "build"]
