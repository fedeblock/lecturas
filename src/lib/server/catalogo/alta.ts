import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import { autor, edicion, obra, obraAutor } from '../db/schema';
import { normalizarTitulo, normalizarAutor, normalizarIsbn } from './normalizar';
import { origenDeFuente, vincularTag } from './tags';
import { encolarRevision, type LibroEntrante, type Resolucion } from './resolver';

async function autorId(nombre: string): Promise<number> {
  const norm = normalizarAutor(nombre);
  const [existente] = await db.select().from(autor).where(eq(autor.nombreNorm, norm)).limit(1);
  if (existente) return existente.id;
  const [creado] = await db.insert(autor).values({ nombre, nombreNorm: norm }).returning();
  return creado.id;
}

/**
 * El origen sale de `e.fuente` y no está clavado a propósito. A `altaLibro` lo
 * llaman también el importador CSV, la ingesta de escaneos y el alta manual;
 * hoy ninguno pasa tags, pero dar por sentado que todo alta es de Calibre
 * haría que la reconciliación se los borrara el día que alguno los pase.
 */
async function aplicarTags(edicionId: number, nombres: string[], fuente: string) {
  for (const nombre of nombres) {
    await vincularTag(edicionId, nombre, origenDeFuente(fuente));
  }
}

// Acepta tanto `db` como una transacción: `resolverRevision` crea la obra,
// sus autores y la edición dentro de un `db.transaction`, y necesita leer sus
// propias escrituras.
type Ejecutor = Pick<typeof db, 'select'>;

/**
 * Los autores de una obra aplanados a texto, tal cual se escriben en
 * `edicion.autores_texto` para que la columna generada `busqueda` los indexe.
 *
 * Se leen de `obra_autor`/`autor` y NO de los `autores` del libro entrante, a
 * propósito y con la misma regla exacta que usa el relleno de la migración
 * 0010 (`string_agg(a.nombre, ', ' ORDER BY oa.orden, a.id)`). El motivo es la
 * rama `obra-existente` de `altaLibro`: ahí la edición se cuelga de una obra
 * que YA tiene autores y no se inserta ningún `obra_autor` nuevo, así que los
 * autores del libro entrante pueden ser un subconjunto de los de la obra —
 * pasa cada vez que entra la traducción de un libro coescrito citando a un
 * solo autor. Escribir `e.autores` ahí indexaba unos autores y `buscarTexto`
 * mostraba otros (esa consulta saca la columna `autores` del join con
 * `obra_autor`), y encima hacía que la aplicación y el relleno de la
 * migración siguieran reglas distintas.
 *
 * Se guardan SIN normalizar —con sus tildes y mayúsculas— porque la
 * configuración 'espanol_sin_acentos' ya pliega los acentos al indexar y al
 * consultar.
 */
export async function autoresDeObra(obraId: number, ejecutor: Ejecutor = db): Promise<string | null> {
  const filas = await ejecutor
    .select({ nombre: autor.nombre })
    .from(obraAutor)
    .innerJoin(autor, eq(autor.id, obraAutor.autorId))
    .where(eq(obraAutor.obraId, obraId))
    .orderBy(asc(obraAutor.orden), asc(autor.id));

  const texto = filas.map((f) => f.nombre.trim()).filter(Boolean).join(', ');
  return texto || null;
}

async function crearEdicion(e: LibroEntrante, obraId: number) {
  const [nueva] = await db.insert(edicion).values({
    obraId,
    titulo: e.titulo,
    tituloNorm: normalizarTitulo(e.titulo),
    idioma: e.idioma,
    isbn13: normalizarIsbn(e.isbn),
    asin: e.asin ?? null,
    goodreadsId: e.goodreadsId ?? null,
    editorial: e.editorial ?? null,
    anio: e.anio ?? null,
    paginas: e.paginas ?? null,
    sinopsis: e.sinopsis ?? null,
    portadaRuta: e.portadaRuta ?? null,
    // Se escribe acá, en la única función que crea ediciones desde este
    // módulo, para que las dos ramas de `altaLibro` (obra existente y obra
    // nueva) la cubran sin duplicar el cálculo. Sale de la obra, no de `e`:
    // ver el comentario de `autoresDeObra`.
    autoresTexto: await autoresDeObra(obraId),
    fuenteMetadatos: e.fuente
  }).returning();
  if (e.tags?.length) await aplicarTags(nueva.id, e.tags, e.fuente);
  return nueva;
}

/**
 * Aplica una resolución. Devuelve null cuando el caso fue a revisión: en ese
 * caso el libro NO entra al catálogo, solo queda encolado.
 */
export async function altaLibro(
  e: LibroEntrante,
  r: Resolucion
): Promise<{ edicionId: number; obraId: number } | null> {
  if (r.tipo === 'revisar') {
    await encolarRevision(e, r.motivo, r.candidatos);
    return null;
  }

  if (r.tipo === 'edicion-existente') {
    const isbn = normalizarIsbn(e.isbn);
    // Una importación de Calibre puede conocer el título y los autores pero
    // no el ISBN. Cuando el escáner confirma esa misma edición, completar el
    // hueco convierte el código leído en parte de la ficha sin pisar una
    // edición que ya tenga un ISBN distinto.
    if (isbn) {
      await db.update(edicion)
        .set({ isbn13: isbn, actualizado: new Date() })
        .where(and(eq(edicion.id, r.edicionId), isNull(edicion.isbn13)));
    }
    return { edicionId: r.edicionId, obraId: r.obraId };
  }

  if (r.tipo === 'obra-existente') {
    const nueva = await crearEdicion(e, r.obraId);
    return { edicionId: nueva.id, obraId: r.obraId };
  }

  const [nuevaObra] = await db.insert(obra).values({
    tituloCanonico: e.titulo,
    tituloNorm: normalizarTitulo(e.titulo)
  }).returning();

  for (const [i, nombre] of e.autores.entries()) {
    await db.insert(obraAutor)
      .values({ obraId: nuevaObra.id, autorId: await autorId(nombre), orden: i })
      .onConflictDoNothing();
  }

  const nuevaEdicion = await crearEdicion(e, nuevaObra.id);
  return { edicionId: nuevaEdicion.id, obraId: nuevaObra.id };
}
