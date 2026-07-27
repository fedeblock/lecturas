import { eq } from 'drizzle-orm';
import { db } from '../db';
import { autor, edicion, obra, obraAutor, tag, edicionTag } from '../db/schema';
import { normalizarTitulo, normalizarAutor, normalizarIsbn } from './normalizar';
import { encolarRevision, type LibroEntrante, type Resolucion } from './resolver';

async function autorId(nombre: string): Promise<number> {
  const norm = normalizarAutor(nombre);
  const [existente] = await db.select().from(autor).where(eq(autor.nombreNorm, norm)).limit(1);
  if (existente) return existente.id;
  const [creado] = await db.insert(autor).values({ nombre, nombreNorm: norm }).returning();
  return creado.id;
}

async function aplicarTags(edicionId: number, nombres: string[]) {
  for (const nombre of nombres) {
    const [existente] = await db.select().from(tag).where(eq(tag.nombre, nombre)).limit(1);
    const id = existente?.id
      ?? (await db.insert(tag).values({ nombre }).returning())[0].id;
    await db.insert(edicionTag).values({ edicionId, tagId: id }).onConflictDoNothing();
  }
}

async function crearEdicion(e: LibroEntrante, obraId: number) {
  const [nueva] = await db.insert(edicion).values({
    obraId,
    titulo: e.titulo,
    tituloNorm: normalizarTitulo(e.titulo),
    idioma: e.idioma,
    isbn13: normalizarIsbn(e.isbn),
    editorial: e.editorial ?? null,
    anio: e.anio ?? null,
    paginas: e.paginas ?? null,
    sinopsis: e.sinopsis ?? null,
    fuenteMetadatos: e.fuente
  }).returning();
  if (e.tags?.length) await aplicarTags(nueva.id, e.tags);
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
