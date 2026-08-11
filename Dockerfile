FROM node:24-slim AS build
WORKDIR /app

# better-sqlite3 (usado por el sincronizador de Calibre para leer
# metadata.db) es un módulo nativo. Si prebuild-install no encuentra un
# binario ya compilado para esta plataforma (por ejemplo arm64), npm cae a
# compilarlo desde código fuente con node-gyp, que necesita python3, make y
# g++ — node:24-slim no los trae. Se instalan solo en esta etapa de build;
# la imagen final (FROM node:24-slim de abajo) no los lleva.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./

# El catálogo de mensajes ANTES de `npm ci`, y no con el resto del código.
#
# `npm ci` dispara el script `prepare`, que corre `i18n:compilar`, que lee
# `project.inlang/settings.json` y `messages/`. Con el `COPY . .` después, esos
# ficheros todavía no están en la imagen y el build muere con
# «ENOENT: no such file or directory, open '/app/project.inlang/settings.json'».
#
# Son dos directorios chicos y que cambian poco, así que copiarlos acá no cuesta
# caché: el `npm ci` de abajo se sigue reutilizando mientras no toques un mensaje.
COPY project.inlang ./project.inlang
COPY messages ./messages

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

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/package.json ./

# Scripts operativos que se ejecutan con `docker compose exec web node
# --experimental-strip-types scripts/...`. No forman parte del build de
# SvelteKit, así que hay que copiarlos a mano.
#
# Va el directorio entero, no fichero por fichero: `scripts/usuarios.ts` llama
# a los servicios de `src/lib/server/admin/usuarios.ts` en vez de reimplementar
# la validación de alta y el hash de contraseña, y para eso necesita el hook de
# `scripts/lib/`, que reescribe la resolución de módulos (Node no infiere la
# extensión de un fichero ni el index de un directorio, a diferencia de Vite).
#
# Copiar un fichero suelto fue exactamente el error anterior: `usuarios.ts`
# llegaba a la imagen y su hook no, así que fallaba con ERR_MODULE_NOT_FOUND
# recién al ejecutarlo en el servidor.
COPY --from=build /app/scripts ./scripts

# El código de servidor en TypeScript, para que esos scripts puedan importar
# los servicios. El bundle de `build/` no sirve para eso: no expone módulos
# individuales. Node les quita los tipos al cargarlos.
COPY --from=build /app/src/lib ./src/lib

EXPOSE 3000
CMD ["node", "build"]
