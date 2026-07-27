import { eq } from 'drizzle-orm';
import { db } from '../db';
import { ejemplar } from '../db/schema';
import { resolver, altaLibro } from '../catalogo/resolver';
import { leerLibrosCalibre } from './leer-metadata';

export type ResumenSync = {
  leidos: number; nuevos: number; existentes: number; enRevision: number;
};

export async function sincronizarCalibre(opciones: {
  rutaLibreria: string;
  propietarioId: number;
}): Promise<ResumenSync> {
  const libros = leerLibrosCalibre(opciones.rutaLibreria);

  // Guarda contra un montaje a medias o una ruta mal configurada: una lectura
  // vacía no distingue "de verdad no hay nada que sincronizar" de "el volumen
  // no está montado o la ruta está mal". Como los ejemplares digitales ya no
  // se marcan ausentes al desaparecer (los ebooks de esta biblioteca son
  // DRM-free y no se pierden), un sync sobre una biblioteca vacía no tiene
  // ningún otro efecto que reportar "0 libros, nada que hacer" en silencio.
  // Esta guarda es la única señal de que algo está mal montado.
  // No quitar esta guarda para "simplificar": es la única razón por la que
  // ese caso no pasa inadvertido.
  if (libros.length === 0) {
    throw new Error(
      `La biblioteca de Calibre en "${opciones.rutaLibreria}" no devolvió ningún libro. ` +
      'Se aborta la sincronización: comprobá que la ruta es correcta y que el volumen está montado.'
    );
  }

  const resumen: ResumenSync = {
    leidos: libros.length, nuevos: 0, existentes: 0, enRevision: 0
  };

  for (const libro of libros) {
    const [ya] = await db.select().from(ejemplar)
      .where(eq(ejemplar.calibreBookId, libro.calibreBookId)).limit(1);

    if (ya) {
      resumen.existentes++;
      continue;
    }

    const r = await resolver(libro);
    const alta = await altaLibro(libro, r);

    if (!alta) {
      resumen.enRevision++;
      continue;
    }

    await db.insert(ejemplar).values({
      edicionId: alta.edicionId,
      propietarioId: opciones.propietarioId,
      tipo: 'digital',
      calibreBookId: libro.calibreBookId,
      formatos: libro.formatos.join(',')
    });
    resumen.nuevos++;
  }

  // Los libros que desaparecen de Calibre ya no se marcan de ninguna forma:
  // los ebooks de esta biblioteca son DRM-free y no se pierden. Si algún
  // día un libro sí desaparece, su ejemplar queda tal cual, apuntando a un
  // calibre_book_id que ya no resuelve — con sus lecturas y notas intactas.
  // Lo único que deja de funcionar es la descarga, que devuelve 404. No hay
  // nada que marcar ni que borrar aquí a propósito.
  return resumen;
}
