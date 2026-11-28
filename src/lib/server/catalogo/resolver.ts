import { and, eq, isNull, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { edicion, obra, obraAutor, autor, revisionDuplicado } from '../db/schema';
import { normalizarTitulo, normalizarAutor, normalizarIsbn } from './normalizar';

export type LibroEntrante = {
  titulo: string;
  autores: string[];
  idioma: string;
  isbn?: string | null;
  /**
   * Identificadores que Calibre guarda en su tabla `identifiers` y que hasta
   * ahora se descartaban. El ASIN sirve para emparejar con Goodreads cuando no
   * hay ISBN — 150 libros de la biblioteca están en ese caso — y `goodreadsId`
   * es directamente el id de la ficha allá, en 13 libros.
   */
  asin?: string | null;
  goodreadsId?: string | null;
  editorial?: string | null;
  anio?: number | null;
  paginas?: number | null;
  sinopsis?: string | null;
  tags?: string[];
  /** Ruta de la portada relativa a la raíz de la biblioteca de Calibre. */
  portadaRuta?: string | null;
  fuente: string;
};

export type Candidato = { edicionId: number; titulo: string };

export type Resolucion =
  | { tipo: 'edicion-existente'; edicionId: number; obraId: number }
  | { tipo: 'obra-existente'; obraId: number }
  | { tipo: 'revisar'; motivo: string; candidatos: Candidato[] }
  | { tipo: 'nuevo' };

// Umbral para la vía difusa (libros sin ISBN). No se usa cuando hay ISBN:
// ahí exigimos igualdad exacta tras normalizar, porque los tomos de una
// misma serie comparten prefijos largos y puntúan alto en cualquier medida
// difusa.
//
// El título se compara con word_similarity en las dos direcciones (y se
// toma el mayor) en vez de con similarity: word_similarity busca la mejor
// subcadena continua de un argumento dentro del otro, así que detecta bien
// el caso "un título es el otro más palabras extra" (p. ej. "... edición
// conmemorativa"), que similarity diluye por el largo total de la cadena.
// A diferencia de similarity, que es simétrica, word_similarity no lo es:
// word_similarity(a, b) ≠ word_similarity(b, a) — medido contra Postgres,
// 'cien anos de soledad' vs 'cien anos de soledad edicion conmemorativa'
// da 1.000 en un sentido y 0.500 en el otro — por eso se prueban ambos
// sentidos y se toma el mayor.
const UMBRAL_TRIGRAM = 0.55;

/**
 * Con `sinDudas` nunca contesta `revisar`: decide solo con coincidencias
 * exactas. Es lo que usa el sync de Calibre, que manda sobre lo que hay: dos
 * fichas allá son dos libros, y apartarlas dejaba libros fuera del catálogo.
 */
export async function resolver(
  e: LibroEntrante, { sinDudas = false }: { sinDudas?: boolean } = {}
): Promise<Resolucion> {
  const tituloNorm = normalizarTitulo(e.titulo);
  const autorNorm = e.autores.length ? normalizarAutor(e.autores[0]) : '';
  const isbn = normalizarIsbn(e.isbn);

  // Pasos 1 y 2: hay ISBN.
  if (isbn) {
    const porIsbn = await db.select({ id: edicion.id, obraId: edicion.obraId, titulo: edicion.titulo, tituloNorm: edicion.tituloNorm })
      .from(edicion).where(eq(edicion.isbn13, isbn));

    if (porIsbn.length > 0) {
      const exacto = porIsbn.find((c) => c.tituloNorm === tituloNorm);
      if (exacto) return { tipo: 'edicion-existente', edicionId: exacto.id, obraId: exacto.obraId };
      if (!sinDudas) return {
        tipo: 'revisar',
        motivo: `ISBN ${isbn} ya existe con otro título`,
        candidatos: porIsbn.map((c) => ({ edicionId: c.id, titulo: c.titulo }))
      };
    }
  }

  // Pasos 3 y 4: título y autor exactos tras normalizar.
  if (autorNorm) {
    const porTituloAutor = await db
      .select({ id: edicion.id, obraId: edicion.obraId, titulo: edicion.titulo, idioma: edicion.idioma })
      .from(edicion)
      .innerJoin(obra, eq(obra.id, edicion.obraId))
      .innerJoin(obraAutor, eq(obraAutor.obraId, obra.id))
      .innerJoin(autor, eq(autor.id, obraAutor.autorId))
      .where(and(eq(edicion.tituloNorm, tituloNorm), eq(autor.nombreNorm, autorNorm)));

    const mismoIdioma = porTituloAutor.find((c) => c.idioma === e.idioma);
    if (mismoIdioma) {
      return { tipo: 'edicion-existente', edicionId: mismoIdioma.id, obraId: mismoIdioma.obraId };
    }
    if (porTituloAutor.length > 0) {
      return { tipo: 'obra-existente', obraId: porTituloAutor[0].obraId };
    }

    if (sinDudas) return { tipo: 'nuevo' };

    // Paso 5: vía difusa. No decide nunca; solo levanta la mano.
    const parecidos = await db.execute(sql`
      select e.id as "edicionId", e.titulo
      from edicion e
      join obra o on o.id = e.obra_id
      join obra_autor oa on oa.obra_id = o.id
      join autor a on a.id = oa.autor_id
      where greatest(
              word_similarity(e.titulo_norm, ${tituloNorm}),
              word_similarity(${tituloNorm}, e.titulo_norm)
            ) > ${UMBRAL_TRIGRAM}
        and similarity(a.nombre_norm, ${autorNorm}) > ${UMBRAL_TRIGRAM}
      order by greatest(
              word_similarity(e.titulo_norm, ${tituloNorm}),
              word_similarity(${tituloNorm}, e.titulo_norm)
            ) desc
      limit 5
    `);
    if (parecidos.length > 0) {
      return {
        tipo: 'revisar',
        motivo: m.revision_motivo_parecidos(),
        candidatos: parecidos as unknown as Candidato[]
      };
    }
  }

  return { tipo: 'nuevo' };
}

/** Registra un caso ambiguo. El libro no entra al catálogo hasta que se resuelva. */
export async function encolarRevision(e: LibroEntrante, motivo: string, candidatos: Candidato[]) {
  const isbnNorm = normalizarIsbn(e.isbn);
  const autoresTexto = e.autores.join('; ');

  // Un caso ya encolado es el MISMO libro entrante: mismo título, mismos autores
  // y mismo ISBN. Deduplicar solo por ISBN sería catastrófico — los seis tomos de
  // La comédie humaine comparten uno, y todos menos el primero desaparecerían:
  // ni en el catálogo ni en la cola. Un duplicado en la cola es barato; un libro
  // que no está en ninguna parte, no.
  const [yaEncolado] = await db
    .select({ id: revisionDuplicado.id })
    .from(revisionDuplicado)
    .where(and(
      eq(revisionDuplicado.resuelto, false),
      eq(revisionDuplicado.titulo, e.titulo),
      eq(revisionDuplicado.autores, autoresTexto),
      isbnNorm === null
        ? isNull(revisionDuplicado.isbn)
        : eq(revisionDuplicado.isbn, isbnNorm)
    ))
    .limit(1);

  if (yaEncolado) return;

  await db.insert(revisionDuplicado).values({
    titulo: e.titulo,
    autores: autoresTexto,
    isbn: isbnNorm,
    motivo,
    candidatos,
    payload: e
  });
}

export { altaLibro } from './alta';
