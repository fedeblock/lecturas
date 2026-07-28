import { isNull, eq, asc } from 'drizzle-orm';
import { db } from '../db';
import { edicion, ejemplar } from '../db/schema';

export type EdicionHuerfana = {
  id: number;
  titulo: string;
  idioma: string;
  fuenteMetadatos: string;
};

/**
 * Ediciones sin ningún ejemplar: revertir un lote de importación borra las
 * copias pero deja la obra y la edición que creó, así que quedan
 * encontrables en la búsqueda sin estar realmente en la biblioteca de nadie.
 * Solo lectura — sin herramienta de borrado en esta fase.
 */
export async function edicionesSinEjemplares(): Promise<EdicionHuerfana[]> {
  const filas = await db
    .select({
      id: edicion.id,
      titulo: edicion.titulo,
      idioma: edicion.idioma,
      fuenteMetadatos: edicion.fuenteMetadatos,
      ejemplarId: ejemplar.id
    })
    .from(edicion)
    .leftJoin(ejemplar, eq(ejemplar.edicionId, edicion.id))
    .where(isNull(ejemplar.id))
    .orderBy(asc(edicion.titulo));

  return filas.map(({ ejemplarId: _ejemplarId, ...resto }) => resto);
}
