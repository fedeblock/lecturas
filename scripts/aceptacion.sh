#!/usr/bin/env bash
#
# Aceptación: una instalación local, con datos de ejemplo, que corre un commit
# concreto y no lo que haya a medio editar.
#
#   npm run aceptacion                 # monta el commit actual
#   npm run aceptacion -- <commit>     # monta otro
#   npm run aceptacion -- reiniciar    # monta el actual y vuelve a los datos de la semilla
#   npm run aceptacion -- aprobar      # el commit montado queda aprobado para publicar
#   npm run aceptacion -- estado
#   npm run aceptacion -- parar
#
# Todo lo suyo vive en .datos/aceptacion (ignorado por git):
#   semilla/base.sql.gz, semilla/biblioteca/, semilla/volumenes/{listas,avatares,portadas-externas}/
#
# El correo va a un buzón local (http://localhost:8025): de acá no sale nada.
set -euo pipefail

RAIZ="$(git rev-parse --show-toplevel)"
cd "$RAIZ"
DIR="${ACEPTACION_DIR:-$RAIZ/.datos/aceptacion}"
SEMILLA="$DIR/semilla"
CODIGO="$DIR/codigo"
PROYECTO=lecturas-aceptacion
URL=http://localhost:3999

fatal() { printf '✗ %s\n' "$1" >&2; exit 1; }
paso() { printf '\n▸ %s\n' "$1"; }

# El entorno se vacía a propósito: una variable exportada en tu terminal —una
# clave, un SMTP de verdad— ganaría sobre la del fichero y llegaría al
# contenedor.
compose() {
  env -i PATH="$PATH" HOME="$HOME" docker compose -p "$PROYECTO" \
    --project-directory "$CODIGO" --env-file "$DIR/entorno" \
    -f "$CODIGO/docker-compose.yml" -f "$RAIZ/docker/aceptacion.yml" "$@"
}

exportar() {
  paso "Exportando $(git log -1 --format='%h %s' "$1")"
  # `git archive` saca exactamente lo versionado en ese commit: ni .env, ni
  # cambios sin commitear, ni nada de lo ignorado.
  rm -rf "$CODIGO.nuevo"
  mkdir -p "$CODIGO.nuevo"
  git archive "$1" | tar -x -C "$CODIGO.nuevo"
  rm -rf "$CODIGO"
  mv "$CODIGO.nuevo" "$CODIGO"
  printf 'POSTGRES_PASSWORD=aceptacion\nCALIBRE_HOST_PATH=%s\nORIGIN=%s\n' \
    "$SEMILLA/biblioteca" "$URL" > "$DIR/entorno"
}

esperar_base() {
  for _ in $(seq 1 60); do
    compose exec -T db pg_isready -q -U lecturas >/dev/null 2>&1 && return 0
    sleep 2
  done
  fatal 'La base no respondió.'
}

montar() {
  local commit="$1" reiniciar="$2"
  [ -f "$SEMILLA/base.sql.gz" ] && [ -d "$SEMILLA/biblioteca" ] \
    || fatal "Falta la semilla en $SEMILLA (base.sql.gz y biblioteca/)."

  rm -f "$DIR/cargado"
  exportar "$commit"

  if [ "$reiniciar" = 1 ]; then
    paso 'Borrando los datos de aceptación'
    compose down -v --remove-orphans
  fi

  paso 'Base de datos'
  compose up -d db
  esperar_base
  local tablas
  tablas="$(compose exec -T db psql -U lecturas -d lecturas -Atc \
    "select count(*) from information_schema.tables where table_schema = 'public'")"
  local nueva=0
  if [ "$tablas" = 0 ]; then
    nueva=1
    gunzip -c "$SEMILLA/base.sql.gz" \
      | compose exec -T db psql -q -U lecturas -d lecturas -v ON_ERROR_STOP=1 >/dev/null
    echo 'datos de la semilla cargados'
  fi

  paso 'Construyendo y levantando'
  compose up -d --build

  if [ "$nueva" = 1 ]; then
    for volumen in listas avatares portadas-externas; do
      [ -d "$SEMILLA/volumenes/$volumen" ] || continue
      local destino="/datos/$volumen"
      [ "$volumen" = portadas-externas ] && destino=/cache/portadas-externas
      compose cp "$SEMILLA/volumenes/$volumen/." "web:$destino/"
    done
  fi

  paso 'Migraciones'
  compose exec -T web node --experimental-strip-types scripts/aplicar-migraciones.ts

  paso 'Comprobando'
  local codigo
  codigo="$(curl -sS -o /dev/null -w '%{http_code}' --retry 30 --retry-delay 2 --retry-all-errors \
    --max-time 10 "$URL/entrar" || echo 000)"
  [ "$codigo" = 200 ] || fatal "La aplicación no responde 200 en $URL/entrar (dio $codigo)."

  git rev-parse "$commit" > "$DIR/cargado"
  printf '\n✓ En aceptación: %s\n  %s  ·  correo: http://localhost:8025\n  Si está bien: npm run aceptacion -- aprobar\n' \
    "$(git log -1 --format='%h %s' "$commit")" "$URL"
}

resolver() { git rev-parse --verify -q "$1^{commit}" || fatal "No existe el commit «$1»."; }

case "${1:-montar}" in
  montar) montar "$(resolver HEAD)" 0 ;;
  reiniciar) montar "$(resolver HEAD)" 1 ;;
  aprobar)
    [ -f "$DIR/cargado" ] || fatal 'No hay nada montado en aceptación: corre antes npm run aceptacion.'
    cp "$DIR/cargado" "$DIR/aprobado"
    echo "✓ Aprobado: $(cut -c1-7 "$DIR/aprobado")"
    ;;
  estado)
    echo "montado:  $([ -f "$DIR/cargado" ] && cut -c1-7 "$DIR/cargado" || echo ninguno)"
    echo "aprobado: $([ -f "$DIR/aprobado" ] && cut -c1-7 "$DIR/aprobado" || echo ninguno)"
    echo "actual:   $(git rev-parse --short HEAD)"
    ;;
  parar)
    [ -d "$CODIGO" ] || fatal 'Aceptación no está montada.'
    compose stop
    ;;
  -h|--ayuda) sed -n '3,17p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) montar "$(resolver "$1")" 0 ;;
esac
