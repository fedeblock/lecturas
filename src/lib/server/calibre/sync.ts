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
  const ids = libros.map((l) => l.calibreBookId);
  const desaparecidos = await db.update(ejemplar)
    .set({ estado: 'ausente' })
    .where(and(
      eq(ejemplar.tipo, 'digital'),
      ids.length > 0 ? notInArray(ejemplar.calibreBookId, ids) : undefined,
      notInArray(ejemplar.estado, ['ausente'])
    ))
    .returning({ id: ejemplar.id });

  resumen.ausentes = desaparecidos.length;
  return resumen;
}
