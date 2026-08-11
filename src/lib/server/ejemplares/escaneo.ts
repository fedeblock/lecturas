import { and, eq } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { ejemplar } from '../db/schema';
import { esSitioDeLocalizacion } from './sitios';
import type { Usuario } from '../auth/session';

async function ejemplarFisicoPropio(u: Usuario, ejemplarId: number) {
  const [actual] = await db.select().from(ejemplar)
    .where(and(eq(ejemplar.id, ejemplarId), eq(ejemplar.propietarioId, u.id), eq(ejemplar.tipo, 'fisico')))
    .limit(1);
  if (!actual) throw new Error(m.dom_ejemplar_sesion_no_existe());
  return actual;
}

export async function actualizarEjemplarEscaneado(
  u: Usuario, ejemplarId: number, sitioId: number, notaEjemplar: string | null
) {
  await ejemplarFisicoPropio(u, ejemplarId);
  if (!(await esSitioDeLocalizacion(u.localizacionId, sitioId))) throw new Error(m.dom_sitio_ajeno());
  const nota = notaEjemplar?.trim() || null;
  await db.update(ejemplar).set({ sitioId, notaEjemplar: nota }).where(eq(ejemplar.id, ejemplarId));
}

export async function borrarEjemplarEscaneado(u: Usuario, ejemplarId: number) {
  await ejemplarFisicoPropio(u, ejemplarId);
  await db.delete(ejemplar).where(eq(ejemplar.id, ejemplarId));
}
