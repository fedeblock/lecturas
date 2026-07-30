/**
 * Registra el hook de resolución de directorios. Se pasa con `--import`:
 *
 *   node --experimental-strip-types \
 *        --import ./scripts/lib/registrar-hooks.mjs scripts/usuarios.ts …
 *
 * Va en un fichero aparte porque `register()` tiene que correr en el hilo
 * principal, mientras el hook que registra corre en el suyo.
 */
import { register } from 'node:module';

register('./resolver-directorios.mjs', import.meta.url);
