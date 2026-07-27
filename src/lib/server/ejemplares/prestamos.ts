import { and, eq, isNull, desc } from 'drizzle-orm';
import { db } from '../db';
import { ejemplar, prestamo, edicion, usuario, type Prestamo } from '../db/schema';
import { exigirModificarEjemplar } from '../auth/permisos';
import type { Usuario } from '../auth/session';

export async function prestar(
  u: Usuario,
  ejemplarId: number,
  destino: { usuarioId?: number; texto?: string },
  nota?: string
): Promise<Prestamo> {
  await exigirModificarEjemplar(u, ejemplarId);

  if (!destino.usuarioId && !destino.texto?.trim()) {
    throw new Error('Indicá a quién se lo prestás.');
  }

  const [actual] = await db.select().from(ejemplar).where(eq(ejemplar.id, ejemplarId)).limit(1);
  if (!actual) throw new Error('No existe ese ejemplar.');
  // No es que un ebook prestado quedara indisponible: es DRM-free, así que
  // "prestarlo" sería copiarlo, no moverlo. No hay nada que salga del
  // estante ni que vuelva, así que no hay nada que trackear.
  if (actual.tipo !== 'fisico') throw new Error('Los ebooks no se prestan.');
  if (actual.estado === 'prestado') throw new Error('Ese ejemplar ya está prestado.');

  // El préstamo y el cambio de estado son un solo hecho: si uno se escribe
  // sin el otro, el ejemplar queda incoherente. La transacción los ata.
  return db.transaction(async (tx) => {
    // El índice único parcial es la garantía real: si hay una carrera, es el
    // motor el que rechaza el segundo préstamo abierto, no esta comprobación.
    const [creado] = await tx.insert(prestamo).values({
      ejemplarId,
      aUsuarioId: destino.usuarioId ?? null,
      aTexto: destino.texto?.trim() ?? null,
      nota: nota ?? null
    }).returning();

    await tx.update(ejemplar).set({ estado: 'prestado' }).where(eq(ejemplar.id, ejemplarId));
    return creado;
  });
}

export async function devolver(u: Usuario, ejemplarId: number) {
  await exigirModificarEjemplar(u, ejemplarId);

  // El cierre del préstamo y el cambio de estado son un solo hecho: si uno
  // se escribe sin el otro, el ejemplar queda incoherente (o, peor, inservible
  // desde la API). La transacción los ata.
  await db.transaction(async (tx) => {
    // Cerrar es escribir "hasta". El historial nunca se borra.
    const cerrados = await tx.update(prestamo).set({ hasta: new Date() })
      .where(and(eq(prestamo.ejemplarId, ejemplarId), isNull(prestamo.hasta)))
      .returning({ id: prestamo.id });

    if (cerrados.length === 0) throw new Error('Ese ejemplar no está prestado.');
    await tx.update(ejemplar).set({ estado: 'disponible' }).where(eq(ejemplar.id, ejemplarId));
  });
}

/** Todos los préstamos abiertos de la familia, para la pantalla de préstamos. */
export async function prestamosAbiertos() {
  return db.select({
    prestamoId: prestamo.id,
    ejemplarId: ejemplar.id,
    titulo: edicion.titulo,
    desde: prestamo.desde,
    aTexto: prestamo.aTexto,
    aUsuario: usuario.nombre
  })
    .from(prestamo)
    .innerJoin(ejemplar, eq(ejemplar.id, prestamo.ejemplarId))
    .innerJoin(edicion, eq(edicion.id, ejemplar.edicionId))
    .leftJoin(usuario, eq(usuario.id, prestamo.aUsuarioId))
    .where(isNull(prestamo.hasta))
    .orderBy(desc(prestamo.desde));
}
