import Database from 'better-sqlite3';
import { existsSync, copyFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

/**
 * Resuelve una ruta relativa dentro de la biblioteca de Calibre y devuelve su
 * ruta real, o `null` si se sale de la biblioteca o no existe.
 *
 * Dos capas, y las dos hacen falta:
 *
 * 1. Comprobación lexical (`resolve` + `startsWith`): barata, rechaza los
 *    `../` obvios. No protege contra enlaces simbólicos.
 * 2. Resolución de enlaces simbólicos: un enlace *dentro* de la biblioteca
 *    puede apuntar fuera. Se valida que la ruta **real** siga dentro.
 *
 * Devuelve la ruta ya resuelta, no la aparente, para cerrar la ventana de
 * carrera: entre la validación y la lectura, el enlace no puede ser cambiado.
 */
export function resolverDentroDeBiblioteca(
  rutaLibreria: string,
  relativa: string
): string | null {
  const base = resolve(rutaLibreria);
  const candidata = resolve(base, relativa);

  if (!candidata.startsWith(base + sep)) return null;
  if (!existsSync(candidata)) return null;

  let baseReal: string;
  let candidataReal: string;
  try {
    baseReal = realpathSync(base);
    candidataReal = realpathSync(candidata);
  } catch {
    return null;
  }

  return candidataReal.startsWith(baseReal + sep) ? candidataReal : null;
}

/**
 * El nombre del fichero que se entrega: `${titulo}.${extension}` sin los
 * caracteres que rompen un encabezado `Content-Disposition` ni un sistema de
 * ficheros, y sin saltos de línea que pudieran inyectarse en un encabezado.
 *
 * Lo usan la descarga y el envío por email, así que vive acá y no duplicado:
 * son dos caminos que llevan el mismo nombre al mismo lugar.
 */
export function nombreFichero(titulo: string, extension: string) {
  return `${titulo}.${extension}`.replace(/[/\\?%*:|"<>]/g, '-').replace(/[\r\n]/g, '');
}

/**
 * Localiza el fichero de un formato concreto dentro de la biblioteca de
 * Calibre. Devuelve null si no existe.
 *
 * El formato llega desde la URL, así que se valida contra una lista blanca de
 * caracteres y además se comprueba que la ruta resultante siga dentro de la
 * biblioteca. Sin esa segunda comprobación, un formato como '../../etc/passwd'
 * serviría cualquier fichero del servidor.
 *
 * La comprobación lexical (resolve() + startsWith()) rechaza la mayoría de
 * intentos, pero no protege contra enlaces simbólicos que apuntan fuera de la
 * biblioteca. Por eso resolvemos también los enlaces simbólicos: validamos
 * que la ruta *real* sigue dentro de la biblioteca, no solo la aparente.
 */
export async function rutaEbook(
  rutaLibreria: string,
  calibreBookId: number,
  formato: string
): Promise<string | null> {
  if (!/^[a-zA-Z0-9_]{1,16}$/.test(formato)) return null;

  const temporal = mkdtempSync(join(tmpdir(), 'lecturas-dl-'));
  const copia = join(temporal, 'metadata.db');

  try {
    copyFileSync(join(rutaLibreria, 'metadata.db'), copia);
    const db = new Database(copia, { readonly: true });
    const fila = db.prepare(`
      select b.path as carpeta, d.name as nombre
      from data d join books b on b.id = d.book
      where d.book = ? and upper(d.format) = upper(?)
      limit 1
    `).get(calibreBookId, formato) as { carpeta: string; nombre: string } | undefined;
    db.close();

    if (!fila) return null;

    return resolverDentroDeBiblioteca(
      rutaLibreria,
      join(fila.carpeta, `${fila.nombre}.${formato.toLowerCase()}`)
    );
  } finally {
    rmSync(temporal, { recursive: true, force: true });
  }
}
