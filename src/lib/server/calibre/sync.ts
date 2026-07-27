import { eq, and, notInArray } from 'drizzle-orm';
import { db } from '../db';
import { ejemplar } from '../db/schema';
import { resolver, altaLibro } from '../catalogo/resolver';
import { leerLibrosCalibre } from './leer-metadata';

export type ResumenSync = {
  leidos: number; nuevos: number; existentes: number; enRevision: number; ausentes: number;
};

export async function sincronizarCalibre(opciones: {
  rutaLibreria: string;
  propietarioId: number;
}): Promise<ResumenSync> {
  const libros = leerLibrosCalibre(opciones.rutaLibreria);

  // Guarda contra un montaje a medias o una ruta mal configurada: una lectura
  // vacía no debe traducirse en "vaciar Calibre marca todo el catálogo
  // ausente". Si de verdad no hay nada que sincronizar, tampoco hay nada que
  // hacer, así que abortar antes de escribir no cuesta nada; lo que sí evita
  // es que la etapa de "ausentes" de más abajo, al no tener ningún
  // calibre_book_id vigente, marque ausente cada ejemplar digital del hogar.
  // No quitar esta guarda para "simplificar": es la única razón por la que
  // ese caso no ocurre.
  if (libros.length === 0) {
    throw new Error(
      `La biblioteca de Calibre en "${opciones.rutaLibreria}" no devolvió ningún libro. ` +
      'Se aborta la sincronización para no marcar ausente todo el catálogo: ' +
      'comprobá que la ruta es correcta y que el volumen está montado.'
    );
  }

  const resumen: ResumenSync = {
    leidos: libros.length, nuevos: 0, existentes: 0, enRevision: 0, ausentes: 0
  };

  for (const libro of libros) {
    const [ya] = await db.select().from(ejemplar)
      .where(eq(ejemplar.calibreBookId, libro.calibreBookId)).limit(1);

    if (ya) {
      // Un libro que había desaparecido y volvió: se reactiva.
      if (ya.estado === 'ausente') {
        await db.update(ejemplar).set({ estado: 'disponible' }).where(eq(ejemplar.id, ya.id));
      }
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

  // Los que ya no están en Calibre se marcan ausentes, nunca se borran:
  // pueden tener lecturas y notas colgando.
  // La guarda de arriba ya descartó libros.length === 0, así que ids
  // siempre tiene al menos un elemento acá: no hace falta el caso
  // "sin ids" que dejaría el notInArray afuera del and().
  const ids = libros.map((l) => l.calibreBookId);
  const desaparecidos = await db.update(ejemplar)
    .set({ estado: 'ausente' })
    .where(and(
      eq(ejemplar.tipo, 'digital'),
      notInArray(ejemplar.calibreBookId, ids),
      notInArray(ejemplar.estado, ['ausente'])
    ))
    .returning({ id: ejemplar.id });

  resumen.ausentes = desaparecidos.length;
  return resumen;
}
