/**
 * Hook de resolución que permite a los scripts de `scripts/` importar los
 * servicios de `src/lib` tal como están escritos.
 *
 * El problema: sin el bundler de Vite, Node resuelve los módulos ES de forma
 * estricta. No infiere la extensión de un fichero ni el `index` de un
 * directorio, y `src/lib` está escrito contando con las dos cosas —
 * `import { db } from '../db'` (directorio) y `export * from './auth'`
 * (fichero sin extensión). Sin este hook, lo primero falla con
 * ERR_UNSUPPORTED_DIR_IMPORT y lo segundo con ERR_MODULE_NOT_FOUND.
 *
 * La alternativa era duplicar la lógica en cada script con SQL a mano, que es
 * lo que hacía `crear-admin.ts`: dos copias de la validación de alta y dos
 * llamadas a argon2 con los parámetros repetidos, que es exactamente la clase
 * de duplicado que se desincroniza en silencio.
 *
 * Es un `.mjs` y no un `.ts` a propósito: los hooks corren en su propio hilo,
 * antes de que el stripping de tipos esté disponible para ellos.
 */

/** Los dos fallos que este hook sabe reintentar. */
const REINTENTABLES = new Set(['ERR_UNSUPPORTED_DIR_IMPORT', 'ERR_MODULE_NOT_FOUND']);

export async function resolve(especificador, contexto, siguiente) {
  try {
    return await siguiente(especificador, contexto);
  } catch (error) {
    if (!REINTENTABLES.has(error?.code)) throw error;
    // Solo se reescriben las rutas relativas del propio proyecto: un paquete
    // de node_modules que no existe tiene que seguir fallando como tal.
    if (!especificador.startsWith('.')) throw error;

    const base = especificador.endsWith('/') ? especificador.slice(0, -1) : especificador;

    // Primero como fichero (`./auth` → `./auth.ts`), después como directorio
    // (`../db` → `../db/index.ts`). Ese orden importa: si existieran los dos,
    // Vite prefiere el fichero, y este hook tiene que resolver igual que él.
    for (const candidato of [`${base}.ts`, `${base}/index.ts`]) {
      try {
        return await siguiente(candidato, contexto);
      } catch {
        // Se prueba el siguiente.
      }
    }
    throw error;
  }
}
