# BlockReads

El catálogo de una biblioteca de casa: los ebooks que ya están en Calibre y los
libros de papel que no están en ningún lado. Sabe dónde está cada copia, quién la
tiene prestada, quién la leyó y qué le pareció.

Corre en un servidor de casa, detrás de sesión. No hay nada público.

![Explorar, con las siete facetas y el índice de etiquetas](docs/capturas/explorar.jpg)

La captura es de una instalación real, con sus 1869 libros. Está en inglés porque
la interfaz sigue el idioma de quien mira: el castellano es el idioma de origen y
el inglés la traducción, y las dos están completas.

## Qué hace falta

- **Docker** y Docker Compose v2.28+.
- **Una biblioteca de Calibre** montada en solo lectura. La aplicación nunca le
  escribe: copia `metadata.db` a un temporal y abre la copia, porque Calibre-Web
  escribe sobre el original y leerlo en caliente puede capturar un estado a medio
  escribir.
- **Postgres 16+** con `pg_trgm`, `unaccent` y `vector`. El `docker-compose.yml`
  levanta uno con las tres.

Los ebooks se dan de alta solos desde Calibre. Los libros de papel se agregan
escaneando el código de barras con la cámara del teléfono, importando un CSV de
Goodreads o StoryGraph, o a mano.

## Cómo arrancarlo

```bash
cp .env.example .env    # y editarlo: al menos CALIBRE_LIBRARY_PATH y SESSION_SECRET
docker compose up -d
docker compose exec web node --experimental-strip-types scripts/aplicar-migraciones.ts
docker compose exec web node --experimental-strip-types scripts/crear-admin.ts \
  <nombre> <email> <contraseña>
```

No hay registro abierto: las cuentas las crea un administrador.

La guía completa —volúmenes, HTTPS por Tailscale, respaldos, el cron nocturno—
está en [`docs/despliegue.md`](docs/despliegue.md), y es la bitácora de un
despliegue real: los tiempos que dice están medidos, con la máquina en la que se
midieron.

El envío de ebooks por email se configura por SMTP; ver
[`docs/enviar-ebooks-por-correo.md`](docs/enviar-ebooks-por-correo.md).

## Para desarrollar

```bash
npm install
npm run db:up           # Postgres de desarrollo, en Docker
npm run db:migrate
npm run dev

npm test                # unidad e integración
npm run test:e2e        # punta a punta, necesita un build
npm run check           # svelte-check
```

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

Cada decisión grande tiene su documento en
[`docs/superpowers/specs/`](docs/superpowers/specs/), con lo que se midió antes y
lo que se descartó. El sistema de diseño está en
[`docs/sistema-de-diseno.md`](docs/sistema-de-diseno.md) — por qué la aplicación
se ve como se ve— y su kit de componentes en
[`docs/sistema-de-diseno-kit.md`](docs/sistema-de-diseno-kit.md).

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
inglés. Esta pauta prevalece sobre las indicaciones lingüísticas de los planes
históricos.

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
