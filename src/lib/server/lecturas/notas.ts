import { and, desc, eq, or } from 'drizzle-orm';
import { db } from '../db';
import { lectura, nota, type Nota, type Visibilidad } from '../db/schema';
import { lecturaAbierta, marcarEstado } from './index';

/**
 * Escribe una nota. Si el usuario no tiene una lectura abierta de esa
 * edición, se crea una en estado 'leyendo': no existen notas huérfanas.
 * Con varias relecturas, la nota va a la abierta.
 */
export async function escribirNota(
  usuarioId: number,
  edicionId: number,
  texto: string,
  opciones: { pagina?: number; visibilidad?: Visibilidad } = {}
): Promise<Nota> {
  if (!texto.trim()) throw new Error('La nota no puede estar vacía.');

  const abierta = await lecturaAbierta(usuarioId, edicionId)
    ?? await marcarEstado(usuarioId, edicionId, 'leyendo');

  const [creada] = await db.insert(nota).values({
    lecturaId: abierta.id,
    texto: texto.trim(),
    pagina: opciones.pagina ?? null,
    visibilidad: opciones.visibilidad ?? 'privada'
  }).returning();
  return creada;
}

/** Notas de una edición que este usuario puede ver: las suyas y las familiares. */
export async function notasVisibles(edicionId: number, paraUsuarioId: number): Promise<Nota[]> {
  const filas = await db.select({ n: nota })
    .from(nota)
    .innerJoin(lectura, eq(lectura.id, nota.lecturaId))
    .where(and(
      eq(lectura.edicionId, edicionId),
      or(eq(lectura.usuarioId, paraUsuarioId), eq(nota.visibilidad, 'familia'))
    ))
    .orderBy(desc(nota.creada));
  return filas.map((f) => f.n);
}
