import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { ejemplar } from '../db/schema';
import { exigirModificarEjemplar } from '../auth/permisos';
import type { Usuario } from '../auth/session';

export async function moverEjemplar(u: Usuario, ejemplarId: number, ubicacionId: number) {
  await exigirModificarEjemplar(u, ejemplarId);

  const [actual] = await db.select().from(ejemplar).where(eq(ejemplar.id, ejemplarId)).limit(1);
  if (!actual) throw new Error('No existe ese ejemplar.');
  if (actual.tipo !== 'fisico') throw new Error('Solo los ejemplares físicos tienen ubicación.');

  await db.update(ejemplar).set({ ubicacionId }).where(eq(ejemplar.id, ejemplarId));
}

/**
 * Asigna ubicación a muchos ejemplares de una vez — el paso que cierra una
 * importación CSV, que llega sin ubicación. Ignora en silencio los que no
 * son del usuario y devuelve cuántos movió realmente.
 */
export async function asignarUbicacionEnBloque(
  u: Usuario, ejemplarIds: number[], ubicacionId: number
): Promise<number> {
  if (ejemplarIds.length === 0) return 0;

  const condicion = u.rol === 'admin'
    ? and(inArray(ejemplar.id, ejemplarIds), eq(ejemplar.tipo, 'fisico'))
    : and(inArray(ejemplar.id, ejemplarIds), eq(ejemplar.tipo, 'fisico'), eq(ejemplar.propietarioId, u.id));

  const movidos = await db.update(ejemplar).set({ ubicacionId })
    .where(condicion).returning({ id: ejemplar.id });
  return movidos.length;
}
