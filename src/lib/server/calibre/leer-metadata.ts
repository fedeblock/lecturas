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

// Las entidades nombradas que aparecen de verdad en la biblioteca (medidas
// sobre las 2001 sinopsis reales) más las cuatro que cualquier escapado
// produce. Una entidad que no esté acá se deja tal cual: es preferible que
// se vea "&euro;" a inventar un carácter.
const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  // El espacio duro se convierte en espacio normal a propósito: guardarlo
  // como U+00A0 haría que el colapso de espacios de abajo lo dejara pasar y
  // que un copiar/pegar de la ficha arrastrara un carácter invisible.
  nbsp: ' ',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  mdash: '—', ndash: '–', hellip: '…'
};

// Un solo `replace` con función, no una cadena de reemplazos: encadenarlos
// decodifica dos veces ("&amp;lt;" acabaría siendo "<" en vez de "&lt;").
function decodificarEntidades(texto: string): string {
  return texto.replace(/&(#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);/g, (todo, cuerpo: string) => {
    if (cuerpo[0] === '#') {
      const punto = cuerpo[1] === 'x' || cuerpo[1] === 'X'
        ? Number.parseInt(cuerpo.slice(2), 16)
        : Number.parseInt(cuerpo.slice(1), 10);
      // Los puntos de código inválidos (fuera de rango o sustitutos sueltos)
      // harían reventar fromCodePoint: se deja la entidad tal cual.
      if (!Number.isInteger(punto) || punto < 1 || punto > 0x10ffff) return todo;
      if (punto >= 0xd800 && punto <= 0xdfff) return todo;
      return String.fromCodePoint(punto);
    }
    return ENTIDADES[cuerpo.toLowerCase()] ?? todo;
  });
}

/**
 * Convierte una sinopsis de Calibre a texto plano conservando los párrafos.
 *
 * 1031 de las 2001 sinopsis de la biblioteca real vienen con HTML (`<p>`,
 * `<i>`, `<br>`) y el resto en texto plano. La ficha las pinta con `{e.sinopsis}`,
 * que Svelte escapa, así que sin esta limpieza el lector ve las etiquetas.
 *
 * Se arregla al LEER y no al pintar: `{@html}` sobre metadatos que Calibre
 * pudo raspar de cualquier sitio abriría una superficie de XSS que una app
 * familiar no necesita, y limpiando acá el dato queda bien en todos lados
 * —búsqueda, exportaciones, futuras pantallas— y no solo en la ficha.
 *
 * No afecta al índice de búsqueda: el parser de Postgres ya descartaba las
 * etiquetas (`to_tsvector('espanol_sin_acentos','<p>El libro <i>Divergente</i></p>')`
 * da `'divergent' 'libr'`). Esto es limpieza del dato y presentación.
 *
 * Devuelve cadena vacía cuando no queda texto; quien la llama decide si eso
 * es `null` en la base.
 */
export function aTextoPlano(html: string): string {
  const conSaltos = html
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    // Los cierres de bloque son el final de un párrafo.
    .replace(/<\/(?:p|div|li|ul|ol|h[1-6]|blockquote|section|article|tr|table|pre)\s*>/gi, '\n')
    // …y estos tres abren uno: sin el salto de apertura, los 1635 `<li>` de
    // la biblioteca real quedarían pegados unos con otros en una sola línea.
    .replace(/<(?:li|hr|tr)\b[^>]*>/gi, '\n')
    // El resto de etiquetas se quita. Se exige una letra tras el `<` para no
    // comerse una comparación en prosa ("si a < b and c > d entonces"), que
    // un `<[^>]*>` borraría entera.
    .replace(/<\/?[a-zA-Z][^>]*>/g, '');

  return decodificarEntidades(conSaltos)
    // Espacios (ya sin  , que se decodificó a espacio normal) colapsados
    // sin tocar los saltos de línea.
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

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
      // `|| null`, no la cadena vacía: una sinopsis que era solo etiquetas
      // (`<p></p>`) tiene que quedar indistinguible de "Calibre no trae
      // sinopsis", o el sync la vería distinta de la guardada en cada
      // corrida y la pisaría con vacío.
      sinopsis: f.sinopsis ? (aTextoPlano(String(f.sinopsis)) || null) : null,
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
