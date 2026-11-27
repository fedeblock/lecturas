import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, ejemplar, autor, obraAutor, tag, edicionTag } from '../../src/lib/server/db/schema';

export async function contextoOpds() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({ nombre: 'Ana', email: 'ana@ejemplo.com', hashPassword: 'x', localizacionId: casa.id }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Cien años', tituloNorm: 'cien anos' }).returning();
  const [a] = await db.insert(autor).values({ nombre: 'García Márquez', nombreNorm: 'garcia marquez' }).returning();
  await db.insert(obraAutor).values({ obraId: o.id, autorId: a.id, orden: 0 });
  const [ed] = await db.insert(edicion).values({ obraId: o.id, titulo: 'Cien años', tituloNorm: 'cien anos', idioma: 'spa', autoresTexto: a.nombre, sinopsis: 'Memoria & <familia>', anio: 1967 }).returning();
  const [ej] = await db.insert(ejemplar).values({ edicionId: ed.id, propietarioId: u.id, calibreBookId: 1, tipo: 'digital', formatos: [{ formato: 'EPUB', bytes: 100 }] }).returning();
  const [t] = await db.insert(tag).values({ nombre: 'Novela' }).returning();
  await db.insert(edicionTag).values({ edicionId: ed.id, tagId: t.id });
  return { u, o, a, ed, ej, t };
}
