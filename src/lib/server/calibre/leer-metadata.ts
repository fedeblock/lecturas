import Database from 'better-sqlite3';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { LibroEntrante } from '../catalogo/resolver';

export type LibroCalibre = LibroEntrante & { calibreBookId: number; formatos: string[] };

// Calibre guarda los nombres de autor como "Apellido, Nombre", así que no se
// puede juntar la lista con group_concat(distinct ...) separada por comas:
// partiría cada nombre en dos. La subconsulta hace el DISTINCT primero (sobre
// una sola columna, que es lo único que SQLite permite) y concatena después
// con '|', un separador que no puede aparecer en un nombre.
//
// Con los autores resueltos así, el left join a books_authors_link/authors y
// el group by ya no hacen falta: cada columna es una subconsulta escalar.
const CONSULTA = `
  select
    b.id                                             as id,
    b.title                                          as titulo,
    (select group_concat(nombre, '|') from (
       select distinct a2.name as nombre
       from books_authors_link ba2
       join authors a2 on a2.id = ba2.author
       where ba2.book = b.id
       order by a2.name
     ))                                               as autores,
    (select l.lang_code from books_languages_link bl
       join languages l on l.id = bl.lang_code
      where bl.book = b.id limit 1)                  as idioma,
    (select i.val from identifiers i
      where i.book = b.id and i.type = 'isbn' limit 1) as isbn,
    (select c.text from comments c where c.book = b.id limit 1) as sinopsis,
    (select p.name from books_publishers_link bp
       join publishers p on p.id = bp.publisher
      where bp.book = b.id limit 1)                  as editorial,
    (select group_concat(distinct t.name) from books_tags_link bt
       join tags t on t.id = bt.tag where bt.book = b.id) as tags,
    (select group_concat(distinct d.format) from data d where d.book = b.id) as formatos
  from books b
  order by b.id
`;

/**
 * Lee la biblioteca de Calibre. Copia metadata.db a un temporal antes de
 * abrirla: Calibre-Web escribe sobre ese fichero, y leerlo en caliente puede
 * capturar un estado a medio escribir. La copia se borra al terminar.
 *
 * El fichero original NUNCA se abre en modo escritura.
 */
export function leerLibrosCalibre(rutaLibreria: string): LibroCalibre[] {
  const temporal = mkdtempSync(join(tmpdir(), 'lecturas-calibre-'));
  const copia = join(temporal, 'metadata.db');

  try {
    copyFileSync(join(rutaLibreria, 'metadata.db'), copia);
    const db = new Database(copia, { readonly: true });
    const filas = db.prepare(CONSULTA).all() as Record<string, string | number | null>[];
    db.close();

    return filas.map((f) => ({
      calibreBookId: Number(f.id),
      titulo: String(f.titulo ?? '').trim(),
      autores: String(f.autores ?? '').split('|').map((s) => s.trim()).filter(Boolean),
      idioma: String(f.idioma ?? 'spa'),
      isbn: f.isbn ? String(f.isbn) : null,
      editorial: f.editorial ? String(f.editorial) : null,
      sinopsis: f.sinopsis ? String(f.sinopsis) : null,
      // Los nombres de tag podrían en teoría contener una coma y partirse mal
      // aquí; se acepta como limitación conocida (no ocurre con etiquetas
      // típicas de Calibre).
      tags: f.tags ? String(f.tags).split(',').map((s) => s.trim()).filter(Boolean) : [],
      formatos: f.formatos ? String(f.formatos).split(',').map((s) => s.trim()).filter(Boolean) : [],
      fuente: 'calibre'
    }));
  } finally {
    rmSync(temporal, { recursive: true, force: true });
  }
}
