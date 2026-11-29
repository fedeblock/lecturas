#!/usr/bin/env bash
#
# Sube la rama actual al servidor y la pone en marcha.
#
#   npm run deploy                 # comprueba, empuja, reconstruye, migra
#   npm run deploy -- --rapido     # sin check ni pruebas (para iterar)
#   npm run deploy -- --host otro  # otro destino ssh
#
# Es idempotente: se puede correr las veces que haga falta. No crea usuarios ni
# lanza el sync de Calibre — eso son decisiones, no pasos de despliegue.
set -euo pipefail

# `DEPLOY_HOST` sale del `.env` si está, porque ahí es donde vive el resto de la
# configuración de esta máquina y el `.env` no se publica. Lo que ya esté
# exportado en el entorno gana, y `--host` gana sobre todo.
#
# El `|| true` no es decorativo: con `set -e` y `pipefail`, un `.env` sin esa
# línea hace que `grep` salga con 1, y el script se muere ACÁ, en silencio,
# antes de imprimir nada. Sin él, esto funcionaba solo en la máquina donde el
# `.env` ya tenía el valor.
if [ -f .env ]; then
  DEL_ENV="$(grep -E '^DEPLOY_HOST=' .env | tail -1 | cut -d= -f2- || true)"
  DEPLOY_HOST="${DEPLOY_HOST:-$DEL_ENV}"
fi

HOST="${DEPLOY_HOST:-servidor}"
REMOTO_GIT="${DEPLOY_GIT:-~/repos/lecturas.git}"
DIR="${DEPLOY_DIR:-~/lecturas}"
RAPIDO=0

while [ $# -gt 0 ]; do
  case "$1" in
    --rapido) RAPIDO=1; shift ;;
    --host) HOST="$2"; shift 2 ;;
    --dir) DIR="$2"; shift 2 ;;
    -h|--ayuda) sed -n '3,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Argumento desconocido: $1" >&2; exit 1 ;;
  esac
done

paso() { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }
fatal() { printf '\033[31m✗ %s\033[0m\n' "$1" >&2; exit 1; }

RAMA=$(git rev-parse --abbrev-ref HEAD)
[ "$RAMA" = "HEAD" ] && fatal 'Estás en HEAD desprendido. Cambiá a una rama.'

# ---------------------------------------------------------------------------
paso "Comprobando el árbol de trabajo"
if [ -n "$(git status --porcelain)" ]; then
  git status --short
  fatal 'Hay cambios sin commitear. Commiteá o guardalos antes de desplegar.'
fi
echo "rama $RAMA en $(git rev-parse --short HEAD)"

# ---------------------------------------------------------------------------
if [ "$RAPIDO" -eq 0 ]; then
  paso "Tipos y pruebas"
  # Node 24: better-sqlite3 está compilado para la versión de .nvmrc, y bajo
  # Node 22 las pruebas de Calibre fallan con ERR_DLOPEN_FAILED.
  if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
    # shellcheck disable=SC1091
    . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" && nvm use >/dev/null 2>&1 || true
  fi
  echo "node $(node -v)"
  # La salida se guarda y no se descarta: hay pruebas que fallan una de cada
  # tantas corridas, y sin registro repetir el comando no dice cuál fue.
  REGISTRO=.cache/despliegue-pruebas.log
  mkdir -p .cache
  npm run check >"$REGISTRO" 2>&1 || fatal "svelte-check falló. La salida está en $REGISTRO"
  npm test >"$REGISTRO" 2>&1 || fatal "Las pruebas fallaron. La salida está en $REGISTRO"
  echo 'check y pruebas en verde'
else
  paso "Sin comprobar (--rapido)"
fi

# ---------------------------------------------------------------------------
paso "Preparando $HOST"
ssh "$HOST" "
  set -e
  if [ ! -d $REMOTO_GIT ]; then
    mkdir -p \$(dirname $REMOTO_GIT)
    git init --bare -q $REMOTO_GIT
    git --git-dir $REMOTO_GIT symbolic-ref HEAD refs/heads/$RAMA
    echo 'repo bare creado'
  fi
" || fatal "No pude preparar $HOST por ssh."

if ! git remote get-url "$HOST" >/dev/null 2>&1; then
  git remote add "$HOST" "ssh://$HOST/$(ssh "$HOST" "cd $REMOTO_GIT && pwd")"
  echo "remoto '$HOST' agregado"
fi

paso "Empujando $RAMA"
git push -q "$HOST" "$RAMA"
echo "empujado"

# ---------------------------------------------------------------------------
paso "Clonando o actualizando en $HOST"
ssh "$HOST" "
  set -e
  if [ ! -d $DIR ]; then
    git clone -q $REMOTO_GIT $DIR
    echo 'clonado en $DIR'
  fi
  cd $DIR
  git fetch -q origin
  git checkout -q $RAMA 2>/dev/null || git checkout -q -b $RAMA origin/$RAMA
  git reset --hard -q origin/$RAMA
  echo \"ahora en \$(git rev-parse --short HEAD)\"
"

# ---------------------------------------------------------------------------
paso "Comprobando el .env del servidor"
ssh "$HOST" "
  cd $DIR
  if [ ! -f .env ]; then
    echo 'FALTA .env — creando uno con contraseña al azar y ORIGIN por LAN'
    PASS=\$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)
    printf 'POSTGRES_PASSWORD=%s\nDOMINIO=prueba.local\nORIGIN=http://$HOST:3000\n' \"\$PASS\" > .env
    chmod 600 .env
  fi
  # ORIGIN tiene que coincidir con la URL por la que se entra DE VERDAD: si no,
  # el login falla con 403 por comprobación de origen cruzado. Y su esquema
  # decide si la cookie de sesión lleva Secure — con https, un acceso por HTTP
  # plano descarta la cookie en silencio y el login parece no hacer nada.
  grep -q '^ORIGIN=' .env || echo 'AVISO: no hay ORIGIN en .env; se usará https://libros.\$DOMINIO'
  # No volcar .env: un secreto puede estar en una URL o en una variable nueva.
  echo 'Archivo .env configurado; valores privados omitidos.'
"

# ---------------------------------------------------------------------------
# ANTES de reconstruir y migrar: es la copia a la que se vuelve si algo sale mal.
# En una instalación nueva todavía no hay nada que respaldar. Si el respaldo
# falla, el despliegue se corta acá, con lo anterior todavía sirviendo.
paso "Respaldo previo"
ssh "$HOST" "
  set -e
  cd $DIR
  if [ \"\$(docker compose ps --status running --services | grep -cxE 'db|web')\" = 2 ]; then
    # Una sola copia previa: cada despliegue reemplaza la del anterior.
    RESPALDOS_CONSERVAR=1 bash scripts/respaldar.sh --etiqueta antes-despliegue
  else
    echo 'sin instalación en marcha: nada que respaldar'
  fi
" || fatal 'El respaldo previo falló: no se desplegó.'

# ---------------------------------------------------------------------------
paso "Construyendo y levantando"
ssh "$HOST" "cd $DIR && docker compose up -d --build" 2>&1 | grep -Ev '^#[0-9]+ ' | tail -12

paso "Fundiendo lecturas abiertas duplicadas"
# ANTES de migrar, y no por prolijidad: `0028_lectura-abierta-unica` crea un
# índice único sobre las lecturas ABIERTAS de cada (usuario, edición), y si
# alguien tuviera dos abiertas del mismo libro la migración fallaría y el
# despliegue se cortaría a la mitad, con la imagen nueva ya sirviendo.
#
# `--solo-abiertas` es lo que lo hace seguro como paso fijo: funde ÚNICAMENTE
# las abiertas y no mira las cerradas. La fusión completa NO puede ir acá — una
# relectura legítima también son dos filas, y fundirla borraría la vuelta
# anterior que «Releer» promete guardar. Esa limpieza es manual y de una vez:
#   docker compose exec web node --experimental-strip-types \
#     scripts/reparar-lecturas-duplicadas.ts            # revisión
#     scripts/reparar-lecturas-duplicadas.ts --aplicar  # después de mirarla
ssh "$HOST" "cd $DIR && docker compose exec -T web node --experimental-strip-types scripts/reparar-lecturas-duplicadas.ts --solo-abiertas --aplicar"

paso "Migraciones"
# El migrador de Drizzle solo aplica las que faltan: es seguro repetirlo.
ssh "$HOST" "cd $DIR && docker compose exec -T web node --experimental-strip-types scripts/aplicar-migraciones.ts"

# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# Solo AVISA, y sin sudo. No lo arregla acá por dos razones: un deploy que
# cambia units de systemd por su cuenta es una sorpresa desagradable, y `sudo`
# pide contraseña — cortaría a mitad un comando que se corre seguido. La
# aplicación funciona igual con el arranque mal configurado; el precio se paga
# en el siguiente reinicio, así que un aviso basta y no debe fallar.
paso "Comprobando que el servidor sobreviva un corte"
ssh "$HOST" "
  falta=''
  [ \"\$(systemctl is-enabled tailscaled 2>/dev/null)\" = enabled ] || falta=\"\$falta tailscaled-no-habilitado\"
  systemctl show docker.service -p RequiresMountsFor --value 2>/dev/null | grep -q /mnt \
    || falta=\"\$falta docker-no-espera-al-montaje\"
  if [ -n \"\$falta\" ]; then
    printf '\033[33m  ⚠ arranque frágil:%s\033[0m\n' \"\$falta\"
    echo '    Tras un reinicio la app puede no volver sola. Se arregla con:'
    echo '    npm run preparar-servidor'
  else
    echo 'el arranque vuelve solo'
  fi
"

paso "Verificando"
ssh "$HOST" "
  cd $DIR
  docker compose ps --format '{{.Name}}  {{.Status}}'
  echo
  ORIGEN=\$(grep '^ORIGIN=' .env | cut -d= -f2- || echo 'http://localhost:3000')
  CODIGO=\$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 http://localhost:3000/entrar || echo 000)
  echo \"GET /entrar -> HTTP \$CODIGO\"
  [ \"\$CODIGO\" = '200' ] || { echo 'La aplicación no responde 200 en /entrar'; exit 1; }
  echo \"Entrá por: \$ORIGEN\"
"

printf '\n\033[32m✓ Desplegado %s (%s) en %s\033[0m\n' "$RAMA" "$(git rev-parse --short HEAD)" "$HOST"
echo 'Cuentas: npm run usuarios -- listar'
