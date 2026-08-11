import { and, desc, eq, or } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { lectura, nota, type Nota, type Visibilidad } from '../db/schema';
import { ultimaLectura, marcarEstado } from './index';

/**
 * Escribe una nota. Va a la ÚLTIMA lectura del usuario sobre esa edición, esté
 * abierta o cerrada; solo si no hay ninguna se abre una en 'leyendo', porque no
 * existen notas huérfanas. Con varias relecturas, la nota va a la más reciente.
 *
 * A la última y no a la abierta: anotar es recordar, no volver a empezar. Antes
 * se buscaba `lecturaAbierta` y, si no había, se llamaba a `marcarEstado`, así
 * que anotar un libro terminado lo desmarcaba solo —era la segunda puerta al
 * duplicado de lecturas—. Con `marcarEstado` corrigiendo en vez de bifurcar
 * sería peor todavía: le borraría el `fin` a la lectura terminada.
 */
export async function escribirNota(
  usuarioId: number,
  edicionId: number,
  texto: string,
  opciones: { pagina?: number; visibilidad?: Visibilidad } = {}
): Promise<Nota> {
  if (!texto.trim()) throw new Error(m.dom_nota_vacia());

  const suya = await ultimaLectura(usuarioId, edicionId)
    ?? await marcarEstado(usuarioId, edicionId, 'leyendo');

  const [creada] = await db.insert(nota).values({
    lecturaId: suya.id,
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
