/**
 * El arranque de todo script y del cron. Se pasa con `--import`:
 *
 *   node --experimental-strip-types \
 *        --import ./scripts/lib/registrar-hooks.mjs scripts/usuarios.ts …
 *
 * Hace dos cosas, y las dos tienen que pasar ANTES de que se cargue nada del
 * proyecto:
 *
 *  1. Registra el hook que enseña a Node a resolver los imports como los
 *     escribe `src/lib` —extensión que falta, directorio con `index`, alias
 *     `$lib`—. Va en un fichero aparte porque `register()` tiene que correr en
 *     el hilo principal, mientras el hook que registra corre en el suyo.
 *
 *  2. Pone el idioma en inglés, para que el REGISTRO salga en inglés aunque el
 *     idioma de origen de la aplicación sea el castellano. El porqué está
 *     escrito en `log-en-ingles.mjs`.
 *
 * Los dos en el mismo `--import` a propósito: la línea de cron está escrita en
 * `docs/despliegue.md` y en el crontab de cada instalación, y sumar un
 * `--import` obligaría a editar los dos.
 */
import { register } from 'node:module';

register('./resolver-directorios.mjs', import.meta.url);

// Después de registrar el hook: este import es relativo y con extensión, así que
// no lo necesita, pero el orden deja claro qué depende de qué.
await import('./log-en-ingles.mjs');
