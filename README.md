# BlockReads

El catálogo de una biblioteca de casa: los ebooks que ya están en Calibre y los
libros de papel que no están en ningún lado. Sabe dónde está cada copia, quién la
tiene prestada, quién la leyó y qué le pareció.

Corre en un servidor de casa, detrás de sesión. No hay nada público.

**Está pensado para una red local o privada** (una VPN como WireGuard o
Tailscale). No lo expongas directamente a internet.

![El inicio: lo que estás leyendo y lo que te recomendaron](docs/capturas/inicio.jpg)

![Explorar: las facetas y el índice de etiquetas](docs/capturas/explorar.jpg)

![La ficha de un libro, con su ebook, su ejemplar de papel y una reseña](docs/capturas/ficha.jpg)

Las capturas son de una instalación de demostración: libros de dominio público,
con datos y algunas portadas de [Internet Archive](https://archive.org) (las
demás son generadas), y personas inventadas. La interfaz está en castellano o en
inglés según quien mira: el castellano es el idioma de origen y el inglés la
traducción, y las dos están completas.

## Documentación

La guía de uso, con capturas de cada paso, y la página de instalación están en
[`web/`](web/): son páginas estáticas que se abren en el navegador desde
[`web/index.html`](web/index.html), sin servidor.

## Qué hace falta

- **Docker** y Docker Compose v2.28+.
- **Una biblioteca de Calibre** montada en solo lectura. La aplicación nunca le
  escribe: copia `metadata.db` a un temporal y abre la copia, porque Calibre-Web
  escribe sobre el original y leerlo en caliente puede capturar un estado a medio
  escribir.
- **Postgres 16+** con `pg_trgm`, `unaccent` y `vector`. El `docker-compose.yml`
  levanta uno con las tres.

Los ebooks se dan de alta al sincronizar con Calibre. Los libros de papel se
agregan escaneando el código de barras con la cámara del teléfono, importando un
CSV de Goodreads o StoryGraph, o a mano.

## Cómo arrancarlo

```bash
cp .env.example .env    # completa POSTGRES_PASSWORD, ORIGIN y CALIBRE_HOST_PATH
docker compose up -d
docker compose exec web node --experimental-strip-types scripts/aplicar-migraciones.ts
docker compose exec web node --experimental-strip-types scripts/crear-admin.ts \
  <nombre> <email> <contraseña>
```

Entra por la dirección que pusiste en `ORIGIN`; la aplicación escucha en el
puerto 3000. En **Admin → Sincronizar y mantener**, el botón **Sincronizar
ahora** da de alta tus ebooks. La primera vez tarda: en un catálogo de dos mil
libros, varios minutos. Hay que repetirlo cuando agregues libros a Calibre.

La contraseña necesita 8 caracteres como mínimo. No hay registro abierto: las
cuentas las crea un administrador. Con el correo configurado (`SMTP_*`), al dar de
alta puedes dejar la contraseña vacía: la persona recibe un enlace y la elige.

El resto de las variables —volúmenes, correo, enriquecimiento— está explicado en
[`.env.example`](.env.example).

El envío de ebooks por email se configura por SMTP; ver
[`docs/enviar-ebooks-por-correo.md`](docs/enviar-ebooks-por-correo.md).

## Para desarrollar

```bash
cp .env.example .env    # la sección 2; los valores de ejemplo sirven
npm install
npm run db:up           # Postgres de desarrollo, en Docker
npm run db:migrate
npm run dev

npx playwright install chromium    # una vez: el navegador de las pruebas
npm test                # unidad e integración
npm run test:e2e        # punta a punta, necesita un build
npm run check           # svelte-check
```

### De un commit a producción

```bash
npm run aceptacion             # instalación local con datos de ejemplo, en :3999
npm run aceptacion -- aprobar  # lo revisaste y está bien
npm run publicar -- v1.0.0     # pruebas, etiqueta, push y despliegue de ese commit
```

Aceptación corre el commit, no lo que tengas a medio editar, y su correo no sale
de tu máquina. Sus datos de partida son locales y no se versionan: pon en
`.datos/aceptacion/semilla/` un volcado `base.sql.gz` y una carpeta `biblioteca/`
de Calibre. `publicar` se niega si el commit no es el aprobado.

A GitHub llega solo lo publicado, y al subir `main` se publica la documentación
de [`web/`](web/) en GitHub Pages (con el repositorio público y Pages en modo
«GitHub Actions»).

Antes de reconstruir, cada despliegue respalda en el servidor la base, las listas
y los avatares (`scripts/respaldar.sh`, en `~/respaldos-lecturas`) y conserva
solo esa última copia. Para tener además una copia diaria, de la que se guardan
siete, en el `crontab` del servidor:

```cron
15 3 * * * cd $HOME/lecturas && bash scripts/respaldar.sh --etiqueta diario
```

Para que nada privado llegue al repositorio, `git config core.hooksPath
scripts/hooks` revisa cada commit y cada `git push`. Necesita la lista local
`docs/terminos-privados.local.json`, que no se versiona, con la forma
`{ "historial": ["mi-dominio.com", "…"], "arbol": [] }`.

## Las decisiones que lo definen

- **El catálogo se deriva de Calibre, en solo lectura.** No hay una segunda copia
  de la verdad: el sync compara huellas y salta lo que no cambió. En un catálogo
  de 2064 libros, la segunda corrida tarda 6 segundos y se salta 1854.
- **Un libro es tres cosas distintas**, y la diferencia importa en todas las
  pantallas: ver el glosario de abajo.
- **La aplicación entera vive detrás de sesión.** Solo `/entrar` es pública, y por
  eso el idioma no va en la URL: no hay nada que compartir a un tercero.
- **El idioma de origen es el castellano.** El inglés es la traducción, y los
  errores que van al registro están en inglés aunque la pantalla hable castellano.

## El glosario

Las cinco palabras que hay que tener claras para leer el código. Las tres
primeras se confunden entre sí y son cosas distintas:

| Castellano | Inglés | Qué es |
|---|---|---|
| obra | work | El libro como idea, con sus ediciones |
| edición | edition | Una publicación concreta de una obra |
| ejemplar | copy | La cosa que se tiene: un papel en un estante, o un archivo |
| localización | place | La casa, la oficina: dónde vive un grupo de sitios y de cuentas |
| sitio | shelf | El estante concreto dentro de una localización |

Y las demás: lectura (*read*) es una vuelta de alguien por un libro, préstamo
(*loan*), lista (*list*), reseña (*review*), nota (*note*), marca (*bookmark*)
son las del lector, y etiqueta (*tag*) son las de Calibre.

## Cómo se contribuye

**El código, los comentarios y los mensajes de commit están en castellano**, y así
se quedan. La interfaz usa **castellano neutro con tuteo**, sin voseo ni regionalismos, e
inglés.

Lo único que sorprende: **un mensaje nuevo se escribe primero en
`messages/es.json` y después en `en.json`.** No es una preferencia — `baseLocale`
es `es`, y `tests/unidad/mensajes-completos.test.ts` pone en rojo cualquier clave
que falte en un idioma o que quede sin usar.

Los comentarios explican **por qué**, no qué. Si un comentario dice lo que la
línea de abajo ya dice, sobra; si dice qué se midió, qué se intentó antes o qué
se rompe si se cambia, se queda.

## Licencia

[AGPL-3.0](LICENSE). Quien despliegue una versión modificada como servicio tiene
que publicar su código.
