import { eq } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { ejemplar } from '../db/schema';
import type { Usuario } from './session';

/**
 * La biblioteca es compartida: TODOS ven todos los ejemplares y sus
 * sitios — ése es el objetivo del sistema. Lo que la propiedad
 * determina es quién puede MODIFICAR.
 */
export async function puedeModificarEjemplar(u: Usuario, ejemplarId: number): Promise<boolean> {
  if (u.rol === 'admin') return true;
  const [fila] = await db.select({ propietarioId: ejemplar.propietarioId })
    .from(ejemplar).where(eq(ejemplar.id, ejemplarId)).limit(1);
  return fila?.propietarioId === u.id;
}

export async function exigirModificarEjemplar(u: Usuario, ejemplarId: number) {
  if (!(await puedeModificarEjemplar(u, ejemplarId))) {
    throw new Error(m.dom_ejemplar_no_es_tuyo());
  }
}
