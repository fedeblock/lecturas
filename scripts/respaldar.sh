#!/usr/bin/env bash
#
# Respalda lo que no se puede volver a generar: la base de datos, las imágenes de
# las listas y los avatares. Se corre EN EL SERVIDOR, desde la carpeta de la
# instalación.
#
#   bash scripts/respaldar.sh                        # etiqueta «manual»
#   bash scripts/respaldar.sh --etiqueta diario
#
#   RESPALDOS_DIR        dónde (por defecto ~/respaldos-lecturas)
#   RESPALDOS_CONSERVAR  cuántas copias de cada etiqueta (por defecto 7)
#
# Solo borra copias que haya creado él, y de la misma etiqueta. Cubre la base
# `lecturas`: si en ese Postgres hay otras, no van incluidas.
set -euo pipefail

DESTINO="${RESPALDOS_DIR:-$HOME/respaldos-lecturas}"
CONSERVAR="${RESPALDOS_CONSERVAR:-7}"
ETIQUETA=manual

fatal() { printf '✗ %s\n' "$1" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --etiqueta) ETIQUETA="${2:-}"; shift 2 ;;
    -h|--ayuda) sed -n '3,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) fatal "Argumento desconocido: $1" ;;
  esac
done
[[ "$ETIQUETA" =~ ^[a-z]+(-[a-z]+)*$ ]] || fatal 'La etiqueta es en minúsculas y guiones.'
[[ "$CONSERVAR" =~ ^[1-9][0-9]*$ ]] || fatal 'RESPALDOS_CONSERVAR tiene que ser 1 o más.'

# Los volcados llevan datos de las personas: solo para quien los crea.
umask 077
mkdir -p "$DESTINO"
NOMBRE="lecturas-$(date +%Y%m%d-%H%M%S)-$ETIQUETA"
PARCIAL="$DESTINO/.parcial-$NOMBRE"
mkdir "$PARCIAL"
trap 'rm -rf "$PARCIAL"' EXIT

# `</dev/null` en cada `exec`: sin eso docker lee la entrada estándar, y si el
# guion llega por ahí se traga lo que falta y todo termina en un falso «bien».
docker compose exec -T db pg_dump -U lecturas lecturas </dev/null | gzip > "$PARCIAL/base.sql.gz"
gzip -t "$PARCIAL/base.sql.gz"
docker compose exec -T web tar -C /datos -cf - listas </dev/null > "$PARCIAL/listas.tar"
docker compose exec -T web tar -C /datos -cf - avatares </dev/null > "$PARCIAL/avatares.tar"
# El nombre definitivo solo lo tiene una copia entera.
mv "$PARCIAL" "$DESTINO/$NOMBRE"

# Rotación: solo carpetas con el nombre que este guion pone, de esta etiqueta.
# La fecha va en el nombre, así que el orden alfabético es el cronológico.
ls -1 "$DESTINO" \
  | grep -E "^lecturas-[0-9]{8}-[0-9]{6}-$ETIQUETA\$" \
  | sort -r \
  | tail -n +"$((CONSERVAR + 1))" \
  | while IFS= read -r vieja; do rm -rf "${DESTINO:?}/$vieja"; done

echo "✓ Respaldo en $DESTINO/$NOMBRE"
