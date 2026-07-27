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
