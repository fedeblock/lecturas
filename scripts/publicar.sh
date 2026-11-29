#!/usr/bin/env bash
#
# Publica el commit aprobado en aceptación y lo despliega.
#
#   npm run publicar -- v1.0.0
#   npm run publicar -- v1.0.0 --sin-desplegar
#
# Exige estar en main, sin cambios pendientes, y que el commit actual sea el que
# aprobaste (npm run aceptacion -- aprobar). Corre las pruebas, etiqueta, sube
# main y la etiqueta al remoto público y despliega ese mismo commit.
#
# No cambia la visibilidad del repositorio: hacerlo público es un paso aparte y
# a mano.
set -euo pipefail

RAIZ="$(git rev-parse --show-toplevel)"
cd "$RAIZ"
DIR="${ACEPTACION_DIR:-$RAIZ/.datos/aceptacion}"
REMOTO="${PUBLICAR_REMOTO:-github}"
PRUEBAS="${PUBLICAR_PRUEBAS:-npm run check && npm test}"

fatal() { printf '✗ %s\n' "$1" >&2; exit 1; }
paso() { printf '\n▸ %s\n' "$1"; }

VERSION=''
DESPLEGAR=1
for arg in "$@"; do
  case "$arg" in
    --sin-desplegar) DESPLEGAR=0 ;;
    -h|--ayuda) sed -n '3,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) VERSION="$arg" ;;
  esac
done

[[ "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fatal 'Falta la versión, con la forma v1.2.3.'
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || fatal 'Solo se publica desde main.'
[ -z "$(git status --porcelain)" ] || fatal 'Hay cambios sin commitear.'

ACTUAL="$(git rev-parse HEAD)"
APROBADO="$([ -f "$DIR/aprobado" ] && cat "$DIR/aprobado" || true)"
[ "$APROBADO" = "$ACTUAL" ] || fatal "Este commit no pasó por aceptación (aprobado: ${APROBADO:0:7}).
  Móntalo con npm run aceptacion, revísalo y corre npm run aceptacion -- aprobar."

if git rev-parse -q --verify "refs/tags/$VERSION" >/dev/null; then
  [ "$(git rev-parse "$VERSION^{commit}")" = "$ACTUAL" ] \
    || fatal "La versión $VERSION ya existe y apunta a otro commit."
fi
git remote get-url "$REMOTO" >/dev/null 2>&1 || fatal "No existe el remoto «$REMOTO»."

paso 'Pruebas'
bash -c "$PRUEBAS" || fatal 'Las pruebas fallaron: no se publicó nada.'

paso "Publicando $VERSION"
git rev-parse -q --verify "refs/tags/$VERSION" >/dev/null || git tag -a "$VERSION" -m "$VERSION"
git push -q --atomic "$REMOTO" main "refs/tags/$VERSION"
echo "subido a $REMOTO"

if [ "$DESPLEGAR" = 1 ]; then
  paso 'Desplegando el mismo commit'
  # Las pruebas ya corrieron sobre este árbol, arriba.
  bash scripts/desplegar.sh --rapido
fi

printf '\n✓ Publicado %s (%s)\n' "$VERSION" "${ACTUAL:0:7}"
