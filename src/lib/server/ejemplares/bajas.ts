import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { ejemplar, prestamo } from '../db/schema';
import type { Usuario } from '../auth/session';

/**
 * Dar de baja un ejemplar físico: el libro que se regaló, se perdió o se rompió.
 *
 * Son DOS operaciones y no una, y cuál corresponde no lo elige quien aprieta el
 * botón sino lo que hay guardado:
 *
 * - **Sin préstamos, se borra.** Un escaneo equivocado o un libro que nunca
 *   salió de casa no dejó ningún rastro que valga la pena conservar, y una fila
 *   marcada «retirado» para siempre es basura que se acumula.
 * - **Con préstamos, se retira.** «Quién lo tuvo» es un hecho de OTRAS personas,
 *   no sólo del libro: seis préstamos son seis veces que alguien lo pidió y lo
 *   devolvió. Borrar eso para deshacerse del objeto es tirar el registro de la
 *   biblioteca por conveniencia de una pantalla. Además `prestamo.ejemplarId`
 *   es `onDelete: 'restrict'`, así que el motor tampoco lo permitiría: el DELETE
 *   fallaría con un error crudo de clave foránea.
 *
 * Retirar quita el sitio además de poner la fecha. Un libro que ya no tenés no
 * está en «Living, estante 3», y dejarlo ahí ensucia el recuento del estante y
 * bloquea el borrado del sitio. El CHECK `ejemplar_retirado_ck` lo exige.
 *
 * Sólo FÍSICOS. Un ejemplar digital es un fichero de Calibre: darlo de baja acá
 * lo devolvería el próximo sync, así que la baja de un ebook es borrarlo de
 * Calibre y no una operación de esta aplicación.
 */
export type ResultadoBaja = { accion: 'borrado' | 'retirado'; prestamos: number };

export async function darDeBajaEjemplar(
  u: Usuario, ejemplarId: number
): Promise<ResultadoBaja> {
  const [actual] = await db.select().from(ejemplar)
    .where(eq(ejemplar.id, ejemplarId))
    .limit(1);

  if (!actual) throw new Error('Ese ejemplar no existe.');
  // El propietario y no la localización: prestar es cosa de la casa, pero
  // deshacerse de un libro lo decide quien es su dueño.
  if (actual.propietarioId !== u.id) throw new Error('Ese ejemplar no es tuyo.');
  if (actual.tipo !== 'fisico') {
    throw new Error('Un ebook se da de baja en Calibre, no acá: el próximo sync lo devolvería.');
  }
  if (actual.retiradoEn) throw new Error('Ese ejemplar ya estaba dado de baja.');
  // Un libro que tiene otra persona no se da de baja a sus espaldas: primero se
  // devuelve. Si no, «Préstamos» quedaría mostrando una deuda de un ejemplar que
  // ya no existe.
  if (actual.estado === 'prestado') {
    throw new Error('Está prestado. Registrá la devolución antes de darlo de baja.');
  }

  const [{ prestamos } = { prestamos: 0 }] = await db
    .select({ prestamos: sql<number>`count(*)::int` })
    .from(prestamo)
    .where(eq(prestamo.ejemplarId, ejemplarId));

  if (prestamos === 0) {
    // `propietarioId` va también en el WHERE y no sólo en la comprobación de
    // arriba: así no hay ventana entre leer y borrar. Es el mismo criterio que
    // `borrarMarca`.
    await db.delete(ejemplar)
      .where(and(eq(ejemplar.id, ejemplarId), eq(ejemplar.propietarioId, u.id)));
    return { accion: 'borrado', prestamos };
  }

  await db.update(ejemplar)
    .set({ retiradoEn: new Date(), sitioId: null })
    .where(and(eq(ejemplar.id, ejemplarId), eq(ejemplar.propietarioId, u.id)));

  return { accion: 'retirado', prestamos };
}
