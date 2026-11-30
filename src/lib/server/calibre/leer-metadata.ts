import Database from 'better-sqlite3';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { LibroEntrante } from '../catalogo/resolver';
import { aTextoPlano } from '../texto';

/**
 * Un fichero descargable del libro. `bytes` sale de `data.uncompressed_size`,
 * que en Calibre es NOT NULL pero admite 0 — una biblioteca real tiene una fila
 * así. Se acepta null porque las filas migradas desde la columna de texto
 * antigua no tienen tamaño hasta el primer sync posterior.
 */
export type FormatoEjemplar = { formato: string; bytes: number | null };

export type LibroCalibre = LibroEntrante & {
  calibreBookId: number;
  formatos: FormatoEjemplar[];
};

// Calibre guarda siempre la portada como `cover.jpg` dentro de la carpeta del
// libro, y `has_cover` dice si está. No hay que buscar el fichero: la ruta se
// deriva, y quien la use comprueba que exista.
const NOMBRE_PORTADA = 'cover.jpg';

// Orden de preferencia de lectura. Calibre devuelve los formatos en orden de
// inserción, que no significa nada; como la ficha ofrece el primero como
// descarga directa cuando solo hay uno, el orden tiene que decidirlo la
// aplicación. Lo que no esté en la lista va al final, alfabético.
const PREFERENCIA = ['EPUB', 'AZW3', 'MOBI', 'PDF', 'DOC'];

function ordenarFormatos(formatos: FormatoEjemplar[]): FormatoEjemplar[] {
  const rango = (f: string) => {
    const i = PREFERENCIA.indexOf(f.toUpperCase());
    return i === -1 ? PREFERENCIA.length : i;
  };
  return [...formatos].sort(
    (a, b) => rango(a.formato) - rango(b.formato) || a.formato.localeCompare(b.formato)
  );
}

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
    b.pubdate                                        as pubdate,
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
    -- Calibre admite varios tipos de ASIN y un libro puede traer más de uno:
    -- el orden de abajo fija cuál gana, para que dos corridas no devuelvan uno
    -- distinto. Sirve para emparejar con Goodreads cuando no hay ISBN, que en
    -- una biblioteca grande son muchos libros.
    (select i.val from identifiers i
      where i.book = b.id
        and i.type in ('amazon', 'amazon_es', 'mobi-asin', 'asin', 'oasin')
      order by case i.type
        when 'asin' then 0 when 'amazon' then 1 when 'amazon_es' then 2
        when 'mobi-asin' then 3 else 4 end
      limit 1)                                       as asin,
    (select i.val from identifiers i
      where i.book = b.id and i.type = 'goodreads' limit 1) as goodreadsId,
    (select c.text from comments c where c.book = b.id limit 1) as sinopsis,
    (select p.name from books_publishers_link bp
       join publishers p on p.id = bp.publisher
      where bp.book = b.id limit 1)                  as editorial,
    (select group_concat(distinct t.name) from books_tags_link bt
       join tags t on t.id = bt.tag where bt.book = b.id) as tags,
    b.path                                           as carpeta,
    b.has_cover                                      as tienePortada
  from books b
  order by b.id
`;

// Los formatos van en una consulta aparte y no en una subconsulta escalar: el
// tamaño hace que cada formato sean dos valores, y concatenarlos en una cadena
// para volver a partirla es un códec artesanal esperando a romperse con un
// nombre de formato raro. Una sola consulta para toda la biblioteca (2109
// filas sobre miles de libros) se agrupa en memoria sin coste apreciable.
const CONSULTA_FORMATOS = `
  select book, format, uncompressed_size from data
`;

// Calibre escribe '0101-01-01' cuando la fecha de publicación no se conoce.
// Son cientos de libros en una biblioteca grande. '0100' aparece por la misma
// razón en bibliotecas viejas.
const ANIOS_CENTINELA = new Set([100, 101]);

/**
 * Un libro que ya está en la biblioteca no puede haberse publicado el año que
 * viene. Cuatro libros de esta biblioteca traen 2072, 2059, 2045 y 2027, que
 * son desbordes de año de dos cifras en el origen: «Los lanzallamas» es de
 * 1931 y Calibre lo guarda como 2071. Se descartan como año desconocido —que
 * es lo que son— en vez de encabezar el índice de años con basura.
 *
 * El margen de un año deja pasar las fechas de publicación adelantadas, que
 * son legítimas y frecuentes en los últimos meses del año.
 */
function anioImposible(anio: number, ahora: number): boolean {
  return anio > ahora + 1;
}

/**
 * El año de publicación a partir del `pubdate` de Calibre.
 *
 * Dos correcciones, y las dos son necesarias contra una biblioteca real:
 *
 * 1. El centinela de fecha desconocida se convierte en null. Sin esto, el
 *    índice de años tendría un año 101 con 272 libros adentro.
 *
 * 2. El sello está en UTC, pero Calibre guarda la medianoche LOCAL. Un libro
 *    de 2006 cuya fecha solo se conoce por el año queda escrito como
 *    '2005-12-31 23:00:00+00:00'. Son 324 libros —297 a las 23 y 27 a las
 *    16—, así que tomar el año crudo los pondría a todos un año antes del que
 *    muestra Calibre. La corrección solo se aplica al 31 de diciembre de la
 *    tarde en adelante: es decir, únicamente dentro de las 12 horas previas
 *    al cambio de año, así que no puede alterar ninguna otra fecha.
 */
function anioDePubdate(pubdate: unknown, ahora = new Date().getFullYear()): number | null {
  if (typeof pubdate !== 'string') return null;
  const m = /^(-?\d{1,6})-(\d{2})-(\d{2})[ T](\d{2})/.exec(pubdate.trim());
  if (!m) return null;

  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const hora = Number(m[4]);

  if (!Number.isInteger(anio) || ANIOS_CENTINELA.has(anio)) return null;

  // La corrección de zona horaria va antes del descarte: un '2071-12-31 16:00'
  // vale 2072, y es ese valor —no el crudo— el que hay que juzgar.
  const corregido = mes === 12 && dia === 31 && hora >= 12 ? anio + 1 : anio;
  return anioImposible(corregido, ahora) ? null : corregido;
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
    const filasFormato = db.prepare(CONSULTA_FORMATOS).all() as {
      book: number; format: string; uncompressed_size: number | null;
    }[];
    db.close();

    const porLibro = new Map<number, FormatoEjemplar[]>();
    for (const f of filasFormato) {
      const lista = porLibro.get(f.book) ?? [];
      lista.push({ formato: String(f.format).toUpperCase(), bytes: f.uncompressed_size });
      porLibro.set(f.book, lista);
    }

    return filas.map((f) => ({
      calibreBookId: Number(f.id),
      titulo: String(f.titulo ?? '').trim(),
      autores: String(f.autores ?? '').split('|').map((s) => s.trim()).filter(Boolean),
      idioma: String(f.idioma ?? 'spa'),
      isbn: f.isbn ? String(f.isbn) : null,
      asin: f.asin ? String(f.asin).trim() || null : null,
      goodreadsId: f.goodreadsId ? String(f.goodreadsId).trim() || null : null,
      editorial: f.editorial ? String(f.editorial) : null,
      anio: anioDePubdate(f.pubdate),
      // `|| null`, no la cadena vacía: una sinopsis que era solo etiquetas
      // (`<p></p>`) tiene que quedar indistinguible de "Calibre no trae
      // sinopsis", o el sync la vería distinta de la guardada en cada
      // corrida y la pisaría con vacío.
      sinopsis: f.sinopsis ? (aTextoPlano(String(f.sinopsis)) || null) : null,
      // Los nombres de tag podrían en teoría contener una coma y partirse mal
      // aquí; se acepta como limitación conocida (no ocurre con etiquetas
      // típicas de Calibre).
      tags: f.tags ? String(f.tags).split(',').map((s) => s.trim()).filter(Boolean) : [],
      formatos: ordenarFormatos(porLibro.get(Number(f.id)) ?? []),
      portadaRuta: f.tienePortada && f.carpeta
        ? `${String(f.carpeta)}/${NOMBRE_PORTADA}`
        : null,
      fuente: 'calibre'
    }));
  } finally {
    rmSync(temporal, { recursive: true, force: true });
  }
}
