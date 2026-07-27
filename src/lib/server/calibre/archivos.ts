import Database from 'better-sqlite3';
import { existsSync, copyFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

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

    const base = resolve(rutaLibreria);
    const candidata = resolve(base, fila.carpeta, `${fila.nombre}.${formato.toLowerCase()}`);

    // Defensa en profundidad: la ruta final debe seguir dentro de la biblioteca.
    // Capa 1: comprobación lexical (barata, rechaza los casos obvios)
    if (!candidata.startsWith(base + sep)) return null;

    if (!existsSync(candidata)) return null;

    // Capa 2: los enlaces simbólicos deben permanecer dentro de la biblioteca.
    // Un enlace simbólico dentro de la biblioteca podría apuntar fuera.
    // Resolvemos ambas rutas para verificar que el enlace simbólico sigue
    // apuntando a un archivo dentro de la biblioteca. Devolvemos la ruta
    // resuelta para cerrar la ventana de carrera: entre la validación y el
    // `createReadStream`, el enlace simbólico no puede ser intercambiado.
    let baseReal: string;
    try {
      baseReal = realpathSync(base);
    } catch {
      return null;
    }

    let candidataReal: string;
    try {
      candidataReal = realpathSync(candidata);
    } catch {
      return null;
    }

    if (!candidataReal.startsWith(baseReal + sep)) return null;

    return candidataReal;
  } finally {
    rmSync(temporal, { recursive: true, force: true });
  }
}
