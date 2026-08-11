import { and, eq, isNull, isNotNull, desc, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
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
    throw new Error(m.dom_indica_a_quien_prestas());
  }

  const [actual] = await db.select().from(ejemplar).where(eq(ejemplar.id, ejemplarId)).limit(1);
  if (!actual) throw new Error(m.dom_ejemplar_no_existe_2());
  // No es que un ebook prestado quedara indisponible: es DRM-free, así que
  // "prestarlo" sería copiarlo, no moverlo. No hay nada que salga del
  // estante ni que vuelva, así que no hay nada que trackear.
  if (actual.tipo !== 'fisico') throw new Error(m.dom_ebooks_no_se_prestan());
  if (actual.estado === 'prestado') throw new Error(m.dom_ejemplar_ya_prestado());
  // No se presta lo que ya no se tiene. La ficha no ofrece el botón sobre un
  // ejemplar retirado, pero la guarda vive acá: la pantalla decide qué dibuja,
  // no qué se puede hacer.
  if (actual.retiradoEn) throw new Error(m.dom_ejemplar_de_baja());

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

/**
 * El libro pasa de quien lo tiene a otra persona SIN volver a casa.
 *
 * Cierra el préstamo abierto y abre uno nuevo apuntando al anterior, todo en una
 * transacción. El ejemplar NO cambia de estado: sigue prestado, porque nunca
 * volvió al estante.
 *
 * El orden importa y no es intercambiable: `prestamo_abierto_uq` es un índice
 * único parcial que admite un solo préstamo abierto por ejemplar, y Postgres lo
 * comprueba por sentencia. Cerrar primero y abrir después es obligatorio; al
 * revés, el INSERT choca con el préstamo que todavía está abierto.
 */
export async function traspasar(
  u: Usuario,
  ejemplarId: number,
  destino: { usuarioId?: number; texto?: string },
  nota?: string
): Promise<Prestamo> {
  await exigirModificarEjemplar(u, ejemplarId);

  if (!destino.usuarioId && !destino.texto?.trim()) {
    throw new Error(m.dom_indica_a_quien_paso());
  }

  return db.transaction(async (tx) => {
    // Sin préstamo abierto no hay traspaso: sería un `prestar` disfrazado, y
    // dejaría el ejemplar marcado como prestado sin que nadie lo haya prestado.
    const [abierto] = await tx.select({ id: prestamo.id }).from(prestamo)
      .where(and(eq(prestamo.ejemplarId, ejemplarId), isNull(prestamo.hasta)))
      .limit(1);
    if (!abierto) throw new Error(m.dom_ejemplar_no_prestado());

    const ahora = new Date();
    await tx.update(prestamo).set({ hasta: ahora }).where(eq(prestamo.id, abierto.id));

    const [creado] = await tx.insert(prestamo).values({
      ejemplarId,
      aUsuarioId: destino.usuarioId ?? null,
      aTexto: destino.texto?.trim() ?? null,
      nota: nota ?? null,
      desde: ahora,
      desdePrestamoId: abierto.id
    }).returning();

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

    if (cerrados.length === 0) throw new Error(m.dom_ejemplar_no_prestado());
    await tx.update(ejemplar).set({ estado: 'disponible' }).where(eq(ejemplar.id, ejemplarId));
  });
}

/**
 * BORRA un préstamo del registro. Es la única operación de este módulo que
 * destruye algo.
 *
 * Existe para el error de carga: se prestó al que no era, o se anotó un préstamo
 * que nunca pasó. No es «devolver» —eso escribe una fecha y el préstamo queda—:
 * esto lo saca de la historia como si no hubiera existido.
 *
 * Si el préstamo estaba ABIERTO, el ejemplar vuelve a `disponible` en la misma
 * transacción: si no, quedaría marcado como prestado sin ningún préstamo que lo
 * explique, y no habría forma de arreglarlo desde la interfaz.
 *
 * Un préstamo que es eslabón de una cadena de traspasos se puede borrar, y el que
 * venía después queda como un préstamo NORMAL: la clave foránea es
 * `ON DELETE SET NULL`, así que su `desdePrestamoId` pasa a nulo y la ficha deja de
 * decir «se lo pasaron». Es lo correcto: si la etapa anterior nunca existió, esta no
 * vino de ningún traspaso.
 *
 * Las alternativas se descartaron por lo que hacen con el error de carga, que es el
 * caso para el que existe esta función: RESTRICT obligaría a deshacer la cadena de
 * atrás para adelante —«me equivoqué» se vuelve un problema de integridad
 * referencial que quien usa la app no puede resolver— y CASCADE borraría préstamos
 * posteriores que son reales.
 *
 * (La primera versión de la columna no tenía clave foránea, aunque su comentario
 * decía que sí: el id quedaba colgando y el historial seguía mostrando el traspaso.
 * Lo arregla la migración 0021.)
 */
export async function borrarPrestamo(u: Usuario, prestamoId: number) {
  const [p] = await db.select({
    ejemplarId: prestamo.ejemplarId, hasta: prestamo.hasta
  }).from(prestamo).where(eq(prestamo.id, prestamoId)).limit(1);
  if (!p) throw new Error(m.dom_prestamo_no_existe());

  // La guarda va sobre el EJEMPLAR, igual que prestar, devolver y traspasar: es
  // el dueño del libro quien manda sobre su historial.
  await exigirModificarEjemplar(u, p.ejemplarId);

  await db.transaction(async (tx) => {
    await tx.delete(prestamo).where(eq(prestamo.id, prestamoId));
    if (p.hasta === null) {
      await tx.update(ejemplar).set({ estado: 'disponible' })
        .where(eq(ejemplar.id, p.ejemplarId));
    }
  });
}

/**
 * El historial de un ejemplar: todos sus préstamos, abiertos y cerrados, del más
 * reciente al más viejo.
 *
 * No filtra por quién pregunta, y es deliberado: `permisos.ts` dice que la
 * biblioteca es compartida y TODOS ven todos los ejemplares —lo que la propiedad
 * decide es quién MODIFICA—. `prestamosAbiertos` ya se lee así.
 */
export async function historialDeEjemplar(ejemplarId: number) {
  return db.select({
    prestamoId: prestamo.id,
    desde: prestamo.desde,
    hasta: prestamo.hasta,
    aTexto: prestamo.aTexto,
    aUsuario: usuario.nombre,
    nota: prestamo.nota,
    // Si viene de otro préstamo, el libro no volvió a casa entre los dos.
    traspaso: sql<boolean>`${prestamo.desdePrestamoId} is not null`
  })
    .from(prestamo)
    .leftJoin(usuario, eq(usuario.id, prestamo.aUsuarioId))
    .where(eq(prestamo.ejemplarId, ejemplarId))
    .orderBy(desc(prestamo.desde), desc(prestamo.id));
}

/** Los préstamos ya cerrados, del más reciente al más viejo. El registro. */
export async function prestamosDevueltos(limite = 50) {
  return db.select({
    prestamoId: prestamo.id,
    ejemplarId: ejemplar.id,
    obraId: edicion.obraId,
    titulo: edicion.titulo,
    desde: prestamo.desde,
    hasta: prestamo.hasta,
    aTexto: prestamo.aTexto,
    aUsuario: usuario.nombre,
    traspaso: sql<boolean>`${prestamo.desdePrestamoId} is not null`
  })
    .from(prestamo)
    .innerJoin(ejemplar, eq(ejemplar.id, prestamo.ejemplarId))
    .innerJoin(edicion, eq(edicion.id, ejemplar.edicionId))
    .leftJoin(usuario, eq(usuario.id, prestamo.aUsuarioId))
    .where(isNotNull(prestamo.hasta))
    .orderBy(desc(prestamo.hasta))
    .limit(limite);
}

/**
 * Todos los préstamos abiertos de la familia, para la pantalla de préstamos.
 *
 * Trae `edicionId` y `tienePortada` porque la ficha lleva TAPA, como la dibuja el
 * kit: un libro se reconoce por su portada antes que por su título, y esta pantalla
 * se abre para saber cuál falta. Sin portada cae al lomo, igual que en el inicio.
 */
export async function prestamosAbiertos() {
  return db.select({
    prestamoId: prestamo.id,
    ejemplarId: ejemplar.id,
    edicionId: edicion.id,
    titulo: edicion.titulo,
    paginas: edicion.paginas,
    tienePortada: sql<boolean>`(${edicion.portadaRuta} is not null or ${edicion.portadaExternaRuta} is not null)`,
    desde: prestamo.desde,
    aTexto: prestamo.aTexto,
    aUsuario: usuario.nombre,
    obraId: edicion.obraId,
    nota: prestamo.nota,
    traspaso: sql<boolean>`${prestamo.desdePrestamoId} is not null`
  })
    .from(prestamo)
    .innerJoin(ejemplar, eq(ejemplar.id, prestamo.ejemplarId))
    .innerJoin(edicion, eq(edicion.id, ejemplar.edicionId))
    .leftJoin(usuario, eq(usuario.id, prestamo.aUsuarioId))
    .where(isNull(prestamo.hasta))
    // Los más VIEJOS primero: el que lleva ocho meses afuera es el que hay que
    // mirar, no el que salió ayer.
    .orderBy(prestamo.desde);
}
