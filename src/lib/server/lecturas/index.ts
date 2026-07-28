import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import { lectura, type EstadoLectura, type Lectura } from '../db/schema';

const CERRADOS: EstadoLectura[] = ['terminado', 'abandonado'];

/** La lectura en curso de un usuario sobre una edición, si existe. */
export async function lecturaAbierta(usuarioId: number, edicionId: number): Promise<Lectura | null> {
  const [fila] = await db.select().from(lectura)
    .where(and(eq(lectura.usuarioId, usuarioId), eq(lectura.edicionId, edicionId), isNull(lectura.fin)))
    .orderBy(desc(lectura.id))
    .limit(1);
  return fila ?? null;
}

/**
 * La ÚLTIMA lectura de un usuario sobre una edición, esté abierta o cerrada.
 *
 * No es lo mismo que `lecturaAbierta`, y la diferencia importa: marcar un
 * libro como "terminado" escribe `fin`, así que a partir de ese momento
 * `lecturaAbierta` devuelve null. Para "en qué estado tengo yo este libro" y
 * para la valoración hay que mirar la última, o un libro terminado se ve
 * exactamente igual que uno que nunca se tocó.
 */
export async function ultimaLectura(usuarioId: number, edicionId: number): Promise<Lectura | null> {
  const [fila] = await db.select().from(lectura)
    .where(and(eq(lectura.usuarioId, usuarioId), eq(lectura.edicionId, edicionId)))
    .orderBy(desc(lectura.id))
    .limit(1);
  return fila ?? null;
}

/**
 * Marca el estado de lectura. Reutiliza la lectura abierta si la hay; si la
 * última está cerrada y el nuevo estado la reabre, empieza una relectura.
 */
export async function marcarEstado(
  usuarioId: number, edicionId: number, estado: EstadoLectura
): Promise<Lectura> {
  const abierta = await lecturaAbierta(usuarioId, edicionId);
  const cierra = CERRADOS.includes(estado);
  const ahora = new Date();

  if (abierta) {
    const [actualizada] = await db.update(lectura).set({
      estado,
      inicio: abierta.inicio ?? (estado === 'leyendo' || cierra ? ahora : null),
      fin: cierra ? ahora : null,
      progresoPct: estado === 'terminado' ? 100 : abierta.progresoPct
    }).where(eq(lectura.id, abierta.id)).returning();
    return actualizada;
  }

  // Idempotencia: si no hay lectura abierta, el estado cierra una,
  // y la más reciente ya está en ese estado, devolverla sin crear una nueva.
  if (cierra) {
    const [ultima] = await db.select().from(lectura)
      .where(and(eq(lectura.usuarioId, usuarioId), eq(lectura.edicionId, edicionId)))
      .orderBy(desc(lectura.id))
      .limit(1);
    if (ultima && ultima.estado === estado) {
      return ultima;
    }
  }

  const [nueva] = await db.insert(lectura).values({
    usuarioId, edicionId, estado,
    inicio: estado === 'pendiente' ? null : ahora,
    fin: cierra ? ahora : null,
    progresoPct: estado === 'terminado' ? 100 : 0
  }).returning();
  return nueva;
}

export async function actualizarProgreso(lecturaId: number, usuarioId: number, pct: number) {
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
    throw new Error('El progreso debe ser un entero entre 0 y 100.');
  }
  const resultado = await db.update(lectura)
    .set({ progresoPct: pct })
    .where(and(eq(lectura.id, lecturaId), eq(lectura.usuarioId, usuarioId)))
    .returning({ id: lectura.id });

  if (resultado.length === 0) throw new Error('Esa lectura no es tuya.');
}

/**
 * Pone (o quita, con `null`) la valoración de la última lectura propia sobre
 * una edición.
 *
 * Se valora la ÚLTIMA lectura y no la abierta a propósito: lo normal es
 * puntuar un libro justo después de terminarlo, y terminarlo es precisamente
 * lo que cierra la lectura. Si una relectura empieza después, la valoración
 * nueva va sobre esa relectura y la anterior queda con la suya — que es lo
 * correcto: son dos vueltas distintas, y a veces se opina distinto.
 *
 * El rango 1–5 se valida acá además de en el CHECK de la base. El CHECK es la
 * red que impide datos incoherentes; esta comprobación es la que produce un
 * mensaje en español en vez de un error crudo de Postgres.
 */
export async function valorar(
  usuarioId: number, edicionId: number, valoracion: number | null
): Promise<Lectura> {
  if (valoracion !== null && (!Number.isInteger(valoracion) || valoracion < 1 || valoracion > 5)) {
    throw new Error('La valoración va de 1 a 5.');
  }

  const ultima = await ultimaLectura(usuarioId, edicionId);
  if (!ultima) throw new Error('Marcá primero tu estado de lectura para poder valorar.');

  // El `usuarioId` en el WHERE es la misma acotación por propiedad que usa
  // `actualizarProgreso`: aunque `ultimaLectura` ya filtró por usuario, la
  // escritura no se apoya en eso.
  const [actualizada] = await db.update(lectura)
    .set({ valoracion })
    .where(and(eq(lectura.id, ultima.id), eq(lectura.usuarioId, usuarioId)))
    .returning();

  if (!actualizada) throw new Error('Esa lectura no es tuya.');
  return actualizada;
}
